/**
 * The trash-first step of a Corp install, shared by installs made by an
 * ability (`install_corp_card`) and by the basic install action.
 *
 * Which cards in a root the Corp may or must trash first follows the card's
 * type: an asset or agenda must trash the asset or agenda there, a region
 * the region, an upgrade nothing (CR 8.5.6a). While the Runner cannot see
 * the card, the steps of the install may not show that type (CR 10.2.2a).
 * Nor may they show the type of a facedown card in the root. So for such a
 * card going to a root that holds a card, or any card going to a root that
 * holds a facedown card, the Corp always says what to trash first, the
 * cards that must go are on offer with the others, and the Corp picks them
 * itself.
 */
import {
  corpInstallEntersFaceup,
  isRegion,
  likeCardsAtDestination,
} from "../../state/install/installCorp.js";
import type { GameState } from "../../state/types/game.js";
import type { ServerId } from "../../state/types/servers.js";
import {
  canSeeCard,
  hiddenCards,
} from "../../state/visibility/seatVisibility.js";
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
 * A card installed faceup from HQ or R&D is placed faceup at step 8.5.16a,
 * before its destination is declared and cards are trashed, so it is open
 * while the Corp makes those choices (CR 8.5.16a, 10.2.3b). The engine
 * keeps it in its zone until step 8.5.16e and shows it as revealed: it
 * stays open while the action's choices are open (`endLooksAndReveals`).
 * Call once the install has a destination to take (CR 8.5.14).
 */
export function showFaceupInstall(
  state: GameState,
  cardId: string,
  faceup = false,
): void {
  const card = state.cards[cardId];
  if (!card || !hiddenFromRunnerNow(state, cardId)) return;
  if (corpInstallEntersFaceup(state, cardId, faceup)) card.revealing = true;
}

/**
 * Whether the trash step of installing `cardId` at `serverId` may not show
 * which cards there must go. Which ones must go follows the type of the
 * card being installed and of the cards in the root (CR 8.5.6a), so the
 * step is hidden while the Runner cannot see the card (`hidden`, from
 * `installHiddenFromRunner`), or, for a card installed in a root, while the
 * root holds a card the Runner cannot see: an open asset trashes a facedown
 * asset there anyway, but only may trash a facedown upgrade (CR 10.2.2a).
 * Ice, and an upgrade that is not a region, have nothing that must go, so
 * their step shows nothing hidden (CR 8.5.6a, 8.5.6b).
 */
export function trashStepHidden(
  state: GameState,
  cardId: string,
  serverId: string,
  hidden: boolean,
): boolean {
  if (hidden) return true;
  // Only an asset, an agenda or a region has cards that must go; for ice
  // or another upgrade every card there may stay (CR 8.5.6a, 8.5.6b).
  const card = state.cards[cardId];
  if (!card) return false;
  if (card.type !== "asset" && card.type !== "agenda" && !isRegion(card)) {
    return false;
  }
  const root = state.servers[serverId as ServerId]?.root ?? [];
  if (root.length === 0) return false;
  const { face } = hiddenCards(state, "spectator");
  return root.some((id) => face.has(id));
}

/**
 * Whether the Corp is always asked what to trash first when installing
 * `cardId` at `serverId`: the card is not ice, the root holds a card, and
 * the trash step is hidden (`trashStepHidden`; CR 8.5.6a, 10.2.2a). Ice has
 * nothing that must go (CR 8.5.6b), and whether a card is ice shows once
 * its destination is declared (CR 8.5.16b).
 */
export function asksWhatToTrashFirst(
  state: GameState,
  cardId: string,
  serverId: string,
  hidden: boolean,
): boolean {
  if (state.cards[cardId]?.type === "ice") return false;
  if ((state.servers[serverId as ServerId]?.root.length ?? 0) === 0) {
    return false;
  }
  return trashStepHidden(state, cardId, serverId, hidden);
}

/**
 * The cards on offer when the Corp says what to trash before installing
 * `cardId` at `serverId` (CR 8.5.6, 8.5.16c). `optional`: those it may keep.
 * `must`: while the trash step is hidden (`trashStepHidden`), those the
 * rules trash anyway, which the Corp picks itself before it may stop;
 * otherwise none, as the install trashes them without asking. `candidates`
 * is both.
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
  const must = trashStepHidden(state, cardId, serverId, hidden)
    ? like.must
    : [];
  return { candidates: [...must, ...optional], must, optional };
}
