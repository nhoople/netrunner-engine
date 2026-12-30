/** Recurring credits (CR 1.10.5): how many a card's "N{recurring}" stands for now, and the only places they are put on it: when the card becomes active, at the refill each turn, and when an effect replaces a spent one. Spending them is `spendCredits.ts`. */
import { runnerLink } from "./link.js";
import type { GameState } from "../types/game.js";
import type { CardInstance } from "../types/card.js";
import type { Side } from "../types/shared.js";
import { isCardActive } from "../continuous/active.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import { CR } from "../../timing/labels.js";

/** The N of the card's "N{recurring}" as it stands now; most cards print a number, four count something. */
function printedNumber(state: GameState, card: CardInstance): number {
  if (card.recurringCreditsMaxEqualsRunnerLink) return runnerLink(state);
  if (card.recurringCreditsMaxEqualsVirusCounters) {
    return card.virusCounters ?? 0;
  }
  if (card.recurringCreditsMaxEqualsRemoteServers) {
    return Object.keys(state.servers).filter((id) => id.startsWith("remote"))
      .length;
  }
  if (card.recurringCreditsMaxEqualsIceProtectingHq) {
    return state.servers.hq!.ice.length;
  }
  return card.recurringCreditsMax ?? 0;
}

/**
 * How many credits the card's recurring credit ability places now: 0 for a
 * card without one, an inactive card (CR 9.1.7) and a card that has lost its
 * abilities (CR 9.1.9a).
 */
function recurringNumber(state: GameState, card: CardInstance): number {
  return isCardActive(state, card.id) && !abilitiesSuppressed(state, card.id)
    ? printedNumber(state, card)
    : 0;
}

/**
 * The card has just become active: place N credits on it (CR 1.10.5a,
 * 1.10.5b), on top of any it still holds. Only the refill each turn counts
 * the credits already there.
 */
export function placeRecurringCredits(state: GameState, cardId: string): void {
  const card = state.cards[cardId]!;
  const number = recurringNumber(state, card);
  if (number === 0) return;
  card.recurringCredits = (card.recurringCredits ?? 0) + number;
}

/**
 * Before the abilities of `side`'s turn beginning: each of its active cards
 * with fewer than N credits gets credits up to N (CR 1.10.5a, 1.10.5c). A
 * card with more keeps them (CR 1.10.5d).
 */
export function refillRecurringCredits(state: GameState, side: Side): void {
  const refilled: string[] = [];
  for (const card of Object.values(state.cards)) {
    if (card.side !== side) continue;
    const number = recurringNumber(state, card);
    if ((card.recurringCredits ?? 0) >= number) continue;
    card.recurringCreditsSpent = 0;
    card.recurringCredits = number;
    // Stryker disable next-line CallExpression: log line only; tests check state, not the log (log-reading baseline)
    refilled.push(card.title);
  }
  // Stryker disable all: log line only; tests check state, not the log (log-reading baseline)
  if (refilled.length === 0) return;
  log(
    state,
    `Recurring credits are refilled on ${refilled.join(", ")} (CR ${CR.recurringCredits.number}).`,
  );
}
// Stryker restore all

/**
 * The cards with a spent recurring credit that can be replaced (Mirror): any
 * active card of either side that has room under its number (CR 1.10.5a).
 */
export function cardsWithSpentRecurringCredit(
  state: GameState,
): CardInstance[] {
  return Object.values(state.cards).filter(
    (card) =>
      (card.recurringCreditsSpent ?? 0) > 0 &&
      (card.recurringCredits ?? 0) < recurringNumber(state, card),
  );
}

/** Replace 1 spent recurring credit on the card (Mirror). */
export function replaceSpentRecurringCredit(card: CardInstance): void {
  card.recurringCredits = (card.recurringCredits ?? 0) + 1;
  card.recurringCreditsSpent = (card.recurringCreditsSpent ?? 0) - 1;
}
