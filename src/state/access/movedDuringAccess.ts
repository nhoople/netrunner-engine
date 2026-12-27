import type { GameState } from "../types/game.js";

/**
 * The card being accessed has moved to another location since its access
 * began, so the access has ended (CR 7.1.7): NBN: Reality Plus draws the
 * Snare! the Runner is accessing.
 *
 * Where the access began is in the note `accessCard` writes (the last one,
 * since a card can be accessed twice). A note that follows the card into play
 * (`noteAccessedCardFollowed`) is not where an access began, so a card
 * installed while it is accessed has still moved.
 */
export function accessedCardMoved(state: GameState, cardId: string): boolean {
  // Stryker disable next-line ArrayDeclaration: equivalent: a made-up entry names no card
  const notes = state.run!.accessedCardZones ?? [];
  // An access inside this one is over before anyone asks, so the last note is
  // this card's.
  const began = notes.filter((n) => !n.followed).at(-1);
  return began !== undefined && began.zone !== state.cards[cardId]!.zone;
}
