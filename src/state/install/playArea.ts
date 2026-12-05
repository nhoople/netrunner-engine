/**
 * The card being installed, for both sides (CR 8.5.16a): from the first
 * step of an install until it lands, the card is in the play area, faceup
 * or facedown as it will be once installed. It is not yet installed or
 * active (CR 8.5.16a), and it is no longer in HQ, the grip, the heap or
 * wherever it came from.
 *
 * Both install procedures (`installCorp.ts`, `installRunner.ts`) place the
 * card here at step 8.5.16a and move it on to its install location at
 * 8.5.16e. When an install pauses for a choice (the destination, the cards
 * trashed first, X), the card waits here, so each seat's view shows it in
 * the play area and not in the zone it came from: a facedown card shows
 * only that a card is being installed (CR 10.2.2a), a faceup one shows the
 * card (CR 10.2.3b). An install that does not happen (declined, refused,
 * no destination) puts the card back where it was (CR 8.5.14).
 *
 * `GameState.cardBeingInstalled` names the card and where it came from;
 * only this module writes it.
 */
import { hostCard, unhostCard } from "../hostingAndTrash/host.js";
import { removeCardFromCurrentZone } from "../turnAndActions/scoring.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type { ZoneId } from "../types/shared.js";
import { cardsInZone, moveCard } from "../zones.js";

/** The play-area zone of `card`'s side. */
function playAreaOf(card: CardInstance): ZoneId {
  return card.side === "corp" ? "corp:play-area" : "runner:play-area";
}

/** True while `cardId` waits in the play area to be installed. */
export function isBeingInstalled(state: GameState, cardId: string): boolean {
  const held = state.cardBeingInstalled;
  return Boolean(
    held &&
    held.cardId === cardId &&
    state.cards[cardId]?.zone === playAreaOf(state.cards[cardId]),
  );
}

/**
 * The zone `cardId` is installed from: where it was before step 8.5.16a
 * when it already waits in the play area, otherwise where it is.
 */
export function installSourceZone(
  state: GameState,
  cardId: string,
): ZoneId | undefined {
  if (isBeingInstalled(state, cardId)) return state.cardBeingInstalled!.from;
  return state.cards[cardId]?.zone;
}

/**
 * Step 8.5.16a: put `cardId` in its side's play area with the face it will
 * have once installed, remembering where it came from. A card already
 * waiting there only takes the face (BANGUN's face is declared with the
 * destination, CR 8.5.16b). False when the card cannot leave its zone
 * (a locked heap), and nothing changes.
 */
export function placeInPlayArea(
  state: GameState,
  cardId: string,
  faceup: boolean,
): boolean {
  const card = state.cards[cardId];
  if (!card) return false;
  if (!isBeingInstalled(state, cardId)) {
    const from = card.zone;
    const index = cardsInZone(state, from).indexOf(cardId);
    const wasFaceup = Boolean(card.faceup);
    const hostId = card.hostId;
    const setAsideGroupId = card.setAsideGroupId;
    if (!removeCardFromCurrentZone(state, cardId)) return false;
    if (hostId) unhostCard(state, cardId);
    if (!moveCard(state, cardId, playAreaOf(card))) return false;
    // A card leaving a set-aside group is no longer grouped (CR 4.8.7).
    card.setAsideGroupId = undefined;
    state.cardBeingInstalled = {
      cardId,
      from,
      index,
      faceup: wasFaceup,
      ...(hostId ? { hostId } : {}),
      ...(setAsideGroupId ? { setAsideGroupId } : {}),
    };
  }
  card.faceup = faceup;
  return true;
}

/**
 * Step 8.5.16e: the card has left the play area for its install location;
 * it is no longer being installed.
 */
export function landedFromPlayArea(state: GameState, cardId: string): void {
  if (state.cardBeingInstalled?.cardId === cardId) {
    state.cardBeingInstalled = null;
  }
}

/**
 * The install does not happen (declined, refused, or no destination can
 * be used): the card goes back where it was, with the face it had there
 * (CR 8.5.14). Nothing happens when `cardId` is not waiting.
 */
export function returnFromPlayArea(state: GameState, cardId: string): void {
  const held = state.cardBeingInstalled;
  if (!held || held.cardId !== cardId) return;
  state.cardBeingInstalled = null;
  const card = state.cards[cardId];
  if (!card || card.zone !== playAreaOf(card)) return;
  if (held.hostId && held.from === `hosted:${held.hostId}`) {
    hostCard(state, cardId, held.hostId);
  } else if (!moveCard(state, cardId, held.from, { index: held.index })) {
    return;
  }
  card.faceup = held.faceup;
  // Back in its set-aside group, as before (CR 4.8.7).
  if (held.setAsideGroupId) card.setAsideGroupId = held.setAsideGroupId;
}
