/**
 * Game zones (CR chapter 4): CR display names, ZoneId helpers, and
 * `moveCard`, the one function that moves a card between zones.
 *
 * A card's location is stored twice: its `zone` field and the list that
 * holds its id (a player's deck, hand, discard pile, score area, installed
 * cards, play area or set-aside list; a server's ice or root; the
 * removed-from-game list). `moveCard` writes both together, so they always
 * agree: each card is in exactly 1 zone (CR 4.1.1c), and a move leaves it
 * neither in both zones nor in none (CR 4.1.2b). Only this module writes
 * `zone` or a zone list. `tests/state/procedure-write-guard.test.ts` checks
 * `zone`, hand, deck, discard pile, score area, installed, server ice and
 * root, and the removed-from-game list, and holds every other writer in its
 * baseline until its area routes it here. It does not yet track the play
 * area, set-aside and outside-game identity lists.
 */

import { recordEvent } from "./events.js";
import { unhostCard } from "./hostingAndTrash/host.js";
import { endEffectsOnPreviousObject } from "./turnAndActions/turn.js";
import type { CardInstance } from "./types/card.js";
import type { GameState } from "./types/game.js";
import type { PlayerState } from "./types/players.js";
import type { ServerId } from "./types/servers.js";
import type { Side, ZoneId } from "./types/shared.js";
import {
  noteEarlierObject,
  settleEarlierObjects,
} from "./visibility/runCardNames.js";

/** A player's zone lists, by `PlayerState` field. */
type PlayerZoneList =
  | "deck"
  | "hand"
  | "discardPile"
  | "scoreArea"
  | "installed"
  | "playArea"
  | "setAside"
  | "corpSetAside"
  | "additionalIdentities";

/**
 * The one table from a player's `ZoneId` to the list that holds its cards.
 * Server zones (`server:<id>:ice`, `server:<id>:root`), the removed-from-game
 * zone and hosted zones are handled by `zoneListOf`.
 */
const PLAYER_ZONE_LISTS: Readonly<
  Record<string, readonly [Side, PlayerZoneList]>
> = {
  "corp:rd": ["corp", "deck"],
  "corp:hq": ["corp", "hand"],
  "corp:archives": ["corp", "discardPile"],
  "corp:score": ["corp", "scoreArea"],
  "corp:play-area": ["corp", "playArea"],
  "corp:set-aside": ["corp", "corpSetAside"],
  "runner:stack": ["runner", "deck"],
  "runner:grip": ["runner", "hand"],
  "runner:heap": ["runner", "discardPile"],
  "runner:score": ["runner", "scoreArea"],
  "runner:installed": ["runner", "installed"],
  "runner:play-area": ["runner", "playArea"],
  "runner:set-aside": ["runner", "setAside"],
  "runner:outside-game-identities": ["runner", "additionalIdentities"],
};

/**
 * Every list a card id can sit in on a player. Includes the Corp's legacy
 * `setAside` list and `installed`, which no Corp zone names, so a stray id
 * there is cleaned too.
 */
const ALL_PLAYER_LISTS: readonly PlayerZoneList[] = [
  "deck",
  "hand",
  "discardPile",
  "scoreArea",
  "installed",
  "playArea",
  "setAside",
  "corpSetAside",
  "additionalIdentities",
];

const SERVER_ZONE = /^server:(.+):(ice|root)$/;

/** Where a zone's list lives, so it can be read and written in one place. */
type ZoneListRef =
  | { kind: "player"; player: PlayerState; key: PlayerZoneList }
  | { kind: "server"; serverId: ServerId; key: "ice" | "root" }
  | { kind: "removed-from-game" }
  /** A hosted zone: its list is the host's `hostedCardIds`, which only `hostingAndTrash/host.ts` writes (CR 4.1.7c, 1.13). */
  | { kind: "hosted" }
  /** An identity's place in the play area: each player's `identityId`, no list (CR 4.6.4a). */
  | { kind: "identity" };

/** The list that holds `zone`'s cards, or null when the zone does not exist (a server that is gone, a host that is not a card). */
function zoneListOf(state: GameState, zone: ZoneId): ZoneListRef | null {
  const player = PLAYER_ZONE_LISTS[zone];
  if (player) {
    return { kind: "player", player: state[player[0]], key: player[1] };
  }
  if (zone === "removed-from-game") return { kind: "removed-from-game" };
  if (zone === "corp:identity" || zone === "runner:identity") {
    return { kind: "identity" };
  }
  if (zone.startsWith("hosted:")) {
    return state.cards[zone.slice("hosted:".length)]
      ? { kind: "hosted" }
      : null;
  }
  const server = SERVER_ZONE.exec(zone);
  if (server && state.servers[server[1] as ServerId]) {
    return {
      kind: "server",
      serverId: server[1] as ServerId,
      key: server[2] as "ice" | "root",
    };
  }
  return null;
}

/** The ids in `zone`'s list, in order (empty for a hosted zone). */
export function cardsInZone(state: GameState, zone: ZoneId): string[] {
  const ref = zoneListOf(state, zone);
  if (!ref) return [];
  switch (ref.kind) {
    case "player":
      return [...(ref.player[ref.key] ?? [])];
    case "server":
      return [...state.servers[ref.serverId][ref.key]];
    case "removed-from-game":
      return [...(state.removedFromGame ?? [])];
    case "hosted":
      return [];
    case "identity": {
      const side = zone === "corp:identity" ? "corp" : "runner";
      const id = state[side].identityId;
      return state.cards[id]?.zone === zone ? [id] : [];
    }
  }
}

/**
 * Take `cardId` out of every zone list that holds it. Each list it leaves is
 * replaced with a filtered copy, so a caller iterating the old list is not
 * disturbed. Does not write `zone`: `moveCard` does, right after.
 *
 * Exported for `removeCardFromCurrentZone` (`turnAndActions/scoring.ts`),
 * which runs the leave-a-zone steps before its callers place the card.
 * Everything else moves a card with `moveCard`.
 */
export function leaveZoneLists(state: GameState, cardId: string): void {
  const without = (ids: readonly string[]) => ids.filter((id) => id !== cardId);
  for (const player of [state.corp, state.runner]) {
    for (const key of ALL_PLAYER_LISTS) {
      const ids = player[key];
      if (ids?.includes(cardId)) player[key] = without(ids);
    }
  }
  if (state.removedFromGame?.includes(cardId)) {
    state.removedFromGame = without(state.removedFromGame);
  }
  for (const server of Object.values(state.servers)) {
    if (server.ice.includes(cardId)) server.ice = without(server.ice);
    if (server.root.includes(cardId)) server.root = without(server.root);
  }
}

export interface MoveCardOptions {
  /**
   * The card's location in the new zone (CR 4.1.7): its index in the zone's
   * list. In a deck, 0 is the top (CR 4.1.7a); in a server's ice, 0 is the
   * outermost position (CR 4.6.9a, 4.6.9b). Omitted, or past the end, the
   * card goes last: the bottom of a deck, the innermost ice. Other zones are
   * not ordered (CR 4.4.2).
   */
  index?: number;
}

/**
 * Move `cardId` to `to` (CR 4.1.2). Its `zone` and the list it sits in are
 * written together: it leaves every list that held it and joins `to`'s list
 * at `index`, so it is in exactly 1 zone (CR 4.1.1c) and never in both or
 * neither (CR 4.1.2b). A move within one zone reorders it.
 *
 * Only the location changes, with what the move itself ends: a hosted card
 * that leaves for another zone stops being hosted (CR 1.13.12, through
 * `hostingAndTrash/host.ts`), and effects on the previous object end
 * (CR 1.12.2). Face, rez state, counters, new host links, the Runner's
 * position (`runPosition.ts`) and the leave-a-zone steps
 * (`removeCardFromCurrentZone`) are the caller's.
 * For a hosted zone (`hosted:<host>`) only `zone` is written: the host's
 * `hostedCardIds` belongs to `hostCard` (CR 4.1.7c, 1.13).
 *
 * Returns false and changes nothing when the card or the zone does not
 * exist, or the card has been removed from the game (CR 4.9.5).
 */
export function moveCard(
  state: GameState,
  cardId: string,
  to: ZoneId,
  options: MoveCardOptions = {},
): boolean {
  const card = state.cards[cardId];
  const ref = zoneListOf(state, to);
  if (!card || !ref) return false;
  const fromZone = card.zone;
  const was = { ...card };
  // A card removed from the game never leaves that zone (CR 4.9.5).
  if (fromZone === "removed-from-game" && to !== fromZone) return false;
  if (card.hostId && endsHosting(fromZone, to)) unhostCard(state, cardId);
  // Within one zone, where it was (a move to another zone is always a move).
  const indexBefore =
    fromZone === to ? cardsInZone(state, to).indexOf(cardId) : -1;
  leaveZoneLists(state, cardId);
  const insert = (ids: string[]) => {
    const at = options.index;
    if (at === undefined || at >= ids.length) ids.push(cardId);
    else ids.splice(Math.max(0, at), 0, cardId);
  };
  switch (ref.kind) {
    case "player":
      insert((ref.player[ref.key] ??= []));
      break;
    case "server":
      insert(state.servers[ref.serverId][ref.key]);
      break;
    case "removed-from-game":
      insert((state.removedFromGame ??= []));
      break;
    case "hosted":
    case "identity":
      break;
  }
  const from = objectZoneOf(state, fromZone);
  card.zone = to;
  // A card put back where it was has not moved (CR 8.3.1a): no event.
  const stayed =
    fromZone === to &&
    indexBefore >= 0 &&
    cardsInZone(state, to).indexOf(cardId) === indexBefore;
  // A card that moves to a hidden location becomes a new object even in the
  // same zone, such as a card rearranged within a deck (CR 1.12.3).
  if (from !== objectZoneOf(state, to) || (!stayed && isDeckZone(to))) {
    newObject(state, card, was);
    // Effects on the previous object end, whatever path moved the card
    // (CR 1.12.2).
    endEffectsOnPreviousObject(state, cardId);
  }
  if (!stayed) {
    recordEvent(state, { kind: "move_card", card: cardId, from: fromZone, to });
  }
  return true;
}

/**
 * The zone a card's location belongs to, for telling objects apart: the
 * play area is one zone (CR 4.6.1), so every server, the Runner's installed
 * cards and the lingering play-area cards are one; a hosted card is in its
 * host's zone (CR 1.13.12, 4.1.7c), such as a scored agenda's score area;
 * any other `ZoneId` is its own zone (CR 4.1.1).
 */
export function objectZoneOf(state: GameState, zone: ZoneId): string {
  let at: ZoneId = zone;
  for (let depth = 0; at.startsWith("hosted:") && depth < 8; depth++) {
    const host = state.cards[at.slice("hosted:".length)];
    // A host chain that does not resolve is taken as the play area, where
    // hosted cards normally are (CR 4.6.5).
    if (!host) return "play-area";
    at = host.zone;
  }
  return isPlayAreaZone(at) ? "play-area" : at;
}

/**
 * A hosted card that moves to another zone stops being hosted
 * (CR 1.13.12), as does one installed from a hosted state (CR 1.13.2c),
 * set-aside included. Hosting it elsewhere is `hostCard`'s to end. The one
 * exception, a card set aside as its host's [trash] cost is paid, which is
 * still hosted for that ability (CR 9.5.5), is set aside by the cost
 * (`enterSetAside`), not moved here.
 */
function endsHosting(from: ZoneId, to: ZoneId): boolean {
  return from !== to && !to.startsWith("hosted:");
}

/** Zones outside the play area that no hosted card can be in (CR 1.13.12). */
const OFF_BOARD_ZONES: ReadonlySet<ZoneId> = new Set<ZoneId>([
  "corp:rd",
  "corp:hq",
  "corp:archives",
  "corp:score",
  "runner:stack",
  "runner:grip",
  "runner:heap",
  "runner:score",
  "removed-from-game",
]);

/** A deck: R&D or the stack, where every card is hidden (CR 4.1.7a). */
function isDeckZone(zone: ZoneId): boolean {
  return zone === "corp:rd" || zone === "runner:stack";
}

/**
 * The cards in `ids` moved within their hidden zone, as a shuffle moves
 * every card of a deck: each is a new object (CR 1.12.3).
 */
export function becomeNewObjects(
  state: GameState,
  ids: readonly string[],
): void {
  for (const id of ids) {
    const card = state.cards[id];
    // Stryker disable next-line ConditionalExpression: every id passed here names a card
    if (card) newObject(state, card, { ...card });
  }
}

/**
 * The card is a new object in its zone (CR 1.12.1). `was` is the card as it
 * stood before it moved.
 */
function newObject(
  state: GameState,
  card: CardInstance,
  was: CardInstance,
): void {
  card.objectNumber = (card.objectNumber ?? 0) + 1;
  card.objectZone = objectZoneOf(state, card.zone);
  noteEarlierObject(state, was);
}

/**
 * Every card that changed zones since it was last noted is a new object
 * (CR 1.12.1). `moveCard` notes its own moves as they happen; this catches
 * the writers of `zone` that do not route through it yet (the write-guard
 * baseline). It runs whenever the timing walk stops (`autoWalk`) and after
 * each action, so no view sees a moved card as its old object. A card never
 * noted is noted where it is.
 */
export function settleObjects(state: GameState): void {
  for (const card of Object.values(state.cards)) {
    // A writer that moved a hosted card off the board without `moveCard`
    // left its link: the move ended it (CR 1.13.12).
    if (card.hostId && OFF_BOARD_ZONES.has(card.zone)) {
      unhostCard(state, card.id);
    }
    const zone = objectZoneOf(state, card.zone);
    if (card.objectZone === undefined) card.objectZone = zone;
    else if (card.objectZone !== zone) {
      newObject(state, card, { ...card, zone: card.objectZone as ZoneId });
    }
  }
  settleEarlierObjects(state);
}

/**
 * Checkpoint step 10.3.1i: drop the ice positions at `indexes` from
 * `serverId`'s ice (positions no ice occupies; `ceaseVacantPositions`
 * decides which). No card moves.
 */
export function removeIcePositions(
  state: GameState,
  serverId: ServerId,
  indexes: readonly number[],
): void {
  const server = state.servers[serverId];
  if (!server || indexes.length === 0) return;
  server.ice = server.ice.filter((_, index) => !indexes.includes(index));
}

/** CR display name for a side's hand (HQ / Grip). */
export function handName(side: Side): "HQ" | "Grip" {
  return side === "corp" ? "HQ" : "Grip";
}

/** CR display name for a side's deck (R&D / Stack). */
export function deckName(side: Side): "R&D" | "Stack" {
  return side === "corp" ? "R&D" : "Stack";
}

/** CR display name for a side's discard pile (Archives / Heap). */
export function discardPileName(side: Side): "Archives" | "Heap" {
  return side === "corp" ? "Archives" : "Heap";
}

export function zoneIdForHand(side: Side): ZoneId {
  return side === "corp" ? "corp:hq" : "runner:grip";
}

export function zoneIdForDeck(side: Side): ZoneId {
  return side === "corp" ? "corp:rd" : "runner:stack";
}

export function zoneIdForDiscardPile(side: Side): ZoneId {
  return side === "corp" ? "corp:archives" : "runner:heap";
}

export function zoneIdForScoreArea(side: Side): ZoneId {
  return side === "corp" ? "corp:score" : "runner:score";
}

/**
 * True for zones that are part of the play area (CR 4.6):
 * servers, Runner installed cards, either side's lingering play area,
 * and cards hosted on a play-area card (CR 4.6.5g / 4.6.5h).
 */
export function isPlayAreaZone(zone: ZoneId): boolean {
  if (zone === "runner:installed") return true;
  if (zone === "corp:play-area" || zone === "runner:play-area") return true;
  if (zone === "corp:identity" || zone === "runner:identity") return true;
  if (zone.startsWith("hosted:")) return true;
  return zone.startsWith("server:");
}

/** True when the card's current zone is in the play area (CR 4.6). */
export function isInPlayArea(card: CardInstance | undefined): boolean {
  return card !== undefined && isPlayAreaZone(card.zone);
}

/**
 * All card ids in the play area for `side` (or both sides when omitted).
 * Includes installed partitions, lingering play-area bags, servers (corp),
 * and hosted cards under those hosts. Does not include set-aside (CR 4.8).
 */
export function playAreaCardIds(state: GameState, side?: Side): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push(id);
  };
  const addHosted = (hostId: string) => {
    const host = state.cards[hostId];
    for (const hid of host?.hostedCardIds ?? []) push(hid);
  };

  if (side === undefined || side === "runner") {
    for (const id of state.runner.installed) {
      push(id);
      addHosted(id);
    }
    for (const id of state.runner.playArea ?? []) {
      push(id);
      addHosted(id);
    }
  }
  if (side === undefined || side === "corp") {
    for (const id of state.corp.playArea ?? []) {
      push(id);
      addHosted(id);
    }
    for (const server of Object.values(state.servers)) {
      for (const id of server.ice) {
        push(id);
        addHosted(id);
      }
      for (const id of server.root) {
        push(id);
        addHosted(id);
      }
    }
  }
  return out;
}

/** Ids in the non-installed play-area partition (ops/events/currents/lockdowns). */
export function lingeringPlayAreaIds(state: GameState, side: Side): string[] {
  const bag = side === "corp" ? state.corp.playArea : state.runner.playArea;
  return [...(bag ?? [])];
}

/** Drop a card from both sides' lingering play-area bags. */
export function leaveLingeringPlayAreaBag(
  state: GameState,
  cardId: string,
): void {
  if (state.corp.playArea) {
    state.corp.playArea = state.corp.playArea.filter((id) => id !== cardId);
  }
  if (state.runner.playArea) {
    state.runner.playArea = state.runner.playArea.filter((id) => id !== cardId);
  }
}

/**
 * Place a card into the non-installed play-area partition (CR 8.6.7a).
 * Updates zone, faceup, and the side's `playArea` bag.
 */
export function enterLingeringPlayArea(
  state: GameState,
  cardId: string,
  side: Side,
): void {
  const card = state.cards[cardId];
  if (!card) return;
  leaveLingeringPlayAreaBag(state, cardId);
  const player = side === "corp" ? state.corp : state.runner;
  if (!player.playArea) player.playArea = [];
  card.zone = side === "corp" ? "corp:play-area" : "runner:play-area";
  card.faceup = true;
  if (!player.playArea.includes(cardId)) player.playArea.push(cardId);
}

export type SetAsideBag = "setAside" | "corpSetAside";

/**
 * Move cards into the set-aside zone (CR 4.8).
 * Facedown cards from one call share a group id (CR 4.8.7).
 */
export function enterSetAside(
  state: GameState,
  cardIds: readonly string[],
  opts: {
    side: Side;
    faceup: boolean;
    bag?: SetAsideBag;
    /** When true, replace the target bag with these ids. */
    replace?: boolean;
  },
): string | undefined {
  const bagName: SetAsideBag =
    opts.bag ?? (opts.side === "runner" ? "setAside" : "corpSetAside");
  const player = opts.side === "corp" ? state.corp : state.runner;
  const zone = opts.side === "corp" ? "corp:set-aside" : "runner:set-aside";
  const groupId =
    !opts.faceup && cardIds.length > 0
      ? `set-aside-group-${(state.setAsideGroupSeq =
          (state.setAsideGroupSeq ?? 0) + 1)}`
      : undefined;

  if (opts.replace) {
    const prior =
      bagName === "corpSetAside"
        ? [...(player.corpSetAside ?? [])]
        : [...(player.setAside ?? [])];
    for (const id of prior) {
      const card = state.cards[id];
      if (card) card.setAsideGroupId = undefined;
    }
    if (bagName === "corpSetAside") player.corpSetAside = [];
    else player.setAside = [];
  }

  const bag =
    bagName === "corpSetAside"
      ? (player.corpSetAside ??= [])
      : (player.setAside ??= []);

  for (const id of cardIds) {
    const card = state.cards[id];
    if (!card) continue;
    card.zone = zone;
    card.faceup = opts.faceup;
    card.setAsideGroupId = groupId;
    if (!bag.includes(id)) bag.push(id);
  }
  return groupId;
}

/** Clear set-aside group metadata when a card leaves the zone. */
export function clearSetAsideGroup(card: CardInstance | undefined): void {
  if (card) card.setAsideGroupId = undefined;
}
