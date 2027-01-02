/** Credits hosted on the source of a resolving ability (CR 9.5.5). */
import { removeCounters } from "../counters/counters.js";
import type { GameState } from "../types/game.js";

/**
 * The credits hosted on the source of a resolving ability. The ones its own
 * [trash] cost set aside still count as hosted for it (CR 9.5.5).
 */
export function creditsOnSource(state: GameState, sourceId: string): number {
  const aside = state.resolvingSetAsideCredits;
  if (aside?.sourceId === sourceId) return aside.count;
  // Stryker disable next-line OptionalChaining: equivalent: the source of a resolving ability is always in state.cards
  return state.cards[sourceId]?.hostedCredits ?? 0;
}

/**
 * Take up to `amount` of those credits off the source and return how many
 * came off. The caller gives them to a player.
 */
export function removeCreditsFromSource(
  state: GameState,
  sourceId: string,
  amount: number,
): number {
  const have = creditsOnSource(state, sourceId);
  const taken = Math.min(amount, have);
  const aside = state.resolvingSetAsideCredits;
  if (aside?.sourceId === sourceId) aside.count = have - taken;
  else removeCounters(state, sourceId, "credit", taken);
  return taken;
}
