import type { GameState } from "../types/game.js";

/**
 * The zone the card was in when this access began, from the note
 * `accessCard` writes (the last one, since a card can be accessed twice).
 * A note that follows the card into play (`noteAccessedCardFollowed`) is
 * not where an access began, so a card installed while it is accessed has
 * still moved (CR 7.1.7).
 */
function accessedFromZone(
  state: GameState,
  cardId: string,
): string | undefined {
  const notes = state.run?.accessedCardZones ?? [];
  for (let i = notes.length - 1; i >= 0; i--) {
    const note = notes[i]!;
    if (note.cardId === cardId && !note.followed) return note.zone;
  }
  return undefined;
}

/**
 * The card being accessed has moved to another location since its access
 * began, so the access has ended (CR 7.1.7): NBN: Reality Plus draws the
 * Snare! the Runner is accessing.
 */
export function accessedCardMoved(state: GameState): boolean {
  const id = state.run?.accessingCardId;
  if (!id) return false;
  const card = state.cards[id];
  if (!card) return true;
  const from = accessedFromZone(state, id);
  return from !== undefined && from !== card.zone;
}
