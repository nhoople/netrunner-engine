/**
 * A card that is faceup but never rezzed: agendas and counters are neither
 * rezzed nor unrezzed (CR 8.1.1). An agenda added to a score area (it
 * cannot be rezzed, CR 8.1.2c; active in the Corp's score area, inactive in
 * the Runner's, CR 1.8.3a, 3.2.3) or a card turned into a hosted counter
 * (CR 10.1.4, 1.9.5j). The engine's `rezzed` flag also marks such a card
 * faceup-and-in-play, so it is set here, apart from the rez procedure
 * (`rezCard`): no rez cost, no checkpoint, no "when rezzed" abilities.
 * Whether the card is active is `isCardActive`'s, which reads its zone.
 */
import type { CardInstance } from "../types/card.js";

/** Turn `card` faceup and mark it in play, without a rez. */
export function markActiveWithoutRez(card: CardInstance): void {
  card.faceup = true;
  card.rezzed = true;
}
