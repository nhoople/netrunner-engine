/**
 * Whether a card is active (CR 1.8.3, 1.8.4). The one place that answers it.
 *
 * - Active (CR 1.8.3a): installed faceup Runner cards, installed rezzed Corp
 *   cards, events and operations in the play area, agendas in the Corp's
 *   score area, and both identities.
 * - Inactive (CR 1.8.4a): cards in R&D, HQ, Archives, the heap, the grip,
 *   the stack and the Runner's score area, set aside or removed from the
 *   game, and facedown cards in the play area. A facedown installed Runner
 *   card has no characteristics and none of its abilities are active
 *   (CR 8.1.4a).
 *
 * `abilitiesSuppressed` (`abilities.ts`) reads `facedownInstalledRunnerCard`,
 * so every reader of an installed Runner card's abilities skips a facedown
 * one. Readers of a source that must be in play (Rumor Mill, the blanking
 * and subtype layers, Trieste Model Bioroids) ask `isCardActive`.
 */
import type { GameState } from "../types/game.js";

const SERVER_ZONE = /^server:[^:]+:(root|ice)$/;

/**
 * An installed Runner card that is facedown (CR 8.1.4a): inactive, with no
 * characteristics and no active abilities.
 */
export function facedownInstalledRunnerCard(
  state: GameState,
  cardId: string,
): boolean {
  const card = state.cards[cardId];
  if (!card || card.side !== "runner" || card.type === "identity") {
    return false;
  }
  return card.faceup === false && state.runner.installed.includes(cardId);
}

/**
 * Whether the Corp card `cardId` is installed onto a host that is itself
 * installed (CR 8.5.1a). The same test as `isInstalled`
 * (`uninstallAndPosition/uninstall.ts`), kept here so this module imports
 * nothing.
 */
function corpInstalledOnHost(state: GameState, cardId: string): boolean {
  let card = state.cards[cardId];
  for (let depth = 0; card && depth < 8; depth++) {
    if (!card.installedOnHost || !card.hostId) return false;
    if (card.zone !== `hosted:${card.hostId}`) return false;
    const host = state.cards[card.hostId];
    if (!host) return false;
    if (SERVER_ZONE.test(host.zone ?? "")) return true;
    if (state.runner.installed.includes(host.id)) return true;
    card = host;
  }
  return false;
}

/**
 * Whether `cardId` is an installed card whose activity depends on its face:
 * an asset, upgrade or ice in a server (active while rezzed), or an
 * installed Runner card (active while faceup) (CR 1.8.3a, 8.1.4a). Returns
 * null for any other card.
 */
export function installedCardActive(
  state: GameState,
  cardId: string,
): boolean | null {
  const card = state.cards[cardId];
  if (!card) return null;
  if (
    SERVER_ZONE.test(card.zone ?? "") &&
    (card.type === "asset" || card.type === "upgrade" || card.type === "ice")
  ) {
    return Boolean(card.rezzed);
  }
  // A Corp card installed onto a host is installed, and active while rezzed
  // whatever its host's state (CR 8.5.1a, 1.13.2, 1.8.3a).
  if (card.side === "corp" && corpInstalledOnHost(state, cardId)) {
    return Boolean(card.rezzed);
  }
  if (
    card.side === "runner" &&
    card.type !== "identity" &&
    state.runner.installed.includes(cardId)
  ) {
    return card.faceup !== false;
  }
  return null;
}

/**
 * Whether `cardId` is in a play area and active there: an operation or
 * event being played or lingering (CR 1.8.3a, 1.8.4a). A card that waits
 * there to be installed is not yet installed, so it is not active
 * (CR 8.5.16a).
 */
export function activeInPlayArea(state: GameState, cardId: string): boolean {
  const zone = state.cards[cardId]?.zone;
  return (
    (zone === "corp:play-area" || zone === "runner:play-area") &&
    isCardActive(state, cardId)
  );
}

/** Whether `cardId` is active (CR 1.8.3a, 1.8.4a). */
export function isCardActive(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card) return false;
  if (cardId === state.corp.identityId || cardId === state.runner.identityId) {
    return true;
  }
  const installed = installedCardActive(state, cardId);
  if (installed !== null) return installed;
  if (state.corp.scoreArea.includes(cardId)) return card.type === "agenda";
  const zone = card.zone ?? "";
  if (zone === "corp:play-area" || zone === "runner:play-area") {
    return card.type === "operation" || card.type === "event";
  }
  // A card hosted without being installed, on a host in the play area: an
  // operation or event turned condition counter (Sub Boost) is active while
  // hosted (CR 1.9.5j, 1.13.6d); a Corp card counter only while rezzed. A
  // Runner card hosted without being installed is not installed, so it is
  // inactive (CR 1.13.2a, 1.8.3a; Madani).
  if (zone.startsWith("hosted:") && card.hostId) {
    if (!state.cards[card.hostId]) return false;
    // A facedown or unrezzed host is inactive, and so is what it hosts.
    const hostInPlay =
      installedCardActive(state, card.hostId) === true ||
      isCardActive(state, card.hostId);
    if (!hostInPlay) return false;
    if (card.type === "operation" || card.type === "event") return true;
    if (card.side === "runner") return false;
    return Boolean(card.rezzed);
  }
  return false;
}
