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

/**
 * Turn `card` faceup and mark it in play, without a rez. Not "active": an
 * agenda in the Runner's score area is faceup but inactive (CR 1.8.3a). A
 * Runner card is only turned faceup: it is never rezzed (CR 8.1.4f).
 */
export function markFaceupWithoutRez(card: CardInstance): void {
  card.faceup = true;
  if (card.side === "corp") card.rezzed = true;
}

/**
 * Mark `card` not rezzed as it moves to a zone where it is not an installed
 * rezzed card: out of play (trashed, added to HQ or R&D, uninstalled,
 * removed from the game), hosted from HQ or Archives, or into play as a new
 * object (installed or swapped in unrezzed, CR 8.8.4a). This is not a derez:
 * only a card effect derezzes, and through `derezCard` (CR 8.1.3, 8.1.3a).
 * A card that leaves play is a new object with no memory of its rez
 * (CR 1.12.1). Its face is the caller's to set.
 */
export function markNotRezzed(card: CardInstance): void {
  card.rezzed = false;
}
