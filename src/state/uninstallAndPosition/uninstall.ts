/**
 * Uninstalling (CR 8.5.1b, 8.5.10). The one procedure that moves an
 * installed card out of play to somewhere other than its owner's discard
 * pile. Trashing an installed card is `trashCard` (`hostingAndTrash/trash.ts`).
 *
 * `uninstallCard(state, id, destination)`:
 *
 * - Ends the card's own host relationship (CR 1.13.12). Cards hosted on it
 *   keep their link, and the checkpoint trashes them at CR 10.3.1g
 *   (CR 1.13.13), including when the card goes to a score area.
 * - Removes it from its server or the rig. Ice leaving its position goes
 *   through `noteIceUninstalled` (`removeCardFromCurrentZone` calls it): the
 *   Runner's position stays an element of the sequence (CR 6.2.4, 6.2.6),
 *   and an approach or encounter of that ice ends once any open paid
 *   ability window closes (CR 6.2.7a, 6.2.7c, 8.5.10).
 * - Ends the pending instances whose source left play (CR 9.6.10).
 * - Makes it a new object (CR 1.12.1): unrezzed, with no counters. Hosted
 *   counters are trashed when their host changes zones (CR 1.13.13), and a
 *   scored or stolen agenda's advancement counters return to the bank
 *   (CR 1.17.5). A caller that needs a last-known count reads it first.
 * - Places it: the owner's hand or deck (top, bottom, or shuffled in), the
 *   removed-from-game zone (CR 4.9.2), or a score area.
 * - A card whose text removes it from the game when it is uninstalled
 *   (Nanuq, `rfgOnUninstall`) goes there: that ability stays active as the
 *   card leaves play (CR 9.1.8g, 4.9.2). A card's "when uninstalled"
 *   ability (Muertos Gang Member, `onUninstall`) stays active in its new
 *   zone until it resolves (CR 9.1.8g).
 *
 * Moving installed ice to another position is not an uninstall (CR 6.2.2);
 * that is `moveIce` in `uninstallAndPosition/rearrange.ts`.
 */
import { markNotRezzed } from "../rez/active.js";
import { recordEvent } from "../events.js";
import { log } from "../setupAndEnd/createGame.js";
import { CR } from "../../timing/labels.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type { ServerId } from "../types/servers.js";
import { removeCardFromCurrentZone } from "../turnAndActions/scoring.js";
import { endEffectsOnPreviousObject } from "../turnAndActions/turn.js";
import { cancelPendingIfSourceInactive } from "../triggers/pendingAbilities.js";
import {
  fireOnUninstall,
  recomputeRunnerLink,
} from "../hostingAndTrash/trashHooks.js";
import { recomputeRunnerMaxHandSize } from "../continuous/handSize.js";
import { shuffleInPlace } from "../rng.js";
import { notePositionsCeased } from "./runPosition.js";
import { unhostCard } from "../hostingAndTrash/host.js";
import {
  moveCard,
  removeIcePositions,
  zoneIdForDeck,
  zoneIdForDiscardPile,
  zoneIdForHand,
  zoneIdForScoreArea,
} from "../zones.js";

/** Where an uninstalled card goes. */
export type UninstallDestination =
  /** The owner's HQ or grip. */
  | "hand"
  /** The top of the owner's R&D or stack. */
  | "deck-top"
  /** The bottom of the owner's R&D or stack. */
  | "deck-bottom"
  /** Shuffled into the owner's R&D or stack. */
  | "deck-shuffle"
  /** The removed-from-game zone (CR 4.9.2). */
  | "removed-from-game"
  /** A score area, as an agenda. `scoreSide` says whose. */
  | "score-area"
  /**
   * The owner's discard pile, where a swap sends an installed card
   * (CR 8.8.4b). This is not a trash: no trash ability is met. Archives
   * takes it facedown unless `faceup` says the Runner could see it
   * (CR 8.8.4a).
   */
  | "discard-pile";

export interface UninstallOptions {
  /** For `"score-area"`: whose score area. Default: the card's owner. */
  scoreSide?: "corp" | "runner";
  /**
   * For a swap: the card's location in its destination's list
   * (`moveCard`'s `index`, CR 4.1.7), the place the other card left
   * (CR 8.8.4). With `"deck-bottom"` it is the exact place in the deck
   * instead of the bottom. Not used for `"deck-top"` or `"deck-shuffle"`.
   */
  index?: number;
  /**
   * For `"discard-pile"`: the card enters faceup. Archives takes a swapped
   * card facedown unless it was visible to the Runner (CR 8.8.4a); the heap
   * is always faceup.
   */
  faceup?: boolean;
  /** Log line to write once the card has moved. */
  logLine?: string;
}

/**
 * The card is installed: protecting a server or in its root (CR 4.6.9a),
 * in the Runner's rig, or a Corp card installed onto a host that is itself
 * installed (CR 8.5.1a: Awakening Center's ice, Full Immersion RecStudio's
 * assets, and a host chain such as Director Haas on Worlds Plaza on Full
 * Immersion RecStudio).
 */
export function isInstalled(state: GameState, cardId: string): boolean {
  let id = cardId;
  // A host chain is short; the bound only stops a malformed cycle.
  for (let depth = 0; depth < 8; depth++) {
    if (state.runner.installed.includes(id)) return true;
    const inServer = Object.values(state.servers).some(
      (server) => server.ice.includes(id) || server.root.includes(id),
    );
    if (inServer) return true;
    const card = state.cards[id];
    if (!card?.installedOnHost || !card.hostId) return false;
    if (card.zone !== `hosted:${card.hostId}`) return false;
    id = card.hostId;
  }
  return false;
}

/**
 * Uninstall `cardId` and move it to `destination` (CR 8.5.1b). Returns false
 * and changes nothing when the card is not installed.
 */
export function uninstallCard(
  state: GameState,
  cardId: string,
  destination: UninstallDestination,
  options: UninstallOptions = {},
): boolean {
  const card = state.cards[cardId];
  if (!card || !isInstalled(state, cardId)) return false;
  const runnerCard = state.runner.installed.includes(cardId);
  const to: UninstallDestination = card.rfgOnUninstall
    ? "removed-from-game"
    : destination;
  // Leave the zone first: hosted ice is still installed while the run
  // notes that it left (CR 6.2.7c, 8.5.10). Then end its own host link.
  removeCardFromCurrentZone(state, cardId);
  endEffectsOnPreviousObject(state, cardId);
  unhostCard(state, cardId);
  // CR 9.6.10: pending instances from this source end when it leaves play.
  cancelPendingIfSourceInactive(state, (inst) => inst.sourceId !== cardId);
  markNotRezzed(card);
  clearCounters(card);
  recordEvent(state, { kind: "uninstall_card", card: cardId, to });
  if (to === "removed-from-game") {
    recordEvent(state, { kind: "remove_card_from_game", card: cardId });
  }
  place(state, card, to, options);
  if (options.logLine) log(state, options.logLine);
  if (card.rfgOnUninstall) {
    log(
      state,
      `${card.title}'s ability remains active and removes it from the game (CR ${CR.abilityRemainsActive.number}, ${CR.removeFromGame.number}).`,
    );
  }
  if (runnerCard) {
    recomputeRunnerLink(state);
    recomputeRunnerMaxHandSize(state);
  }
  fireOnUninstall(state, card);
  return true;
}

/**
 * Remove `cardId` from the game (CR 4.9.2): it moves from its current zone to
 * the removed-from-game zone, faceup (CR 4.9.6). An installed card is
 * uninstalled as it goes (CR 8.5.1b). Returns false when it did not move:
 * it is not a card, or it cannot leave its zone (Blacklist, CR 1.2.1).
 */
export function removeCardFromGame(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card) return false;
  if (uninstallCard(state, cardId, "removed-from-game")) return true;
  // A card that cannot leave its zone stays (Blacklist, CR 1.2.1).
  if (!removeCardFromCurrentZone(state, cardId)) return false;
  endEffectsOnPreviousObject(state, cardId);
  unhostCard(state, cardId);
  markNotRezzed(card);
  recordEvent(state, { kind: "remove_card_from_game", card: cardId });
  place(state, card, "removed-from-game", {});
  return true;
}

/** The counters on a card that becomes a new object go back to the bank (CR 1.12.1). */
export function clearCounters(card: CardInstance): void {
  card.advancementCounters = undefined;
  card.virusCounters = undefined;
  card.powerCounters = undefined;
  card.agendaCounters = undefined;
  card.badPublicityCounters = undefined;
  card.hostedCredits = undefined;
  card.recurringCredits = undefined;
  card.recurringCreditsSpent = undefined;
}

function place(
  state: GameState,
  card: CardInstance,
  to: UninstallDestination,
  options: UninstallOptions,
): void {
  const id = card.id;
  const at = options.index === undefined ? {} : { index: options.index };
  switch (to) {
    case "hand":
      moveCard(state, id, zoneIdForHand(card.side), at);
      // The Runner's grip is shown to the Runner; HQ is facedown.
      card.faceup = card.side === "runner";
      return;
    case "deck-top":
    case "deck-bottom":
    case "deck-shuffle": {
      const deck = zoneIdForDeck(card.side);
      // The top of a deck is index 0 (CR 4.1.7a).
      moveCard(
        state,
        id,
        deck,
        to === "deck-top" ? { index: 0 } : to === "deck-bottom" ? at : {},
      );
      card.faceup = false;
      if (to === "deck-shuffle") {
        const owner = card.side === "runner" ? state.runner : state.corp;
        shuffleInPlace(state, owner.deck);
      }
      return;
    }
    case "removed-from-game":
      moveCard(state, id, "removed-from-game");
      // Removed-from-game cards are open information (CR 4.9.6).
      card.faceup = true;
      return;
    case "score-area":
      moveCard(
        state,
        id,
        zoneIdForScoreArea(options.scoreSide ?? card.side),
        at,
      );
      card.faceup = true;
      return;
    case "discard-pile":
      moveCard(state, id, zoneIdForDiscardPile(card.side), at);
      // The heap is open; Archives takes the card facedown unless the
      // Runner could see it (CR 8.8.4a).
      card.faceup = card.side === "runner" || options.faceup === true;
      return;
  }
}

/**
 * Checkpoint step 10.3.1i: each position that no ice occupies ceases to
 * exist, unless it is the Runner's position (CR 6.2.4). The ice list holds
 * only card ids, so an empty position is an id that names no card. Ice in
 * the process of being installed is not tracked here. Returns how many
 * positions ceased.
 */
export function ceaseVacantPositions(state: GameState): number {
  let ceased = 0;
  for (const server of Object.values(state.servers)) {
    const onThisServer = state.run?.attackedServerId === server.id;
    const runnerPos = onThisServer ? (state.run?.position ?? null) : null;
    const gone: number[] = [];
    server.ice.forEach((id, index) => {
      if (state.cards[id] != null || runnerPos === index) return;
      gone.push(index);
      log(
        state,
        `Position ${index} on ${server.id} ceased to exist (CR ${CR.checkpointVacantPosition.number}).`,
      );
    });
    if (gone.length === 0) continue;
    removeIcePositions(state, server.id as ServerId, gone);
    notePositionsCeased(state, server.id as ServerId, gone);
    ceased += gone.length;
  }
  return ceased;
}
