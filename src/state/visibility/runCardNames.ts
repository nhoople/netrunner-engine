/**
 * Which card names in the run a seat may no longer tie to a card
 * (CR 1.12.1, 10.2.2a).
 *
 * The run names many cards by engine id: ice passed or bypassed, cards that
 * may not be accessed, sources of effects. An id stays the same when its
 * card moves, but the card is then a new object (CR 1.12.1). If it went
 * where a viewer cannot keep track of it, such as HQ, and is installed
 * again, the id in the run would tell the viewer that the new facedown card
 * is the ice they passed, which they may not learn (CR 10.2.2a, 10.2.2b).
 *
 * So when a card becomes a new object (`newObject` in `zones.ts`), each
 * place in the run that names it is noted, with the viewers who lost track
 * of it (`noteEarlierObject`), and `withoutLostCards` takes those names out
 * of that viewer's view of the run. The engine's own rules read the run as
 * before. This covers a card id anywhere in the run, in any field;
 * `tests/state/visibility/run-card-ids-in-view.test.ts` holds what each
 * field shows.
 */
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type { Viewer } from "../types/publicView.js";
import type { EarlierObjectName, RunState } from "../types/run.js";
import type { ZoneId } from "../types/shared.js";
import { redactSecretIds, runnerSeesAccessedCard } from "./seatVisibility.js";
import { tokenPattern, trackableBy } from "./seatRefs.js";

const VIEWERS: readonly Viewer[] = ["corp", "runner", "spectator"];

/** The engine's own note, which is not itself a place that names a card. */
const NOTE: keyof RunState = "earlierObjectNames";

/**
 * True when `text` is `cardId` or holds it as a whole token, and not only as
 * the end of a longer id (Eater's in Cloud Eater's).
 */
function names(state: GameState, text: string, cardId: string): boolean {
  if (text === cardId) return true;
  if (!text.includes(cardId) || state.cards[text]) return false;
  const ids = Object.keys(state.cards).filter(
    (id) => id.includes(cardId) && text.includes(id),
  );
  return text.match(tokenPattern([cardId, ...ids])!)?.includes(cardId) ?? false;
}

/**
 * The place of a list's items, or of what an object holds under `key`. The
 * items of a list share a place, since a list may lose its first item, and
 * so do the entries of a record keyed by card ids.
 */
const itemPlace = (place: string): string => `${place}[]`;
const keyPlace = (place: string): string => `${place}{}`;
function innerPlace(state: GameState, place: string, key: string): string {
  if (state.cards[key]) return `${place}.*`;
  return place ? `${place}.${key}` : key;
}

/** How many times each place in the run names `cardId`. */
function placesNaming(
  state: GameState,
  run: RunState,
  cardId: string,
): Map<string, number> {
  const found = new Map<string, number>();
  const visit = (text: string, place: string): void => {
    if (names(state, text, cardId))
      found.set(place, (found.get(place) ?? 0) + 1);
  };
  const walk = (item: unknown, place: string): void => {
    if (typeof item === "string") visit(item, place);
    else if (Array.isArray(item)) {
      for (const inner of item) walk(inner, itemPlace(place));
    } else if (item && typeof item === "object") {
      for (const [key, inner] of Object.entries(item)) {
        if (item === run && key === NOTE) continue;
        visit(key, keyPlace(place));
        walk(inner, innerPlace(state, place, key));
      }
    }
  };
  walk(run, "");
  return found;
}

/**
 * The viewers who cannot keep track of `card` as it is (`trackableBy`). The
 * Runner can follow a card they accessed in HQ as it is installed
 * (CR 7.3.1a's example); `from` is the zone it is moving from, if it is.
 */
function lostBy(state: GameState, card: CardInstance, from?: ZoneId): Viewer[] {
  return VIEWERS.filter(
    (viewer) =>
      !trackableBy(card, viewer) &&
      !(viewer === "runner" && runnerSeesAccessedCard(state, card.id, from)),
  );
}

/**
 * `was`, as it stood before it moved, is now a new object (CR 1.12.1):
 * every name the run holds for it is a name of the earlier object. Called
 * once the move is made.
 */
export function noteEarlierObject(state: GameState, was: CardInstance): void {
  const run = state.run;
  if (!run) return;
  const places = placesNaming(state, run, was.id);
  const others = (run.earlierObjectNames ?? []).filter(
    (note) => note.cardId !== was.id,
  );
  if (places.size === 0) {
    if (run.earlierObjectNames) run.earlierObjectNames = others;
    return;
  }
  const earlier = new Map(
    (run.earlierObjectNames ?? [])
      .filter((note) => note.cardId === was.id)
      .map((note) => [note.place, note]),
  );
  const lost = lostBy(state, was, was.zone);
  const notes = [...places].map(([place, count]): EarlierObjectName => {
    const lostCounts = { ...earlier.get(place)?.lost };
    for (const viewer of lost) lostCounts[viewer] = count;
    return { place, cardId: was.id, count, lost: lostCounts };
  });
  run.earlierObjectNames = [...others, ...notes];
}

/**
 * Bring the notes up to date once cards have settled where they are: a
 * viewer who cannot keep track of the card there has lost the earlier
 * object, and a name the run no longer holds is forgotten, so that the same
 * card named there later is the new object.
 */
export function settleEarlierObjects(state: GameState): void {
  const run = state.run;
  if (!run?.earlierObjectNames) return;
  const places = new Map<string, Map<string, number>>();
  const kept: EarlierObjectName[] = [];
  for (const note of run.earlierObjectNames) {
    const card = state.cards[note.cardId];
    if (!card) continue;
    let named = places.get(note.cardId);
    if (!named) {
      named = placesNaming(state, run, note.cardId);
      places.set(note.cardId, named);
    }
    const count = Math.min(note.count, named.get(note.place) ?? 0);
    if (count === 0) continue;
    const lost: EarlierObjectName["lost"] = {};
    for (const viewer of VIEWERS) {
      const before = Math.min(note.lost[viewer] ?? 0, count);
      if (before > 0) lost[viewer] = before;
    }
    for (const viewer of lostBy(state, card)) lost[viewer] = count;
    kept.push({ ...note, count, lost });
  }
  if (kept.length > 0) run.earlierObjectNames = kept;
  else delete run.earlierObjectNames;
}

/** True when `place` is `at` or inside what `at` holds. */
const within = (place: string, at: string): boolean =>
  place.startsWith(at) && /^($|[.[{])/.test(place.slice(at.length));

/** The run's fields that hold one card id. */
type RunCardField = {
  [K in keyof RunState]-?: string extends RunState[K] ? K : never;
}[keyof RunState];

/**
 * Set `field` to name `cardId` as it is now, though the field may already
 * name the object it was before it moved: ice passed, returned to HQ,
 * installed again and passed again is known to the Runner who just passed
 * it (CR 1.12.1). For a field that keeps its value until it is set again;
 * one that is cleared first needs no such call (`settleEarlierObjects`).
 */
export function nameCardInRun(
  run: RunState,
  field: RunCardField,
  cardId: string,
): void {
  run[field] = cardId;
  if (!run.earlierObjectNames) return;
  run.earlierObjectNames = run.earlierObjectNames.filter(
    (note) => !within(note.place, field),
  );
}

/** The run's lists of card ids. */
type RunCardList = {
  [K in keyof RunState]-?: string[] extends RunState[K] ? K : never;
}[keyof RunState];

/**
 * `list`, the run's list at `place` that holds each card once, with `cardId`
 * on it. A card only there from before it moved is a new object
 * (CR 1.12.1), so it is added again after the earlier name: a Corp who
 * watched a reinstalled icebreaker break again sees it there, and cannot
 * tell which earlier entry was the same card. So such a list can hold an id
 * twice, and a rule that reads it takes each card once.
 */
export function withCardNamed(
  run: RunState,
  place: string,
  list: readonly string[] | undefined,
  cardId: string,
): string[] {
  const held = list ?? [];
  const earlier =
    run.earlierObjectNames?.find(
      (note) => note.place === place && note.cardId === cardId,
    )?.count ?? 0;
  const count = held.filter((id) => id === cardId).length;
  return count > earlier ? [...held] : [...held, cardId];
}

/** Add `cardId` to `field`, a list that holds each card once (`withCardNamed`). */
export function listCardInRun(
  run: RunState,
  field: RunCardList,
  cardId: string,
): void {
  run[field] = withCardNamed(run, `${field}[]`, run[field], cardId);
}

/**
 * A record of the run names `cardId`, its key at `place` (`x{}`), again, as
 * the object it is. A record has one entry for a card, so the new name takes
 * the earlier one's place. True when the entry was of an earlier object: what
 * it held then is not the new object's (CR 1.12.2).
 */
export function namedAgainInRun(
  run: RunState,
  place: string,
  cardId: string,
): boolean {
  const notes = run.earlierObjectNames ?? [];
  const others = notes.filter(
    (note) => note.place !== place || note.cardId !== cardId,
  );
  if (others.length === notes.length) return false;
  run.earlierObjectNames = others;
  return true;
}

/** The run's records of one card id for each card. */
type RunCardPairs = {
  [K in keyof RunState]-?: NonNullable<RunState[K]> extends Record<
    string,
    string
  >
    ? string extends keyof NonNullable<RunState[K]>
      ? K
      : never
    : never;
}[keyof RunState];

/**
 * Set the run's record `field` to hold `namedId` for `keyId`, both as they
 * are now (CR 1.12.1). The entry goes last, after every earlier name of
 * `namedId`: another card's entry may name the object it was before.
 */
export function pairCardsInRun(
  run: RunState,
  field: RunCardPairs,
  keyId: string,
  namedId: string,
): void {
  const { [keyId]: was, ...rest } = run[field] ?? {};
  if (was !== undefined) {
    const index = Object.entries(run[field]!)
      .filter(([, id]) => id === was)
      .findIndex(([key]) => key === keyId);
    // One name of `was` fewer: of the earlier object, if among its first.
    const less = (count: number): number => (index < count ? count - 1 : count);
    run.earlierObjectNames = run.earlierObjectNames?.map((note) => {
      if (note.place !== `${field}.*` || note.cardId !== was) return note;
      const lost: EarlierObjectName["lost"] = {};
      for (const viewer of VIEWERS) lost[viewer] = less(note.lost[viewer] ?? 0);
      return { ...note, count: less(note.count), lost };
    });
  }
  run[field] = { ...rest, [keyId]: namedId };
  namedAgainInRun(run, keyPlace(field), keyId);
}

/**
 * The card `field` names, unless it has become a new object since: the ice
 * the Runner encountered is not the ice it was installed as later
 * (CR 1.12.1, 1.12.2). For a name that outlives the run.
 */
export function objectNamedInRun(
  run: RunState,
  field: RunCardField,
): string | undefined {
  const cardId = run[field] ?? undefined;
  const moved = run.earlierObjectNames?.some(
    (note) => note.place === field && note.cardId === cardId,
  );
  return moved ? undefined : cardId;
}

/**
 * What the run holds at `from` is copied or moved to `to`: a name of an
 * earlier object is still one there. Call it with every such copy, such as
 * an encounter set aside and resumed (CR 6.5.9a).
 */
export function carryEarlierNames(
  run: RunState,
  from: string,
  to: string,
): void {
  if (!run.earlierObjectNames) return;
  run.earlierObjectNames = [
    ...run.earlierObjectNames.filter((note) => !within(note.place, to)),
    ...run.earlierObjectNames
      .filter((note) => within(note.place, from))
      .map((note) => ({ ...note, place: to + note.place.slice(from.length) })),
  ];
}

/**
 * `shown`, a copy of the run, as `viewer` may hold it: a name of an earlier
 * object that they lost track of is taken out the way an id they may not
 * hold is (`redactSecretIds`), so a list keeps its length (CR 10.2.2a).
 */
export function withoutLostCards<T extends object>(
  state: GameState,
  shown: T,
  viewer: Viewer,
): T {
  // How many of the first names at each place are of the earlier object.
  const left = new Map<string, Map<string, number>>();
  for (const note of state.run?.earlierObjectNames ?? []) {
    const count = note.lost[viewer] ?? 0;
    if (count === 0) continue;
    const at = left.get(note.place) ?? new Map<string, number>();
    at.set(note.cardId, count);
    left.set(note.place, at);
  }
  if (left.size === 0) return shown;
  const lostIn = (text: string, place: string): Set<string> => {
    const lost = new Set<string>();
    for (const [cardId, count] of left.get(place) ?? []) {
      if (count === 0 || !names(state, text, cardId)) continue;
      lost.add(cardId);
      left.get(place)!.set(cardId, count - 1);
    }
    return lost;
  };
  const walk = (item: unknown, place: string): unknown => {
    if (typeof item === "string") {
      return redactSecretIds(
        item,
        lostIn(item, place),
        Object.keys(state.cards),
      );
    }
    if (Array.isArray(item)) {
      return item.map((inner) => walk(inner, itemPlace(place)));
    }
    if (item && typeof item === "object") {
      const out: Record<string, unknown> = {};
      for (const [key, inner] of Object.entries(item)) {
        // Walked also when the key is hidden, so that its names are counted.
        const held = walk(inner, innerPlace(state, place, key));
        if (lostIn(key, keyPlace(place)).size === 0) out[key] = held;
      }
      return out;
    }
    return item;
  };
  return walk(shown, "") as T;
}
