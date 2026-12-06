/**
 * The rez step shared by the rez actions (`rezIce`, `rezAsset`) and the
 * abilities that rez a card (CR 8.1.2): the rez cost with its modifiers
 * (CR 8.1.2d, 1.16.2), and what happens once the cost is paid and the
 * card turns faceup (CR 8.1.2e).
 *
 * `rezCard` is the rez an ability makes: "install and rez" (CR 8.5.15),
 * paying the rez cost, paying some of it less (CR 1.16.2f) or ignoring it
 * (CR 1.16.5). The rez actions keep their own window and additional-cost
 * checks (the approached ice, Valentão, Bloop), and use the same "cannot
 * rez" check (`rezRefusal`), quote, payment (`payRezCost`) and after-rez
 * steps (`finishRez`).
 */
import { log } from "../setupAndEnd/createGame.js";
import { moveCard } from "../zones.js";
import { onCardRezzed } from "../cardFlags/staticFlags.js";
import {
  hostServerRezSpenders,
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
import type { ChoiceOption, Effect } from "../../effects/ir/effect.js";
import { fx } from "../../effects/ir/fx.js";
import { deferContinuationBefore } from "../../effects/continuation.js";
import { currentReactionWindow } from "../triggers/pendingAbilities.js";
import { recordEvent } from "../events.js";
import { runnerIsTagged } from "../keywordsAndCredits/tags.js";
import { forfeitSpecificAgenda } from "../../actions/rez.js";
import type { ServerId } from "../types/servers.js";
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
  /** The value of the rez cost, once every modifier applies (CR 1.16.2a). */
  cost: number;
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
 * How the cost is paid (a forfeit, credits that pay only rez costs) does
 * not change its value (CR 1.16.2e). Changes nothing.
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
  const cost = Math.max(
    0,
    (card.rezCost ?? 0) + increase - discount - advRezReduction - less,
  );
  return { cost, increase, discount };
}

/** Interdiction-class: current forbids non-ice rez on the Runner's turn. */
export function interdictionBlocksNonIceRez(state: GameState): boolean {
  return Object.values(state.cards).some(
    (c) =>
      c?.lingerAsCurrent &&
      c.cannotRezNonIceDuringRunnerTurn &&
      !abilitiesSuppressed(state, c.id),
  );
}

function iceServerId(state: GameState, iceId: string): ServerId | null {
  for (const [sid, server] of Object.entries(state.servers)) {
    if (server.ice.includes(iceId)) return sid as ServerId;
  }
  return null;
}

/**
 * Why `cardId` cannot be rezzed now, however it would be rezzed and
 * whatever pays for it: "cannot" wins over any instruction to rez
 * (CR 1.2.2, 8.1.2). The cannot-rez-this-turn list (Councilman, Careful
 * Planning), the cards that cannot be scored or rezzed, Blackmail and
 * Cyber Threat's "cannot rez ice during this run", EMP Device's limit,
 * DDoS, Interdiction, and a card's own "rez only" text. The rez actions
 * and `rezCard` both ask it. Returns null when nothing forbids the rez.
 * Changes nothing.
 */
export function rezRefusal(
  state: GameState,
  cardId: string,
): ApplyResult | null {
  const card = state.cards[cardId];
  if (!card) return null;
  const refuse = (error: string): ApplyResult => ({
    ok: false,
    error,
    cites: [CR.cannotPrecedence, CR.rezProcedure],
  });
  if (
    state.turn.dagCannotRezCardIds?.includes(cardId) ||
    state.turn.cannotScoreOrRezCardIds.includes(cardId) ||
    state.cannotScoreOrRezUntilNextCorpTurnCardIds.includes(cardId)
  ) {
    return refuse("Cannot rez this card for the remainder of this turn.");
  }
  if (card.type === "ice") {
    if (state.run?.forbidCorpRezIceDuringRun) {
      return refuse("The Corp cannot rez ice during this run.");
    }
    if (
      state.run?.bfMaxIceRezThisRun !== undefined &&
      (state.run.bfIceRezzedThisRun ?? 0) >= state.run.bfMaxIceRezThisRun
    ) {
      return refuse(
        `The Corp cannot rez more than ${state.run.bfMaxIceRezThisRun} piece of ice for the remainder of this run.`,
      );
    }
    if (state.turn.uotCannotRezOutermostIce && state.run) {
      const sid = iceServerId(state, cardId);
      if (sid && state.servers[sid]?.ice[0] === cardId) {
        return refuse(
          "DDoS — cannot rez outermost ice during a run this turn.",
        );
      }
    }
    return null;
  }
  if (state.activeSide === "runner" && interdictionBlocksNonIceRez(state)) {
    return refuse(
      "Cannot rez non-ice cards during the Runner's turn (Interdiction).",
    );
  }
  if (card.rezRequiresTagged && !runnerIsTagged(state)) {
    return refuse("Can only be rezzed if the Runner is tagged.");
  }
  if (card.rezOnlyDuringCorpTurn && state.activeSide !== "corp") {
    return refuse("This card can only be rezzed during your turn.");
  }
  return null;
}

/**
 * The cards whose credits pay this rez cost and nothing else (CR 1.10.4b),
 * the narrowest first, so credits that could pay other rezzes are kept: the
 * host server's (Mahkota Langit Grid, Khondi Plaza), then, for ice,
 * Dedicated Server's ("rez ice"), then Mumba Temple's ("rez cards"). Only
 * rezzed cards whose abilities are not blank.
 */
function rezOnlyCreditCards(state: GameState, cardId: string): CardInstance[] {
  const target = state.cards[cardId]!;
  const cards = hostServerRezSpenders(state, cardId, 1);
  const scoped = (purpose: "rez" | "rez_ice") =>
    Object.values(state.cards).filter(
      (c) =>
        c.side === "corp" &&
        c.rezzed &&
        !cards.includes(c) &&
        !abilitiesSuppressed(state, c.id) &&
        (c.recurringSpendFor ?? []).includes(purpose),
    );
  if (target.type === "ice") cards.push(...scoped("rez_ice"));
  cards.push(...scoped("rez").filter((c) => !cards.includes(c)));
  return cards;
}

/**
 * What forfeiting an agenda pays of `cardId`'s rez cost, an alternate way
 * to pay part or all of it (CR 1.16.2e), or null when the card has none.
 * Biawak's forfeit pays for 10 of its rez cost. Tithonium's is "instead of
 * paying its rez cost": all of it, so an increase such as Reina Roja's is
 * paid by the forfeit too (Reina Roja ruling 1). The cards JSON gives both
 * as one number, `rezCostCreditDiscountOnForfeitAgenda`; Tithonium's equals
 * its printed rez cost, which reads as "all of it" until a cards release
 * gives that its own value.
 */
export function rezForfeitPays(
  state: GameState,
  cardId: string,
): number | "all" | null {
  const card = state.cards[cardId];
  const pays = card?.rezCostCreditDiscountOnForfeitAgenda ?? 0;
  if (!card || pays <= 0) return null;
  return pays >= (card.rezCost ?? 0) ? "all" : pays;
}

/** The Corp's agendas it may forfeit to pay a cost (CR 1.16.3). */
export function forfeitableAgendas(state: GameState): string[] {
  return state.corp.scoreArea.filter((id) => !state.cards[id]?.cannotForfeit);
}

/**
 * How the Corp pays a rez cost: credits, or an agenda forfeited for part or
 * all of it with credits for the rest (CR 1.16.2e).
 */
export type RezPayment = "credits" | { forfeit: string };

/** What is left of `cost` once a forfeit pays its part. */
function leftAfterForfeit(
  state: GameState,
  cardId: string,
  cost: number,
  payment: RezPayment,
): number {
  if (payment === "credits") return cost;
  const pays = rezForfeitPays(state, cardId);
  if (pays === null) return cost;
  return pays === "all" ? 0 : Math.max(0, cost - pays);
}

/**
 * Credits the Corp's pool pays toward `cost`, paid with `payment`, once the
 * credits that pay only rez costs are spent (CR 1.10.4b, 1.16.2e). Changes
 * nothing.
 */
export function rezCreditsFromPool(
  state: GameState,
  cardId: string,
  cost: number,
  payment: RezPayment = "credits",
): number {
  let left = leftAfterForfeit(state, cardId, cost, payment);
  for (const c of rezOnlyCreditCards(state, cardId)) {
    left -= Math.min(left, c.recurringCredits ?? 0);
  }
  return left;
}

/**
 * The ways the Corp can pay `cost` to rez `cardId` with `pool` credits:
 * credits alone, or each agenda it may forfeit for the card's alternate
 * payment (CR 1.16.2e). Changes nothing.
 */
function affordableRezPayments(
  state: GameState,
  cardId: string,
  cost: number,
  pool: number = state.corp.credits,
): RezPayment[] {
  const ways: RezPayment[] = [];
  if (rezCreditsFromPool(state, cardId, cost) <= pool) ways.push("credits");
  if (rezForfeitPays(state, cardId) === null) return ways;
  for (const forfeit of forfeitableAgendas(state)) {
    if (rezCreditsFromPool(state, cardId, cost, { forfeit }) <= pool) {
      ways.push({ forfeit });
    }
  }
  return ways;
}

/**
 * Pay `cost` to rez `cardId` with `payment`, inside the caller's cost
 * checkpoint (CR 8.1.2e): the forfeit (CR 1.16.2e), then the credits that
 * pay only rez costs (CR 1.10.4b), then the Corp's pool. Returns the
 * credits paid from the pool. The caller has checked it can pay.
 */
export function payRezCost(
  state: GameState,
  cardId: string,
  cost: number,
  payment: RezPayment = "credits",
): number {
  let left = leftAfterForfeit(state, cardId, cost, payment);
  if (payment !== "credits") forfeitSpecificAgenda(state, payment.forfeit);
  for (const c of rezOnlyCreditCards(state, cardId)) {
    if (left <= 0) break;
    const take = Math.min(left, c.recurringCredits ?? 0);
    if (take <= 0) continue;
    c.recurringCredits = (c.recurringCredits ?? 0) - take;
    left -= take;
    log(
      state,
      `Spend ${take}¢ from ${c.title} to rez (CR ${CR.spendHostedCredits.number}).`,
    );
  }
  state.corp.credits -= left;
  return left;
}

/**
 * Whether the Corp could pay to rez `cardId`, paying `less` less, once
 * `spentFirst` of its credits are spent on something else first (the
 * install cost of "install and rez"; CR 8.1.2d, 1.16.1), in any way it may
 * pay (CR 1.16.2e). Changes nothing.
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
  return (
    affordableRezPayments(state, cardId, cost, state.corp.credits - spentFirst)
      .length > 0
  );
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
  /** The agenda forfeited to pay for it (CR 1.16.2e). */
  forfeited?: string;
  /** A choice one of its steps opened paused the rez (CR 8.1.2e). */
  paused?: boolean;
}

/** The options of `rezCard`. */
export interface RezOptions {
  /** Pay the rez cost, or ignore it (CR 1.16.5). */
  costMode: "pay" | "ignore";
  /** Pay this much less (CR 1.16.2f). */
  less?: number;
  /**
   * How to pay, once the Corp has chosen. Left out, the Corp is asked when
   * the card has an alternate payment it could use (CR 1.16.2e).
   */
  payment?: RezPayment;
}

/**
 * Rez `cardId` for an ability (CR 8.1.2b): pay its rez cost, or pay it
 * `less` less, or ignore it; a checkpoint; then the card turns faceup and
 * counts as rezzed (CR 8.1.2e). A card that cannot be rezzed is not, even
 * when the cost is ignored (CR 1.2.2). The rez cost may be paid with an
 * agenda the card lets the Corp forfeit (Biawak, Tithonium; CR 1.16.2e),
 * which the Corp chooses in a choice this opens, and with credits that pay
 * only rez costs (CR 1.10.4b). Additional costs are the caller's
 * (CR 1.16.4c). Returns the refusal, changing nothing, when the card
 * cannot be rezzed or the Corp cannot pay (CR 1.16.4b).
 */
export function rezCard(
  state: GameState,
  cardId: string,
  options: RezOptions,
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
  const refused = rezRefusal(state, cardId);
  if (refused) return refused;
  const openedBy = card.type === "ice" ? "rez_ice" : "rez_asset";
  if (options.costMode === "ignore") {
    withCostCheckpoint(state, openedBy, () => {});
    finishRez(state, cardId, { by: "ability", ignored: true });
    return { ok: true, state };
  }
  const less = options.less ?? 0;
  const quote = quoteRezCost(state, cardId, { less });
  const ways = affordableRezPayments(state, cardId, quote.cost);
  let payment =
    options.payment ??
    (ways.length === 1 && ways[0] === "credits" ? "credits" : undefined);
  if (payment === undefined && ways.length > 0) {
    if (openRezPaymentChoice(state, cardId, quote.cost, less, ways)) {
      return { ok: true, state };
    }
    // Another choice is open, so the Corp cannot be asked: credits only.
    // A forfeit is the Corp's option, never taken for it (CR 1.16.2e).
    if (ways.includes("credits")) payment = "credits";
  }
  if (payment === undefined || !ways.some((w) => samePayment(w, payment))) {
    return {
      ok: false,
      error: `Insufficient credits to rez ${card.title}.`,
      cites: [CR.inherentRezCost, CR.rezProcedure],
    };
  }
  let paid = 0;
  withCostCheckpoint(state, openedBy, () => {
    paid = payRezCost(state, cardId, quote.cost, payment);
  });
  if (card.type === "ice" && bioroidRezDiscount(state, card) > 0) {
    state.turn.pendingBioroidRezDiscount = 0;
  }
  finishRez(state, cardId, {
    by: "ability",
    paid,
    increase: quote.increase,
    discount: quote.discount + less,
    ...(payment === "credits" ? {} : { forfeited: payment.forfeit }),
  });
  return { ok: true, state };
}

/**
 * When `rezCard` waits on the Corp's choice of how to pay for `cardId`
 * (CR 1.16.2e), the caller's own step after the rez ("if you rezzed ...")
 * goes after it: every option rezzes the card, so `then` is added to each.
 * Returns false, changing nothing, when no such choice is open.
 */
export function afterRezPaymentChoice(
  state: GameState,
  cardId: string,
  then: Effect,
): boolean {
  const choice = state.pendingChoice;
  if (!choice || choice.sourceId !== cardId) return false;
  const paysRez = (o: { effect: Effect }) =>
    o.effect.op === "do" &&
    o.effect.action.kind === "rez_card_resolve" &&
    o.effect.action.cardId === cardId;
  if (!choice.options.every(paysRez)) return false;
  for (const option of choice.options) {
    option.effect = { op: "seq", effects: [option.effect, then] };
  }
  return true;
}

function samePayment(a: RezPayment, b: RezPayment): boolean {
  if (a === "credits" || b === "credits") return a === b;
  return a.forfeit === b.forfeit;
}

/**
 * The Corp chooses how to pay the rez cost: credits, or an agenda to
 * forfeit (CR 1.16.2e). Each option finishes the rez (`rez_card_resolve`).
 * Agendas in a score area are open information (CR 1.21.1).
 */
function openRezPaymentChoice(
  state: GameState,
  cardId: string,
  cost: number,
  less: number,
  ways: readonly RezPayment[],
): boolean {
  const options: ChoiceOption[] = ways.map((way) => {
    const fromPool = rezCreditsFromPool(state, cardId, cost, way);
    if (way === "credits") {
      return {
        id: "rez-pay-credits",
        label: `Pay ${fromPool}¢`,
        effect: fx.do({ kind: "rez_card_resolve", cardId, less }),
      };
    }
    const agenda = state.cards[way.forfeit]!;
    return {
      id: `rez-forfeit:${way.forfeit}`,
      label:
        fromPool > 0
          ? `Forfeit ${agenda.title} and pay ${fromPool}¢`
          : `Forfeit ${agenda.title}`,
      effect: fx.do({
        kind: "rez_card_resolve",
        cardId,
        less,
        forfeitId: way.forfeit,
      }),
    };
  });
  return openPendingChoose(state, {
    sourceId: cardId,
    chooser: "corp",
    options,
    // The card is still facedown: it is named once it is rezzed.
    logLine: `The Corp chooses how to pay a rez cost (CR ${CR.alternatePayment.number}).`,
  });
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
 * faceup and counts as rezzed, then the abilities that wait for a rez meet
 * their trigger condition, one step at a time. When a step opens a choice,
 * the steps after it wait for that choice (`rez_card_continue`) and run
 * once it resolves (`continueRez`).
 */
export function finishRez(
  state: GameState,
  cardId: string,
  how: RezPaid,
): void {
  runRezSteps(state, cardId, how, 0);
}

/** The rest of a rez's steps, from `from`, once a choice one opened resolves. */
export function continueRez(
  state: GameState,
  cardId: string,
  how: RezPaid,
  from: number,
): void {
  if (!state.cards[cardId]) return;
  runRezSteps(state, cardId, { ...how, paused: true }, from);
}

type RezStep = (state: GameState, card: CardInstance, how: RezPaid) => void;

function runRezSteps(
  state: GameState,
  cardId: string,
  how: RezPaid,
  from: number,
): void {
  const card = state.cards[cardId]!;
  const steps = rezSteps(card, how);
  for (let i = from; i < steps.length; i++) {
    // A choice already open before this step is not one it opened.
    const before = state.pendingChoice ?? null;
    steps[i]!(state, card, how);
    if ((state.pendingChoice ?? null) !== before && i + 1 < steps.length) {
      deferContinuationBefore(state, {
        sourceId: cardId,
        effects: [
          fx.do({
            kind: "rez_card_continue",
            cardId,
            from: i + 1,
            how: { ...how },
          }),
        ],
        windowId: currentReactionWindow(state)?.id,
      });
      return;
    }
  }
}

/**
 * The steps of a rez after the cost is paid, in order. The rez action
 * fires the identities' first-ice abilities before the card's own; an
 * ability's rez fires them last.
 */
function rezSteps(card: CardInstance, how: RezPaid): readonly RezStep[] {
  if (card.type !== "ice") {
    return [
      turnRootCardFaceup,
      chooseRezPowerCounters,
      rootCardRezAbilities,
      anyCardRezAbilities,
      nestPriorityAfterRez,
    ];
  }
  const iceSteps: RezStep[] = [
    iceRezAbilities,
    (s, c) => {
      if ((c.subtypes ?? []).includes("harmonic")) {
        firePowerOnHarmonicIceRez(s, c.id);
      }
    },
    (s, c) => fireHostedCreditsOnAnyIceRez(s, c.id),
    anyCardRezAbilities,
    (s, c) => fireHostRezStateTriggers(s, c.id, "rez"),
    (s, c) => fireIceRezDuringRunHooks(s, c.id),
    (s, c) => fireOnAnyIceRez(s, c.id),
  ];
  return how.by === "action"
    ? [
        turnIceFaceup,
        corpFirstIceRezIdentity,
        runnerFirstIceRezIdentity,
        ...iceSteps,
        nestPriorityAfterRez,
      ]
    : [
        turnIceFaceup,
        ...iceSteps,
        corpFirstIceRezIdentity,
        runnerFirstIceRezIdentity,
      ];
}

/** The rez is recorded, once the card turns faceup (CR 8.1.2e; recipe step 9). */
function recordRez(state: GameState, card: CardInstance, how: RezPaid): void {
  recordEvent(state, {
    kind: "rez_card",
    card: card.id,
    by: how.by,
    paid: how.ignored ? null : (how.paid ?? 0),
    ...(how.forfeited ? { forfeited: how.forfeited } : {}),
  });
}

function turnIceFaceup(
  state: GameState,
  card: CardInstance,
  how: RezPaid,
): void {
  const cardId = card.id;
  card.rezzed = true;
  card.faceup = true;
  recordRez(state, card, how);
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
  if (state.run) {
    if (!state.run.iceRezzedThisRunIds) state.run.iceRezzedThisRunIds = [];
    if (!state.run.iceRezzedThisRunIds.includes(cardId)) {
      state.run.iceRezzedThisRunIds.push(cardId);
    }
    // EMP Device counts every ice rezzed this run.
    if (state.run.bfMaxIceRezThisRun !== undefined) {
      state.run.bfIceRezzedThisRun = (state.run.bfIceRezzedThisRun ?? 0) + 1;
    }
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
}

/** The ice's recurring credits, the log line, and its own "when rezzed" abilities. */
function iceRezAbilities(
  state: GameState,
  card: CardInstance,
  how: RezPaid,
): void {
  const cardId = card.id;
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
}

/** The abilities that wait for any card's rez. */
function anyCardRezAbilities(state: GameState, card: CardInstance): void {
  firePowerCounterOnAnyCardRez(state, card.id);
  fireDagAfterCorpRez(state, card.id);
  fireSiAfterCorpRezOrPlay(state, card.id);
}

/** The rez action reopens priority, unless a choice paused the rez (CR 9.2.4c). */
function nestPriorityAfterRez(
  state: GameState,
  card: CardInstance,
  how: RezPaid,
): void {
  if (how.by !== "action" || how.paused) return;
  nestPriorityAfterAbility(
    state,
    card.type === "ice" ? "rez_ice" : "rez_asset",
  );
}

/** The Corp's identity, when this is the first ice rezzed this turn. */
function corpFirstIceRezIdentity(state: GameState): void {
  const idCard = state.cards[state.corp.identityId];
  if (idCard?.onFirstIceRezEachTurn && state.turn.iceRezzedThisTurn === 1) {
    fireOnFirstIceRezEachTurn(state, state.corp.identityId);
  }
}

/** The Runner's identity (Los), when this is the first ice rezzed this turn. */
function runnerFirstIceRezIdentity(state: GameState): void {
  const iceRezzedCount = (state.turn.rezzedThisTurnIds ?? []).filter(
    (id) => state.cards[id]?.type === "ice",
  ).length;
  if (iceRezzedCount !== 1) return;
  const runnerId = state.cards[state.runner.identityId];
  if (runnerId?.onFirstIceRezEachTurn) {
    fireOnFirstIceRezEachTurn(state, state.runner.identityId);
  }
}

/** An asset or upgrade turns faceup and loads its counters (CR 8.1.2e). */
function turnRootCardFaceup(
  state: GameState,
  card: CardInstance,
  how: RezPaid,
): void {
  card.rezzed = true;
  card.faceup = true;
  recordRez(state, card, how);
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
}

/** "When you rez this, you may pay up to N credits": one power counter each. */
function chooseRezPowerCounters(state: GameState, card: CardInstance): void {
  if (!card.rezSpendCreditsForPowerCounters) return;
  const max = card.rezSpendCreditsForPowerCounters.max;
  const affordable = Math.min(max, state.corp.credits);
  if (affordable <= 0) return;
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
    sourceId: card.id,
    chooser: "corp",
    options,
    logLine: `${card.title} — may pay up to ${affordable}¢ for power counters.`,
  });
}

/** The asset's or upgrade's log line, hand size, and its own "when rezzed" abilities. */
function rootCardRezAbilities(
  state: GameState,
  card: CardInstance,
  how: RezPaid,
): void {
  log(state, rezLogLine(card, how));
  if ((card.handSizeBonus ?? 0) !== 0) {
    state.corp.maxHandSize += card.handSizeBonus!;
    log(
      state,
      `${card.title} — Corp max hand size +${card.handSizeBonus} → ${state.corp.maxHandSize}.`,
    );
  }
  syncAllTourGuideSubs(state);
  fireSparkAgencyOnAdvertisementRez(state, card.id);
  fireOnRez(state, card.id);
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
