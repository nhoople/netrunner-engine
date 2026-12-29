import type { GameState } from "../types/game.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";

/**
 * The Runner's link value: the base link printed on their identity, plus the
 * link their installed cards produce (CR 2.9.1, 2.9.2, 10.7.1). The one place
 * that counts it, each time it is asked, so a card that is turned facedown or
 * faceup, or loses its abilities, counts at once.
 *
 * Base link is not an ability: an identity that loses its abilities (Cerebral
 * Static) keeps it. A facedown installed card has no abilities to give any
 * (CR 8.1.4a).
 */
export function runnerLink(state: GameState): number {
  let link = state.cards[state.runner.identityId]?.link ?? 0;
  for (const id of state.runner.installed) {
    if (!abilitiesSuppressed(state, id)) link += state.cards[id]?.link ?? 0;
  }
  return link;
}
