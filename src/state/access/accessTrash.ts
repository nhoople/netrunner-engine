/**
 * The one access-trash point (CR 7.1.5): every way the Runner trashes, or
 * pays the trash cost of, the card they are accessing goes through
 * `trashAccessedCard`. The basic trash ability and each card's mid-access
 * trash ability (Salsette Slums, Carnivore, Imp, Demolition Run, Lampades,
 * Gourmand) are a `means`; so are the mandatory trashes (Edward Kim, By Any
 * Means, Credit Crash's `trash_accessed_card`).
 *
 * Every means asks the same refusals first (`accessTrashRefusal`): the card
 * is the one being accessed and has not moved (CR 7.1.7), it is not in the
 * Corp's discard pile (CR 7.1.5b), and no "cannot trash" applies (CR 1.2.2:
 * Ansel 1.0, Forbid, a card the Runner cannot trash while it is rezzed).
 * Legality lists the means the same check allows (`midAccessActions`), with
 * Mumbad Virtual Tour's and Neutralize All Threats' "must trash, if able"
 * (CR 7.1.5c, 7.1.5d) as a limit on that list, not as a choice of its own.
 *
 * The trash itself is `trashCard` (area 1). Afterwards `noteAccessTrash`
 * notes the turn's first access trash, so René "Loup" Arcemont and Mâché
 * trigger on any means once the trash has resolved in full (CR 9.3.2b,
 * Carnivore's ruling 1).
 */
import { removePowerCounters } from "../counters/powerCounters.js";
import { creditUseOf } from "../keywordsAndCredits/creditSources.js";
import {
  canSpendCredits,
  spendCredits,
} from "../keywordsAndCredits/spendCredits.js";
import type {
  AccessTrashMeans,
  GameState,
  PaidAccessTrash,
} from "../types/game.js";
import {
  additionalCostToTrash,
  askAdditionalTrashCost,
} from "./additionalTrashCost.js";
import { endAccessWithoutStealOrTrash } from "./accessEnded.js";
import { accessedCardMoved } from "./movedDuringAccess.js";
import { payDuringAccess, takePaidAccess } from "./paidAccess.js";
import type { Action } from "../types/actions.js";
import type { RuleCite } from "../types/restrictions.js";
import { CR } from "../../timing/labels.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import {
  runnerCannotTrashWhileRezzed,
  spendVirusCounters,
  virusCountersAvailable,
} from "../cardFlags/cardDeclarations.js";
import { payCost } from "../keywordsAndCredits/costs.js";
import {
  canPayAll,
  canPayCost,
  type CostPart,
} from "../keywordsAndCredits/payability.js";
import { runnerTrashCostForCard } from "../../cards/stubs.js";
import { trashCard } from "../hostingAndTrash/trash.js";
import { noteAccessTrash } from "../hostingAndTrash/trashHooks.js";
import {
  removeCardFromGame,
  isInstalled,
} from "../uninstallAndPosition/uninstall.js";
import {
  markAbilityUsed,
  programBannedThisRun,
  wasAbilityUsed,
} from "../turnAndActions/turn.js";
import { dealDamage } from "../damageAndPrevention/damage.js";
import { drawOne } from "../../actions/phase.js";
import { log } from "../setupAndEnd/createGame.js";
import { evalEffect } from "../../effects/eval.js";

export interface Refusal {
  reason: string;
  cites: RuleCite[];
}

/** Does this means trash the card? Salsette Slums removes it from the game. */
function trashes(means: AccessTrashMeans): boolean {
  return means.kind !== "remove_paying_trash_cost";
}

/**
 * The Runner cannot steal or trash this accessed card: Ansel 1.0's or
 * Forbid's "cannot steal or trash Corp cards this run", or Pinhole
 * Threading's "if that card is an agenda, you cannot steal or trash it
 * during this access". A "cannot" wins over every means (CR 1.2.2;
 * Carnivore's ruling 5, Ansel 1.0's ruling 4).
 */
export function stealOrTrashBlocked(
  state: GameState,
  cardId: string | null | undefined,
): boolean {
  const run = state.run;
  if (!run) return false;
  if (run.cannotStealOrTrash) return true;
  return Boolean(
    run.cannotStealOrTrashAgendas &&
    cardId &&
    state.cards[cardId]?.type === "agenda",
  );
}

/**
 * Why no means can trash this accessed card, whatever it costs, or null.
 * The refusals every means shares (CR 7.1.5b, 7.1.7, 1.2.2).
 */
function sharedRefusal(
  state: GameState,
  cardId: string,
  means: AccessTrashMeans,
): Refusal | null {
  const card = state.cards[cardId];
  const run = state.run;
  if (!card || !run || run.accessingCardId !== cardId) {
    return { reason: "Not accessing that card.", cites: [CR.trashing] };
  }
  if (accessedCardMoved(state, cardId)) {
    return {
      reason: `${card.title} moved, so the access has ended.`,
      cites: [CR.movedWhileAccessing],
    };
  }
  if (stealOrTrashBlocked(state, cardId)) {
    return {
      reason: "Cannot trash Corp cards this run.",
      cites: [CR.cannotPrecedence, CR.trashing],
    };
  }
  // CR 7.1.5b: no means trashes, or pays the trash cost of, a card in the
  // Corp's discard pile. A card installed in the root of Archives is not in
  // the discard pile.
  if (card.zone === "corp:archives") {
    return {
      reason: `${card.title} is in Archives and cannot be trashed.`,
      cites: [CR.trashInArchives],
    };
  }
  if (trashes(means) && runnerCannotTrashWhileRezzed(state, cardId)) {
    return {
      reason: `Cannot trash rezzed ${card.title}.`,
      cites: [CR.cannotPrecedence, CR.trashing],
    };
  }
  return null;
}

/**
 * Why the Runner cannot use the basic trash ability on this accessed card
 * (CR 7.1.5), or null when they can, credits aside.
 */
function basicTrashRefusal(state: GameState, cardId: string): Refusal | null {
  // Stryker disable next-line ObjectLiteral,StringLiteral: equivalent: only the kinds that trash without the basic ability are told apart
  const shared = sharedRefusal(state, cardId, { kind: "basic" });
  if (shared) return shared;
  const card = state.cards[cardId]!;
  // CR 7.1.5a: a card with no trash cost cannot be trashed this way.
  if (card.trashCost === undefined) {
    return {
      reason: `${card.title} has no trash cost.`,
      cites: [CR.noTrashCost],
    };
  }
  return null;
}

/** The Runner can pay this card's trash cost from credits they may spend on it. */
function canPayTrashCost(state: GameState, cardId: string): boolean {
  return canSpendCredits(
    state,
    "runner",
    runnerTrashCostForCard(state, cardId),
    { for: "trash", cardId },
  );
}

/** The Runner can pay the trash cost and any additional cost to trash it. */
function canPayBasicTrash(state: GameState, cardId: string): boolean {
  const additional = additionalCostToTrash(state, cardId);
  const parts: CostPart[] = [
    { cost: { credits: runnerTrashCostForCard(state, cardId) } },
  ];
  if (additional) parts.push({ effect: additional, sourceId: cardId });
  return canPayAll(state, "runner", parts, { for: "trash", cardId });
}

/** Lampades: "pay the printed rez or play cost of the card you are accessing". */
export function printedRezOrPlayCost(card: {
  rezCost?: number;
  playCost?: number;
}): number | null {
  if (typeof card.rezCost === "number") return card.rezCost;
  if (typeof card.playCost === "number") return card.playCost;
  return null;
}

/** An active Runner card with this ability: installed, or the run's own event. */
function activeRunnerSource(
  state: GameState,
  sourceId: string,
  orRunSource = false,
): boolean {
  if (abilitiesSuppressed(state, sourceId)) return false;
  if (state.runner.installed.includes(sourceId)) return true;
  return orRunSource && state.run?.runSourceId === sourceId;
}

/**
 * Why the Runner cannot trash the card they are accessing by this means
 * now, or null when they can. Apply and legality both ask this.
 */
export function accessTrashRefusal(
  state: GameState,
  cardId: string,
  means: AccessTrashMeans,
): Refusal | null {
  const shared = sharedRefusal(state, cardId, means);
  if (shared) return shared;
  const card = state.cards[cardId]!;
  const run = state.run!;
  const no = (reason: string): Refusal => ({
    reason,
    cites: [CR.trashing],
  });
  switch (means.kind) {
    case "basic": {
      const basic = basicTrashRefusal(state, cardId);
      if (basic) return basic;
      // Both costs are paid together, or neither is (CR 1.16.10b).
      if (!canPayBasicTrash(state, cardId)) {
        if (!canPayTrashCost(state, cardId)) {
          return no("Insufficient credits to trash.");
        }
        return {
          reason: `The Runner cannot pay the additional cost to trash ${card.title}.`,
          cites: [CR.additionalCostsTogether],
        };
      }
      return null;
    }
    case "remove_paying_trash_cost": {
      if (state.turn.siSalsetteSlumsUsedThisTurn) {
        return no("Salsette Slums already used this turn.");
      }
      const slums = state.cards[means.sourceId];
      if (
        !slums?.accessPayTrashCostRemoveFromGameOncePerTurn ||
        !activeRunnerSource(state, means.sourceId)
      ) {
        return no("Salsette Slums not available.");
      }
      if (card.trashCost === undefined) {
        return {
          reason: `${card.title} has no trash cost.`,
          cites: [CR.noTrashCost],
        };
      }
      if (!canPayTrashCost(state, cardId)) {
        return no("Insufficient credits to pay the trash cost.");
      }
      return null;
    }
    case "trash_grip_cards": {
      const spec = state.cards[means.sourceId]?.accessTrashFromGrip;
      if (!spec || !activeRunnerSource(state, means.sourceId, true)) {
        return no("Carnivore not available.");
      }
      // "Access, once per turn": any access, wherever the card is; the
      // printed ability names no server (CR 1.2.1, 7.1.4).
      if (spec.oncePerTurn && state.turn.carnivoreAccessTrashUsed) {
        return no("Carnivore already used this turn.");
      }
      if (state.runner.hand.length < spec.gripCards) {
        return no("Not enough cards in grip.");
      }
      return null;
    }
    case "spend_virus_counter": {
      const imp = state.cards[means.sourceId];
      if (
        !imp?.accessTrashWithVirus ||
        !activeRunnerSource(state, means.sourceId) ||
        (imp.virusCounters ?? 0) < 1 ||
        wasAbilityUsed(state, means.sourceId, "imp-access-trash") ||
        programBannedThisRun(state, means.sourceId)
      ) {
        return no("No Imp virus trash available.");
      }
      return null;
    }
    case "spend_virus_counters": {
      const source = state.cards[means.sourceId];
      if (
        !source?.accessTrashNonAgendaWithVirusEqualPrintedCost ||
        abilitiesSuppressed(state, means.sourceId) ||
        (means.sourceId !== state.runner.identityId &&
          !state.runner.installed.includes(means.sourceId)) ||
        state.turn.khumaloUsedThisTurn ||
        card.type === "agenda" ||
        virusCountersAvailable(state, source) < means.amount
      ) {
        return no("Freedom Khumalo's trash not available.");
      }
      return null;
    }
    case "free_this_run": {
      if (!run.accessTrashFree) {
        return no("No free access trash available this run.");
      }
      if (card.side !== "corp") return no("Not a Corp card.");
      return null;
    }
    case "printed_cost_from_stealth": {
      const lamp = state.cards[means.sourceId];
      if (
        !lamp?.accessTrashPayingPrintedCostFromStealth ||
        !activeRunnerSource(state, means.sourceId) ||
        (lamp.powerCounters ?? 0) < 1
      ) {
        return no("Lampades trash not available.");
      }
      const printed = printedRezOrPlayCost(card);
      if (printed === null) {
        return no("That card has no printed rez or play cost.");
      }
      if (
        !canPayCost(
          state,
          "runner",
          { credits: printed, creditsFromStealthOnly: true },
          lamp,
        )
      ) {
        return no("Insufficient stealth credits for printed cost.");
      }
      return null;
    }
    case "trash_source_then_draw": {
      if (card.type === "agenda" || card.side !== "corp") {
        return no("Can only trash a non-agenda Corp card.");
      }
      const gourmand = state.cards[means.sourceId];
      if (
        !gourmand?.accessTrashSelfNonAgendaThenDraw ||
        !activeRunnerSource(state, means.sourceId)
      ) {
        return no("Gourmand trash not available.");
      }
      return null;
    }
    case "first_operation_free": {
      const kim = state.cards[means.sourceId];
      if (
        means.sourceId !== state.runner.identityId ||
        !kim?.firstAccessedOperationTrashFreeEachTurn ||
        abilitiesSuppressed(state, means.sourceId) ||
        card.type !== "operation"
      ) {
        return no("Edward Kim's trash does not apply.");
      }
      return null;
    }
    case "by_any_means": {
      if (
        !state.turn.ssByAnyMeansActive ||
        run.attackedServerId === "archives"
      ) {
        return no("By Any Means does not apply.");
      }
      return null;
    }
    case "ability_at_no_cost":
      return null;
  }
}

/** The optional mid-access trash means the Runner's cards give them now. */
function optionalMeans(state: GameState): AccessTrashMeans[] {
  const out: AccessTrashMeans[] = [{ kind: "basic" }];
  const installed = [...state.runner.installed];
  const firstWith = (
    pick: (id: string) => boolean,
    ids: readonly string[] = installed,
  ): string | undefined => ids.find(pick);
  const slums = firstWith((id) =>
    Boolean(state.cards[id]?.accessPayTrashCostRemoveFromGameOncePerTurn),
  );
  if (slums) out.push({ kind: "remove_paying_trash_cost", sourceId: slums });
  const withRunSource = state.run?.runSourceId
    ? [...installed, state.run.runSourceId]
    : installed;
  for (const id of withRunSource) {
    if (state.cards[id]?.accessTrashFromGrip) {
      out.push({ kind: "trash_grip_cards", sourceId: id });
    }
  }
  for (const id of installed) {
    if (state.cards[id]?.accessTrashWithVirus) {
      out.push({ kind: "spend_virus_counter", sourceId: id });
    }
  }
  // Freedom Khumalo: an access ability like the others (CR 7.1.5), offered
  // at mid-access; X is the accessed card's rez or play cost.
  const accessing = state.run?.accessingCardId
    ? state.cards[state.run.accessingCardId]
    : undefined;
  const identity = state.runner.identityId;
  for (const id of installed.includes(identity)
    ? installed
    : [...installed, identity]) {
    if (!accessing) break;
    if (state.cards[id]?.accessTrashNonAgendaWithVirusEqualPrintedCost) {
      out.push({
        kind: "spend_virus_counters",
        sourceId: id,
        amount: printedRezOrPlayCost(accessing) ?? 0,
      });
    }
  }
  out.push({ kind: "free_this_run" });
  for (const id of installed) {
    if (state.cards[id]?.accessTrashPayingPrintedCostFromStealth) {
      out.push({ kind: "printed_cost_from_stealth", sourceId: id });
    }
  }
  for (const id of installed) {
    if (state.cards[id]?.accessTrashSelfNonAgendaThenDraw) {
      out.push({ kind: "trash_source_then_draw", sourceId: id });
    }
  }
  return out;
}

/** The action that uses this means at mid-access. */
function meansAction(cardId: string, means: AccessTrashMeans): Action | null {
  switch (means.kind) {
    case "basic":
      return { type: "trash_accessed", cardId };
    case "remove_paying_trash_cost":
      return {
        type: "access_rfg_paying_trash_cost",
        cardId,
        slumsId: means.sourceId,
      };
    case "trash_grip_cards":
      return { type: "access_trash_from_grip" };
    case "spend_virus_counter":
      return { type: "access_trash_with_virus", cardId };
    case "spend_virus_counters":
      return {
        type: "access_trash_with_virus",
        cardId,
        sourceId: means.sourceId,
      };
    case "free_this_run":
      return { type: "access_trash_free", cardId };
    case "printed_cost_from_stealth":
      return {
        type: "access_trash_paying_printed_cost_from_stealth",
        cardId,
        lampadesId: means.sourceId,
      };
    case "trash_source_then_draw":
      return {
        type: "access_trash_self_non_agenda_draw",
        cardId,
        gourmandId: means.sourceId,
      };
    default:
      return null;
  }
}

/** The means a mid-access trash action names, for apply. */
export function meansForAction(
  state: GameState,
  action: Action,
): AccessTrashMeans | null {
  const usable = (kind: AccessTrashMeans["kind"]) =>
    optionalMeans(state).filter((m) => m.kind === kind);
  const cardId = state.run?.accessingCardId ?? "";
  switch (action.type) {
    case "trash_accessed":
      return { kind: "basic" };
    case "access_rfg_paying_trash_cost":
      return { kind: "remove_paying_trash_cost", sourceId: action.slumsId };
    case "access_trash_from_grip":
      // The action names no card: the first Carnivore that can pay.
      return (
        usable("trash_grip_cards").find(
          (m) => !accessTrashRefusal(state, cardId, m),
        ) ?? null
      );
    case "access_trash_with_virus":
      if (action.sourceId !== undefined) {
        return (
          usable("spend_virus_counters").find(
            (m) => "sourceId" in m && m.sourceId === action.sourceId,
          ) ?? null
        );
      }
      return (
        usable("spend_virus_counter").find(
          (m) => !accessTrashRefusal(state, cardId, m),
        ) ??
        usable("spend_virus_counter")[0] ??
        null
      );
    case "access_trash_free":
      return { kind: "free_this_run" };
    case "access_trash_paying_printed_cost_from_stealth":
      return { kind: "printed_cost_from_stealth", sourceId: action.lampadesId };
    case "access_trash_self_non_agenda_draw":
      return { kind: "trash_source_then_draw", sourceId: action.gourmandId };
    default:
      return null;
  }
}

/**
 * The "must trash, if able" that applies to this access, or null:
 * Mumbad Virtual Tour accessed while installed allows any mid-access
 * ability that trashes it (CR 7.1.5c); Neutralize All Threats allows only
 * the basic trash ability (CR 7.1.5d), or passing when that trash has an
 * additional cost the Runner may decline ("basic_or_pass", CR 1.16.10a).
 */
export function mustTrashAccessed(
  state: GameState,
  cardId: string,
): "any" | "basic" | "basic_or_pass" | null {
  const card = state.cards[cardId];
  if (!card) return null;
  if (
    card.mustTrashWhenAccessedWhileInstalled &&
    !abilitiesSuppressed(state, cardId) &&
    isInstalled(state, cardId)
  ) {
    return "any";
  }
  if (state.run?.neutralizeAllThreatsCardId === cardId) {
    // A "must" cannot force an additional cost the player wishes to decline
    // (CR 1.16.10a, 9.12.3e): with one to trash this card (Daniela Jorge
    // Inácio), the Runner may still pass.
    if (additionalCostToTrash(state, cardId)) {
      return "basic_or_pass";
    }
    return "basic";
  }
  return null;
}

/** The active Neutralize All Threats the Runner has installed, if any. */
export function neutralizeAllThreatsSource(
  state: GameState,
): string | undefined {
  return state.runner.installed.find(
    (id) =>
      !abilitiesSuppressed(state, id) &&
      state.cards[id]?.mustTrashFirstAccessedCardWithTrashCostEachTurn,
  );
}

/** Cupellation: may host the accessed non-agenda faceup (a mid-access ability that does not trash). */
export function findCupellationHost(state: GameState): string | null {
  const accessedId = state.run?.accessingCardId;
  const accessed = accessedId ? state.cards[accessedId] : undefined;
  if (!accessed || accessed.type === "agenda" || accessed.side !== "corp") {
    return null;
  }
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    const spec = card?.accessHostNonAgendaFaceup;
    if (!spec) continue;
    const max = card.maxHostedCards ?? Infinity;
    const have = card.hostedCardIds?.length ?? 0;
    if (have >= max) continue;
    const use = creditUseOf(state, id);
    if (!canSpendCredits(state, "runner", spec.creditCost, use)) continue;
    return id;
  }
  return null;
}

/**
 * The Runner's choices at mid-access (CR 7.1.4, 7.2.2): each trash means
 * the shared check allows, Cupellation's host, and passing
 * (`finish_access`). A "must trash, if able" narrows the list to the means
 * that trash, while one is usable (CR 7.1.5c, 7.1.5d).
 */
export function midAccessActions(state: GameState): Action[] {
  const cardId = state.run?.accessingCardId;
  // Stryker disable next-line ConditionalExpression,LogicalOperator,ArrayDeclaration: equivalent: the access of a card that moved is over before its choices are asked for
  if (!cardId || accessedCardMoved(state, cardId)) return [];
  const seen = new Set<string>();
  const trashing: Action[] = [];
  const others: Action[] = [];
  for (const means of optionalMeans(state)) {
    if (accessTrashRefusal(state, cardId, means)) continue;
    const action = meansAction(cardId, means);
    if (!action) continue;
    const key = JSON.stringify(action);
    if (seen.has(key)) continue;
    seen.add(key);
    (trashes(means) ? trashing : others).push(action);
  }
  const must = mustTrashAccessed(state, cardId);
  if (must === "basic" || must === "basic_or_pass") {
    // The basic trash only, while the Runner can pay it (CR 7.1.5d); a
    // trash with an additional cost they may decline (CR 1.16.10a).
    const basic = trashing.filter((a) => a.type === "trash_accessed");
    if (basic.length > 0) {
      return must === "basic" ? basic : [...basic, { type: "finish_access" }];
    }
  } else if (must === "any" && trashing.length > 0) {
    return trashing;
  }
  const all = [...trashing, ...others];
  if (findCupellationHost(state)) {
    all.push({ type: "access_host_non_agenda_faceup", cardId });
  }
  all.push({ type: "finish_access" });
  return all;
}

/**
 * Why the Runner may not pass at mid-access, or null: a "must trash, if
 * able" with a means they can use (CR 7.1.5c, 7.1.5d).
 */
export function finishAccessRefusal(state: GameState): Refusal | null {
  const actions = midAccessActions(state);
  if (actions.length === 0 || actions.some((a) => a.type === "finish_access")) {
    return null;
  }
  const cardId = state.run?.accessingCardId ?? "";
  const must = mustTrashAccessed(state, cardId);
  return {
    reason: `The Runner must trash ${state.cards[cardId]?.title ?? cardId}, if able.`,
    cites: [
      must === "basic" || must === "basic_or_pass"
        ? CR.mustTrashByBasicIfAble
        : CR.mustTrashInstalledIfAble,
    ],
  };
}

/**
 * Why this mid-access action may not be taken now, given a "must trash,
 * if able" (CR 7.1.5c, 7.1.5d), or null.
 */
function mustTrashRefusal(
  state: GameState,
  cardId: string,
  means: AccessTrashMeans,
): Refusal | null {
  if (!state.run || state.timingKey !== "access.midAccess") return null;
  if (
    means.kind === "first_operation_free" ||
    means.kind === "by_any_means" ||
    means.kind === "ability_at_no_cost"
  ) {
    return null;
  }
  const allowed = midAccessActions(state);
  const action = meansAction(cardId, means);
  if (!action) return null;
  if (allowed.some((a) => JSON.stringify(a) === JSON.stringify(action))) {
    return null;
  }
  if (allowed.some((a) => a.type === "finish_access")) return null;
  const must = mustTrashAccessed(state, cardId);
  return {
    reason: "Another way to trash this card must be used.",
    cites: [
      must === "basic" || must === "basic_or_pass"
        ? CR.mustTrashByBasicIfAble
        : CR.mustTrashInstalledIfAble,
    ],
  };
}

export type AccessTrashResult =
  | { ok: true; paused: boolean }
  | { ok: false; error: string; cites: RuleCite[] };

/**
 * Trash the card the Runner is accessing by `means` (CR 7.1.5): check,
 * pay the means' cost, trash it with `trashCard` (Salsette Slums removes
 * it from the game instead), end the access, and note the access trash
 * for the abilities that trigger on it (`noteAccessTrash`; René "Loup"
 * Arcemont and Mâché, CR 9.3.2b). `paused` is true when the
 * trash waits for an answer (an ability the payment triggered, or an
 * additional cost to trash the card); `pendingPaidAccess` holds it.
 */
export function trashAccessedCard(
  state: GameState,
  cardId: string,
  means: AccessTrashMeans,
): AccessTrashResult {
  const refusal =
    accessTrashRefusal(state, cardId, means) ??
    mustTrashRefusal(state, cardId, means);
  if (refusal)
    return { ok: false, error: refusal.reason, cites: refusal.cites };
  const payment = paymentFor(state, cardId, means);
  if (payment === null) {
    trashNowPaidFor(state, { act: "trash", cardId, means, cost: 0 });
    // Stryker disable next-line BooleanLiteral: equivalent: only an action's means read `paused`, and those always cost something, if only 0
    return { ok: true, paused: false };
  }
  // The abilities that met their condition as the cost was paid resolve before
  // the trash (CR 1.16.3, 10.3.4; Shackleton Grid's ruling 2). When one asks a
  // player something, the trash waits.
  const paid: PaidAccessTrash = {
    act: "trash",
    cardId,
    means,
    cost: payment.cost,
  };
  // Stryker disable next-line StringLiteral: equivalent: names the checkpoint in the log only
  if (payDuringAccess(state, "trash_accessed", paid, payment.pay)) {
    return { ok: true, paused: true };
  }
  if (takePaidAccess(state)) trashNowPaidFor(state, paid);
  return { ok: true, paused: false };
}

/**
 * What the Runner pays to use this means, and the cost the trash is noted
 * with (Mâché). Null when an ability trashes the card at no cost.
 */
function paymentFor(
  state: GameState,
  cardId: string,
  means: AccessTrashMeans,
): { cost: number; pay: () => void } | null {
  const card = state.cards[cardId]!;
  const cost = card.trashCost ?? 0;
  const paidTrashCost = runnerTrashCostForCard(state, cardId);
  const payTrashCost = (): void => {
    spendCredits(state, "runner", paidTrashCost, { for: "trash", cardId });
  };
  switch (means.kind) {
    case "basic":
      return {
        cost: paidTrashCost,
        pay: () => {
          payTrashCost();
          const additional = additionalCostToTrash(state, cardId);
          if (additional) evalEffect({ state, sourceId: cardId }, additional);
        },
      };
    case "remove_paying_trash_cost":
      return {
        cost: paidTrashCost,
        pay: () => {
          state.turn.siSalsetteSlumsUsedThisTurn = true;
          payTrashCost();
        },
      };
    case "trash_grip_cards":
      return { cost, pay: () => trashGripCards(state, means.sourceId) };
    case "spend_virus_counter":
      return {
        cost,
        pay: () => {
          const imp = state.cards[means.sourceId]!;
          imp.virusCounters = (imp.virusCounters ?? 0) - 1;
          markAbilityUsed(state, imp.id, "imp-access-trash");
        },
      };
    case "spend_virus_counters":
      return {
        cost,
        pay: () => {
          spendVirusCounters(state, state.cards[means.sourceId]!, means.amount);
          state.turn.khumaloUsedThisTurn = true;
        },
      };
    case "free_this_run":
      // "0[credit]" is a cost, with its checkpoint (CR 1.16.1d, 1.16.3a).
      return { cost: 0, pay: () => {} };
    case "printed_cost_from_stealth":
      return {
        cost,
        pay: () => {
          const lamp = state.cards[means.sourceId]!;
          removePowerCounters(state, lamp, 1);
          payCost(
            state,
            "runner",
            {
              credits: printedRezOrPlayCost(card)!,
              creditsFromStealthOnly: true,
            },
            "lampades-access-trash",
            lamp,
          );
        },
      };
    case "trash_source_then_draw":
      return {
        cost,
        pay: () => {
          trashCard(state, means.sourceId, { by: "runner", cause: "cost" });
        },
      };
    case "first_operation_free":
    case "by_any_means":
    case "ability_at_no_cost":
      return null;
  }
}

/** Carnivore's cost: the named cards from the grip, else its last ones. */
function trashGripCards(state: GameState, sourceId: string): void {
  const { gripCards, oncePerTurn } =
    state.cards[sourceId]!.accessTrashFromGrip!;
  const cost = (state.costCardIds ?? state.runner.hand).slice(-gripCards);
  for (const id of cost) {
    trashCard(state, id, { by: "runner", cause: "cost" });
  }
  if (oncePerTurn) state.turn.carnivoreAccessTrashUsed = true;
}

/**
 * Trash the accessed card, the cost of the ability that does it being paid.
 * An ability other than the basic one resolves its instruction to trash the
 * card here, so an additional cost to trash it is asked for now and the trash
 * waits for the answer (CR 1.16.10a, 1.16.10c).
 */
export function trashNowPaidFor(state: GameState, paid: PaidAccessTrash): void {
  const { cardId, means } = paid;
  if (chargesAdditionalCostApart(means) && !paid.additionalCost) {
    const asked = askAdditionalTrashCost(state, {
      cardId,
      sourceId: "sourceId" in means ? means.sourceId : cardId,
      paid: { op: "do", action: { kind: "mark_additional_trash_cost_paid" } },
      notPaid: { op: "seq", effects: [] },
    });
    if (asked === "asked") {
      state.pendingPaidAccess = { ...paid, additionalCost: "asked" };
      return;
    }
    if (asked === "unpayable") return notTrashed(state, means);
  }
  if (paid.additionalCost === "asked") return notTrashed(state, means);
  carryOutTrash(state, cardId, means, paid.cost);
}

/**
 * Does this ability's instruction to trash the card charge an additional cost
 * by itself? The basic trash ability pays it with the trash cost
 * (CR 1.16.10b), Salsette Slums does not trash the card, and "at no cost"
 * charges nothing (Credit Crash).
 */
function chargesAdditionalCostApart(means: AccessTrashMeans): boolean {
  return (
    means.kind !== "basic" &&
    means.kind !== "remove_paying_trash_cost" &&
    means.kind !== "ability_at_no_cost"
  );
}

/** The additional cost was not paid, so the card stays where it is. */
function notTrashed(state: GameState, means: AccessTrashMeans): void {
  // By Any Means: "trash it and suffer 1 meat damage". The damage is still
  // suffered (CR 1.2.4).
  if (means.kind === "by_any_means") {
    dealDamage(state, "meat", 1, "by-any-means");
  }
}

// Stryker disable StringLiteral,ConditionalExpression,BlockStatement,LogicalOperator,OptionalChaining: log line only; tests check state, not the log (log-reading baseline)
function howItWasTrashed(
  state: GameState,
  cardId: string,
  means: AccessTrashMeans,
  cost: number,
): string {
  const title = state.cards[cardId]!.title;
  const source =
    ("sourceId" in means && state.cards[means.sourceId]?.title) || "An ability";
  switch (means.kind) {
    case "basic":
      return `Runner trashes accessed ${title} for ${cost}¢ (CR ${CR.basicTrashAbility.number}).`;
    case "remove_paying_trash_cost":
      return `${source} — pay ${cost}¢: remove ${title} from the game.`;
    case "trash_grip_cards":
      return `${source} — trash cards from grip to trash accessed ${title}.`;
    case "spend_virus_counter":
      return `${source} — spend virus counter to trash accessed ${title}.`;
    case "spend_virus_counters":
      return `${source} — spend ${means.amount} virus counter(s) to trash accessed ${title}.`;
    case "free_this_run":
      return `Demolition Run — trash accessed ${title} for 0¢.`;
    case "printed_cost_from_stealth":
      return `${source} — trash accessed ${title} for stealth credits.`;
    case "trash_source_then_draw":
      return `${source} — trash self to trash accessed ${title}.`;
    case "first_operation_free":
      return `${source} — trash ${title}, the first operation accessed this turn, at no cost.`;
    case "by_any_means":
      return `By Any Means — trash accessed ${title} (not Archives).`;
    case "ability_at_no_cost":
      return `${source} — trash accessed ${title} at no cost.`;
  }
}
// Stryker restore StringLiteral,ConditionalExpression,BlockStatement,LogicalOperator,OptionalChaining

/** The trash itself, its cost paid: trash the card, end the access, and note it. */
function carryOutTrash(
  state: GameState,
  cardId: string,
  means: AccessTrashMeans,
  cost: number,
): void {
  const run = state.run!;
  const what = howItWasTrashed(state, cardId, means, cost);
  if (means.kind === "remove_paying_trash_cost") {
    // An installed card is uninstalled as it is removed (CR 8.5.1b, 4.9.2).
    removeCardFromGame(state, cardId);
    // Stryker disable next-line CallExpression: equivalent: no trash cost is paid for a card in Archives (CR 7.1.5b), and for any other the access ends the same way in its last step
    endAccessWithoutStealOrTrash(state, cardId);
  } else {
    // The trash procedure runs the replacements (Marilyn Campaign, Director
    // Haas), faces the card up (CR 4.4.6b) and fires the trash triggers
    // (CR 1.19.1).
    trashCard(state, cardId, { by: "runner", cause: "access" });
    run.breachStoleOrTrashed = true;
    run.accessingCardId = null;
  }
  log(state, what);
  if (means.kind === "trash_source_then_draw") {
    const drew = drawOne(state, "runner") ? 1 : 0;
    log(
      state,
      `${state.cards[means.sourceId]?.title ?? "Gourmand"} — draw ${drew}.`,
    );
  }
  // The trash has resolved in full; now the abilities that trigger on it
  // ("the first time each turn you trash a card you are accessing") meet
  // their condition (CR 9.3.2b; Carnivore's ruling 1).
  noteAccessTrash(state, cost, { trashed: trashes(means) });
  if (means.kind === "by_any_means") {
    dealDamage(state, "meat", 1, "by-any-means");
  }
}
