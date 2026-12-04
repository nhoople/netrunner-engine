/**
 * Old effect kinds that card JSON still names, each mapped to the general
 * kind an area merged it into (per-area recipe, step 5: "Old kinds stay as
 * engine-side aliases until the paired cards release rewrites the JSON").
 * `applyPrimitive` resolves an alias as its mapped effect, so an old kind
 * and its general kind cannot drift apart. Paired cut B rewrites these
 * cards and deletes the aliases.
 */
import { fx } from "./ir/fx.js";
import type { Effect } from "./ir/effect.js";
import type { Primitive } from "./ir/primitive.js";

/** Card types an install from HQ may pick when the text says "non-agenda". */
const NON_AGENDA: Array<"asset" | "ice" | "upgrade"> = [
  "asset",
  "ice",
  "upgrade",
];
/** "In the root of a remote server": no ice (CR 3.4.2, 8.5.2b). */
const ROOT_CARDS: Array<"agenda" | "asset" | "upgrade"> = [
  "agenda",
  "asset",
  "upgrade",
];

type AliasKind =
  | "may_start_run"
  | "counter_surveillance_run"
  | "offer_jack_out"
  | "bypass_current_ice"
  | "bypass_current_encounter"
  | "may_install_from_hq_paying_costs"
  | "install_from_hq_paying_costs"
  | "may_install_from_hq_in_remote_root_paying_costs"
  | "install_up_to_from_hq_paying_costs"
  | "install_ice_from_hq_ignore_costs"
  | "may_install_ice_from_hq_discount_then_move_source"
  | "install_hq_new_remotes_with_advancements"
  | "may_install_from_archives_in_remote_root_with_advancements"
  | "install_from_archives"
  | "may_install_from_archives_ignore_costs"
  | "install_up_to_n_from_archives_paying"
  | "may_install_from_hq_or_archives_ignore_costs"
  | "may_install_from_hq_ignore_costs_then_place_advancements"
  | "install_from_hq_on_remote_root_place_advancement_cannot_score_or_rez_until_next_corp_turn"
  | "install_ice_from_hq_outermost_remote_ignore_costs_place_advancements"
  | "install_mushin_from_hq_root"
  | "install_agenda_faceup"
  | "install_2_from_hq_ignore_costs"
  | "reveal_hq_subtype_install_and_rez_ignore_costs"
  | "haas_pet_project_setup"
  | "may_install_next_design_ice"
  | "install_and_rez_from_archives_paying_costs_rfg_other_copies";

/** The `Primitive` member(s) of kind `K`, a shared member included. */
type AliasOf<K extends AliasKind> = Primitive & { kind: K };

const KIND_ALIASES: { [K in AliasKind]: (action: AliasOf<K>) => Effect } = {
  // Area 14, run flow: one run-start kind (CR 6.9.1).
  may_start_run: ({ kind: _kind, ...fields }) =>
    fx.do({ kind: "may_run_server", ...fields }),
  // Counter Surveillance: "Make a run. If successful, instead of breaching
  // the server, ..." (the run's success effect replaces the breach).
  counter_surveillance_run: () =>
    fx.do({
      kind: "run_server",
      servers: "any",
      skipBreach: true,
      onSuccessfulRunEffect: fx.do({ kind: "counter_surveillance_on_success" }),
    }),
  // Area 14: "the Runner may jack out" runs the jack-out procedure (CR 6.1.5).
  offer_jack_out: () => fx.do({ kind: "may_jack_out" }),
  // Area 14: one bypass kind (CR 6.5.8).
  bypass_current_ice: ({ requireSubtype }) =>
    fx.do({
      kind: "bypass_ice",
      ...(requireSubtype !== undefined ? { requireSubtype } : {}),
    }),
  // Logic Bomb: "Bypass a piece of ice you are currently encountering."
  bypass_current_encounter: () => fx.do({ kind: "bypass_ice" }),
  // Area 5, installs from HQ: one install kind through the install
  // procedure (CR 8.5.16), the Corp picking the card and its destination
  // (CR 1.15.2, 8.5.2a).
  // "You may install 1 card from HQ" (Greasing the Palm, Warm Reception,
  // Red Level Clearance's "non-agenda card", ...).
  may_install_from_hq_paying_costs: ({
    excludeAgenda,
    thenMayRemoveTagToAdvance,
    cannotScoreInstalledCardThisTurn,
  }) =>
    fx.do({
      kind: "install_corp_card",
      ...(excludeAgenda ? { cardTypes: NON_AGENDA } : {}),
      ...(thenMayRemoveTagToAdvance ? { thenMayRemoveTagToAdvance } : {}),
      ...(cannotScoreInstalledCardThisTurn
        ? { cannotScoreThisTurn: true }
        : {}),
    }),
  // Advanced Assembly Lines: "Install a non-agenda card from HQ (paying
  // the install cost)", with no "may".
  install_from_hq_paying_costs: ({ excludeAgenda }) =>
    fx.do({
      kind: "install_corp_card",
      required: true,
      ...(excludeAgenda ? { cardTypes: NON_AGENDA } : {}),
    }),
  // Digital Rights Management: "You may install 1 card from HQ in the root
  // of a remote server."
  may_install_from_hq_in_remote_root_paying_costs: () =>
    fx.do({
      kind: "install_corp_card",
      cardTypes: ROOT_CARDS,
      serverKind: "remote",
      inRoot: true,
    }),
  // Shipment from MirrorMorph: "Install up to 3 cards from HQ (one at a
  // time)."
  install_up_to_from_hq_paying_costs: ({ max }) =>
    fx.do({ kind: "install_corp_card", count: Math.max(0, max) }),
  // Key Performance Indicators: "Install 1 piece of ice from HQ, ignoring
  // all costs."
  install_ice_from_hq_ignore_costs: () =>
    fx.do({
      kind: "install_corp_card",
      cardTypes: ["ice"],
      ignoreAllCosts: true,
      required: true,
    }),
  // Mercia B4LL4RD: "you may install 1 piece of ice from HQ, paying 1¢
  // less. If you do, move this upgrade to the root of the server that
  // piece of ice is protecting."
  may_install_ice_from_hq_discount_then_move_source: ({ discount }) =>
    fx.do({
      kind: "install_corp_card",
      cardTypes: ["ice"],
      discount,
      thenMoveSourceToServerRoot: true,
    }),
  // Mitosis: "Install up to 2 cards from HQ, creating a new remote server
  // each time. Place 2 advancement counters on each of those cards. You
  // cannot score or rez either of those cards this turn."
  install_hq_new_remotes_with_advancements: ({ max, advancements }) =>
    fx.do({
      kind: "install_corp_card",
      count: Math.max(0, max),
      newRemote: true,
      advancements: Math.max(0, advancements),
      cannotScoreOrRezThisTurn: true,
    }),
  // Kakurenbo: "You may install 1 card from Archives in the root of a
  // remote server and place 2 advancement counters on it."
  may_install_from_archives_in_remote_root_with_advancements: ({ amount }) =>
    fx.do({
      kind: "install_corp_card",
      from: ["archives"],
      cardTypes: ROOT_CARDS,
      serverKind: "remote",
      inRoot: true,
      advancements: Math.max(0, amount),
    }),
  // Area 5, slice 5c: the other installs through the same kind.
  // Retirement Plan: "Install 1 agenda, asset, or piece of ice from
  // Archives." Crick: "Install a card from Archives (paying its install
  // cost)."
  install_from_archives: ({ types }) =>
    fx.do({
      kind: "install_corp_card",
      from: ["archives"],
      cardTypes: types,
      required: true,
    }),
  // Project Ingatan, Mycoweb: "You may install 1 [piece of ice] from
  // Archives, ignoring all costs."
  may_install_from_archives_ignore_costs: ({ cardTypes }) =>
    fx.do({
      kind: "install_corp_card",
      from: ["archives"],
      ignoreAllCosts: true,
      ...(cardTypes ? { cardTypes } : {}),
    }),
  // Friends in High Places: "Install up to 2 cards from Archives (paying
  // all install costs)."
  install_up_to_n_from_archives_paying: ({ max }) =>
    fx.do({
      kind: "install_corp_card",
      from: ["archives"],
      count: Math.max(0, max ?? 2),
    }),
  // Team Sponsorship: "you may install a card from Archives or HQ,
  // ignoring the install cost" (CR 1.16.5a).
  may_install_from_hq_or_archives_ignore_costs: () =>
    fx.do({
      kind: "install_corp_card",
      from: ["hq", "archives"],
      ignoreInstallCost: true,
    }),
  // Arella Salvatore: "you may install a card from HQ, ignoring all costs,
  // and place 1 advancement token on it."
  may_install_from_hq_ignore_costs_then_place_advancements: ({ amount }) =>
    fx.do({
      kind: "install_corp_card",
      ignoreAllCosts: true,
      advancements: Math.max(0, amount),
    }),
  // Saraswati Mnemonics: "Install 1 card from HQ in the root of a remote
  // server, then place 1 advancement counter on it. You cannot score or
  // rez that card until your next turn begins."
  install_from_hq_on_remote_root_place_advancement_cannot_score_or_rez_until_next_corp_turn:
    ({ amount }) =>
      fx.do({
        kind: "install_corp_card",
        cardTypes: ROOT_CARDS,
        serverKind: "remote",
        inRoot: true,
        advancements: Math.max(0, amount),
        cannotScoreOrRezUntilNextTurn: true,
        required: true,
      }),
  // Priority Construction: "Install a piece of ice from HQ protecting a
  // remote server (ignoring all costs). Place 3 advancement tokens on that
  // ice."
  install_ice_from_hq_outermost_remote_ignore_costs_place_advancements: ({
    advancements,
  }) =>
    fx.do({
      kind: "install_corp_card",
      cardTypes: ["ice"],
      serverKind: "remote",
      ignoreAllCosts: true,
      advancements: Math.max(0, advancements ?? 3),
      required: true,
    }),
  // Mushin No Shin: "Install 1 asset, agenda, or upgrade from HQ in the
  // root of a new server. Place 3 advancement counters on that card. You
  // cannot score or rez that card until your next turn begins."
  install_mushin_from_hq_root: () =>
    fx.do({
      kind: "install_corp_card",
      cardTypes: ROOT_CARDS,
      newRemote: true,
      inRoot: true,
      advancements: 3,
      cannotScoreOrRezUntilNextTurn: true,
      required: true,
    }),
  // Casting Call: "Install 1 agenda from HQ faceup and host this operation
  // on that agenda as a condition counter".
  install_agenda_faceup: () =>
    fx.do({
      kind: "install_corp_card",
      cardTypes: ["agenda"],
      faceup: true,
      required: true,
      thenHostSourceAsCondition: true,
    }),
  // Replanting: "Install 2 cards from HQ, ignoring all costs."
  install_2_from_hq_ignore_costs: () =>
    fx.do({
      kind: "install_corp_card",
      count: 2,
      ignoreAllCosts: true,
      required: true,
    }),
  // Building Blocks: "Reveal a barrier from HQ. Install and rez it,
  // ignoring all costs" (CR 8.5.15, 1.16.5c).
  reveal_hq_subtype_install_and_rez_ignore_costs: ({ subtype }) =>
    fx.do({
      kind: "install_corp_card",
      cardTypes: ["ice"],
      subtype: subtype.toLowerCase(),
      reveal: true,
      ignoreAllCosts: true,
      rez: true,
      rezIgnoringAllCosts: true,
      required: true,
    }),
  // Director Haas' Pet Project: "you may create a new remote server by
  // installing up to 3 cards from HQ and/or Archives in the root of and/or
  // protecting that server, ignoring all install costs."
  haas_pet_project_setup: ({ remaining }) =>
    fx.do({
      kind: "install_corp_card",
      from: ["hq", "archives"],
      count: Math.max(0, remaining),
      newRemote: true,
      oneServer: true,
      ignoreInstallCost: true,
    }),
  // Restore: "Install and rez 1 card from Archives (paying all costs).
  // Remove all other copies of that card in Archives from the game." The
  // install makes a new object (CR 1.12.2).
  install_and_rez_from_archives_paying_costs_rfg_other_copies: () =>
    fx.do({
      kind: "install_corp_card",
      from: ["archives"],
      required: true,
      rez: true,
      rezPaying: true,
      thenRemoveOtherCopiesInArchives: true,
    }),
  // NEXT Design: "you may install up to 3 pieces of ice, with no more than
  // a single piece of ice per server", paying their install costs.
  may_install_next_design_ice: ({ remaining, thenDrawToHq }) => {
    const install = fx.do({
      kind: "install_corp_card",
      cardTypes: ["ice"],
      count: Math.max(0, remaining),
      differentServers: true,
    });
    if (!((thenDrawToHq ?? 0) > 0)) return install;
    return {
      op: "seq",
      effects: [install, fx.drawUntilHqHas(thenDrawToHq)],
    };
  },
};

/** The effect an old kind stands for, or null when `action` is no alias. */
export function aliasedEffect(action: Primitive): Effect | null {
  if (!Object.hasOwn(KIND_ALIASES, action.kind)) return null;
  const toEffect = KIND_ALIASES[action.kind as AliasKind] as (
    action: Primitive,
  ) => Effect;
  return toEffect(action);
}
