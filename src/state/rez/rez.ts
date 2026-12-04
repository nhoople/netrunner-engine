/**
 * The rez step shared by the rez actions (`rezIce`, `rezAsset`) and the
 * abilities that rez a card (CR 8.1.2): the rez cost with its modifiers
 * (CR 8.1.2d, 1.16.2), and what happens once the cost is paid and the
 * card turns faceup (CR 8.1.2e).
 *
 * `rezCard` is the rez an ability makes: "install and rez" (CR 8.5.15),
 * paying the rez cost, paying some of it less (CR 1.16.2f) or ignoring it
 * (CR 1.16.5). The rez actions keep their own checks and payment (the
 * window, the approached ice, additional costs), then use the same quote
 * and the same after-rez step.
 */
import { log } from "../setupAndEnd/createGame.js";
import { moveCard } from "../zones.js";
import { onCardRezzed } from "../cardFlags/staticFlags.js";
import {
  applyHostServerRecurringTowardCorpRez,
  applyRezIceRecurringTowardCorpRez,
  quoteHostServerRecurringTowardCorpRez,
  quoteRezIceRecurringTowardCorpRez,
  rezCostDiscountIfAgendaScoredOrStolenThisTurn,
  rezCostDiscountPerOtherUnrezzedIce,
  rezCostDiscountPerRezzedSubtype,
  rootRezCostReduction,
} from "../../cards/stubs.js";
import {
  resolveIceRezCostIncrease,
  resolveIceRezCostReduction,
} from "../continuous/continuousCosts.js";
import {
  addRestriction,
  withCostCheckpoint,
} from "../../legality/checkpoints.js";
import { trashCardsOnForbiddenHosts } from "../../legality/checkpointRules.js";
import { nestPriorityAfterAbility } from "../../legality/priority.js";
import {
  fireHostRezStateTriggers,
  fireOnAnyIceRez,
} from "../../effects/eval.js";
import { fireIceRezDuringRunHooks } from "../../effects/rez/rezDuringRunHooks.js";
import { fireOnRez } from "../triggers/cardLifecycleHooks.js";
import {
  fireHostedCreditsOnAnyIceRez,
  firePowerCounterOnAnyCardRez,
  firePowerOnHarmonicIceRez,
} from "../counters/powerCounters.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { runnerAbilityCarrierIds } from "../setupAndEnd/additionalIdentities.js";
import { subtractRunnerCreditPool } from "../keywordsAndCredits/runnerCredits.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
import { fireOnFirstIceRezEachTurn } from "../triggers/miscConditionalHooks.js";
import {
  syncAllTourGuideSubs,
  fireDagAfterCorpRez,
} from "../../effects/rez/rezKinds.js";
import { fireSiAfterCorpRezOrPlay } from "../../effects/keywordsAndCredits/keywordAndCreditKinds.js";
import type { ChoiceOption } from "../../effects/ir/effect.js";
import type { ApplyResult } from "../types/actions.js";
import type { GameState } from "../types/game.js";
import type { CardInstance } from "../types/card.js";
import { CR } from "../../timing/labels.js";

/**
 * Haas-Bioroid: Architects of Tomorrow's "rez 1 bioroid card, paying 4
 * less": the pending discount applies only to a bioroid card (CR 1.2.1).
 */
export function bioroidRezDiscount(
  state: GameState,
  card: CardInstance,
): number {
  const pending = state.turn.pendingBioroidRezDiscount ?? 0;
  if (pending <= 0) return 0;
  return (card.subtypes ?? []).some((t) => t.toLowerCase() === "bioroid")
    ? pending
    : 0;
}

/** Hernando Cortez-class: ice rez +subroutine-count when Corp credits ≥ threshold. */
export function hernandoIceRezSurcharge(
  state: GameState,
  cardId: string,
): number {
  const ice = state.cards[cardId];
  if (!ice || ice.type !== "ice") return 0;
  const subs = ice.subroutines?.length ?? 0;
  if (subs <= 0) return 0;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const c = state.cards[id];
    const thr = c?.additionalIceRezCostEqualToSubroutineCountWhenCorpCreditsGte;
    if (typeof thr === "number" && state.corp.credits >= thr) {
      return subs;
    }
  }
  return 0;
}

/** Watchdog-class: first ice rez this turn −tags while rezzed. */
export function watchdogFirstIceRezReduction(state: GameState): number {
  if (state.turn.iceRezzedThisTurn > 0) return 0;
  let red = 0;
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      const c = state.cards[id];
      if (
        c?.rezzed &&
        c.firstIceRezCostReductionPerRunnerTag &&
        !abilitiesSuppressed(state, id)
      ) {
        red += state.runner.tags;
      }
    }
  }
  return red;
}

function firstIceRezIncrease(state: GameState): number {
  if (state.turn.iceRezzedThisTurn > 0) return 0;
  let increase = 0;
  for (const carrierId of runnerAbilityCarrierIds(state)) {
    if (abilitiesSuppressed(state, carrierId)) continue;
    increase += state.cards[carrierId]?.firstIceRezCostIncrease ?? 0;
  }
  return increase;
}

/** A card's rez cost with its modifiers applied together (CR 1.16.2a). */
export interface RezQuote {
  /** Credits the Corp pays, once the host server's recurring credits are spent. */
  cost: number;
  /** Credits the host server's recurring credits pay toward it. */
  recurringToSpend: number;
  /** The ice's increases, less its own reductions (for the log). */
  increase: number;
  /** The card's discounts (for the log). */
  discount: number;
}

/**
 * The rez cost of `cardId` with every modifier the rez action applies
 * (CR 8.1.2d, 1.16.2), lowered by `less` more ("paying N less",
 * CR 1.16.2f). Bribery's additional cost applies only to the rez action
 * on the first approached ice (`byAction`), not to an ability's rez.
 * Changes nothing.
 */
export function quoteRezCost(
  state: GameState,
  cardId: string,
  { less = 0, byAction = false }: { less?: number; byAction?: boolean } = {},
): RezQuote {
  const card = state.cards[cardId]!;
  if (card.type !== "ice") {
    const discount =
      rootRezCostReduction(state, cardId) +
      rezCostDiscountIfAgendaScoredOrStolenThisTurn(state, cardId);
    return {
      cost: Math.max(0, (card.rezCost ?? 0) - discount - less),
      recurringToSpend: 0,
      increase: 0,
      discount,
    };
  }
  const iqIncrease =
    (card.rezCostIncreasePerCorpCardInHq ?? 0) * state.corp.hand.length;
  const increase =
    (state.run?.iceRezCostIncrease ?? 0) +
    (state.run?.iceRezAdditionalCostEqualsPrintedRezCost
      ? (card.rezCost ?? 0)
      : 0) +
    (byAction && !state.run?.briberyFirstIceRezConsumed
      ? (state.run?.firstApproachedIceAdditionalRezCost ?? 0)
      : 0) +
    resolveIceRezCostIncrease(state, cardId) +
    (state.turn.iceAdditionalRezCostThisTurn[cardId] ?? 0) +
    firstIceRezIncrease(state) +
    hernandoIceRezSurcharge(state, cardId) +
    iqIncrease -
    bioroidRezDiscount(state, card) -
    watchdogFirstIceRezReduction(state);
  const discount =
    rezCostDiscountPerRezzedSubtype(state, cardId) +
    rezCostDiscountPerOtherUnrezzedIce(state, cardId) +
    rezCostDiscountIfAgendaScoredOrStolenThisTurn(state, cardId) +
    resolveIceRezCostReduction(state, cardId);
  const advRezReduction =
    (card.rezCostReductionPerAdvancement ?? 0) *
    (card.advancementCounters ?? 0);
  const full = Math.max(
    0,
    (card.rezCost ?? 0) + increase - discount - advRezReduction - less,
  );
  const cost = quoteHostServerRecurringTowardCorpRez(state, cardId, full);
  return { cost, recurringToSpend: full - cost, increase, discount };
}

/**
 * Whether the Corp could pay to rez `cardId`, paying `less` less, once
 * `spentFirst` of its credits are spent on something else first (the
 * install cost of "install and rez"; CR 8.1.2d, 1.16.1). Changes nothing.
 */
export function canPayToRez(
  state: GameState,
  cardId: string,
  { less = 0, spentFirst = 0 }: { less?: number; spentFirst?: number } = {},
): boolean {
  const card = state.cards[cardId];
  if (
    !card ||
    (card.type !== "ice" && card.type !== "asset" && card.type !== "upgrade")
  ) {
    return false;
  }
  const { cost } = quoteRezCost(state, cardId, { less });
  const fromPool =
    card.type === "ice" ? quoteRezIceRecurringTowardCorpRez(state, cost) : cost;
  return state.corp.credits - spentFirst >= fromPool;
}

/** How the rez was paid for, for its log line. */
export interface RezPaid {
  /** The rez action, or an ability's rez (CR 8.1.2b). */
  by: "action" | "ability";
  /** Credits paid from the Corp's pool. */
  paid?: number;
  /** The rez cost was ignored (CR 1.16.5). */
  ignored?: boolean;
  increase?: number;
  discount?: number;
}

/**
 * Rez `cardId` for an ability (CR 8.1.2b): pay its rez cost, or pay it
 * `less` less, or ignore it; a checkpoint; then the card turns faceup and
 * counts as rezzed (CR 8.1.2e). Additional costs are the caller's
 * (CR 1.16.4c). Returns the refusal, changing nothing, when the Corp
 * cannot pay (CR 1.16.4b).
 */
export function rezCard(
  state: GameState,
  cardId: string,
  options: { costMode: "pay" | "ignore"; less?: number },
): ApplyResult {
  const card = state.cards[cardId];
  if (
    !card ||
    (card.type !== "ice" && card.type !== "asset" && card.type !== "upgrade")
  ) {
    return {
      ok: false,
      error: "Only ice, assets and upgrades are rezzed.",
      cites: [CR.rezProcedure],
    };
  }
  if (card.rezzed) {
    return {
      ok: false,
      error: `${card.title} is already rezzed.`,
      cites: [CR.rezUnrezzed],
    };
  }
  const openedBy = card.type === "ice" ? "rez_ice" : "rez_asset";
  if (options.costMode === "ignore") {
    withCostCheckpoint(state, openedBy, () => {});
    finishRez(state, cardId, { by: "ability", ignored: true });
    return { ok: true, state };
  }
  const less = options.less ?? 0;
  if (!canPayToRez(state, cardId, { less })) {
    return {
      ok: false,
      error: `Insufficient credits to rez ${card.title}.`,
      cites: [CR.inherentRezCost, CR.rezProcedure],
    };
  }
  const quote = quoteRezCost(state, cardId, { less });
  let paid = quote.cost;
  withCostCheckpoint(state, openedBy, () => {
    applyHostServerRecurringTowardCorpRez(
      state,
      cardId,
      quote.recurringToSpend,
    );
    if (card.type === "ice") {
      paid = applyRezIceRecurringTowardCorpRez(state, quote.cost);
    }
    state.corp.credits -= paid;
  });
  if (card.type === "ice" && bioroidRezDiscount(state, card) > 0) {
    state.turn.pendingBioroidRezDiscount = 0;
  }
  finishRez(state, cardId, {
    by: "ability",
    paid,
    increase: quote.increase,
    discount: quote.discount + less,
  });
  return { ok: true, state };
}

function rezLogLine(card: CardInstance, how: RezPaid): string {
  if (how.ignored) {
    return `Rez ${card.title}, ignoring costs (CR ${CR.installAndRez.number}).`;
  }
  const base = card.rezCost ?? 0;
  const increase = how.increase ?? 0;
  const discount = how.discount ?? 0;
  let detail = "";
  if (card.type === "ice" && (increase > 0 || discount > 0)) {
    const parts: string[] = [`base ${base}`];
    if (increase > 0) parts.push(`+${increase}`);
    if (discount > 0) parts.push(`−${discount}`);
    detail = ` (${parts.join("")})`;
  }
  const cites =
    how.by === "action"
      ? `${CR.rezInPaw.number}, ${CR.rezProcedure.number}`
      : `${CR.inherentRezCost.number}, ${CR.rezProcedure.number}`;
  return `Corp rezzes ${card.title} for ${how.paid ?? 0}¢${detail} (CR ${cites}).`;
}

/** A rezzed card's recurring credits are loaded to their maximum. */
function loadRecurringCredits(state: GameState, card: CardInstance): void {
  if (
    abilitiesSuppressed(state, card.id) ||
    !(
      (card.recurringCreditsMax ?? 0) > 0 ||
      card.recurringCreditsMaxEqualsRunnerLink ||
      card.recurringCreditsMaxEqualsVirusCounters ||
      card.recurringCreditsMaxEqualsRemoteServers ||
      card.recurringCreditsMaxEqualsIceProtectingHq
    )
  ) {
    return;
  }
  if (card.recurringCreditsMaxEqualsRunnerLink) {
    card.recurringCreditsMax = state.runner.link;
  }
  if (card.recurringCreditsMaxEqualsVirusCounters) {
    card.recurringCreditsMax = card.virusCounters ?? 0;
  }
  if (card.recurringCreditsMaxEqualsRemoteServers) {
    card.recurringCreditsMax = Object.keys(state.servers).filter((id) =>
      id.startsWith("remote"),
    ).length;
  }
  if (card.recurringCreditsMaxEqualsIceProtectingHq) {
    card.recurringCreditsMax = state.servers.hq?.ice.length ?? 0;
  }
  card.recurringCredits = card.recurringCreditsMax;
}

/**
 * The end of a rez, once its cost is paid (CR 8.1.2e): the card turns
 * faceup and counts as rezzed, then the abilities that wait for a rez
 * meet their trigger condition. A choice one of them opens stops the rest
 * here, as it does for the rez action.
 */
export function finishRez(
  state: GameState,
  cardId: string,
  how: RezPaid,
): void {
  const card = state.cards[cardId]!;
  if (card.type === "ice") finishIceRez(state, card, how);
  else finishRootRez(state, card, how);
}

function finishIceRez(
  state: GameState,
  card: CardInstance,
  how: RezPaid,
): void {
  const cardId = card.id;
  // A choice already open before this rez is not one it opened.
  const before = state.pendingChoice ?? null;
  const opened = () => (state.pendingChoice ?? null) !== before;
  card.rezzed = true;
  card.faceup = true;
  trashCardsOnForbiddenHosts(state);
  onCardRezzed(state, card);
  if (state.run && state.timingKey === "run.approachPaw") {
    state.run.iceRezzedDuringApproachId = cardId;
  }
  if (state.turn.socialEngineeringMarkedIce === cardId) {
    const gainAmt = card.rezCost ?? 0;
    if (gainAmt > 0) {
      state.runner.credits += gainAmt;
      log(state, `Social Engineering — Runner gains ${gainAmt}¢.`);
    }
    state.turn.socialEngineeringMarkedIce = undefined;
  }
  state.turn.iceRezzedThisTurn += 1;
  if (!state.turn.rezzedThisTurnIds) state.turn.rezzedThisTurnIds = [];
  if (!state.turn.rezzedThisTurnIds.includes(cardId)) {
    state.turn.rezzedThisTurnIds.push(cardId);
  }
  // Bribery: its additional cost is used up by the rez action on the first
  // approached ice, not by an ability's rez.
  if (how.by === "action" && state.run?.firstApproachedIceAdditionalRezCost) {
    state.run.briberyFirstIceRezConsumed = true;
  }
  // Collective Consciousness: draw when Corp rezzes ice.
  for (const rid of [...state.runner.installed]) {
    const rc = state.cards[rid];
    const n = rc?.drawWhenCorpRezzesIce;
    if (typeof n !== "number" || n <= 0) continue;
    let drawn = 0;
    for (let i = 0; i < n; i++) {
      const top = state.runner.deck[0];
      if (!top) break;
      moveCard(state, top, "runner:grip");
      drawn += 1;
    }
    if (drawn > 0) {
      log(state, `${rc!.title} — draw ${drawn} (Corp rezzed ice).`);
    }
  }
  // The rez action fires the identities' first-ice triggers here, and a
  // choice one opens stops the rest. An ability's rez fires them last, so
  // the card's own steps below are not lost to that choice (area 7 gives
  // the whole tail a resume).
  if (how.by === "action" && fireFirstIceRezIdentities(state, opened)) return;
  loadRecurringCredits(state, card);
  log(state, rezLogLine(card, how));
  // Amaze becomes persistent once rezzed during the run.
  if (state.run && (card.tagsIfAgendaStolenThisRun ?? 0) > 0) {
    const server = state.servers[state.run.attackedServerId];
    if (server.root.includes(cardId)) {
      state.run.persistentTagsIfAgendaStolen = Math.max(
        state.run.persistentTagsIfAgendaStolen ?? 0,
        card.tagsIfAgendaStolenThisRun ?? 0,
      );
      state.run.persistentAmazeSourceId = cardId;
    }
  }
  if (card.onRez) {
    fireOnRez(state, cardId);
  } else if (card.prevention?.jackOutForRun && state.run) {
    state.run.cannotJackOut = true;
    addRestriction(state, "jack_out", CR.cannotPrecedence, card.id);
  }
  if ((card.subtypes ?? []).includes("harmonic")) {
    firePowerOnHarmonicIceRez(state, cardId);
  }
  fireHostedCreditsOnAnyIceRez(state, cardId);
  if (state.run) {
    if (!state.run.iceRezzedThisRunIds) state.run.iceRezzedThisRunIds = [];
    if (!state.run.iceRezzedThisRunIds.includes(cardId)) {
      state.run.iceRezzedThisRunIds.push(cardId);
    }
    if (state.run.bfMaxIceRezThisRun !== undefined) {
      state.run.bfIceRezzedThisRun = (state.run.bfIceRezzedThisRun ?? 0) + 1;
    }
  }
  firePowerCounterOnAnyCardRez(state, cardId);
  fireDagAfterCorpRez(state, cardId);
  fireSiAfterCorpRezOrPlay(state, cardId);
  if (opened()) return;
  fireHostRezStateTriggers(state, cardId, "rez");
  fireIceRezDuringRunHooks(state, cardId);
  fireOnAnyIceRez(state, cardId);
  if (how.by === "action") nestPriorityAfterAbility(state, "rez_ice");
  else if (!opened()) fireFirstIceRezIdentities(state, opened);
}

/**
 * The Corp's identity, then the Runner's (Los), when this is the first ice
 * rezzed this turn. Returns whether one of them opened a choice.
 */
function fireFirstIceRezIdentities(
  state: GameState,
  opened: () => boolean,
): boolean {
  const idCard = state.cards[state.corp.identityId];
  if (idCard?.onFirstIceRezEachTurn && state.turn.iceRezzedThisTurn === 1) {
    fireOnFirstIceRezEachTurn(state, state.corp.identityId);
    if (opened()) return true;
  }
  const iceRezzedCount = (state.turn.rezzedThisTurnIds ?? []).filter(
    (id) => state.cards[id]?.type === "ice",
  ).length;
  if (iceRezzedCount === 1) {
    const runnerId = state.cards[state.runner.identityId];
    if (runnerId?.onFirstIceRezEachTurn) {
      fireOnFirstIceRezEachTurn(state, state.runner.identityId);
      if (opened()) return true;
    }
  }
  return false;
}

/** The end of an asset's or upgrade's rez (CR 8.1.2e). */
function finishRootRez(
  state: GameState,
  card: CardInstance,
  how: RezPaid,
): void {
  const cardId = card.id;
  const before = state.pendingChoice ?? null;
  card.rezzed = true;
  card.faceup = true;
  trashCardsOnForbiddenHosts(state);
  onCardRezzed(state, card);
  loadRecurringCredits(state, card);
  if ((card.badPublicityCountersOnRez ?? 0) > 0) {
    card.badPublicityCounters = card.badPublicityCountersOnRez;
    log(
      state,
      `Load ${card.badPublicityCounters} bad publicity counter(s) on ${card.title}.`,
    );
  }
  if ((card.powerCountersOnRez ?? 0) > 0) {
    card.powerCounters = card.powerCountersOnRez;
    log(state, `Load ${card.powerCounters} power counter(s) on ${card.title}.`);
  }
  if (card.rezSpendCreditsForPowerCounters) {
    const max = card.rezSpendCreditsForPowerCounters.max;
    const affordable = Math.min(max, state.corp.credits);
    if (affordable > 0) {
      const options: ChoiceOption[] = [];
      for (let n = 0; n <= affordable; n++) {
        options.push({
          id: `rez-power:${n}`,
          label:
            n === 0
              ? "Place 0 power counters"
              : `Pay ${n}¢ → place ${n} power counter(s)`,
          effect: {
            op: "do",
            action: {
              kind: "rez_spend_credits_for_power_counters",
              amount: n,
            },
          },
        });
      }
      openPendingChoose(state, {
        sourceId: cardId,
        chooser: "corp",
        options,
        logLine: `${card.title} — may pay up to ${affordable}¢ for power counters.`,
      });
    }
  }
  log(state, rezLogLine(card, how));
  if ((card.handSizeBonus ?? 0) !== 0) {
    state.corp.maxHandSize += card.handSizeBonus!;
    log(
      state,
      `${card.title} — Corp max hand size +${card.handSizeBonus} → ${state.corp.maxHandSize}.`,
    );
  }
  syncAllTourGuideSubs(state);
  fireSparkAgencyOnAdvertisementRez(state, cardId);
  fireOnRez(state, cardId);
  firePowerCounterOnAnyCardRez(state, cardId);
  fireDagAfterCorpRez(state, cardId);
  fireSiAfterCorpRezOrPlay(state, cardId);
  if ((state.pendingChoice ?? null) !== before) return;
  if (how.by === "action") nestPriorityAfterAbility(state, "rez_asset");
}

/** Spark Agency: first advertisement rez each turn — Runner loses N¢. */
function fireSparkAgencyOnAdvertisementRez(
  state: GameState,
  rezzedId: string,
): void {
  const rezzed = state.cards[rezzedId];
  if (!rezzed || !(rezzed.subtypes ?? []).includes("advertisement")) return;
  if (state.turn.advertisementRezzedThisTurn) return;
  state.turn.advertisementRezzedThisTurn = true;
  const idCard = state.cards[state.corp.identityId];
  const lose = idCard?.loseCreditsOnFirstAdvertisementRezThisTurn;
  if (!lose || lose < 1) return;
  const lost = Math.min(lose, state.runner.credits);
  subtractRunnerCreditPool(state, lost);
  log(
    state,
    `${idCard!.title} — Runner loses ${lost}¢ (first advertisement rez this turn).`,
  );
}
