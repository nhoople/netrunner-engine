/**
 * Which cards an ability can play (CR 1.16.4b, 8.6.3). The one rule every
 * "play a card" ability asks, both for what it offers and before it plays.
 */
import { canPayAll } from "../state/keywordsAndCredits/payability.js";
import { playCostParts } from "../state/keywordsAndCredits/playCosts.js";
import { playingCard } from "../state/keywordsAndCredits/creditSources.js";
import { runnerHeapLocked } from "../state/cardFlags/cardDeclarations.js";
import type { GameState } from "../state/types/game.js";
import { playRestrictionOk } from "./candidateClicks.js";

/**
 * Whether an ability can play this event or operation now: its play
 * restrictions are met (CR 9.3.3b) and its play cost, as modified, can be
 * paid with every additional cost at once (CR 1.16.2a, 1.16.10b).
 *
 * A card that cannot be played is not offered. For a search the rule says
 * so (CR 8.7.2b). For a card chosen from an open or hidden zone it is a
 * reading of CR 1.15.2b, which does not name costs.
 */
export function canPlayByAbility(
  state: GameState,
  cardId: string,
  opts: { ignoreAdditional?: boolean; ignoreAllCosts?: boolean } = {},
): boolean {
  const card = state.cards[cardId];
  if (card?.type !== "event" && card?.type !== "operation") return false;
  // A priority card is played only with the basic action (CR 1.11.4).
  if (card.playRequiresFirstClick) return false;
  if (state.runner.discardPile.includes(cardId) && runnerHeapLocked(state)) {
    return false;
  }
  return (
    playRestrictionOk(state, cardId) &&
    // "Ignoring all costs" leaves nothing to pay (CR 1.16.5c).
    (opts.ignoreAllCosts === true ||
      canPayAll(
        state,
        card.side,
        playCostParts(state, card, opts),
        playingCard(cardId),
      ))
  );
}
