/**
 * Card refs: how a seat's view names a card (CR 1.12.1, 10.2.2a).
 *
 * The engine keeps one id per card for the whole game, but a card that
 * moves from one zone to another is a new object (CR 1.12.1). A seat that
 * held the old object's id could follow the card into a zone that hides it,
 * such as an HQ card the Runner accessed and the Corp then installs
 * facedown, and know what it is. No seat may learn that (CR 10.2.2a,
 * 10.2.2b). So nothing a seat receives names a card by its engine id. It
 * names the object by a ref: an HMAC-SHA-256 of the card id, its object
 * number (`CardInstance.objectNumber`, which `zones.ts` advances on each
 * move) and its zone. A new object gets a new ref. The key
 * (`GameState.refKey`) is the host's secret, apart from the seed, so a seat
 * cannot work one ref out from another, or a card id from a ref.
 *
 * Where a viewer may not keep track of a card (a deck, or another player's
 * hand), the ref also changes with every action, so a look, reveal or
 * access there shows the card without telling the viewer it is the one it
 * saw before. Hosts turn refs back into engine ids with `fromSeatRefs`
 * before applying an intent, so intents and the applied-intent log keep
 * engine ids.
 */
import { createHmac } from "node:crypto";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type { Viewer } from "../types/publicView.js";
import { objectZoneOf } from "../zones.js";

/**
 * The key of a state no host keyed: tests and hand-built states. A host
 * keys every match (`keySeatRefs`); refs under this key are not secret.
 */
const UNKEYED = "unkeyed";

/**
 * Key this game's refs with `key`, a secret the host draws from secure
 * randomness (32 bytes or more), apart from the seed: anyone holding the
 * key could tell refs apart (CR 10.2.2a).
 */
export function keySeatRefs(state: GameState, key: string): void {
  state.refKey = key;
}

/**
 * True when `viewer` may keep track of which card this is from one view to
 * the next. A card in a public zone stays where everyone can see it, faceup
 * or facedown (CR 4.1.4, 10.2.3a), and a player sees the cards in their own
 * hand (CR 4.1.6). Nobody sees into a deck (CR 4.1.5), its owner included,
 * and only the owner sees into a hand (CR 4.1.6): a look, reveal or access
 * there shows a card for the moment and does not let the viewer tell it is
 * the same card the next time (CR 1.21.2, 1.21.3, 10.2.2b). A card taken
 * from a deck while an ability resolves is still in the deck's zone. Nor
 * can anyone but the Corp tell apart the facedown cards in Archives, which
 * is not ordered (CR 4.4.2, 4.4.6c). An identity is in the play area from
 * the start (CR 4.6.1).
 */
export function trackableBy(card: CardInstance, viewer: Viewer): boolean {
  // An identity starts the game in the play area (CR 4.6.1), whatever zone
  // its card was dealt to.
  if (card.type === "identity") return true;
  if (card.zone === "corp:rd" || card.zone === "runner:stack") return false;
  // Archives is not ordered and its facedown cards are the Corp's to see
  // (CR 4.4.2, 4.4.6c): a Runner who accessed one cannot tell it apart later.
  if (card.zone === "corp:archives" && !card.faceup) return viewer === "corp";
  if (card.zone === "corp:hq") return viewer === "corp";
  if (card.zone === "runner:grip") return viewer === "runner";
  // Cards hosted facedown without being installed are an unordered group
  // on their host that their controller may arrange (CR 1.13.7d), so no
  // other seat can tell one from another (Bookmark, Glenn Station).
  if (
    card.zone.startsWith("hosted:") &&
    !card.installedOnHost &&
    !card.faceup
  ) {
    return viewer === card.side;
  }
  // So are cards set aside facedown, in their group (CR 4.8.7).
  if (facedownSetAside(card)) return viewer === card.side;
  return true;
}

function facedownSetAside(card: CardInstance): boolean {
  return (
    (card.zone === "corp:set-aside" || card.zone === "runner:set-aside") &&
    !card.faceup
  );
}

/**
 * True for a card in a group that is not ordered and that `viewer` cannot
 * tell apart: a facedown card in Archives (CR 4.4.2, 4.4.6c), a card hosted
 * facedown without being installed (CR 1.13.7d), or one set aside facedown
 * (CR 4.8.7), seen by a seat that is not its controller. Where such cards
 * are listed, their order says nothing (`toSeatRefs`).
 */
function inUnorderedGroupFor(card: CardInstance, viewer: Viewer): boolean {
  if (trackableBy(card, viewer)) return false;
  return (
    (card.zone === "corp:archives" && !card.faceup) ||
    card.zone.startsWith("hosted:") ||
    facedownSetAside(card)
  );
}

/** A ref: 64 bits of the HMAC-SHA-256 of `text` under `key`. */
function refFor(text: string, key: string): string {
  return `obj${createHmac("sha256", key).update(text).digest("hex").slice(0, 16)}`;
}

/** How one viewer's payloads name each card, both ways. */
export interface SeatRefs {
  /** Engine id → ref. */
  readonly byId: ReadonlyMap<string, string>;
  /** Ref → engine id. */
  readonly byRef: ReadonlyMap<string, string>;
  /**
   * The cards the viewer cannot tell apart in a group that is not ordered
   * (`inUnorderedGroupFor`): where a list holds several, they are listed in
   * the order of their refs, which change every action, so their place in
   * the list does not follow a card (CR 4.4.2, 1.13.7d, 4.8.7, 10.2.2a).
   */
  readonly unordered: ReadonlySet<string>;
}

export interface SeatRefsOptions {
  /**
   * For reading an intent: also turn back the refs a card the viewer cannot
   * track had at these earlier actions (`viewEpoch` values, such as the one
   * of the last snapshot the host sent this seat), so an intent built just
   * before the other seat acted still names its card. Only `byRef` grows; a
   * view never carries these refs. A host passes only epochs whose refs the
   * seat holds no newer refs for, or whether its intent is accepted could
   * tell the seat that two refs name the same card (CR 10.2.2b).
   */
  readonly pastEpochs?: readonly number[];
}

/**
 * The ref of every card for `viewer` in this state. A card's ref is the
 * same for every viewer that may keep track of it, and changes when it
 * becomes a new object (CR 1.12.1).
 */
export function seatRefs(
  state: GameState,
  viewer: Viewer,
  options: SeatRefsOptions = {},
): SeatRefs {
  const key = state.refKey ?? UNKEYED;
  const epoch = state.viewEpoch ?? 0;
  const byId = new Map<string, string>();
  const byRef = new Map<string, string>();
  const name = (input: string): string => {
    let ref = refFor(input, key);
    // Two cards never share a ref, so a ref always names one card.
    for (let n = 1; byRef.has(ref); n++) ref = refFor(`${input}|${n}`, key);
    return ref;
  };
  const untracked: Array<[string, string]> = [];
  const unordered = new Set<string>();
  for (const card of Object.values(state.cards)) {
    const object = `${card.id}|${card.objectNumber ?? 0}|${objectZoneOf(state, card.zone)}|`;
    const trackable = trackableBy(card, viewer);
    const ref = name(trackable ? object : `${object}${viewer}|${epoch}`);
    byId.set(card.id, ref);
    byRef.set(ref, card.id);
    if (!trackable) untracked.push([card.id, object]);
    if (inUnorderedGroupFor(card, viewer)) unordered.add(card.id);
  }
  const past = new Set(
    (options.pastEpochs ?? []).filter((e) => e >= 0 && e < epoch),
  );
  for (const back of past) {
    for (const [id, object] of untracked) {
      byRef.set(name(`${object}${viewer}|${back}`), id);
    }
  }
  return { byId, byRef, unordered };
}

/** A pattern that finds any of `tokens` as a whole token inside a string. */
export function tokenPattern(tokens: Iterable<string>): RegExp | null {
  const escaped = [...tokens]
    .sort((a, b) => b.length - a.length)
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (escaped.length === 0) return null;
  // A token is bounded by anything but a letter or digit, so one joined to
  // an option's prefix by "-", "_" or ":" (`install-<id>`) is found too.
  return new RegExp(
    `(?<![A-Za-z0-9])(?:${escaped.join("|")})(?![A-Za-z0-9])`,
    "g",
  );
}

/**
 * `value` with every token in `names` replaced by what it maps to: a string
 * that is a token, a token inside a longer string, and an object key. The
 * entries of an object whose keys are tokens come after its other entries,
 * ordered by their new keys, so the order of an id-keyed record says
 * nothing about which card is which.
 */
function renamed<T>(value: T, names: ReadonlyMap<string, string>): T {
  const pattern = tokenPattern(names.keys());
  if (!pattern) return value;
  const swap = (text: string): string =>
    text.replace(pattern, (token) => names.get(token) ?? token);
  const walk = (item: unknown): unknown => {
    if (typeof item === "string") return swap(item);
    if (Array.isArray(item)) return item.map(walk);
    if (item && typeof item === "object") {
      const out: Record<string, unknown> = {};
      const named: Array<[string, unknown]> = [];
      for (const [k, inner] of Object.entries(item)) {
        const key = names.get(k);
        if (key !== undefined) named.push([key, walk(inner)]);
        else out[swap(k)] = walk(inner);
      }
      named.sort(([a], [b]) => (a < b ? -1 : 1));
      for (const [k, inner] of named) out[k] = inner;
      return out;
    }
    return item;
  };
  return walk(value) as T;
}

/**
 * `value` with every card id named by its ref (see `seatRefs`). A record
 * keyed by card ids is reordered by ref: the order cards were dealt in is
 * fixed for the game, so keeping it would let a viewer follow a card from
 * one ref to the next (CR 1.12.1, 10.2.2b).
 */
export function toSeatRefs<T>(value: T, refs: SeatRefs): T {
  return renamed(unorderedByRef(value, refs), refs.byId);
}

/**
 * `value` with every list that holds two or more of `refs.unordered`
 * listing them in the order of their refs, in the places they held, the
 * other items staying where they are. An item is one of them when it is the
 * card: its id, a row whose `id` or `cardId` is that id (a hosted-card or
 * set-aside view), or a legal intent (`action` or `intent`) whose `cardId`
 * is (CR 4.4.2, 1.13.7d, 4.8.7, 10.2.2a).
 */
function unorderedByRef<T>(value: T, refs: SeatRefs): T {
  if (refs.unordered.size === 0) return value;
  const card = (v: unknown): string | null =>
    typeof v === "string" && refs.unordered.has(v) ? v : null;
  const field = (v: unknown, key: string): unknown =>
    v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)[key]
      : undefined;
  const named = (item: unknown): string | null =>
    card(item) ??
    card(field(item, "id")) ??
    card(field(item, "cardId")) ??
    card(field(field(item, "action"), "cardId")) ??
    card(field(field(item, "intent"), "cardId"));
  const walk = (item: unknown): unknown => {
    if (Array.isArray(item)) {
      const out = item.map(walk);
      const at: number[] = [];
      const ids: string[] = [];
      out.forEach((entry, i) => {
        const id = named(entry);
        if (id !== null) {
          at.push(i);
          ids.push(id);
        }
      });
      if (at.length < 2) return out;
      const rows = at.map((i, k) => ({
        row: out[i],
        ref: refs.byId.get(ids[k]!) ?? "",
      }));
      rows.sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
      at.forEach((i, k) => {
        out[i] = rows[k]!.row;
      });
      return out;
    }
    if (item && typeof item === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, inner] of Object.entries(item)) out[k] = walk(inner);
      return out;
    }
    return item;
  };
  return walk(value) as T;
}

/**
 * `value` with every ref turned back into its engine id, for an intent a
 * seat sends. Strings that are not refs are left as they are.
 */
export function fromSeatRefs<T>(value: T, refs: SeatRefs): T {
  return renamed(value, refs.byRef);
}
