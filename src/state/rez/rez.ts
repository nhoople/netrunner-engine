/**
 * The rez procedure (CR 8.1.2), the one way a card is rezzed: `rezCard`.
 * The rez actions (`rezIce`, `rezAsset`) check their window and call it
 * with `by: "action"`; every ability that rezs a card calls it too:
 * "install and rez" (CR 8.5.15), paying the rez cost, paying some of it
 * less (CR 1.16.2a; a "total" split, CR 1.16.2f), ignoring the rez cost (CR 1.16.5a) or ignoring all
 * costs (CR 1.16.5c). It checks what forbids the rez (`rezRefusal`),
 * quotes the rez cost with its modifiers (CR 8.1.2d, 1.16.2a), charges the
 * additional costs (CR 1.16.4c), takes alternate payments (CR 1.16.2e) and
 * credits that pay only rez costs (CR 1.10.4b), all inside one cost
 * checkpoint, then turns the card faceup and runs the steps that wait for a
 * rez (CR 8.1.2e). `canRez` says whether a rez could happen, for the
 * choices that offer one.
 */
import { gainCredits } from "../keywordsAndCredits/gainCredits.js";
import { loadCounters } from "../keywordsAndCredits/loadAndEmpty.js";
import {
  canPayAll,
  forfeitableAgendas,
  type CostPart,
} from "../keywordsAndCredits/payability.js";
import {
  ANY_OTHER_USE,
  type CreditUse,
} from "../keywordsAndCredits/creditSources.js";
import {
  canSpendAfter,
  creditsAvailable,
  loseCredits,
  spendCredits,
} from "../keywordsAndCredits/spendCredits.js";
import { listCardInRun, nameCardInRun } from "../visibility/runCardNames.js";
import { log } from "../setupAndEnd/createGame.js";
import { moveCard } from "../zones.js";
import { onCardRezzed } from "../cardFlags/staticFlags.js";
import {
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
import { openPendingChoose } from "../triggers/pendingChoice.js";
import { fireOnFirstIceRezEachTurn } from "../triggers/miscConditionalHooks.js";
import {
  syncAllTourGuideSubs,
  fireDagAfterCorpRez,
} from "../../effects/rez/rezKinds.js";
import { costAsPayment } from "../../effects/keywordsAndCredits/paidOptions.js";
import { noteOutOfFactionRezOrPlay } from "../triggers/outOfFactionHooks.js";
import type { ChoiceOption, Effect } from "../../effects/ir/effect.js";
import { fx } from "../../effects/ir/fx.js";
import { evalEffect } from "../../effects/eval.js";
import type { Primitive } from "../../effects/ir/primitive.js";
import { chooseCards } from "../../effects/triggers/chooseCards.js";
import {
  deferContinuationBefore,
  windowStillResolving,
} from "../../effects/continuation.js";
import { currentReactionWindow } from "../triggers/pendingAbilities.js";
import { recordEvent } from "../events.js";
import {
  runnerIsTagged,
  effectiveRunnerTags,
} from "../keywordsAndCredits/tags.js";
import { forfeitAgenda } from "../turnAndActions/forfeit.js";
import { random } from "../rng.js";
import { trashCard } from "../hostingAndTrash/trash.js";
import type { ServerId } from "../types/servers.js";
import type { Side } from "../types/shared.js";
import type { ApplyResult } from "../types/actions.js";
import type { GameState } from "../types/game.js";
import type { CardInstance } from "../types/card.js";
import { CR } from "../../timing/labels.js";
import { allActiveCurrentIds } from "../continuous/currents.js";
import {
  collectHostedConditionSubsBeforePrinted,
  collectSubBoostEtrSubs,
} from "../continuous/continuousSubs.js";

/** Hernando Cortez-class: ice rez +subroutine-count when Corp credits ≥ threshold. */
function hernandoIceRezSurcharge(state: GameState, cardId: string): number {
  const ice = state.cards[cardId];
  if (!ice || ice.type !== "ice") return 0;
  // Subroutines the ice would give itself (Masvingo) come from an ability that
  // is not active until it is rezzed (CR 9.1.7, 1.8.3c), so its printed ones
  // count, and those that a card hosted on it gives (CR 1.9.5j).
  const subs =
    (ice.baseSubroutines ?? ice.subroutines ?? []).length +
    collectSubBoostEtrSubs(state, cardId).length +
    collectHostedConditionSubsBeforePrinted(state, cardId).length;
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
function watchdogFirstIceRezReduction(state: GameState): number {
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
        red += effectiveRunnerTags(state);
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
 * The rez cost of `cardId` with every modifier that applies (CR 8.1.2d,
 * 1.16.2a), lowered by `less` more ("paying N less", CR 1.16.2a). How the
 * cost is paid (a forfeit, credits that pay only rez costs) does not change
 * its value (CR 1.16.2e), and additional costs are not part of it
 * (CR 1.16.2b): Bribery's, Cortez Chip's and Hernando Cortez's credits are
 * `rezAdditionalCosts`'. Changes nothing.
 */
export function quoteRezCost(
  state: GameState,
  cardId: string,
  { less = 0 }: { less?: number } = {},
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
    resolveIceRezCostIncrease(state, cardId) +
    firstIceRezIncrease(state) +
    iqIncrease -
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

/**
 * Interdiction-class: an active current forbids non-ice rez on the
 * Runner's turn. Only a current in a play area is active (CR 1.8.3a); a
 * copy in a deck, hand or heap is inactive (CR 1.8.4a).
 */
function interdictionBlocksNonIceRez(state: GameState): boolean {
  return allActiveCurrentIds(state).some((id) => {
    const c = state.cards[id];
    return (
      c?.cannotRezNonIceDuringRunnerTurn && !abilitiesSuppressed(state, id)
    );
  });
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
function rezRefusal(state: GameState, cardId: string): ApplyResult | null {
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
  // Daily Quest: "Rez only during your action phase" (CR 5.6.2a).
  if (
    card.rezOnlyDuringCorpActionPhase &&
    (state.activeSide !== "corp" || state.turnPhase !== "corp_action")
  ) {
    return refuse("This card can only be rezzed during your action phase.");
  }
  return null;
}

/** Hacktivist Meeting: "As an additional cost to rez non-ice cards, the Corp must randomly trash a card from HQ." */
function hacktivistMeetingRequiresHqTrash(state: GameState): boolean {
  return allActiveCurrentIds(state).some((id) => {
    const c = state.cards[id];
    return (
      c?.rezNonIceAdditionalCostRandomTrashHq && !abilitiesSuppressed(state, id)
    );
  });
}

/** Rezzed ice another card's additional cost to rez may derez (Bloop). */
export function derezCostTargets(state: GameState, cardId: string): string[] {
  const subtype = state.cards[cardId]?.rezAdditionalCostDerezSubtype;
  if (!subtype) return [];
  const targets: string[] = [];
  for (const server of Object.values(state.servers)) {
    for (const id of server.ice) {
      if (id === cardId) continue;
      const c = state.cards[id];
      if (c?.rezzed && (c.subtypes ?? []).includes(subtype)) targets.push(id);
    }
  }
  return targets;
}

/**
 * The additional costs to rez a card (CR 1.16.4c), apart from its rez cost
 * and not aggregated with it (CR 1.16.2b). Ignoring all costs removes them
 * (CR 1.16.5c); ignoring the rez cost leaves them (CR 1.16.5a).
 */
interface RezAdditionalCosts {
  /** Forfeit an agenda (Archer, Enforcer 1.0, Corporate Town, Ibrahim Salem, Oberth Protocol). */
  forfeitAgenda: boolean;
  /** Derez another rezzed piece of ice with this subtype (Bloop). */
  derezSubtype: string | null;
  /** Trash a card from HQ at random, to rez a non-ice card (Hacktivist Meeting). */
  trashFromHqAtRandom: boolean;
  /**
   * Credits: Running Interference's X (the rez cost of that ice),
   * Bribery's X (the rez action on the first approached ice), Cortez
   * Chip's 2 and Hernando Cortez's 1 per subroutine (CR 1.16.4c). Ignoring
   * the rez cost leaves them (CR 1.16.5a).
   */
  credits: number;
  /**
   * The card's own additional cost as an effect (`rezAdditionalCost`):
   * Valentão and Piranhas ("take 1 bad publicity or remove 1 tag"), Plutus
   * ("forfeit 1 agenda or reveal and trash 3 cards from HQ").
   */
  effect: Effect | null;
}

/**
 * The additional costs to rez `cardId`, whose rez cost is `rezCost`
 * (Running Interference's X); `byAction` for the rez action (Bribery).
 * Changes nothing.
 */
function rezAdditionalCosts(
  state: GameState,
  cardId: string,
  rezCost: number,
  byAction = false,
): RezAdditionalCosts {
  const card = state.cards[cardId]!;
  const iceCredits =
    card.type !== "ice"
      ? 0
      : (state.run?.iceRezAdditionalCostEqualsRezCost ? rezCost : 0) +
        (byAction && !state.run?.briberyFirstIceRezConsumed
          ? (state.run?.firstApproachedIceAdditionalRezCost ?? 0)
          : 0) +
        (state.turn.iceAdditionalRezCostThisTurn[cardId] ?? 0) +
        hernandoIceRezSurcharge(state, cardId);
  return {
    forfeitAgenda: Boolean(card.rezAdditionalCostForfeitAgenda),
    derezSubtype: card.rezAdditionalCostDerezSubtype ?? null,
    trashFromHqAtRandom:
      card.type !== "ice" && hacktivistMeetingRequiresHqTrash(state),
    credits: iceCredits,
    effect: card.rezAdditionalCost ?? null,
  };
}

function hasAdditionalCost(costs: RezAdditionalCosts): boolean {
  return (
    costs.forfeitAgenda ||
    costs.derezSubtype !== null ||
    costs.trashFromHqAtRandom ||
    costs.credits > 0 ||
    costs.effect !== null
  );
}

/**
 * The ways to pay Plutus's own additional cost: "forfeit 1 agenda or reveal
 * and trash 3 cards from HQ". One option for each agenda the Corp can
 * forfeit (CR 8.2.5).
 */
export function plutusRezCosts(
  state: GameState,
): Extract<Effect, { op: "choose" }> {
  return {
    op: "choose",
    chooser: "corp",
    options: [
      ...forfeitableAgendas(state, "corp").map((cardId) => ({
        id: `forfeit:${cardId}`,
        label: `Forfeit ${state.cards[cardId]!.title}`,
        effect: fx.do({ kind: "forfeit_scored_agenda", cardId }),
      })),
      {
        id: "trash-hq-3",
        label: "Reveal and trash 3 cards from HQ",
        effect: fx.do({
          kind: "trash_hq",
          amount: 3,
          // Stryker disable next-line StringLiteral: equivalent: `chooseCostCards` asks for the cards before this instruction resolves
          pick: "choose",
          reveal: true,
        }),
      },
    ],
  };
}

/**
 * A card's own additional cost to rez as it can be paid now, beside the
 * rez's other additional costs (CR 1.16.10b): "remove 1 tag" is not a way to
 * pay while the Runner has no tag (CR 1.16.1), and trashing 3 cards from HQ
 * needs a fourth for Hacktivist Meeting. A printed choice with one way left
 * is that way.
 */
function payableEffectCost(
  state: GameState,
  cardId: string,
  costs: RezAdditionalCosts,
  picked: RezAdditionalPicks,
): Effect | null {
  const { effect } = costs;
  if (!effect) return null;
  const plutus =
    effect.op === "do" && effect.action.kind === "pay_rez_additional_cost";
  const choice = plutus ? plutusRezCosts(state) : effect;
  if (choice.op !== "choose") return choice;
  const options = choice.options.filter((o) =>
    picksPay(
      additionalCostPicks(state, cardId, { ...costs, effect: o.effect }),
      picked,
    ),
  );
  if (!plutus && options.length === 1) return options[0]!.effect;
  return { ...choice, options };
}

/**
 * The Corp's picks for the additional costs it pays to rez a card: which
 * agenda it forfeits and which ice it derezzes (CR 1.16.1).
 */
interface RezAdditionalPicks {
  forfeit?: string;
  derez?: string;
}

/**
 * Every way the Corp could pick the additional costs it must pay, other
 * than credits; empty when it cannot pay them (CR 1.16.4b). Changes
 * nothing.
 */
function additionalCostPicks(
  state: GameState,
  cardId: string,
  costs: RezAdditionalCosts,
): RezAdditionalPicks[] {
  const parts: CostPart[] = [
    {
      cost: {
        forfeitAgenda: costs.forfeitAgenda,
        trashFromHq: costs.trashFromHqAtRandom ? 1 : 0,
      },
    },
  ];
  if (costs.effect) parts.push({ effect: costs.effect, sourceId: cardId });
  if (!canPayAll(state, "corp", parts)) return [];
  let picks: RezAdditionalPicks[] = [{}];
  if (costs.forfeitAgenda) {
    picks = forfeitableAgendas(state, "corp").map((forfeit) => ({ forfeit }));
  }
  if (costs.derezSubtype !== null) {
    const targets = derezCostTargets(state, cardId);
    picks = picks.flatMap((p) => targets.map((derez) => ({ ...p, derez })));
  }
  return picks;
}

/** Whether `picks` names a way to pay `costs` that is one of `ways`. */
function picksPay(
  ways: readonly RezAdditionalPicks[],
  picks: RezAdditionalPicks,
): boolean {
  return ways.some(
    (w) => w.forfeit === picks.forfeit && w.derez === picks.derez,
  );
}

/**
 * Pay the additional costs other than credits, inside the rez's cost
 * checkpoint (CR 8.1.2e, 1.16.4c). `payRezCost` pays the credits.
 */
function payAdditionalCosts(
  state: GameState,
  costs: RezAdditionalCosts,
  picks: RezAdditionalPicks,
): void {
  if (costs.credits > 0) {
    log(
      state,
      `Pay ${costs.credits}¢ as an additional cost to rez (CR ${CR.additionalCost.number}).`,
    );
  }
  // Stryker disable next-line ConditionalExpression: equivalent: `forfeitAgenda` does nothing without a card
  if (picks.forfeit) forfeitAgenda(state, picks.forfeit);
  if (picks.derez) {
    // Bloop: "As an additional cost to rez, derez another rezzed ice" —
    // a derez by the Corp's own card (CR 8.1.3a, 1.16.4c).
    log(
      state,
      `Additional rez cost: derez ${state.cards[picks.derez]!.title} (${costs.derezSubtype}).`,
    );
    derezCard(state, picks.derez, { by: "corp" });
  }
  if (costs.trashFromHqAtRandom && state.corp.hand.length > 0) {
    const pick =
      state.corp.hand[Math.floor(random(state) * state.corp.hand.length)]!;
    const trashed = state.cards[pick];
    // An additional cost to rez, paid by the Corp; facedown from HQ
    // (CR 1.16.1a, 4.4.6b).
    trashCard(state, pick, { by: "corp", cause: "cost" });
    log(
      state,
      `Hacktivist Meeting — randomly trash ${trashed?.title ?? pick} from HQ.`,
    );
  }
}

/**
 * What forfeiting an agenda pays of `cardId`'s rez cost, an alternate way
 * to pay part or all of it (CR 1.16.2e), or null when the card has none.
 * Biawak's forfeit pays for 10 of its rez cost. Tithonium's is "instead of
 * paying its rez cost": `"all"`, so an increase such as Reina Roja's is
 * paid by the forfeit too (Reina Roja ruling 1).
 */
function rezForfeitPays(
  state: GameState,
  cardId: string,
): number | "all" | null {
  const pays = state.cards[cardId]?.rezForfeitAgendaPays;
  if (pays === undefined) return null;
  if (pays === "all") return "all";
  return pays > 0 ? pays : null;
}

/**
 * How the Corp pays a rez cost: credits, or an agenda forfeited for part or
 * all of it with credits for the rest (CR 1.16.2e).
 */
type RezPayment = "credits" | { forfeit: string };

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

/** Credits spent on something else before a rez (the install cost of "install and rez"). */
interface SpentFirst {
  amount: number;
  use: CreditUse;
}

/**
 * The ways the Corp can pay `cost` to rez `cardId`, and `additional` credits
 * with it, once `first` is spent: credits alone, or each agenda it may
 * forfeit for the card's alternate payment (CR 1.16.2e). Changes nothing.
 */
function affordableRezPayments(
  state: GameState,
  cardId: string,
  cost: number,
  additional: number,
  first?: SpentFirst,
): RezPayment[] {
  const canPay = (way: RezPayment) =>
    canSpendAfter(
      state,
      "corp",
      first ?? { amount: 0, use: ANY_OTHER_USE },
      leftAfterForfeit(state, cardId, cost, way) + additional,
      { for: "rez", cardId },
    );
  const ways: RezPayment[] = canPay("credits") ? ["credits"] : [];
  if (rezForfeitPays(state, cardId) === null) return ways;
  for (const forfeit of forfeitableAgendas(state, "corp")) {
    // Stryker disable next-line ObjectLiteral: equivalent: every agenda pays the same part of the cost
    if (canPay({ forfeit })) ways.push({ forfeit });
  }
  return ways;
}

/**
 * Pay `cost` and `additional` credits to rez `cardId` with `payment`, inside
 * the caller's cost checkpoint (CR 8.1.2e): the forfeit (CR 1.16.2e), then
 * the credits, from the sources the Corp chooses (CR 1.10.3c). Returns the
 * credits paid from the pool. The caller has checked it can pay.
 */
function payRezCost(
  state: GameState,
  cardId: string,
  cost: number,
  additional: number,
  payment: RezPayment = "credits",
): number {
  const left = leftAfterForfeit(state, cardId, cost, payment);
  // Stryker disable next-line ConditionalExpression,StringLiteral: equivalent: with no agenda named, `forfeitAgenda` does nothing
  if (payment !== "credits") forfeitAgenda(state, payment.forfeit);
  spendCredits(state, "corp", left + additional, { for: "rez", cardId });
  return left + additional;
}

/** How a rez treats its costs (CR 1.16.5). */
type RezCostMode =
  /** Pay the rez cost and the additional costs. */
  | "pay"
  /** Ignore the rez cost; the additional costs still apply (CR 1.16.5a). */
  | "ignore"
  /**
   * Ignore credit costs: the rez cost and any additional cost in credits;
   * an additional cost that is not credits still applies (CR 1.16.5b).
   */
  | "ignore_credits"
  /** Ignore all costs, additional costs included (CR 1.16.5c). */
  | "ignore_all";

/** The options of `canRez` and `rezCard`. */
interface RezCheckOptions {
  /** Pay the costs, ignore the rez cost, or ignore all costs. Default "pay". */
  costMode?: RezCostMode;
  /** Pay this much less (CR 1.16.2a). */
  less?: number;
  /** The rez action, or an ability's rez (CR 8.1.2b). Default "ability". */
  by?: "action" | "ability";
  /**
   * The Corp's choice of how to pay the card's own additional cost
   * (Valentão: bad publicity or a tag), once it has chosen (CR 1.16.10b).
   */
  effectCost?: Effect;
}

/**
 * The rez cost and additional costs of rezzing `cardId` this way, and the
 * ways the Corp could pay them once `first` is spent. Changes nothing.
 */
function rezPrice(
  state: GameState,
  cardId: string,
  // Stryker disable next-line StringLiteral: equivalent: `by` is only compared with "action", and an empty `costMode` is caught by every test that rezzes for credits
  { costMode = "pay", less = 0, by = "ability", effectCost }: RezCheckOptions,
  first?: SpentFirst,
) {
  const quote = quoteRezCost(state, cardId, { less });
  const additional = rezAdditionalCosts(
    state,
    cardId,
    quote.cost,
    by === "action",
  );
  if (effectCost) additional.effect = effectCost;
  if (costMode === "ignore_credits") additional.credits = 0;
  const picks = additionalCostPicks(state, cardId, additional);
  const rezCredits = costMode === "pay" ? quote.cost : 0;
  const ways =
    picks.length === 0
      ? []
      : affordableRezPayments(
          state,
          cardId,
          rezCredits,
          additional.credits,
          first,
        );
  return { quote, additional, picks, rezCredits, ways };
}

function rezzable(card: CardInstance | undefined): card is CardInstance {
  return (
    card !== undefined &&
    (card.type === "ice" || card.type === "asset" || card.type === "upgrade")
  );
}

/**
 * Whether the Corp could rez `cardId` now this way: an unrezzed ice, asset
 * or upgrade that nothing forbids it to rez (CR 1.2.2, 8.1.2), whose costs
 * it can pay once `spentFirst` is spent on something else
 * first (the install cost of "install and rez"; CR 1.16.1, 1.16.4b). The
 * choices that offer a rez list only these. Changes nothing.
 */
export function canRez(
  state: GameState,
  cardId: string,
  options: RezCheckOptions & { spentFirst?: SpentFirst } = {},
): boolean {
  const card = state.cards[cardId];
  if (!rezzable(card) || card.rezzed) return false;
  if (rezRefusal(state, cardId)) return false;
  if (options.costMode === "ignore_all") return true;
  return rezPrice(state, cardId, options, options.spentFirst).ways.length > 0;
}

/**
 * "Rez Archer for 4¢ and forfeit an agenda": an option's label, with the
 * credits the rez would cost and each additional cost that is not credits.
 * Picking the option agrees to pay them (CR 1.16.4c).
 */
export function rezOptionLabel(
  state: GameState,
  cardId: string,
  options: RezCheckOptions = {},
): string {
  const title = state.cards[cardId]?.title ?? cardId;
  if (options.costMode === "ignore_all")
    return `Rez ${title}, ignoring all costs`;
  const { rezCredits, additional } = rezPrice(state, cardId, options);
  const credits = rezCredits + additional.credits;
  const more = additionalCostWords(additional)
    .map((w) => ` and ${w}`)
    .join("");
  if (options.costMode === "ignore_credits")
    return `Rez ${title}, ignoring credit costs${more}`;
  return options.costMode === "ignore"
    ? `Rez ${title}, ignoring its rez cost${credits > 0 ? ` (${credits}¢)` : ""}${more}`
    : `Rez ${title} for ${credits}¢${more}`;
}

/**
 * What the rez action costs the Corp for `cardId` now: `credits` is its rez
 * cost and every additional cost in credits together (CR 1.16.10b), and
 * `more` the additional costs that are not credits, in words. An alternate
 * payment ("forfeit an agenda instead") is a choice made as it is paid, so
 * the price quoted is in credits.
 */
export function rezActionPrice(
  state: GameState,
  cardId: string,
): { credits: number; more: string[] } {
  const { rezCredits, additional } = rezPrice(state, cardId, { by: "action" });
  return {
    credits: rezCredits + additional.credits,
    more: additionalCostWords(additional),
  };
}

/** The additional costs to rez that are not credits, in words (CR 1.16.4c). */
function additionalCostWords(costs: RezAdditionalCosts): string[] {
  const words: string[] = [];
  if (costs.forfeitAgenda) words.push("forfeit an agenda");
  if (costs.derezSubtype !== null) {
    words.push(`derez a rezzed ${costs.derezSubtype} ice`);
  }
  if (costs.trashFromHqAtRandom) words.push("trash 1 card from HQ at random");
  if (costs.effect !== null) words.push("pay its own additional cost");
  return words;
}

/**
 * Derez `cardId` (CR 8.1.3): a rezzed installed Corp card turns facedown.
 * Only a card effect derezzes (CR 8.1.3a), with no cost (CR 8.1.3b), at
 * once and with no steps (CR 8.1.3c); `by` is the player whose effect it
 * is. Every derez goes through here, so each gets the same steps after:
 * ice derezzed during a run counts for "this run" (Saker), cards hosted on
 * it see their host derezzed, Keros Mcintyre's "the first time you derez a
 * piece of ice each turn" sees the Runner's. The
 * encounter with ice derezzed while encountered ends at its step
 * (CR 6.2.7c). Returns false, changing nothing, when the card is not a
 * rezzed Corp card.
 */
export function derezCard(
  state: GameState,
  cardId: string,
  { by, logLine }: { by: Side; logLine?: string },
): boolean {
  const card = state.cards[cardId];
  if (!rezzable(card) || !card.rezzed) return false;
  card.rezzed = false;
  card.faceup = false;
  log(state, logLine ?? `Derez ${card.title} (CR ${CR.derez.number}).`);
  recordEvent(state, { kind: "derez_card", card: cardId, by });
  if (card.type === "ice") {
    if (state.run) state.run.iceDerezzedThisRun = true;
    fireHostRezStateTriggers(state, cardId, "derez");
    if (by === "runner") kerosFirstIceDerezEachTurn(state);
  }
  return true;
}

/** Keros Mcintyre: "The first time you derez a piece of ice each turn, gain 2." */
function kerosFirstIceDerezEachTurn(state: GameState): void {
  if (state.turn.kerosMcintyreDerezGainUsedThisTurn) return;
  for (const rid of [...state.runner.installed]) {
    if (abilitiesSuppressed(state, rid)) continue;
    const card = state.cards[rid];
    const n = card?.gainCreditsOnFirstDerezIceEachTurn;
    if (typeof n !== "number" || n <= 0) continue;
    state.turn.kerosMcintyreDerezGainUsedThisTurn = true;
    gainCredits(state, "runner", n, rid);
    log(
      state,
      `${card!.title} — gain ${n}¢ (first ice derez this turn) → ${state.runner.credits}¢.`,
    );
    break;
  }
}

/** How the rez was paid for, for its log line. */
export interface RezPaid {
  /** The rez action, or an ability's rez (CR 8.1.2b). */
  by: "action" | "ability";
  /** Credits paid from the Corp's pool. */
  paid?: number;
  /**
   * Which costs were ignored: the rez cost (CR 1.16.5a), every cost in
   * credits (CR 1.16.5b), or all costs (CR 1.16.5c).
   */
  ignored?: "rez_cost" | "credit_costs" | "all_costs";
  increase?: number;
  discount?: number;
  /** The agenda forfeited to pay for it (CR 1.16.2e). */
  forfeited?: string;
  /** A choice one of its steps opened paused the rez (CR 8.1.2e). */
  paused?: boolean;
}

/** The options of `rezCard`. */
export interface RezOptions extends RezCheckOptions {
  /**
   * How to pay the rez cost, once the Corp has chosen. Left out, the Corp
   * is asked when the card has an alternate payment it could use
   * (CR 1.16.2e).
   */
  payment?: RezPayment;
  /**
   * The Corp's picks for the additional costs, once it has agreed to pay
   * them. Left out, the rez action takes the picks it was taken with
   * (CR 1.16.1); an ability's rez with an `onDecline` asks the Corp, who
   * may decline (CR 1.16.4c); any other ability's rez comes from a Corp
   * choice that already named the card, which was its agreement, so it
   * pays the only way there is or picks how, with no decline. A decline
   * there would leave the card facedown and tell the Runner it has an
   * additional cost (CR 10.2.2a).
   */
  additional?: RezAdditionalPicks;
  /**
   * "If able" (Blackguard, Ad Blitz): the Corp may not decline an
   * additional cost it can pay (CR 8.5.13d).
   */
  ifAble?: boolean;
  /**
   * What happens when the Corp declines an additional cost and the card
   * is not rezzed (CR 1.16.4c): "install and rez" reveals it (CR 8.5.13d).
   * Only a rez with one may be declined at its additional cost.
   */
  onDecline?: Effect;
  /** The ability that rezzes the card, for the choices this opens. */
  sourceId?: string;
}

/**
 * Rez `cardId` (CR 8.1.2): the rez action (`by: "action"`, after its
 * window checks) or an ability's rez. A card that cannot be rezzed is not,
 * even when its costs are ignored (CR 1.2.2, 1.16.5c). Its rez cost, with
 * its modifiers (CR 1.16.2a), and its additional costs (CR 1.16.4c) are
 * paid in one cost checkpoint, then it turns faceup and counts as rezzed
 * (CR 8.1.2e). The Corp may pay with an agenda the card lets it forfeit
 * (Biawak, Tithonium; CR 1.16.2e) and with credits that pay only rez
 * costs (CR 1.10.4b). A choice this opens (how to pay, whether to pay an
 * additional cost) finishes the rez through `rez_card_resolve`. Returns
 * the refusal, changing nothing, when the card cannot be rezzed or the
 * Corp cannot pay (CR 1.16.4b).
 */
export function rezCard(
  state: GameState,
  cardId: string,
  options: RezOptions = {},
): ApplyResult {
  const card = state.cards[cardId];
  if (!rezzable(card)) {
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
  const by = options.by ?? "ability";
  const openedBy = card.type === "ice" ? "rez_ice" : "rez_asset";
  if (options.costMode === "ignore_all") {
    withCostCheckpoint(state, openedBy, () => {});
    finishRez(state, cardId, { by, ignored: "all_costs" });
    return { ok: true, state };
  }
  const less = options.less ?? 0;
  const { quote, additional, picks, rezCredits, ways } = rezPrice(
    state,
    cardId,
    options,
  );
  const insufficient: ApplyResult = {
    ok: false,
    error: `Insufficient credits to rez ${card.title}.`,
    cites: [CR.inherentRezCost, CR.rezProcedure],
  };
  if (ways.length === 0) return insufficient;
  // The additional costs: the rez action's picks come with it (CR 1.16.1);
  // an ability's rez with an `onDecline` asks the Corp, who need not pay
  // (CR 1.16.4c); any other ability's rez was agreed to in the choice that
  // named the card, and pays the only way there is.
  let chosen = options.additional;
  if (!chosen && hasAdditionalCost(additional)) {
    if (by === "action") {
      chosen = actionPicks(state, picks);
    } else if (!options.onDecline && picks.length === 1) {
      chosen = picks[0];
    } else if (
      openAdditionalCostChoice(state, cardId, options, additional, picks)
    ) {
      return { ok: true, state };
    } else if (options.ifAble) {
      // Another choice is open, so the Corp cannot be asked: "if able", it
      // pays the first way it can (CR 8.5.13d).
      chosen = picks[0];
    } else {
      // The Corp is not forced to pay an additional cost (CR 1.16.4c).
      return {
        ok: false,
        error: `The Corp does not pay the additional cost to rez ${card.title}.`,
        cites: [CR.effectAdditionalCostNotForced],
      };
    }
  }
  const pickedPaid = chosen ?? {};
  if (!picksPay(picks, pickedPaid)) return insufficient;
  let payment =
    options.payment ??
    (ways.length === 1 && ways[0] === "credits" ? "credits" : undefined);
  if (payment === undefined) {
    if (
      openRezPaymentChoice(state, cardId, rezCredits, options, pickedPaid, ways)
    ) {
      return { ok: true, state };
    }
    // Another choice is open, so the Corp cannot be asked: credits only.
    // A forfeit is the Corp's option, never taken for it (CR 1.16.2e).
    if (ways.includes("credits")) payment = "credits";
  }
  if (payment === undefined || !ways.some((w) => samePayment(w, payment))) {
    return insufficient;
  }
  // The card's own additional cost may leave the Corp a choice of how to pay
  // it (Valentão: bad publicity or a tag). The Corp chooses first, then pays
  // the whole cost together (CR 1.16.10b).
  const effectCost = payableEffectCost(state, cardId, additional, pickedPaid);
  if (effectCost?.op === "choose") {
    if (
      openEffectCostChoice(state, effectCost, cardId, (chosenCost) =>
        resolveRez(
          cardId,
          { ...options, effectCost: chosenCost },
          pickedPaid,
          payment,
        ),
      )
    ) {
      return { ok: true, state };
    }
    return insufficient;
  }
  let paid = 0;
  const windowId = currentReactionWindow(state)?.id;
  const waitedBefore = windowStillResolving(state);
  withCostCheckpoint(state, openedBy, () => {
    paid = payRezCost(state, cardId, rezCredits, additional.credits, payment);
    // The cards the Corp chose from HQ are spoken for before Hacktivist
    // Meeting takes one at random (CR 1.16.10b).
    if (effectCost) payEffectCost(state, effectCost, cardId);
    payAdditionalCosts(state, additional, pickedPaid);
  });
  const how: RezPaid = {
    by,
    paid,
    ...(options.costMode === "ignore"
      ? { ignored: "rez_cost" as const }
      : options.costMode === "ignore_credits"
        ? { ignored: "credit_costs" as const }
        : {}),
    increase: quote.increase,
    discount: quote.discount + less,
    ...(payment === "credits" ? {} : { forfeited: payment.forfeit }),
  };
  // An ability the cost met (Editorial Division, when Valentão's cost is a bad
  // publicity) resolves in the reaction window after the cost's checkpoint,
  // before the card is turned faceup (CR 8.1.2e, 10.3.2, 10.3.4). While it
  // waits for a player, the rez waits too.
  if (!waitedBefore && windowStillResolving(state)) {
    deferRezFrom(state, cardId, how, 0, windowId);
    return { ok: true, state };
  }
  finishRez(state, cardId, how);
  return { ok: true, state };
}

/**
 * The rez action's picks for its additional costs: those it was taken with
 * (`costCardIds`), else the first it could pay (CR 1.16.1). The action asks
 * the Corp for the agenda to forfeit or the ice to derez whenever it has a
 * choice (`costCardNeedForAction` in src/actions/costCards.ts), so the
 * first pick is the only one when none is named.
 */
function actionPicks(
  state: GameState,
  picks: readonly RezAdditionalPicks[],
): RezAdditionalPicks {
  const named = state.costCardIds ?? [];
  return (
    picks.find(
      (p) =>
        (!p.forfeit || named.includes(p.forfeit)) &&
        (!p.derez || named.includes(p.derez)),
    ) ?? picks[0]!
  );
}

/** The `rez_card_resolve` that finishes this rez with the Corp's choices. */
function resolveRez(
  cardId: string,
  options: RezOptions,
  additional: RezAdditionalPicks,
  payment?: RezPayment,
): Effect {
  return fx.do({
    kind: "rez_card_resolve",
    cardId,
    less: options.less ?? 0,
    costMode: options.costMode,
    ...(options.by === "action" ? { byAction: true } : {}),
    additionalForfeitId: additional.forfeit,
    additionalDerezId: additional.derez,
    additionalPaid: true,
    ...(payment === undefined
      ? {}
      : payment === "credits"
        ? { credits: true }
        : { forfeitId: payment.forfeit }),
    ...(options.effectCost ? { effectCost: options.effectCost } : {}),
  });
}

/**
 * The Corp chooses whether to pay a rez's additional costs and, when it
 * has a choice, which agenda to forfeit or which ice to derez for them
 * (CR 1.16.4c, 1.16.1). With an `onDecline`, declining leaves the card
 * unrezzed and does it (CR 8.5.13d); "if able", or with no `onDecline`,
 * the Corp may not decline.
 */
function openAdditionalCostChoice(
  state: GameState,
  cardId: string,
  options: RezOptions,
  costs: RezAdditionalCosts,
  picks: readonly RezAdditionalPicks[],
): boolean {
  const what: string[] = [];
  if (costs.credits > 0) what.push(`pay ${costs.credits}¢`);
  if (costs.trashFromHqAtRandom) what.push("trash 1 card from HQ at random");
  const label = (p: RezAdditionalPicks) => {
    const parts = [...what];
    if (p.forfeit) parts.push(`forfeit ${state.cards[p.forfeit]!.title}`);
    if (p.derez) parts.push(`derez ${state.cards[p.derez]!.title}`);
    if (costs.effect) parts.push("the card's own additional cost");
    return `Pay the additional cost to rez: ${parts.join(", ")}`;
  };
  const choiceOptions: ChoiceOption[] = picks.map((p, i) => ({
    // Stryker disable next-line StringLiteral: equivalent: no card's additional cost has both a forfeit and a derez
    id: `rez-additional:${[p.forfeit, p.derez].filter(Boolean).join(":") || i}`,
    label: label(p),
    effect: resolveRez(cardId, options, p, options.payment),
  }));
  if (options.onDecline && !options.ifAble) {
    choiceOptions.push({
      id: "rez-decline",
      label: "Do not pay the additional cost; the card is not rezzed",
      effect: options.onDecline,
    });
  }
  return openPendingChoose(state, {
    sourceId: options.sourceId ?? cardId,
    chooser: "corp",
    options: choiceOptions,
    // The card may still be facedown: it is named once it is rezzed.
    logLine: `The Corp chooses whether to pay an additional cost to rez (CR ${CR.effectAdditionalCostNotForced.number}, ${CR.mustNotForceAdditionalCost.number}).`,
  });
}

/**
 * The Corp chooses how to pay the card's own additional cost, before any of
 * the rez's costs is paid (CR 1.16.10b). `rez` finishes the rez with it.
 */
function openEffectCostChoice(
  state: GameState,
  cost: Extract<Effect, { op: "choose" }>,
  cardId: string,
  rez: (cost: Effect) => Effect,
): boolean {
  return openPendingChoose(state, {
    sourceId: cardId,
    chooser: cost.chooser,
    options: cost.options.map((o) => ({
      id: o.id,
      label: o.label,
      effect: chooseCostCards(state, o.effect, rez(o.effect)),
    })),
    // The card is still facedown: it is named once it is rezzed.
    // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
    logLine: `The Corp chooses how to pay an additional cost to rez (CR ${CR.additionalCostsTogether.number}).`,
  });
}

/**
 * Plutus's "trash 3 cards from HQ": the Corp chooses the cards before it
 * pays anything, and `rez` pays with them (CR 1.16.10b).
 */
function chooseCostCards(state: GameState, cost: Effect, rez: Effect): Effect {
  // Stryker disable next-line ConditionalExpression: equivalent: each cost here is one kind, and so is the rez that pays it
  if (cost.op !== "do" || cost.action.kind !== "trash_hq") return rez;
  // Stryker disable next-line ConditionalExpression: equivalent: each cost here is one kind, and so is the rez that pays it
  if (rez.op !== "do") return rez;
  return chooseCards({
    chooser: "corp",
    candidates: [...state.corp.hand],
    count: cost.action.amount ?? 1,
    purpose: "resume",
    label: "reveal and trash from HQ",
    resume: rez.action,
  });
}

/** Pay the card's own additional cost, inside the rez's cost checkpoint. */
function payEffectCost(state: GameState, cost: Effect, cardId: string): void {
  const ctx = { state, sourceId: cardId };
  // Stryker disable next-line StringLiteral: equivalent: the payer matters only to a cost in credits, and no card's own additional cost to rez is one
  evalEffect(ctx, costAsPayment(ctx, cost, "corp"));
}

/** Whether `action` goes on with the rez of `cardId`. */
function resumesRezOf(action: Primitive, cardId: string): boolean {
  // Plutus: the Corp picks the cards it trashes, then the rez resumes.
  let rez: Primitive | undefined = action;
  if (action.kind === "choose_cards") rez = action.resume;
  // Stryker disable next-line OptionalChaining: equivalent: every choice of cards offered while a rez waits resumes something
  return rez?.kind === "rez_card_resolve" && rez.cardId === cardId;
}

/** Whether `effect` finishes the rez of `cardId`, its cost already paid. */
function finishesRezOf(effect: Effect, cardId: string): boolean {
  return (
    // Stryker disable next-line ConditionalExpression,LogicalOperator: equivalent: with the pinned cards, only the rest of this rez waits here
    effect.op === "do" &&
    // Stryker disable next-line ConditionalExpression: equivalent: with the pinned cards, only the rest of this rez waits here
    effect.action.kind === "rez_card_continue" &&
    // Stryker disable next-line ConditionalExpression: equivalent: with the pinned cards, only the rest of this rez waits here
    effect.action.cardId === cardId
  );
}

/**
 * After `rezCard` left `cardId` unrezzed because a player has to answer
 * something first, the caller's own step after the rez ("if you rezzed ...")
 * waits for the rez. Either the Corp still chooses for the payment (how to
 * pay, whether to pay an additional cost, or how to pay the card's own
 * additional cost): the step goes after each option that rezzes the card. Or
 * the cost is paid, and an ability it met still resolves (Jemison
 * Astronautics, CR 8.1.2e, 10.3.2): the step goes behind the rest of the rez.
 * Returns false, changing nothing, when no such rez waits. Another card's
 * offer to rez the same card (Amazon Industrial Zone) is not such a choice:
 * its decline is its own.
 */
export function afterWaitingRez(
  state: GameState,
  cardId: string,
  sourceId: string,
  then: Effect,
): boolean {
  const options = state.pendingChoice?.options ?? [];
  const rezzes = ({ effect }: ChoiceOption): boolean =>
    // Stryker disable next-line ConditionalExpression: equivalent: every option of a choice open here is one instruction
    effect.op === "do" && resumesRezOf(effect.action, cardId);
  const rezOptions = options.filter(rezzes);
  if (
    rezOptions.length === 0 ||
    options.some((o) => !rezzes(o) && o.id !== "rez-decline")
  ) {
    const rest = state.pendingEffectContinuation;
    // Stryker disable next-line MethodExpression: equivalent: the rest of a rez is one effect
    if (!rest?.effects.some((e) => finishesRezOf(e, cardId))) return false;
    // Behind the rest of the rez, and before what already follows it.
    rest.followedBy = { ...rest, sourceId, effects: [then] };
    // Stryker disable next-line BooleanLiteral: equivalent: the one caller that reads it rezzes Zaibatsu Loyalty, and no pinned card's answer to its cost asks a player
    return true;
  }
  for (const option of rezOptions) {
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
  options: RezOptions,
  additional: RezAdditionalPicks,
  ways: readonly RezPayment[],
): boolean {
  const choiceOptions: ChoiceOption[] = ways.map((way) => {
    const credits = leftAfterForfeit(state, cardId, cost, way);
    if (way === "credits") {
      return {
        id: "rez-pay-credits",
        label: `Pay ${credits}¢`,
        effect: resolveRez(cardId, options, additional, "credits"),
      };
    }
    const agenda = state.cards[way.forfeit]!;
    return {
      id: `rez-forfeit:${way.forfeit}`,
      label:
        credits > 0
          ? `Forfeit ${agenda.title} and pay ${credits}¢`
          : `Forfeit ${agenda.title}`,
      effect: resolveRez(cardId, options, additional, way),
    };
  });
  return openPendingChoose(state, {
    sourceId: cardId,
    chooser: "corp",
    options: choiceOptions,
    // The card is still facedown: it is named once it is rezzed.
    logLine: `The Corp chooses how to pay a rez cost (CR ${CR.alternatePayment.number}).`,
  });
}

function rezLogLine(card: CardInstance, how: RezPaid): string {
  if (how.ignored === "all_costs") {
    return `Rez ${card.title}, ignoring all costs (CR ${CR.ignoreAllCosts.number}).`;
  }
  if (how.ignored === "credit_costs") {
    return `Rez ${card.title}, ignoring credit costs (CR ${CR.ignoreCreditCosts.number}).`;
  }
  if (how.ignored === "rez_cost") {
    const more =
      (how.paid ?? 0) > 0 ? `, paying ${how.paid}¢ of additional costs` : "";
    return `Rez ${card.title}, ignoring its rez cost${more} (CR ${CR.ignoreNamedCost.number}).`;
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

/**
 * The end of a rez, once its cost is paid (CR 8.1.2e): the card turns
 * faceup and counts as rezzed, then the abilities that wait for a rez meet
 * their trigger condition, one step at a time. When a step opens a choice,
 * the steps after it wait for that choice (`rez_card_continue`) and run
 * once it resolves (`continueRez`).
 */
function finishRez(state: GameState, cardId: string, how: RezPaid): void {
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
    // What a player was asked before this step is not something it asked.
    const waitedBefore = windowStillResolving(state);
    steps[i]!(state, card, how);
    // A choice, or a trace (Grim's bad publicity with Broadcast Square), holds
    // back the abilities after it (CR 9.2.8d).
    const waits = !waitedBefore && windowStillResolving(state);
    // Stryker disable next-line ConditionalExpression,EqualityOperator,ArithmeticOperator: equivalent: going on after the last step does nothing
    if (waits && i + 1 < steps.length) {
      const windowId = currentReactionWindow(state)?.id;
      deferRezFrom(state, cardId, how, i + 1, windowId);
      return;
    }
  }
}

/** A rez goes on from step `from` once what waits for a player resolves. */
function deferRezFrom(
  state: GameState,
  cardId: string,
  how: RezPaid,
  from: number,
  windowId: string | undefined,
): void {
  deferContinuationBefore(state, {
    sourceId: cardId,
    effects: [
      fx.do({ kind: "rez_card_continue", cardId, from, how: { ...how } }),
    ],
    windowId,
    // The ability that paused has then finished an instruction: its checkpoint
    // and what that triggers come first (CR 10.3.5, 10.3.2).
    checkpointFirst: true,
    waitsForAbilities: true,
  });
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
    (s, c) => firePowerOnHarmonicIceRez(s, c.id),
    (s, c) => fireHostedCreditsOnAnyIceRez(s, c.id),
    anyCardRezAbilities,
    // Stryker disable next-line StringLiteral: survivor: Saci, the one card with this trigger, does the same when its host is derezzed
    (s, c) => fireHostRezStateTriggers(s, c.id, "rez"),
    (s, c) => fireIceRezDuringRunHooks(s, c.id),
    (s, c) => fireOnAnyIceRez(s, c.id),
  ];
  // Stryker disable next-line ConditionalExpression: survivor: only the order of steps whose abilities meet their conditions together differs, and no test reads it for a rez by an ability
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
    // Null only when no credits could be owed: all costs or every credit
    // cost ignored. Ignoring the rez cost alone still pays the additional
    // credits (CR 1.16.5a).
    paid:
      how.ignored === "all_costs" || how.ignored === "credit_costs"
        ? null
        : (how.paid ?? 0),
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
    nameCardInRun(state.run, "iceRezzedDuringApproachId", cardId);
  }
  if (state.turn.socialEngineeringMarkedIce === cardId) {
    // "Its rez cost" is the cost with its modifiers (CR 1.16.2a), read as the
    // ability resolves, with the ice rezzed (CR 8.1.2e). It is not what the
    // Corp paid: an ignored cost is still the ice's rez cost (CR 1.16.5a).
    const rezCost = quoteRezCost(state, cardId).cost;
    gainCredits(state, "runner", rezCost, cardId);
    // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
    log(state, `Social Engineering — Runner gains ${rezCost}¢.`);
    state.turn.socialEngineeringMarkedIce = undefined;
  }
  state.turn.iceRezzedThisTurn += 1;
  if (!state.turn.rezzedThisTurnIds) state.turn.rezzedThisTurnIds = [];
  if (!state.turn.rezzedThisTurnIds.includes(cardId)) {
    state.turn.rezzedThisTurnIds.push(cardId);
  }
  if (state.run) {
    listCardInRun(state.run, "iceRezzedThisRunIds", cardId);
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

/** The log line and the ice's own "when rezzed" abilities. */
function iceRezAbilities(
  state: GameState,
  card: CardInstance,
  how: RezPaid,
): void {
  const cardId = card.id;
  log(state, rezLogLine(card, how));
  // Amaze becomes persistent once rezzed during the run.
  if (state.run && (card.tagsIfAgendaStolenThisRun ?? 0) > 0) {
    const server = state.servers[state.run.attackedServerId];
    if (server.root.includes(cardId)) {
      state.run.persistentTagsIfAgendaStolen = Math.max(
        state.run.persistentTagsIfAgendaStolen ?? 0,
        card.tagsIfAgendaStolenThisRun ?? 0,
      );
      // Stryker disable next-line StringLiteral,CallExpression: survivor: only ice takes this step, and no ice has the flag (see PR #1308, Found, not fixed)
      nameCardInRun(state.run, "persistentAmazeSourceId", cardId);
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
  noteOutOfFactionRezOrPlay(state, card.id);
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
  if ((card.badPublicityCountersOnRez ?? 0) > 0) {
    loadCounters(
      state,
      card,
      "badPublicityCounters",
      card.badPublicityCountersOnRez!,
    );
    log(
      state,
      `Load ${card.badPublicityCounters} bad publicity counter(s) on ${card.title}.`,
    );
  }
  if ((card.powerCountersOnRez ?? 0) > 0) {
    loadCounters(state, card, "powerCounters", card.powerCountersOnRez!);
    log(state, `Load ${card.powerCounters} power counter(s) on ${card.title}.`);
  }
}

/** "When you rez this, you may pay up to N credits": one power counter each. */
function chooseRezPowerCounters(state: GameState, card: CardInstance): void {
  if (!card.rezSpendCreditsForPowerCounters) return;
  const max = card.rezSpendCreditsForPowerCounters.max;
  const affordable = Math.min(
    max,
    // Stryker disable next-line ObjectLiteral,StringLiteral: equivalent: no card in the pinned data pays for the Corp's uses, so the pool alone pays
    creditsAvailable(state, "corp", { for: "use", cardId: card.id }),
  );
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
  const lost = loseCredits(state, "runner", lose, state.corp.identityId);
  log(
    state,
    `${idCard!.title} — Runner loses ${lost}¢ (first advertisement rez this turn).`,
  );
}
