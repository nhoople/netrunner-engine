/**
 * The trash-first step of a Corp install, shared by installs made by an
 * ability (`install_corp_card`) and by the basic install action.
 *
 * Which cards in a root the Corp may or must trash first follows the card's
 * type: an asset or agenda must trash the asset or agenda there, a region
 * the region, an upgrade nothing (CR 8.5.6a). While the Runner cannot see
 * the card, the steps of the install may not show that type (CR 10.2.2a).
 * So for such a card going to a root that holds a card, the Corp always
 * says what to trash first, the cards that must go are on offer with the
 * others, and the Corp picks them itself.
 */
import {
  corpInstallEntersFaceup,
  likeCardsAtDestination,
} from "../../state/install/installCorp.js";
import type { GameState } from "../../state/types/game.js";
import type { ServerId } from "../../state/types/servers.js";
import { canSeeCard } from "../../state/visibility/seatVisibility.js";
import { openToOpponent } from "../triggers/chooseCards.js";

/**
 * Whether the Runner cannot see `cardId` where it is now: not faceup,
 * rezzed or being revealed. An agenda in a score area, or a faceup card set
 * aside, is open to both players (CR 10.2.3a), so any card a spectator can
 * see counts as open. HQ and R&D hold only hidden cards (CR 10.2.2a).
 */
export function hiddenFromRunnerNow(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card || card.revealing) return false;
  if (openToOpponent(state, cardId)) return false;
  if (card.zone === "corp:hq" || card.zone === "corp:rd") return true;
  return !canSeeCard(state, cardId, "spectator");
}

/**
 * Whether the Runner cannot see `cardId` while it installs: it is hidden
 * now (`hiddenFromRunnerNow`), and it does not enter play faceup. A card
 * installed faceup is placed faceup at step 8.5.16a, before its destination
 * is declared and cards are trashed, so those steps are open (CR 8.5.16a,
 * 10.2.3b). `faceup` is the face the Corp declared for this install
 * (BANGUN), if any. An install that cannot take place never reaches step
 * 8.5.16a (CR 8.5.14): there, use `hiddenFromRunnerNow`.
 */
export function installHiddenFromRunner(
  state: GameState,
  cardId: string,
  faceup = false,
): boolean {
  if (!hiddenFromRunnerNow(state, cardId)) return false;
  return !corpInstallEntersFaceup(state, cardId, faceup);
}

/**
 * Whether the Corp is always asked what to trash first when installing
 * `cardId` at `serverId`: the card is hidden (`installHiddenFromRunner`),
 * not ice, and the root holds a card (CR 8.5.6a, 10.2.2a). Ice has nothing
 * that must go (CR 8.5.6b), and whether a card is ice shows once its
 * destination is declared (CR 8.5.16b).
 */
export function asksWhatToTrashFirst(
  state: GameState,
  cardId: string,
  serverId: string,
  hidden: boolean,
): boolean {
  if (!hidden || state.cards[cardId]?.type === "ice") return false;
  return (state.servers[serverId as ServerId]?.root.length ?? 0) > 0;
}

/**
 * The cards on offer when the Corp says what to trash before installing
 * `cardId` at `serverId` (CR 8.5.6, 8.5.16c). `optional`: those it may keep.
 * `must`: for a hidden card, those the rules trash anyway, which the Corp
 * picks itself before it may stop; for a card the Runner can see, none, as
 * the install trashes them without asking. `candidates` is both.
 */
export function installTrashPick(
  state: GameState,
  cardId: string,
  serverId: string,
  hidden: boolean,
): { candidates: string[]; must: string[]; optional: string[] } {
  if (!state.servers[serverId as ServerId]) {
    return { candidates: [], must: [], optional: [] };
  }
  const like = likeCardsAtDestination(state, cardId, serverId as ServerId);
  // Any of the ice can go (CR 8.5.6b). The Runner's position is an element
  // of the path (CR 6.2.6), and trashing the ice they are approaching or
  // encountering ends that approach or encounter (CR 8.5.10).
  const optional = like.may.filter((id) => !like.must.includes(id));
  const must = hidden ? like.must : [];
  return { candidates: [...must, ...optional], must, optional };
}
