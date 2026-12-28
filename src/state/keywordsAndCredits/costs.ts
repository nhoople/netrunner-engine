/** Richer cost model + recurring credit refill (CR 1.10 / 1.16). */

import { ANY_OTHER_USE } from "./creditSources.js";
import { withCharacteristics } from "../visibility/facedown.js";
import type { Primitive } from "../../effects/ir/primitive.js";
import { revealCards } from "../visibility/reveal.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { noteRunnerClickDuringRun } from "../turnAndActions/clickHooks.js";
import { iceAtRunnerPosition } from "../uninstallAndPosition/runPosition.js";
import { log } from "../setupAndEnd/createGame.js";
import { dealDamage } from "../damageAndPrevention/damage.js";
import {
  moveForfeitedAgendaOutOfGame,
  removeCardFromCurrentZone,
} from "../turnAndActions/scoring.js";
import { enterSetAside, moveCard } from "../zones.js";
import {
  fireOnRemoveTags,
  fireOnTakeTagsWhenUntagged,
} from "../hostingAndTrash/trashHooks.js";
import { noteStoredConditionals } from "../triggers/storedConditionalHooks.js";
import { onTrashAbility } from "../cardFlags/cardDeclarations.js";
import type { CardInstance } from "../types/card.js";
import type { CostSpec, PaidAbility } from "../types/abilities.js";
import type { GameState } from "../types/game.js";
import type { ServerId } from "../types/servers.js";
import type { Side } from "../types/shared.js";
import { CR } from "../../timing/labels.js";
import {
  withCostCheckpoint,
  occurCheckpoint,
} from "../../legality/checkpoints.js";
import {
  effectiveIceStrength,
  runnerTrashCostForCard,
} from "../../cards/stubs.js";
import type { Effect } from "../../effects/ir/effect.js";
import { trashCard } from "../hostingAndTrash/trash.js";
import { hostCard, unhostCard } from "../hostingAndTrash/host.js";
import { removeCardFromGame } from "../uninstallAndPosition/uninstall.js";
import { spendCredits, type PaymentTerms } from "./spendCredits.js";
import type { CreditUse } from "./creditSources.js";

/** Installed programs eligible for Simulchip-class additional trash cost. */
export function installedProgramsForSimulchipCost(
  state: GameState,
  sourceId?: string,
): string[] {
  return state.runner.installed.filter((id) => {
    if (sourceId && id === sourceId) return false;
    return state.cards[id]?.type === "program";
  });
}

/**
 * CR 5.2.1: a paid ability is an action when its cost begins with a click.
 * CR 5.2.1a: a click elsewhere in a cost is not an action. This engine stores
 * the leading click on `cost.clicks` (or `clickCost` when `cost` is absent).
 * A "Lose [click]" cost is `cost.loseClicks`: losing a click is not spending
 * it (CR 1.11.3b), so it never makes the ability an action.
 */
export function costBeginsWithClick(ability: PaidAbility): boolean {
  const clicks = ability.cost
    ? (ability.cost.clicks ?? 0)
    : (ability.clickCost ?? 0);
  return clicks > 0;
}

const REGULAR_PAID_WINDOWS = new Set<PaidAbility["windows"][number]>([
  "approach_paw",
  "encounter_paw",
  "corp_action_paw",
  "runner_action_paw",
  "run_initiate_paw",
  "run_movement_paw",
  "run_after_move_paw",
]);

const ENCOUNTER_EFFECT_KINDS = new Set([
  "break_all_but_n_subroutines_on_encounter",
  "break_all_destroyer_subroutines_on_encounter",
  "break_etr_subroutine_trash_installed",
  "break_encounter_etr_subroutine",
  "break_encounter_subroutine",
  "break_host_subroutine",
  "break_subroutine_on_self",
  "break_any_subroutine",
]);

/** Project Wotan: the approached ice must be a rezzed bioroid (CR 9.5.6b). */
const APPROACHED_REZZED_BIOROID_KINDS = new Set([
  "grant_approached_rezzed_bioroid_etr_subroutine_this_run",
]);

/**
 * CR 9.2.7b: a paid ability that is not an action can be used in every
 * window marked (P), unless the card names a narrower window.
 */
function unrestrictedPaidAbility(ability: PaidAbility): boolean {
  if (costBeginsWithClick(ability) || ability.startsRun) return false;
  return (
    ability.windows.length > 0 &&
    ability.windows.every(
      (window) =>
        window === "corp_action_paw" || window === "runner_action_paw",
    )
  );
}

/** Every paid ability window of a run (CR 6.9.1e, 6.9.2b, 6.9.3b, 6.9.4b, 6.9.4e). */
const RUN_PAID_WINDOWS = new Set<PaidAbility["windows"][number]>([
  "run_initiate_paw",
  "approach_paw",
  "encounter_paw",
  "run_movement_paw",
  "run_after_move_paw",
]);

/**
 * CR 9.2.7b: a paid ability that is not an action and is declared for both
 * approaching ice and encounters is usable "during a run", so it is open in
 * every paid ability window of the run.
 */
function runWidePaidAbility(ability: PaidAbility): boolean {
  if (costBeginsWithClick(ability) || ability.startsRun) return false;
  return (
    ability.windows.includes("approach_paw") &&
    ability.windows.includes("encounter_paw")
  );
}

/**
 * An ability that is used only when the Runner approaches the server
 * (CR 6.9.4g), such as Anoetic Void. CR 6.9.4g is not a paid ability
 * window, so nothing else may be used or rezzed at that step.
 */
export function approachServerAbility(ability: PaidAbility): boolean {
  return (
    ability.windows.length === 1 && ability.windows[0] === "approach_server_paw"
  );
}

export function paidAbilityOpenIn(
  ability: PaidAbility,
  paw: PaidAbility["windows"][number] | null,
): boolean {
  if (!paw) return false;
  if (encounterBeginsConditional(ability)) return false;
  if (paw === "approach_server_paw") return approachServerAbility(ability);
  if (ability.windows.includes(paw)) return true;
  if (runWidePaidAbility(ability) && RUN_PAID_WINDOWS.has(paw)) return true;
  return unrestrictedPaidAbility(ability) && REGULAR_PAID_WINDOWS.has(paw);
}

export function effectHasKind(effect: unknown, kinds: Set<string>): boolean {
  if (!effect || typeof effect !== "object") return false;
  const node = effect as {
    kind?: string;
    action?: unknown;
    effects?: unknown[];
    effect?: unknown;
    then?: unknown;
    else?: unknown;
  };
  if (node.kind && kinds.has(node.kind)) return true;
  if (node.action && effectHasKind(node.action, kinds)) return true;
  if (node.effect && effectHasKind(node.effect, kinds)) return true;
  if (node.then && effectHasKind(node.then, kinds)) return true;
  if (node.else && effectHasKind(node.else, kinds)) return true;
  return (node.effects ?? []).some((child) => effectHasKind(child, kinds));
}

/**
 * Security Nexus: "When you encounter a piece of ice, you may…" is an
 * optional conditional ability whose trigger condition is met when the
 * encounter begins (CR 6.5.2, 6.9.3a, 9.6.9), not a paid ability. The catalog
 * declares it as a paid ability; the engine offers it at the start of each
 * encounter instead, so no paid ability window opens it.
 */
const ENCOUNTER_BEGINS_CONDITIONAL_KINDS = new Set(["trace_bypass_or_tag_etr"]);

export function encounterBeginsConditional(ability: PaidAbility): boolean {
  return effectHasKind(ability.effect, ENCOUNTER_BEGINS_CONDITIONAL_KINDS);
}

/** Break-during-encounter effects are legal only while an encounter is open. */
export function abilityNeedsEncounter(ability: PaidAbility): boolean {
  return effectHasKind(ability.effect, ENCOUNTER_EFFECT_KINDS);
}

/**
 * The approached ice fails a stipulation the paid ability uses to refer to it
 * (CR 9.5.6b). Abilities that do not refer to approached ice are unaffected.
 */
export function approachedIceMissesStipulation(
  state: GameState,
  ability: PaidAbility,
): boolean {
  if (!effectHasKind(ability.effect, APPROACHED_REZZED_BIOROID_KINDS)) {
    return false;
  }
  const run = state.run;
  if (!run || run.position === null) return true;
  const iceId = iceAtRunnerPosition(state);
  const ice = iceId ? state.cards[iceId] : undefined;
  return !(ice?.rezzed && (ice.subtypes ?? []).includes("bioroid"));
}

/**
 * An ability whose cost is X credits, X chosen by its payer (Recon Drone:
 * the `creditsX` cost field).
 */
export function abilityCostsXCredits(ability: PaidAbility): boolean {
  return Boolean(ability.cost?.creditsX) || trashesByTrashCostX(ability);
}

/**
 * Political Operative: "[trash], X[credit]: Trash 1 rezzed card with trash
 * cost equal to X." Its card data names only the [trash], so the X is read
 * from what the ability does.
 */
function trashesByTrashCostX(ability: PaidAbility): boolean {
  const { effect } = ability;
  return (
    effect.op === "do" &&
    effect.action.kind === "trash_rezzed_paying_trash_cost"
  );
}

/** The rezzed cards whose trash cost, as it is now, is `x` (CR 1.16.2). */
export function rezzedCardsWithTrashCost(
  state: GameState,
  x: number,
): string[] {
  return Object.values(state.servers)
    .flatMap((server) => [...server.root, ...server.ice])
    .filter((id) => {
      const card = state.cards[id]!;
      return (
        card.rezzed &&
        typeof card.trashCost === "number" &&
        runnerTrashCostForCard(state, id) === x
      );
    });
}

/**
 * What choosing X would let an ability trash, for the payer to read beside it.
 * Any X they can pay may be chosen (CR 1.16.2c), also one that trashes
 * nothing.
 */
export function chosenXNote(
  state: GameState,
  ability: PaidAbility,
  x: number,
): string | null {
  if (!trashesByTrashCostX(ability)) return null;
  const titles = rezzedCardsWithTrashCost(state, x).map(
    (id) => state.cards[id]!.title,
  );
  return titles.length > 0
    ? `trash ${[...new Set(titles)].join(" or ")}`
    : "trash nothing";
}

/**
 * What an ability does, with the X its payer chose written in, so it still
 * knows X if it has to wait for a choice its cost's checkpoint opened.
 */
export function effectWithChosenX(
  state: GameState,
  ability: PaidAbility,
): Effect {
  const { effect } = ability;
  if (
    effect.op === "do" &&
    effect.action.kind === "trash_rezzed_paying_trash_cost"
  ) {
    return { ...effect, action: { ...effect.action, x: state.costX ?? 0 } };
  }
  return effect;
}

/**
 * What the card data leaves out of an ability's cost, by the kind its effect
 * begins with. The printed text puts it before the colon, so it is paid with
 * the rest of the cost, all at once, or the ability is not used (CR 1.16.1,
 * 9.5.7b).
 */
const COST_OF_KIND: Readonly<Record<string, CostSpec>> = {
  trash_aginfusion_approached_unrezzed_redirect: {
    trashApproachedUnrezzedIce: true,
  },
  search_rosetta_rfg_program_install_non_virus: {
    removeInstalledProgramFromGame: true,
  },
};

/**
 * The full trigger cost of a paid ability: what the card data gives, what its
 * effect kind adds, and with `state` the parts counted from the encounter.
 */
export function abilityCost(
  ability: PaidAbility,
  state: GameState,
  source?: CardInstance,
): CostSpec {
  const effect = ability.effect;
  const base: CostSpec = {
    ...(ability.cost ?? {
      clicks: ability.clickCost,
      credits: ability.creditCost,
    }),
    ...(effect.op === "do" ? COST_OF_KIND[effect.action.kind] : undefined),
  };
  if (
    state &&
    (base.creditsPerEncounterSubroutine ?? 0) > 0 &&
    state.run?.encounter
  ) {
    const ice = state.cards[state.run.encounter.iceId];
    const subs = ice?.subroutines?.length ?? 0;
    const per = base.creditsPerEncounterSubroutine ?? 0;
    base.credits = (base.credits ?? 0) + per * subs;
    delete base.creditsPerEncounterSubroutine;
  }
  if (
    state &&
    base.powerCountersEqualEncounterStrength &&
    state.run?.encounter
  ) {
    const iceId = state.run.encounter.iceId;
    const str = Math.max(0, effectiveIceStrength(state, iceId));
    base.powerCounters = (base.powerCounters ?? 0) + str;
    delete base.powerCountersEqualEncounterStrength;
  } else if (base.powerCountersEqualEncounterStrength) {
    // Not encountering — unpayable.
    base.powerCounters = (base.powerCounters ?? 0) + 999;
    delete base.powerCountersEqualEncounterStrength;
  }
  // Recon Drone: "X[credit], [trash]". X is chosen with the action and paid
  // with the trash (CR 1.16.1, 9.1.6a).
  if (abilityCostsXCredits(ability)) {
    base.credits = (base.credits ?? 0) + (state.costX ?? 0);
    delete base.creditsX;
  }
  const discount =
    source?.paidAbilityCreditDiscountIfOwnInstalledTrashedThisTurn ?? 0;
  if (
    discount > 0 &&
    state?.turn.runnerTrashedOwnInstalledThisTurn &&
    (base.credits ?? 0) > 0
  ) {
    base.credits = Math.max(0, (base.credits ?? 0) - discount);
  }
  const runEventDiscount =
    source?.paidAbilityCreditDiscountIfRunEventActive ?? 0;
  if (runEventDiscount > 0 && state?.run && (base.credits ?? 0) > 0) {
    const srcId = state.run.runSourceId;
    const src = srcId ? state.cards[srcId] : undefined;
    const active = Boolean(
      src?.runEvent ||
      (src?.type === "event" && (src.subtypes ?? []).includes("run")),
    );
    if (active) {
      base.credits = Math.max(0, (base.credits ?? 0) - runEventDiscount);
    }
  }
  if (source?.paidAbilitiesUseStealthCreditsOnly && (base.credits ?? 0) > 0) {
    base.creditsFromStealthOnly = true;
  }
  return base;
}

/** Cards a cost has its payer pick (CR 1.16.1). */
export interface CostCardNeed {
  payer: Side;
  candidates: string[];
  count: number;
  /** What the cards are for, as "trash from HQ as a cost". */
  what: string;
  /** The other player may not see the candidates (HQ, the grip). */
  hidden: boolean;
  sourceId: string;
}

/**
 * The installed cards an additional cost to play or to steal may trash, or
 * null when `cost` trashes no installed card of its payer's choice. The list
 * the player picks from before paying and the payment itself both read it.
 */
export function installedTrashCostCandidates(
  state: GameState,
  cost: Primitive,
): string[] | null {
  const rig = (match: (card: CardInstance) => boolean) =>
    state.runner.installed.filter((id) => {
      // A facedown card has no characteristics (CR 8.1.4a).
      const card = withCharacteristics(state, id);
      return card !== undefined && match(card);
    });
  switch (cost.kind) {
    case "trash_own_resource":
      return rig((card) => card.type === "resource");
    case "trash_own_resource_with_subtype":
      return rig(
        (card) =>
          // Stryker disable next-line ConditionalExpression: equivalent: only resources are printed with the Connection subtype
          card.type === "resource" &&
          card.subtypes?.includes(cost.subtype) === true,
      );
    case "trash_own_program":
      return rig((card) => card.type === "program");
    case "trash_hardware_additional_cost":
      return rig((card) => card.type === "hardware");
    case "trash_rezzed_ice_additional_cost":
      return Object.values(state.servers).flatMap((server) =>
        server.ice.filter((id) => state.cards[id]!.rezzed),
      );
  }
  return null;
}

/**
 * The installed cards left to choose from when the cost is paid: only the
 * payer's pick when they named one with the action (CR 1.16.1).
 */
export function installedTrashCostPool(
  state: GameState,
  cost: Primitive,
): string[] {
  const candidates = installedTrashCostCandidates(state, cost)!;
  const named = candidates.filter((id) => state.costCardIds?.includes(id));
  return named.length > 0 ? named : candidates;
}

/** The unrezzed ice the Runner is approaching, while they approach it (CR 6.9.2). */
export function approachedUnrezzedIce(state: GameState): string[] {
  if (state.run?.phase !== "approach_ice") return [];
  const iceId = iceAtRunnerPosition(state);
  return iceId && !state.cards[iceId]!.rezzed ? [iceId] : [];
}

/** Installed programs. A facedown card has no card type (CR 8.1.4a). */
export function installedPrograms(state: GameState): string[] {
  return state.runner.installed.filter(
    (id) => withCharacteristics(state, id)?.type === "program",
  );
}

/**
 * The cards this cost has its payer pick, if any. Card data never combines
 * two of these on one cost, so the first that applies is the answer.
 */
export function costCardNeed(
  state: GameState,
  side: Side,
  cost: CostSpec,
  source?: CardInstance,
): CostCardNeed | null {
  const sourceId = source?.id ?? "";
  if ((cost.addHostedCardsToHq ?? 0) > 0) {
    return {
      payer: side,
      candidates: [...(source?.hostedCardIds ?? [])],
      count: cost.addHostedCardsToHq ?? 0,
      what: "add to HQ as a cost",
      // Detente hosts its cards faceup (CR 1.21.1).
      hidden: false,
      sourceId,
    };
  }
  if ((cost.trashFromHq ?? 0) > 0) {
    return {
      payer: "corp",
      candidates: [...state.corp.hand],
      count: cost.trashFromHq ?? 0,
      what: "trash from HQ as a cost",
      hidden: true,
      sourceId,
    };
  }
  if ((cost.trashFromGrip ?? 0) > 0) {
    return {
      payer: "runner",
      candidates: [...state.runner.hand],
      count: cost.trashFromGrip ?? 0,
      what: "trash from the grip as a cost",
      hidden: true,
      sourceId,
    };
  }
  if (cost.trashFromGripSameTypeAsPendingTrash) {
    return {
      payer: "runner",
      candidates: gripCardsOfPendingTrashType(state),
      count: 1,
      what: "trash from the grip as a cost",
      hidden: true,
      sourceId,
    };
  }
  if (cost.trashProgramFromGrip) {
    return {
      payer: "runner",
      candidates: state.runner.hand.filter(
        (id) => state.cards[id]?.type === "program",
      ),
      count: 1,
      what: "trash from the grip as a cost",
      hidden: true,
      sourceId,
    };
  }
  if (
    cost.trashInstalledProgramUnlessOwnInstalledTrashedThisTurn &&
    !state.turn.installedProgramTrashedThisTurn
  ) {
    return {
      payer: "runner",
      candidates: installedProgramsForSimulchipCost(state, source?.id),
      count: 1,
      what: "trash as an additional cost",
      hidden: false,
      sourceId,
    };
  }
  if (cost.removeInstalledProgramFromGame) {
    return {
      payer: "runner",
      candidates: installedPrograms(state),
      count: 1,
      what: "remove from the game as a cost",
      hidden: false,
      sourceId,
    };
  }
  if (cost.forfeitAgenda) {
    const score =
      side === "corp" ? state.corp.scoreArea : state.runner.scoreArea;
    return {
      payer: side,
      candidates: score.filter((id) => !state.cards[id]?.cannotForfeit),
      count: 1,
      what: "forfeit as a cost",
      hidden: false,
      sourceId,
    };
  }
  return null;
}

/** Grip cards of the same type as the installed card whose trash is pending. */
export function gripCardsOfPendingTrashType(state: GameState): string[] {
  const pendingId = state.pendingTrashPrevent?.cardId;
  const type = pendingId ? state.cards[pendingId]?.type : undefined;
  if (!type) return [];
  return state.runner.hand.filter((id) => state.cards[id]?.type === type);
}

/**
 * The cards to take from `pool` for a cost: the payer's picks first. When
 * the payer was not asked (every card must go, or the cards are copies of
 * one card), the rest come from one end of the pool.
 */
function takeCostCards(
  state: GameState,
  pool: readonly string[],
  count: number,
  fallback: "first" | "last",
): string[] {
  const named = (state.costCardIds ?? []).filter((id) => pool.includes(id));
  const rest = pool.filter((id) => !named.includes(id));
  const missing = Math.max(0, count - named.length);
  const filler =
    fallback === "first"
      ? rest.slice(0, missing)
      : rest.slice(rest.length - missing);
  return [...named, ...filler].slice(0, count);
}

/** Paying a cost of `source`'s ability is using that card (CR 9.1.6). */
export function useOf(source: CardInstance | undefined): CreditUse {
  if (source) return { for: "use", cardId: source.id };
  return ANY_OTHER_USE;
}

export function stealthTerms(cost: CostSpec): PaymentTerms {
  if (cost.creditsFromStealthOnly) return { stealth: "all" };
  return cost.minCreditsFromStealth
    ? { stealth: cost.minCreditsFromStealth }
    : {};
}

/** The trash ability has finished; set-aside virus counters leave play (CR 9.5.5). */
export function returnSetAsideVirusCounters(state: GameState): void {
  const aside = state.resolvingSetAsideVirus;
  state.resolvingSetAsideVirus = undefined;
  state.pendingTrashSetAsideVirus = undefined;
  if (!aside || aside.count <= 0) return;
  const title = state.cards[aside.sourceId]?.title ?? aside.sourceId;
  log(
    state,
    `${title}'s ${aside.count} set-aside virus counter(s) return to the bank (CR ${CR.trashAbilityKeepsHosted.number}).`,
  );
}

/** Leftover set-aside advancement counters leave play when the trash ability finishes (CR 9.5.5). */
export function returnSetAsideAdvancements(state: GameState): void {
  const aside = state.resolvingSetAsideAdvancements;
  state.resolvingSetAsideAdvancements = undefined;
  state.pendingTrashSetAsideAdvancements = undefined;
  if (!aside || aside.count <= 0) return;
  const title = state.cards[aside.sourceId]?.title ?? aside.sourceId;
  log(
    state,
    `${title}'s ${aside.count} set-aside advancement counter(s) return to the bank (CR ${CR.trashAbilityKeepsHosted.number}).`,
  );
}

/** The trash ability has finished. Leftover hosted cards meet the next checkpoint (CR 9.5.5). */
export function releaseSetAsideHostedCards(state: GameState): void {
  const pending = state.resolvingSetAsideHosted;
  if (!pending) return;
  state.resolvingSetAsideHosted = undefined;
  let restored = 0;
  for (const id of pending.cardIds) {
    const card = state.cards[id];
    if (!card) continue;
    if (card.zone !== "runner:set-aside" && card.zone !== "corp:set-aside") {
      continue;
    }
    // Back on its host from the set-aside zone (CR 9.5.5).
    hostCard(state, card.id, pending.sourceId);
    restored += 1;
  }
  if (restored === 0) return;
  occurCheckpoint(
    state,
    "instruction",
    "Trash ability finished",
    [CR.trashAbilityKeepsHosted],
    pending.sourceId,
  );
}

/**
 * Mark Yale: "Whenever you spend an agenda counter, gain 1[credit]", for
 * each counter the Corp spends, as a cost of any ability (Firmware Updates,
 * High-Risk Investment) or of Mark Yale's own (CR 1.2.1).
 */
export function noteCorpSpentAgendaCounters(state: GameState, n: number): void {
  if (n <= 0) return;
  for (const id of Object.keys(state.cards)) {
    const c = state.cards[id]!;
    const per = c.gainCreditsOnSpendAgendaCounter ?? 0;
    if (per <= 0 || c.side !== "corp" || !c.rezzed) continue;
    if (abilitiesSuppressed(state, id)) continue;
    state.corp.credits += per * n;
    log(state, `${c.title} — gain ${per * n}¢ (agenda counter spent).`);
  }
}

export function payCost(
  state: GameState,
  side: Side,
  cost: CostSpec,
  openedBy: string,
  source?: CardInstance,
): void {
  const p = side === "corp" ? state.corp : state.runner;
  withCostCheckpoint(state, openedBy, () => {
    p.clicks -= cost.clicks ?? 0;
    // CR 1.11.3b: a lost click reduces the clicks but is not spent.
    const lost = cost.loseClicks ?? 0;
    if (lost > 0) {
      p.clicks -= lost;
      log(
        state,
        `${side === "corp" ? "Corp" : "Runner"} loses ${lost} [click] as a cost (CR ${CR.spendClicks.number}).`,
      );
    }
    if (cost.trashSelf) onTrashAbility(state, side);
    spendCredits(state, side, cost.credits ?? 0, useOf(source), {
      ...stealthTerms(cost),
      causedBy: source?.id,
    });
    // The whole cost is paid at once (CR 1.16.1), so what a spent or lost
    // click sets off comes after the credits (CR 1.16.3).
    if (side === "runner" && (cost.clicks ?? 0) + lost > 0) {
      noteRunnerClickDuringRun(state);
    }
    if (source && (cost.virusCounters ?? 0) > 0) {
      source.virusCounters =
        (source.virusCounters ?? 0) - (cost.virusCounters ?? 0);
    }
    if (source && (cost.agendaCounters ?? 0) > 0) {
      source.agendaCounters =
        (source.agendaCounters ?? 0) - (cost.agendaCounters ?? 0);
      log(
        state,
        `Spend ${cost.agendaCounters} agenda counter(s) from ${source.title} → ${source.agendaCounters}.`,
      );
      if (side === "corp")
        noteCorpSpentAgendaCounters(state, cost.agendaCounters!);
    }
    if (source && (cost.powerCounters ?? 0) > 0) {
      source.powerCounters =
        (source.powerCounters ?? 0) - (cost.powerCounters ?? 0);
      log(
        state,
        `Spend ${cost.powerCounters} power counter(s) from ${source.title} → ${source.powerCounters}.`,
      );
      if (source.trashWhenPowerEmpty && (source.powerCounters ?? 0) <= 0) {
        // Its own ability trashes it (CR 1.14.5).
        trashCard(state, source.id, { by: source.side });
        log(
          state,
          `${source.title} trashed — power counters empty (CR ${CR.trashing.number}).`,
        );
      } else if (source.rfgWhenPowerEmpty && (source.powerCounters ?? 0) <= 0) {
        removeCardFromGame(state, source.id);
        log(
          state,
          `${source.title} removed from the game — power counters empty.`,
        );
      }
    }
    if (source && (cost.advancementCounters ?? 0) > 0) {
      source.advancementCounters =
        (source.advancementCounters ?? 0) - (cost.advancementCounters ?? 0);
      log(
        state,
        `Spend ${cost.advancementCounters} advancement(s) from ${source.title} → ${source.advancementCounters} (CR ${CR.advancing.number}).`,
      );
    }
    if (source && (cost.addHostedCardsToHq ?? 0) > 0) {
      for (const id of takeCostCards(
        state,
        source.hostedCardIds ?? [],
        cost.addHostedCardsToHq ?? 0,
        "first",
      )) {
        unhostCard(state, id);
        moveCard(state, id, "corp:hq");
        state.cards[id]!.faceup = false;
        log(
          state,
          `Add ${state.cards[id]!.title} from ${source.title} to HQ as a cost (CR ${CR.cost.number}).`,
        );
      }
    }
    if ((cost.trashFromHq ?? 0) > 0) {
      for (const id of takeCostCards(
        state,
        state.corp.hand,
        cost.trashFromHq ?? 0,
        "last",
      )) {
        const c = state.cards[id];
        // The Runner could not see a card in HQ, so it is facedown (CR 4.4.6b).
        trashCard(state, id, { by: "corp", cause: "cost" });
        log(state, `Trash ${c.title} from HQ as cost.`);
      }
    }
    if ((cost.trashFromGrip ?? 0) > 0) {
      for (const id of takeCostCards(
        state,
        state.runner.hand,
        cost.trashFromGrip ?? 0,
        "last",
      )) {
        const c = state.cards[id];
        trashCard(state, id, { by: "runner", cause: "cost" });
        log(state, `Trash ${c.title} from grip as cost.`);
      }
    }
    if (cost.trashEntireGrip) {
      const grip = [...state.runner.hand];
      for (const id of grip) {
        const c = state.cards[id];
        trashCard(state, id, { by: "runner", cause: "cost" });
        log(state, `Trash ${c.title} from grip as cost (entire grip).`);
      }
      if (grip.length === 0) {
        log(state, `Trash entire grip as cost (already empty).`);
      }
    }
    if (cost.trashFromGripSameTypeAsPendingTrash) {
      const id = takeCostCards(
        state,
        gripCardsOfPendingTrashType(state),
        1,
        "first",
      )[0];
      if (id) {
        const c = state.cards[id];
        trashCard(state, id, { by: "runner", cause: "cost" });
        log(state, `Trash ${c.title} (${c.type}) from grip as cost.`);
      }
    }
    if (cost.trashProgramFromGrip) {
      const id = takeCostCards(
        state,
        state.runner.hand.filter((cid) => state.cards[cid]?.type === "program"),
        1,
        "first",
      )[0];
      if (id) {
        const c = state.cards[id];
        trashCard(state, id, { by: "runner", cause: "cost" });
        log(state, `Trash ${c.title} (program) from grip as cost.`);
      }
    }
    if (cost.trashInstalledProgramUnlessOwnInstalledTrashedThisTurn) {
      if (!state.turn.installedProgramTrashedThisTurn) {
        const programs = installedProgramsForSimulchipCost(state, source?.id);
        const pick = takeCostCards(state, programs, 1, "first")[0];
        if (pick) {
          const prog = state.cards[pick]!;
          trashCard(state, pick, { by: "runner", cause: "cost" });
          log(
            state,
            `Trash ${prog.title} as additional cost (Simulchip-class; CR ${CR.trashing.number}).`,
          );
        }
      } else {
        log(
          state,
          `Ignore additional program-trash cost — own installed already trashed this turn.`,
        );
      }
    }
    if (cost.trashSelf && source) {
      // Every Corp ability usable from HQ with a trash cost reads "reveal and
      // trash this from HQ" (Tocsin, Slash and Burn Agriculture and the
      // other expendable cards): the Corp reveals it, then trashes it, so it
      // goes to Archives faceup (CR 1.21.3, 4.4.6b).
      if (source.side === "corp" && state.corp.hand.includes(source.id)) {
        revealCards(state, [source.id], source.id, CR.reveal, "corp");
      }
      // The {trash} cost: no interrupt cancels it (CR 1.16.1a, 1.19.4).
      trashCard(state, source.id, { by: source.side, cause: "cost" });
      log(state, `${source.title} trashed as cost (CR ${CR.trashing.number}).`);
      const setAside = state.pendingTrashSetAsideVirus;
      if (setAside?.sourceId === source.id) {
        const n = source.virusCounters ?? 0;
        source.virusCounters = 0;
        state.pendingTrashSetAsideVirus = undefined;
        if (n > 0) {
          state.resolvingSetAsideVirus = { sourceId: source.id, count: n };
          log(
            state,
            `Set aside ${n} virus counter(s) from ${source.title} (CR ${CR.trashAbilityKeepsHosted.number}).`,
          );
        }
      }
      const hostedAside = state.pendingTrashSetAsideHosted;
      if (hostedAside?.sourceId === source.id) {
        state.pendingTrashSetAsideHosted = undefined;
        const ids = [...(source.hostedCardIds ?? [])].filter(
          (id) => state.cards[id],
        );
        if (ids.length > 0) {
          const side = source.side === "runner" ? "runner" : "corp";
          const bag = side === "runner" ? "setAside" : "corpSetAside";
          // Keep each card's face; facedown peers share one group (CR 4.8.6 / 4.8.7).
          const faceupIds = ids.filter((id) => state.cards[id]!.faceup);
          const facedownIds = ids.filter((id) => !state.cards[id]!.faceup);
          if (faceupIds.length) {
            enterSetAside(state, faceupIds, { side, faceup: true, bag });
          }
          if (facedownIds.length) {
            enterSetAside(state, facedownIds, { side, faceup: false, bag });
          }
          state.resolvingSetAsideHosted = { sourceId: source.id, cardIds: ids };
          log(
            state,
            `Set aside ${ids.length} hosted card(s) from ${source.title} (CR ${CR.trashAbilityKeepsHosted.number}).`,
          );
        }
      }
      const advAside = state.pendingTrashSetAsideAdvancements;
      if (advAside?.sourceId === source.id) {
        const n = source.advancementCounters ?? 0;
        source.advancementCounters = 0;
        state.pendingTrashSetAsideAdvancements = undefined;
        if (n > 0) {
          state.resolvingSetAsideAdvancements = {
            sourceId: source.id,
            count: n,
          };
          log(
            state,
            `Set aside ${n} advancement counter(s) from ${source.title} (CR ${CR.trashAbilityKeepsHosted.number}).`,
          );
        }
      }
    }
    if (cost.trashApproachedUnrezzedIce) {
      for (const id of approachedUnrezzedIce(state)) {
        trashCard(state, id, { by: side, cause: "cost" });
      }
    }
    if (cost.removeInstalledProgramFromGame) {
      const programs = installedPrograms(state);
      // Stryker disable next-line StringLiteral: equivalent: the Runner has named the program whenever there is more than one (costCardNeed)
      for (const id of takeCostCards(state, programs, 1, "first")) {
        removeCardFromGame(state, id);
        state.turn.programRemovedAsCost = id;
        // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
        log(
          state,
          `${state.cards[id]!.title} removed from the game as a cost (CR ${CR.cost.number}).`,
        );
      }
    }
    if (cost.rfgSelf && source) {
      removeCardFromGame(state, source.id);
      log(
        state,
        `${source.title} removed from the game as cost (CR ${CR.trashing.number}).`,
      );
    }
    // No interrupt may prevent damage suffered as a cost (CR 1.16.1a).
    const asCost = { cannotPrevent: true };
    if ((cost.coreDamage ?? 0) > 0 && source) {
      dealDamage(state, "core", cost.coreDamage ?? 0, source.id, asCost);
    }
    if ((cost.netDamage ?? 0) > 0 && source) {
      dealDamage(state, "net", cost.netDamage ?? 0, source.id, asCost);
    }
    if ((cost.tags ?? 0) > 0) {
      const n = cost.tags ?? 0;
      const tagsBefore = state.runner.tags;
      state.runner.tags += n;
      state.turn.tagsGivenThisTurn += n;
      log(state, `Take ${n} tag(s) as cost → ${state.runner.tags}.`);
      fireOnTakeTagsWhenUntagged(state, tagsBefore, n);
    }
    if ((cost.removeTags ?? 0) > 0) {
      const n = Math.min(cost.removeTags ?? 0, state.runner.tags);
      state.runner.tags -= n;
      log(state, `Remove ${n} tag(s) as cost → ${state.runner.tags}.`);
      if (n > 0) {
        const r = fireOnRemoveTags(state);
        if (!r.ok) {
          log(state, `onRemoveTags failed: ${r.error}`);
        }
      }
    }
    if (cost.forfeitAgenda) {
      const score =
        side === "corp" ? state.corp.scoreArea : state.runner.scoreArea;
      const id = takeCostCards(
        state,
        score.filter((x) => !state.cards[x]?.cannotForfeit),
        1,
        "first",
      )[0];
      if (id) forfeitAgendaAsCost(state, id);
    }
    if (cost.forfeitSelf && source) {
      forfeitAgendaAsCost(state, source.id);
    }
  });
}

/**
 * Forfeit a scored agenda to pay a cost: it is removed from the game, not
 * trashed, and its points no longer count (CR 8.2.5, 4.9.3). A "when you
 * forfeit" ability is noted after the move, and the cost checkpoint marks
 * and resolves it (CR 1.16.3, 9.6.6), still active in its new zone
 * (CR 9.1.8g). Only an agenda in the Corp's score area is active; one in
 * the Runner's score area is not (CR 3.2.3).
 */
function forfeitAgendaAsCost(state: GameState, id: string): void {
  const card = state.cards[id];
  if (!card) return;
  const triggers =
    state.corp.scoreArea.includes(id) &&
    !!card.onForfeit &&
    !abilitiesSuppressed(state, id);
  removeCardFromCurrentZone(state, id);
  moveForfeitedAgendaOutOfGame(state, id);
  log(
    state,
    `Forfeit ${card.title} as a cost: it is removed from the game (CR ${CR.forfeit.number}).`,
  );
  if (triggers) {
    noteStoredConditionals(state, [
      {
        abilityKey: "on-forfeit",
        sourceId: id,
        controller: "corp",
        mandatory: true,
        effectKey: "onForfeit",
        logLine: `${card.title} becomes pending — forfeited.`,
      },
    ]);
  }
}

/**
 * Step 8.5.16d of installing a card: pay the install cost, then the
 * cost-paid checkpoint, even when the cost is 0 (CR 8.5.16d, 1.16.3a,
 * 10.3.4). It is the only checkpoint inside an install (CR 9.11.2a.ex1).
 */
export function payInstallCost(
  state: GameState,
  side: Side,
  amount: number,
  forCard?: CardInstance,
  destinationServerId?: ServerId,
): void {
  // A new remote created for this install is not yet empty in the rules
  // sense: the card moves into it at 8.5.16e (CR 8.5.9, 10.3.1h).
  const spared = state.turn.installDestinationServerId;
  if (destinationServerId && !spared) {
    state.turn.installDestinationServerId = destinationServerId;
  }
  try {
    withCostCheckpoint(state, "install_cost", () => {
      const use: CreditUse = forCard
        ? { for: "install", cardId: forCard.id, serverId: destinationServerId }
        : ANY_OTHER_USE;
      spendCredits(state, side, amount, use);
    });
  } finally {
    state.turn.installDestinationServerId = spared;
  }
}

/**
 * Sum of installed Runner cards’ `eventPlayCostDiscount` (Ghosttongue-class).
 * CR §1.16.2a — lower after increases; caller floors at 0.
 */
export function eventPlayCostDiscountTotal(state: GameState): number {
  let n = 0;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    n += state.cards[id].eventPlayCostDiscount ?? 0;
  }
  return n;
}

/**
 * Effective event play cost after continuous discounts (CR §1.16.2a / §3.7.2).
 */

/** Rolling Brownout-class: +N to operation and event play costs from active currents. */
export function operationAndEventPlayCostIncreaseTotal(
  state: GameState,
): number {
  let n = 0;
  for (const c of Object.values(state.cards)) {
    if (abilitiesSuppressed(state, c.id)) continue;
    if (c.zone === "corp:play-area" || c.zone === "runner:play-area") {
      n += c.operationAndEventPlayCostIncrease ?? 0;
    }
  }
  // Donut Taganes: an installed resource raises both players' play costs
  // while it is active (CR 1.16.2a, 1.8.3a).
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    n += state.cards[id]?.corpPlayCostIncreaseForRunnerEventsOps ?? 0;
  }
  return n;
}

/**
 * An event's play cost with everything that raises or lowers it. An additional
 * cost to play it is not part of this (CR 1.16.2b): add
 * `additionalCreditsToPlay` for all the credits the play takes.
 */
export function effectiveEventPlayCost(
  state: GameState,
  playCost: number | undefined,
  card?: CardInstance,
): number {
  let discount = eventPlayCostDiscountTotal(state);
  if (card?.playCostDiscountPerIceProtectingServer) {
    const sid = card.playCostDiscountPerIceProtectingServer;
    discount += state.servers[sid]?.ice.length ?? 0;
  }
  if (card?.playCostReducedByLink) {
    discount += state.runner.link ?? 0;
  }
  if (state.turn.patchworkPendingDiscountThisAction > 0) {
    discount += state.turn.patchworkPendingDiscountThisAction;
  }
  const increase = operationAndEventPlayCostIncreaseTotal(state);
  return Math.max(0, (playCost ?? 0) - discount + increase);
}

/**
 * Synchrocyclotron-class: max first-double click discount from rezzed Corp cards,
 * or 0 once the Corp has played a double operation this turn.
 */
export function firstDoubleOperationClickDiscountAvailable(
  state: GameState,
): number {
  if (state.turn.doubleOperationPlayedThisTurn) return 0;
  let best = 0;
  for (const server of Object.values(state.servers)) {
    for (const id of [...server.root, ...server.ice]) {
      if (abilitiesSuppressed(state, id)) continue;
      const c = state.cards[id];
      if (!c?.rezzed) continue;
      const n = c.firstDoubleOperationClickDiscount ?? 0;
      if (n > best) best = n;
    }
  }
  return best;
}

/**
 * Extra clicks beyond the base play click for an operation, after Synchro-class
 * first-double discount (CR play operation / additional costs). A triple is
 * not a double: they are two subtypes (CR 2.16.7e).
 */
export function effectiveOperationExtraClicks(
  state: GameState,
  card: CardInstance,
): number {
  const extra =
    typeof card.playAdditionalClicks === "number"
      ? card.playAdditionalClicks
      : card.playAdditionalClick
        ? 1
        : 0;
  if (extra <= 0) return 0;
  if (!card.subtypes?.includes("double")) return extra;
  const discount = Math.min(
    extra,
    firstDoubleOperationClickDiscountAvailable(state),
  );
  return extra - discount;
}

/**
 * What the Corp pays to install this card (CR 1.16.6b, 8.5.11a).
 * Ice costs 1 credit per ice already protecting the destination.
 * Assets, agendas, and upgrades have no install cost.
 * The catalog `installCost` on those types is the Null Signal `cost`
 * copied onto both install and rez, which is the rez cost.
 */
export function corpInstallCost(
  card: { type: string; installCost?: number },
  iceAlreadyProtecting = 0,
): number {
  if (card.type === "ice") return Math.max(0, iceAlreadyProtecting);
  if (
    card.type === "asset" ||
    card.type === "agenda" ||
    card.type === "upgrade"
  ) {
    return 0;
  }
  return Math.max(0, card.installCost ?? 0);
}

/** Click-and-2¢ trash resource, after an identity reduction (CR 5.2.6g). */
export function basicTrashResourceCreditCost(state: GameState): number {
  const identity = state.cards[state.corp.identityId];
  const reduction =
    identity?.identityFlipped &&
    !abilitiesSuppressed(state, state.corp.identityId)
      ? (identity.basicTrashResourceCreditReductionWhileFlipped ?? 0)
      : 0;
  return Math.max(0, 2 - reduction);
}

/** SYNC front-class: ¢ cost of the Runner's basic remove-tag action. */
export function basicRemoveTagCreditCost(state: GameState): number {
  let cost = 2;
  const identityId = state.corp.identityId;
  if (!abilitiesSuppressed(state, identityId)) {
    const identity = state.cards[identityId];
    if (
      !identity?.identityFlipped &&
      typeof identity?.basicRemoveTagAdditionalCostCreditsWhileUnflipped ===
        "number"
    ) {
      cost += identity.basicRemoveTagAdditionalCostCreditsWhileUnflipped;
    }
  }
  return cost;
}

/** Wireless Net Pavilion-class: additional ¢ on Corp basic trash resource. */
export function wirelessNetPavilionExtra(state: GameState): number {
  let extra = 0;
  for (const rid of state.runner.installed) {
    if (abilitiesSuppressed(state, rid)) continue;
    const c = state.cards[rid];
    if (typeof c?.basicTrashResourceAdditionalCostCredits === "number") {
      extra = Math.max(extra, c.basicTrashResourceAdditionalCostCredits);
    }
  }
  return extra;
}
