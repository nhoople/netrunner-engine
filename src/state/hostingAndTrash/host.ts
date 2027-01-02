/**
 * Hosting (CR 1.13). The one place that writes a host relationship.
 *
 * A host relationship has two ends: the hosted card's `hostId` and the host's
 * `hostedCardIds`. Only this module writes either, so they always agree
 * (CR 1.13.4: an object is hosted on one card at a time).
 *
 * - `hostCard` creates a relationship. A card hosted without being installed
 *   leaves its zone and moves to its host's zone, `hosted:<hostId>`
 *   (CR 1.13.2a, 1.13.12). A card installed onto a host (CR 8.5.16b) stays in
 *   its install zone: hosted and installed are distinct states (CR 1.13.2).
 * - `unhostCard` ends a relationship at both ends: the hosted card moved to
 *   another zone, was installed from a hosted state, or was hosted elsewhere
 *   (CR 1.13.12, 1.13.2c).
 *
 * When a host changes zones its hosted cards keep their link. The checkpoint
 * trashes them at CR 10.3.1g (CR 1.13.13), so no code clears `hostId` on a
 * host's behalf.
 */
import { returnCountersToBank } from "../counters/counters.js";
import { isInstalled } from "../uninstallAndPosition/uninstall.js";
import { removeCardFromCurrentZone } from "../turnAndActions/scoring.js";
import type { GameState } from "../types/game.js";
import type { ServerId } from "../types/servers.js";
import { recordEvent } from "../events.js";
import { moveCard } from "../zones.js";

export interface HostOptions {
  /**
   * The card is installed onto the host (CR 8.5.16b, 1.13.7a). It keeps its
   * install zone; only the link is written. Without this, the card is hosted
   * without being installed and moves to `hosted:<hostId>` (CR 1.13.2a).
   */
  installed?: boolean;
  /** Faceup or facedown on the host (CR 1.13.7, 1.13.7b). Unchanged when omitted. */
  faceup?: boolean;
}

/**
 * Host `cardId` on `hostId` (CR 1.13.1). Ends any earlier host relationship
 * first (CR 1.13.4, 1.13.12). Returns false, changing nothing, when the
 * card is not hosted: a card that cannot leave its zone (Blacklist's heap,
 * CR 1.2.1), or a card or host that does not exist.
 */
export function hostCard(
  state: GameState,
  cardId: string,
  hostId: string,
  options: HostOptions = {},
): boolean {
  const card = state.cards[cardId];
  const host = state.cards[hostId];
  if (!card || !host) return false;
  const hostedHereBefore = card.hostId === hostId;
  if (!options.installed && card.zone !== `hosted:${hostId}`) {
    const wasInstalled = isInstalled(state, cardId);
    // A card that cannot leave its zone is not hosted (Blacklist, CR 1.2.1).
    if (!removeCardFromCurrentZone(state, cardId)) return false;
    moveCard(state, cardId, `hosted:${hostId}`);
    // Uninstalled by being hosted (Cupellation, Film Critic, CR 1.13.2b): a
    // new object, without the counters of the old one (CR 1.12.1, 1.12.2).
    // Stryker disable next-line ConditionalExpression: survivor: `true` is equivalent, as no card hosts an uninstalled card that has counters; `false` is caught (Cupellation, Film Critic)
    if (wasInstalled) returnCountersToBank(state, card);
  }
  if (card.hostId && card.hostId !== hostId) unhostCard(state, cardId);
  card.hostId = hostId;
  if (!host.hostedCardIds) host.hostedCardIds = [];
  if (!host.hostedCardIds.includes(cardId)) host.hostedCardIds.push(cardId);
  if (options.faceup !== undefined) card.faceup = options.faceup;
  // Hosting a card again on the card it is hosted on starts nothing new.
  if (!hostedHereBefore) {
    recordEvent(state, {
      kind: "host_card",
      card: cardId,
      host: hostId,
      installed: Boolean(options.installed),
    });
  }
  return true;
}

/**
 * Install the Corp card `cardId` onto `hostId` (CR 8.5.1a, 8.5.16b). The
 * Corp has no rig to keep it in, so it moves to its host's zone,
 * `hosted:<hostId>`, as a card hosted without being installed does
 * (CR 1.13.12), and is marked `installedOnHost`, since hosted and installed
 * are distinct states (CR 1.13.2). The Corp install procedure
 * (`install/installCorp.ts`) calls it, and so does a condition counter that
 * installs itself (`installConditionOnHost`, CR 1.13.6d). A Runner card installed onto a host
 * stays in the rig: `hostCard(…, { installed: true })`.
 */
export function installOnHost(
  state: GameState,
  cardId: string,
  hostId: string,
  options: { faceup?: boolean } = {},
): void {
  const card = state.cards[cardId];
  if (!card || !state.cards[hostId]) return;
  const zone = `hosted:${hostId}` as const;
  if (card.zone !== zone && !moveCard(state, cardId, zone)) return;
  hostCard(state, cardId, hostId, { installed: true, faceup: options.faceup });
  card.installedOnHost = true;
}

/**
 * An operation that converts itself into a condition counter and installs
 * itself onto a card (Oversight AI, Bioroid Efficiency Research,
 * Transparency Initiative, CR 1.13.6d): installed onto its host, faceup
 * (CR 8.5.16b). False, changing nothing, when it cannot move there.
 */
export function installConditionOnHost(
  state: GameState,
  cardId: string,
  hostId: string,
): boolean {
  installOnHost(state, cardId, hostId, { faceup: true });
  return state.cards[cardId]?.hostId === hostId;
}

/**
 * `ids`, each followed by the Corp cards installed onto it, and onto those
 * (CR 8.5.1a). Such a card shares its host's location (CR 1.13.12): an
 * asset on Full Immersion RecStudio is in the root its host is in.
 */
export function withCorpCardsInstalledOnThem(
  state: GameState,
  ids: readonly string[],
): string[] {
  const out: string[] = [];
  const add = (id: string, depth: number): void => {
    out.push(id);
    if (depth >= 8) return;
    for (const hosted of state.cards[id]?.hostedCardIds ?? []) {
      const card = state.cards[hosted];
      if (card?.side === "corp" && card.installedOnHost) add(hosted, depth + 1);
    }
  };
  for (const id of ids) add(id, 0);
  return out;
}

/**
 * The cards in `serverId`'s root (CR 7.4.1a): those installed there, and
 * the Corp cards installed onto them, whose location is their host
 * (CR 4.1.7c, 4.6.6k). Every area 8 check of "the root" reads this: the
 * breach's candidates, "cannot access cards in the root", the remote-root
 * access tax, root upgrades' access bonuses, and a card entering the root
 * during a breach.
 */
export function cardsInRoot(state: GameState, serverId: ServerId): string[] {
  const server = state.servers[serverId];
  return server ? withCorpCardsInstalledOnThem(state, server.root) : [];
}

/**
 * The server whose root `cardId` is in (`cardsInRoot`), or null: a card
 * installed there, or a Corp card installed onto one, at any depth
 * (CR 4.1.7c, 4.6.6k).
 */
export function rootServerOf(
  state: GameState,
  cardId: string,
): ServerId | null {
  let card = state.cards[cardId];
  for (let depth = 0; card && depth < 8; depth++) {
    const root = /^server:(.+):root$/.exec(card.zone);
    if (root) return root[1]! as ServerId;
    if (card.side !== "corp" || !card.installedOnHost || !card.hostId) {
      return null;
    }
    card = state.cards[card.hostId];
  }
  return null;
}

/**
 * End `cardId`'s host relationship at both ends (CR 1.13.12, 1.13.2c). Does
 * not move the card: the caller moves it. A card that is not hosted is left
 * as it is. A Corp card installed onto its host stops being installed there.
 */
export function unhostCard(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  if (!card) return;
  let host = card.hostId;
  card.hostId = undefined;
  card.installedOnHost = undefined;
  // Every list that names the card is cleaned, including one whose card lost
  // its `hostId` before this module owned the link (CR 1.13.4).
  for (const other of Object.values(state.cards)) {
    if (!other.hostedCardIds?.includes(cardId)) continue;
    other.hostedCardIds = other.hostedCardIds.filter((id) => id !== cardId);
    host ??= other.id;
  }
  if (host) recordEvent(state, { kind: "unhost_card", card: cardId, host });
}

/**
 * Empty `hostId`'s hosted list, ending each relationship (CR 1.13.12). For an
 * ability that moves every hosted card somewhere else; the caller moves them.
 * Returns the ids that were hosted.
 */
export function unhostAllFrom(state: GameState, hostId: string): string[] {
  const host = state.cards[hostId];
  const ids = [...(host?.hostedCardIds ?? [])];
  for (const id of ids) unhostCard(state, id);
  return ids;
}
