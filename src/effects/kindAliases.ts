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
  | "install_hq_card_ignore_costs";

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
  // A chosen HQ card installed ignoring all costs (CR 1.16.5c).
  install_hq_card_ignore_costs: ({ cardId, serverId }) =>
    fx.do({
      kind: "install_corp_card",
      cardId,
      serverId,
      ignoreAllCosts: true,
    }),
};

/** The effect an old kind stands for, or null when `action` is no alias. */
export function aliasedEffect(action: Primitive): Effect | null {
  if (!Object.hasOwn(KIND_ALIASES, action.kind)) return null;
  const toEffect = KIND_ALIASES[action.kind as AliasKind] as (
    action: Primitive,
  ) => Effect;
  return toEffect(action);
}
