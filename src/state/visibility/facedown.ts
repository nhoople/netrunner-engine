/**
 * A facedown installed Runner card has no characteristics: no name, card
 * type, subtypes, cost, faction or influence, and its abilities are not
 * active (CR 8.1.4a). Facedown cards in play are hidden information
 * (CR 10.2.2a), so an effect that reads a card's type, subtype, cost,
 * faction or name never reads it off a facedown one: not to offer it, not
 * to count it, not to name it.
 *
 * The one check for that. Its abilities being off is read through the same
 * test, by `abilitiesSuppressed` (`continuous/abilities.ts`). Readers that
 * still test `faceup` themselves move onto this check in FX-hidden-sweep-1b,
 * 1c and 1d.
 */
import { facedownInstalledRunnerCard } from "../continuous/active.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";

/** Whether `cardId` has no characteristics now (CR 8.1.4a). */
export function hasNoCharacteristics(
  state: GameState,
  cardId: string,
): boolean {
  return facedownInstalledRunnerCard(state, cardId);
}

/**
 * The card, to read its characteristics from; undefined when it has none
 * (CR 8.1.4a) or is not in the game.
 */
export function withCharacteristics(
  state: GameState,
  cardId: string,
): CardInstance | undefined {
  if (hasNoCharacteristics(state, cardId)) return undefined;
  return state.cards[cardId];
}
