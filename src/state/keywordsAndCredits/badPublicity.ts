/**
 * Bad publicity (CR 10.6): the one place that takes, removes, hosts and counts
 * it. `corp.badPublicity` changes only here, so every way to take or remove it
 * meets the same abilities (`procedure-write-guard.test.ts` keeps it so). The
 * functions only record which conditions were met; the checkpoint after the
 * instruction makes those abilities pending together (CR 9.2.8b, 10.3.1a).
 */
import { placeCounters, removeCounters } from "../counters/counters.js";
import { recountBadPublicitySubs } from "../continuous/badPublicitySubs.js";
import {
  abilitiesSuppressed,
  installedAbilitiesActive,
} from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import { noteInlineConditional } from "../triggers/inlineConditionalHooks.js";
import { noteStoredConditionals } from "../triggers/storedConditionalHooks.js";
import { fireWouldTakeBadPublicity } from "../triggers/storedTriggers.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import { CR } from "../../timing/labels.js";

/**
 * The bad publicity the Corp has that can be removed or moved. Bad publicity a
 * card only says they have is not a counter (CR 1.9.4): count it with
 * `badPublicityConsidered`.
 */
export function badPublicityCounters(state: GameState): number {
  return state.corp.badPublicity ?? 0;
}

/**
 * How much bad publicity the Corp has, for anything that counts it or asks if
 * they have any: their counters and what an active card says they have besides
 * (Corporate Scandal, CR 1.9.4, 10.6.1).
 */
export function badPublicityConsidered(state: GameState): number {
  let n = badPublicityCounters(state);
  for (const id of [...state.runner.playArea, ...state.corp.playArea]) {
    if (abilitiesSuppressed(state, id)) continue;
    n += state.cards[id]!.corpAdditionalBadPublicity ?? 0;
  }
  return n;
}

/** Every change to the Corp's bad publicity. What counts it is counted again. */
function changeBadPublicity(state: GameState, by: number): void {
  state.corp.badPublicity = badPublicityCounters(state) + by;
  recountBadPublicitySubs(state);
}

export type TakeBadPublicityOptions = {
  /** Taken as a cost: no interrupt opens a window on it (CR 1.16.1a). */
  asCost?: boolean;
  /** The interrupts on this bad publicity have had their turn (CR 9.9.2a, 9.9.7d). */
  interruptsDone?: boolean;
  /** The card whose ability gives it: "taken this way" is counted for that card. */
  givenBy?: string;
};

/**
 * The Corp takes bad publicity, whoever gives it (CR 10.6.1). "Whenever you
 * would take bad publicity" comes first (CR 9.9.4); if that opens a trace, its
 * result says whether the bad publicity is taken.
 */
export function takeBadPublicity(
  state: GameState,
  amount: number,
  options: TakeBadPublicityOptions = {},
): void {
  countTakenThisWay(state, options.givenBy, 0);
  // An amount of 0 or less does not happen (CR 9.12.2b).
  if (amount <= 0) return;
  // A cost is taken with no trace from Broadcast Square. CR 1.16.1b does not
  // say what happens to a cost that an interrupt only might prevent: this is
  // the reading taken, not the rule's words.
  if (
    !options.asCost &&
    !options.interruptsDone &&
    fireWouldTakeBadPublicity(state, amount, options.givenBy)
  ) {
    return;
  }
  changeBadPublicity(state, amount);
  countTakenThisWay(state, options.givenBy, amount);
  log(
    state,
    `Corp takes ${amount} bad publicity → ${state.corp.badPublicity} (CR ${CR.badPublicity.number}).`,
  );
  noteBadPublicityTaken(state);
}

/**
 * "Taken this way" is what the card's own instruction gave (CR 9.12.2c), so a
 * take that another card causes before the count is read leaves it alone.
 */
function countTakenThisWay(
  state: GameState,
  givenBy: string | undefined,
  amount: number,
): void {
  // Stryker disable next-line ConditionalExpression: equivalent: the count would be kept under a name no card has
  if (givenBy === undefined) return;
  state.turn.badPublicityTakenThisWay = {
    ...state.turn.badPublicityTakenThisWay,
    [givenBy]: amount,
  };
}

/** The abilities that a take of 1 or more bad publicity meets. */
function noteBadPublicityTaken(state: GameState): void {
  // "The first time each turn" counts one from before the card was there or
  // active (CR 9.6.5c). The count also tells two takes apart (CR 9.6.4b).
  state.turn.badPublicityTakesThisTurn += 1;
  const times = state.turn.badPublicityTakesThisTurn;
  const identity = state.cards[state.corp.identityId]!;
  // Stryker disable next-line ConditionalExpression: equivalent: the checkpoint asks again, and no card gives abilities back before it
  if (!abilitiesSuppressed(state, identity.id)) {
    const gain = identity.gainCreditsOnEachBadPublicityTake ?? 0;
    if (gain > 0) {
      noteInlineConditional(state, {
        cardId: identity.id,
        // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and no card has another of this sort
        abilityKey: "gain-credits-on-each-bad-publicity-take",
        controller: "corp",
        // Stryker disable next-line BooleanLiteral: equivalent: nothing reads whether a waiting ability is mandatory
        mandatory: true,
        effect: {
          op: "do",
          action: {
            kind: "gain_credits",
            // Stryker disable next-line StringLiteral: equivalent: with no side named, the gain goes to the identity's own side, the Corp
            side: "corp",
            amount: gain,
          },
        },
        logLine: `${identity.title} becomes pending — the Corp took bad publicity (time ${times} this turn).`,
      });
    }
    if (times === 1 && identity.onFirstBadPublicityTakeEachTurn) {
      noteStoredConditionals(state, [
        {
          // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and no card has another of this sort
          abilityKey: "on-first-bad-publicity-take",
          sourceId: identity.id,
          controller: "corp",
          // Stryker disable next-line BooleanLiteral: equivalent: nothing reads whether a waiting ability is mandatory
          mandatory: true,
          effectKey: "onFirstBadPublicityTakeEachTurn",
          // Stryker disable next-line StringLiteral: log line only; tests check state, not the log (log-reading baseline)
          logLine: `${identity.title} becomes pending — first bad publicity take this turn.`,
        },
      ]);
    }
  }
  // Stryker disable MethodExpression,ConditionalExpression,LogicalOperator: equivalent: the checkpoint asks again, and a mark with no effect does nothing
  const met = state.runner.installed.filter(
    (id) =>
      state.cards[id]!.onEachCorpBadPublicityTake &&
      !abilitiesSuppressed(state, id),
  );
  // Stryker restore MethodExpression,ConditionalExpression,LogicalOperator
  noteStoredConditionals(
    state,
    met.map((id) => ({
      // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and no card has another of this sort
      abilityKey: "on-each-corp-bad-publicity-take",
      sourceId: id,
      controller: "runner" as const,
      // Stryker disable next-line BooleanLiteral: equivalent: nothing reads whether a waiting ability is mandatory
      mandatory: true,
      effectKey: "onEachCorpBadPublicityTake" as const,
      logLine: `${state.cards[id]!.title} becomes pending — the Corp took bad publicity (time ${times} this turn).`,
    })),
  );
}

/**
 * Remove bad publicity the Corp has, as much as there is (CR 1.2.4). Returns
 * how much was removed.
 */
export function removeBadPublicity(state: GameState, amount: number): number {
  const removed = Math.max(0, Math.min(amount, badPublicityCounters(state)));
  changeBadPublicity(state, -removed);
  // Stryker disable next-line ConditionalExpression: equivalent: with none removed it would only write a log line
  if (removed === 0) return 0;
  log(
    state,
    `Corp removes ${removed} bad publicity → ${state.corp.badPublicity} (CR ${CR.badPublicity.number}).`,
  );
  return removed;
}

/** Move the Corp's bad publicity onto a card, as much as there is. */
export function hostBadPublicity(
  state: GameState,
  card: CardInstance,
  amount: number,
): void {
  const hosted = Math.max(0, Math.min(amount, badPublicityCounters(state)));
  // Stryker disable next-line ConditionalExpression: equivalent: with none to move it would only write a log line
  if (hosted === 0) return;
  changeBadPublicity(state, -hosted);
  placeCounters(state, card.id, "bad_publicity", hosted);
  log(
    state,
    `Host ${hosted} bad publicity on ${card.title} → hosted ${card.badPublicityCounters}; player BP ${state.corp.badPublicity}.`,
  );
}

/** The Corp takes bad publicity hosted on a card, as much as there is. */
export function takeHostedBadPublicity(
  state: GameState,
  card: CardInstance,
  amount: number,
): void {
  const have = card.badPublicityCounters ?? 0;
  const taken = Math.max(0, Math.min(amount, have));
  // Stryker disable next-line ConditionalExpression: equivalent: with none hosted it would only write a log line
  if (taken === 0) return;
  removeCounters(state, card.id, "bad_publicity", taken);
  log(state, `Take ${taken} bad publicity hosted on ${card.title}.`);
  takeBadPublicity(state, taken);
}

/**
 * Luana Campos: "When this asset would be uninstalled, take all hosted bad
 * publicity." If she is blanked as she leaves, that is ignored and her
 * counters go to the bank with the rest of what she hosted (CR 1.13.13). Her
 * ability is an interrupt (CR 9.6.8b), but the uninstall here does not wait
 * for one: the Corp takes the bad publicity in the reaction window right after
 * she leaves, with nothing in between.
 */
export function noteHostedBadPublicityTakenOnUninstall(
  state: GameState,
  cardId: string,
): void {
  const card = state.cards[cardId];
  const amount = card?.badPublicityCounters ?? 0;
  if (!card?.returnHostedBadPublicityOnUninstall) return;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: taking 0 does nothing (CR 9.12.2b)
  if (amount <= 0) return;
  if (!installedAbilitiesActive(state, cardId)) return;
  removeCounters(state, cardId, "bad_publicity", "all");
  noteInlineConditional(state, {
    cardId,
    // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and no card has another of this sort
    abilityKey: "take-hosted-bad-publicity-on-uninstall",
    controller: "corp",
    // Stryker disable next-line BooleanLiteral: equivalent: nothing reads whether a waiting ability is mandatory
    mandatory: true,
    effect: { op: "do", action: { kind: "give_bad_publicity", amount } },
    // Stryker disable next-line StringLiteral: log line only; tests check state, not the log (log-reading baseline)
    logLine: `${card.title} becomes pending — it is uninstalled with ${amount} bad publicity hosted.`,
    independentOfSource: true,
  });
  // Uninstalled by a checkpoint (a second unique Luana Campos, CR 10.3.1d), it
  // is marked by a further checkpoint that follows at once (CR 10.3.1a).
  state.turn.checkpointTrashNoted = true;
}

/**
 * The Corp starts the game with bad publicity an identity gives them. They do
 * not take it, so it meets no ability (CR 1.6.1a).
 */
export function startWithBadPublicity(
  state: GameState,
  identity: CardInstance,
  amount: number,
): void {
  changeBadPublicity(state, amount);
  log(
    state,
    `${identity.title} — the Corp starts with ${amount} bad publicity.`,
  );
}
