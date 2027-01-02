/**
 * What a seat can see (CR audit area 4): the one seat-view filter.
 *
 * It decides, for each viewer (the Corp, the Runner, or a spectator), which
 * cards' faces the viewer may see and which card ids it may hold at all,
 * and every payload `getPublicView` sends goes through it
 * (CR 1.21.1–1.21.7, 10.2.1–10.2.3b). Hosts build their seat and spectator
 * views from `getPublicView`, and use `hiddenCards` and `redactSecretIds`
 * for anything else they send, rather than a rule of their own.
 */
import {
  consideredAdvancement,
  gripRevealed,
} from "../cardFlags/cardDeclarations.js";
import { countersOn } from "../counters/counters.js";
import type { CardInstance } from "../types/card.js";
import type { CounterType } from "../types/events.js";
import type { GameState } from "../types/game.js";
import type { PendingAbilityInstance } from "../types/pendingAbilities.js";
import type {
  PendingChoice,
  PendingEffectContinuation,
} from "../types/pendingChoices.js";
import type {
  PublicCardCounters,
  PublicHostedCardView,
  PublicSetAsideCounters,
  Viewer,
} from "../types/publicView.js";
import type { ReactionWindowFrame } from "../types/windows.js";
import type { ZoneId } from "../types/shared.js";
import { lingeringPlayAreaIds, objectZoneOf } from "../zones.js";
import { seatRefs, tokenPattern, toSeatRefs } from "./seatRefs.js";

/** Advancement counters hosted on an installed card. Zero stays unset. */
export function openAdvancement(
  state: GameState,
  card: CardInstance,
): number | null {
  const count = consideredAdvancement(state, card);
  return count > 0 ? count : null;
}

/** Credit counters hosted on an installed card (CR 1.9.5a). Zero stays unset. */
export function openHostedCredits(card: {
  hostedCredits?: number;
}): number | null {
  const count = card.hostedCredits ?? 0;
  return count > 0 ? count : null;
}

/** Recurring credits left on a card (CR 1.10.5, 10.2.3a). Zero stays unset. */
export function openRecurringCredits(card: CardInstance): number | null {
  const count = card.recurringCredits ?? 0;
  return count > 0 ? count : null;
}

/**
 * Every counter on every card the table shows, which both players may always
 * see (CR 1.9.1, 10.2.3a). The cards come in the order the table shows them,
 * which tells nothing of what a facedown one is (CR 10.2.2a).
 */
export function openCounters(state: GameState): PublicCardCounters[] {
  const cardIds = new Set<string>();
  const add = (id: string): void => {
    if (cardIds.has(id)) return;
    cardIds.add(id);
    state.cards[id]?.hostedCardIds?.forEach(add);
  };
  for (const side of ["corp", "runner"] as const) {
    const { identityId, installed, scoreArea } = state[side];
    [
      identityId,
      ...lingeringPlayAreaIds(state, side),
      ...installed,
      ...scoreArea,
    ].forEach(add);
  }
  for (const { ice, root } of Object.values(state.servers)) {
    [...ice, ...root].forEach(add);
  }
  return [...cardIds].flatMap((cardId) => {
    const card = state.cards[cardId];
    if (!card) return [];
    const on = (type: CounterType) => countersOn(state, cardId, type);
    const counters: Record<CounterType, number> = {
      advancement: consideredAdvancement(state, card),
      power: on("power"),
      virus: on("virus"),
      agenda: on("agenda"),
      bad_publicity: on("bad_publicity"),
      credit: on("credit"),
    };
    const recurringCredits = card.recurringCredits ?? 0;
    const any =
      recurringCredits > 0 || Object.values(counters).some((n) => n > 0);
    return any ? [{ cardId, counters, recurringCredits }] : [];
  });
}

/** Counters set aside for the ability that is resolving (CR 9.5.5), which both players may always see (CR 10.2.3a). */
export function openSetAsideCounters(
  state: GameState,
): PublicSetAsideCounters[] {
  const aside = {
    advancement: state.resolvingSetAsideAdvancements,
    power: state.resolvingSetAsidePower,
    virus: state.resolvingSetAsideVirus,
    credit: state.resolvingSetAsideCredits,
  };
  const types = ["advancement", "power", "virus", "credit"] as const;
  return types.flatMap((type) => {
    const held = aside[type];
    return held && held.count > 0
      ? [{ cardId: held.sourceId, type, count: held.count }]
      : [];
  });
}

/**
 * Where the Runner accessed `cardId` this breach, if they did. Written when
 * the access begins (`accessCard`), reset with `accessedCardIds`.
 */
function accessedFrom(
  run: NonNullable<GameState["run"]>,
  cardId: string,
):
  | NonNullable<NonNullable<GameState["run"]>["accessedCardZones"]>[number]
  | undefined {
  // The last note: a card accessed twice, or followed into play after it
  // was accessed in HQ (`noteAccessedCardFollowed`, CR 7.3.1a).
  const notes = run.accessedCardZones ?? [];
  for (let i = notes.length - 1; i >= 0; i--) {
    if (notes[i]!.cardId === cardId)
      return notes[i]!.outsideBreach ? undefined : notes[i];
  }
  return undefined;
}

/**
 * True when the Runner may look at this Corp card because they accessed it.
 * The Runner looks at the card they are accessing (CR 7.1.2), and a card
 * they accessed during a breach stays visible to them for the rest of the
 * breach (CR 7.3.1a) while it is the same object (CR 1.12.1): installed,
 * accessed facedown in Archives (CR 7.3.2a), or still in HQ or R&D. Ending
 * the run ends the breach and the access (CR 6.1.4a). Accessing does not
 * turn a card faceup, so the Corp sees it as its own card and the spectator
 * does not see it (CR 4.6.3, 10.2.2a). `zone`, when given, is where the
 * card is taken to be: an install reads the zone a card waiting in the play
 * area came from (CR 8.5.16a).
 */
export function runnerSeesAccessedCard(
  state: GameState,
  cardId: string,
  zone?: ZoneId,
): boolean {
  const run = state.run;
  if (!run) return false;
  if (run.endedTheRun) return false;
  if (run.accessingCardId === cardId) return true;
  // An encounter forced during an access (Ganked!) is inside the breach,
  // which goes on after it (CR 6.1.4b), though the timing structure is the
  // run's meanwhile.
  const inBreach =
    state.timing.structure === "breach" ||
    Boolean(run.resumeAccessAfterReencounter);
  if (!inBreach) return false;
  // The same object only while it stays in the zone where it was accessed
  // (CR 1.12.1): the play area is one zone (CR 4.6.1), so an installed card
  // stays the same object in any server, and a card accessed in HQ and then
  // installed is a new one.
  const card = state.cards[cardId];
  // Not accessed this breach: no zone noted.
  const note = accessedFrom(run, cardId);
  if (!card || note === undefined) return false;
  // A card that left the zone and came back is a new object (CR 1.12.1).
  // An install reading the zone a card came from (`zone`) counts the one
  // move that took it from there to the play area (CR 8.5.16a).
  if (note.objectNumber !== undefined) {
    const moved =
      zone !== undefined &&
      objectZoneOf(state, zone) !== objectZoneOf(state, card.zone);
    if ((card.objectNumber ?? 0) !== note.objectNumber + (moved ? 1 : 0)) {
      return false;
    }
  }
  return (
    objectZoneOf(state, note.zone) === objectZoneOf(state, zone ?? card.zone)
  );
}

/**
 * A card with "While the Runner is accessing this card in R&D, they must
 * reveal it" is shown to both players for the whole access (CR 1.21.7).
 */
function revealedWhileAccessed(state: GameState, card: CardInstance): boolean {
  const run = state.run;
  if (!run || run.endedTheRun || run.accessingCardId !== card.id) return false;
  if (!card.mustRevealWhenAccessedFromRd) return false;
  return accessedFrom(run, card.id)?.zone === "corp:rd";
}

/** What a viewer may not see right now (CR 1.21, 10.2.2a). */
export interface HiddenCards {
  /** Cards whose face (title, type, text) the viewer may not see. */
  readonly face: ReadonlySet<string>;
  /**
   * Cards whose id the viewer may not hold at all: cards in a hand or a
   * deck it may not see into. Following such an id would tell which card
   * moved, or how a deck is ordered (CR 4.1.5, 10.2.2a). Always part of
   * `face`. The id of a facedown card in a public zone is open: where it is
   * is open information (CR 1.21.1, 10.2.3a).
   */
  readonly ids: ReadonlySet<string>;
}

type Verdict = "open" | "face" | "secret";

/**
 * Every card the viewer may not see, and the ones whose ids it may not
 * hold. A spectator sees open information only (CR 10.2.3a): what is faceup
 * or revealed to both players, never what one player looks at or accesses.
 */
export function hiddenCards(state: GameState, viewer: Viewer): HiddenCards {
  const face = new Set<string>();
  const ids = new Set<string>();
  const decks = new Set([...state.corp.deck, ...state.runner.deck]);
  const hands = new Set([...state.corp.hand, ...state.runner.hand]);
  const gripOpen = gripRevealed(state);
  for (const card of Object.values(state.cards)) {
    const verdict = cardVerdict(state, card, viewer, decks, hands, gripOpen);
    switch (verdict) {
      case "secret":
        ids.add(card.id);
        face.add(card.id);
        break;
      case "face":
        face.add(card.id);
        break;
      case "open":
        break;
      default: {
        const unknown: never = verdict;
        throw new Error(`unknown verdict ${String(unknown)}`);
      }
    }
  }
  return { face, ids };
}

function cardVerdict(
  state: GameState,
  card: CardInstance,
  viewer: Viewer,
  decks: ReadonlySet<string>,
  hands: ReadonlySet<string>,
  gripOpen: boolean,
): Verdict {
  if (card.type === "identity") return "open";
  // Shown to all players until the ability finishes or the card moves
  // (CR 1.21.3, 1.21.4, 1.21.6), or for the whole access (CR 1.21.7).
  if (card.revealing || revealedWhileAccessed(state, card)) return "open";
  // The player looking at a card sees it, whoever owns it, and does not
  // show it to anyone else (CR 1.21.2, 8.7.1a). A spectator never looks.
  if (card.lookedBy === viewer) return "open";
  // A card accessed in HQ and waiting in the play area to be installed is
  // still known to the Runner while it waits (CR 7.3.1a, 7.3.1a.ex1,
  // 8.5.16a). Once installed facedown the view hides it again.
  const waitingFrom =
    state.cardBeingInstalled?.cardId === card.id
      ? state.cardBeingInstalled.from
      : undefined;
  if (
    viewer === "runner" &&
    runnerSeesAccessedCard(state, card.id, waitingFrom)
  ) {
    return "open";
  }
  // A card in a deck is neither faceup nor facedown: neither player sees
  // it, its owner included (CR 1.21.1a, 4.1.5).
  if (decks.has(card.id)) return "secret";
  // Taken from a deck while an ability resolves (in no deck, but still in a
  // deck's zone): seen by the player looking at it, or by everyone once
  // revealed (CR 1.21.6).
  if (card.zone === "corp:rd" || card.zone === "runner:stack") {
    return card.lookedBy || !card.faceup ? "secret" : "open";
  }
  if (hands.has(card.id)) {
    if (card.side === viewer) return "open";
    // A card that says the grip is revealed shows it to both players
    // (CR 1.21.3, 10.2.3b).
    if (card.side === "runner" && gripOpen) return "open";
    return "secret";
  }
  // Cards set aside from R&D while a player arranges them, those still to
  // place and those already placed: no one else may look at them, their
  // owner included when the other player arranges (CR 8.3.3a, Cataloguer),
  // and which card was placed when is secret (CR 8.3.3, 4.8.7).
  if (
    !card.faceup &&
    card.lookedBy !== undefined &&
    card.lookedBy !== viewer &&
    // Stryker disable next-line ConditionalExpression: survivor: needs a Corp-looked card installed facedown mid-run; no test reaches it yet; see TL-coverage row in engine #1231 (test on claude/architect-mid-run-view-test)
    (state.turn.rdLookedCards.includes(card.id) ||
      state.turn.rdArrangePlaced.includes(card.id))
  ) {
    return "secret";
  }
  // A player may look at facedown cards they control (CR 1.21.2a).
  if (card.side === viewer) return "open";
  if (card.faceup || card.rezzed) return "open";
  // Removed-from-game cards are open information (CR 4.9.6).
  if (card.zone === "removed-from-game") return "open";
  return "face";
}

/** True when `viewer` may see `cardId`'s face now. */
export function canSeeCard(
  state: GameState,
  cardId: string,
  viewer: Viewer,
): boolean {
  return !hiddenCards(state, viewer).face.has(cardId);
}

/**
 * Whether the Corp or a spectator may not see the card being accessed: a
 * card in R&D (CR 7.1.2), in HQ, or facedown (CR 10.2.2a, 10.2.3a). Each
 * step of such an access must look the same whatever the card is, or its
 * timing tells that seat about it (CR 10.2.2b).
 */
export function accessHiddenFromASeat(
  state: GameState,
  cardId: string,
): boolean {
  return (
    !canSeeCard(state, cardId, "corp") ||
    !canSeeCard(state, cardId, "spectator")
  );
}

/** Face of a card for a viewer, from the viewer's hidden set. */
export function faceFor(
  card: CardInstance,
  hidden: HiddenCards,
): { title: string | null; type: CardInstance["type"] | null } {
  const open = !hidden.face.has(card.id);
  return { title: open ? card.title : null, type: open ? card.type : null };
}

/** Hosted-card public rows for a host (CR 4.6.5). */
export function hostedCardViews(
  state: GameState,
  hostId: string,
  hidden: HiddenCards,
): PublicHostedCardView[] {
  const host = state.cards[hostId];
  if (!host?.hostedCardIds) return [];
  const out: PublicHostedCardView[] = [];
  for (const hid of host.hostedCardIds) {
    const card = state.cards[hid];
    if (!card) continue;
    const face = faceFor(card, hidden);
    out.push({
      id: hid,
      title: face.title,
      type: face.type,
      faceup: card.faceup,
      side: card.side,
    });
  }
  return out;
}

/** Every string inside an effect tree: the card ids it can name. */
export function stringsIn(value: unknown, out: Set<string>): void {
  if (typeof value === "string") out.add(value);
  // An array's values are its items.
  else if (value instanceof Object) {
    for (const item of Object.values(value)) stringsIn(item, out);
  }
}

/**
 * `value` with every card id in `secret` taken out (CR 4.1.5, 10.2.2a): a
 * string that is such an id becomes null, an id inside a longer string
 * becomes `[hidden]`, and an object key that names one is left out, so an
 * id-keyed record cannot carry it either. Arrays keep their length: how
 * many cards there are is open information (CR 10.2.3a). One id can end
 * with another (Cloud Eater's with Eater's), so `known` gives the game's
 * other ids: a secret one is not looked for inside those.
 */
export function redactSecretIds<T>(
  value: T,
  secret: ReadonlySet<string>,
  // Stryker disable next-line ArrayDeclaration: no secret id is part of the stand-in id
  known: Iterable<string> = [],
): T {
  const secretPattern = tokenPattern(secret);
  if (!secretPattern) return value;
  // Made only for a text that names a secret id: most name none.
  let pattern: RegExp | null = null;
  const redacted = (text: string) => {
    // Stryker disable next-line ConditionalExpression: only a shortcut; the pattern below leaves such a text as it is
    if (text.search(secretPattern) < 0) return text;
    pattern ??= tokenPattern(new Set([...secret, ...known]))!;
    return text.replace(pattern, (id) => (secret.has(id) ? "[hidden]" : id));
  };
  const walk = (item: unknown): unknown => {
    if (typeof item === "string") {
      if (secret.has(item)) return null;
      return redacted(item);
    }
    if (Array.isArray(item)) return item.map(walk);
    if (item && typeof item === "object") {
      const out: Record<string, unknown> = {};
      for (const [key, inner] of Object.entries(item)) {
        if (redacted(key) !== key) continue;
        out[key] = walk(inner);
      }
      return out;
    }
    return item;
  };
  return walk(value) as T;
}

/**
 * What a payload may carry to `viewer`: the card ids it may not hold taken
 * out (`redactSecretIds`), and every other card named by its ref, so the
 * viewer cannot follow a card it saw into a zone that hides it
 * (`seatRefs.ts`; CR 1.12.1, 10.2.2a). Every view, and anything else sent
 * to a seat, goes through it.
 */
export function seatPayload<T>(
  state: GameState,
  viewer: Viewer,
  value: T,
  hidden: HiddenCards = hiddenCards(state, viewer),
): T {
  return toSeatRefs(
    redactSecretIds(value, hidden.ids, Object.keys(state.cards)),
    seatRefs(state, viewer),
  );
}

/**
 * The other player's pending ability instances from cards the viewer may
 * not see (CR 10.2.2a). Knowing an instance is there would tell the viewer
 * what the card is (Subliminal Messaging facedown in Archives), so it is
 * left out of their view entirely, including from a facedown installed
 * card, until its effect is public (decided 2026-11-21).
 */
function hiddenInstances(
  state: GameState,
  viewer: Viewer,
  hidden: HiddenCards,
): Set<string> {
  const out = new Set<string>();
  for (const instance of state.pendingAbilities) {
    if (instance.controller === viewer) continue;
    if (
      hidden.face.has(instance.sourceId) ||
      instance.sourceHiddenFromOpponent
    ) {
      out.add(instance.id);
    }
  }
  return out;
}

/**
 * Ids an option may not name to the viewer: the cards it may not see and
 * the other player's pending instances from them (CR 10.2.2a). An option
 * that triggers one of those instances (CR 9.2.8d) is shown without its
 * label.
 */
export function secretIdsFrom(
  state: GameState,
  viewer: Viewer,
  hidden: HiddenCards = hiddenCards(state, viewer),
): string[] {
  return [...hidden.face, ...hiddenInstances(state, viewer, hidden)];
}

/** A server's name as both players read it. */
export function serverName(serverId: string): string {
  if (serverId === "hq") return "HQ";
  if (serverId === "rd") return "R&D";
  if (serverId === "archives") return "Archives";
  return serverId.replace("remote-", "Remote ");
}

/**
 * How a label names a card to `viewer`: its title when the viewer may see
 * its face, otherwise only where it is, which is open information
 * (CR 4.6.3, 10.2.2a, 10.2.3a). An unrezzed ice is named by the server it
 * protects and its position from the outermost (CR 4.6.9a), a facedown card
 * in a root by its server, a facedown hosted card by its host, and a card in
 * R&D by its place from the top (CR 4.2.3), and a facedown card in the rig
 * by its place in install order, which is open (CR 8.1.4b). The chooser's
 * own cards keep their titles (CR 1.21.2a), so a Corp choice over its
 * facedown cards still names them.
 */
export function openCardName(
  state: GameState,
  cardId: string,
  viewer: Viewer,
  hidden: HiddenCards = hiddenCards(state, viewer),
): string {
  const card = state.cards[cardId];
  if (!card) return "a card";
  if (!hidden.face.has(cardId)) return card.title;
  for (const [sid, server] of Object.entries(state.servers)) {
    const position = server.ice.indexOf(cardId);
    if (position >= 0) {
      return `the unrezzed ice protecting ${serverName(sid)}, position ${position + 1} from the outermost`;
    }
    if (server.root.includes(cardId)) {
      const facedown = server.root.filter((id) => hidden.face.has(id));
      const where = `in the root of ${serverName(sid)}`;
      return facedown.length > 1
        ? `facedown card ${facedown.indexOf(cardId) + 1} ${where}`
        : `the facedown card ${where}`;
    }
  }
  const host = card.hostId ? state.cards[card.hostId] : undefined;
  if (host) {
    const facedown = (host.hostedCardIds ?? []).filter((id) =>
      hidden.face.has(id),
    );
    // A group hosted facedown without being installed is not ordered
    // (CR 1.13.7d): a seat that cannot tell its cards apart numbers them in
    // the order of their refs, which change every action, not in the order
    // they were hosted.
    if (facedown.length > 1) {
      const refs = seatRefs(state, viewer);
      const slots = facedown.flatMap((id, i) =>
        refs.unordered.has(id) ? [i] : [],
      );
      const byRef = slots
        .map((i) => facedown[i]!)
        .sort((a, b) => (refs.byId.get(a)! < refs.byId.get(b)! ? -1 : 1));
      slots.forEach((i, k) => {
        facedown[i] = byRef[k]!;
      });
    }
    const on = `hosted on ${openCardName(state, host.id, viewer, hidden)}`;
    return facedown.length > 1
      ? `facedown card ${facedown.indexOf(cardId) + 1} ${on}`
      : `a facedown card ${on}`;
  }
  const fromTop = state.corp.deck.indexOf(cardId);
  if (fromTop >= 0) return `the card ${fromTop + 1} from the top of R&D`;
  // The rig is in install order, and when and how each facedown card was
  // installed is open (CR 8.1.4b).
  const rig = state.runner.installed.filter((id) => hidden.face.has(id));
  if (rig.includes(cardId)) {
    return rig.length > 1
      ? `facedown card ${rig.indexOf(cardId) + 1} in the rig`
      : "the facedown card in the rig";
  }
  return "a hidden card";
}

/**
 * True for a card in the play area, installed or hosted on a card there:
 * where it is is open information even when its face is not (CR 4.6.2,
 * 4.6.5, 10.2.3a).
 */
function inPlayLocation(state: GameState, card: CardInstance): boolean {
  return objectZoneOf(state, card.zone) === "play-area";
}

/** True when `value` names a card or pending instance in `secret`. */
function names(value: unknown, secret: ReadonlySet<string>): boolean {
  const named = new Set<string>();
  stringsIn(value, named);
  return [...named].some((item) => secret.has(item));
}

/**
 * An effect tree that installs one of `secret`: `install_runner_card` or an
 * `install_…` kind that wraps it.
 */
function installsOneOf(value: unknown, secret: ReadonlySet<string>): boolean {
  if (Array.isArray(value)) return value.some((v) => installsOneOf(v, secret));
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (
    typeof record.kind === "string" &&
    record.kind.startsWith("install_") &&
    typeof record.cardId === "string" &&
    secret.has(record.cardId)
  ) {
    return true;
  }
  return Object.values(record).some((v) => installsOneOf(v, secret));
}

/** Whether a choice option's id names `cardId` (`id`, `prefix:id`, `id:suffix` or `a:id:b`). */
export function idNames(optionId: string, cardId: string): boolean {
  if (optionId === cardId) return true;
  return (
    optionId.endsWith(`:${cardId}`) ||
    optionId.startsWith(`${cardId}:`) ||
    optionId.includes(`:${cardId}:`)
  );
}

function namesOneOf(value: unknown, secret: ReadonlySet<string>): boolean {
  if (typeof value === "string") return secret.has(value);
  if (Array.isArray(value)) return value.some((v) => namesOneOf(v, secret));
  if (!value || typeof value !== "object") return false;
  return Object.values(value as Record<string, unknown>).some((v) =>
    namesOneOf(v, secret),
  );
}

/**
 * True when the open choice is shown to this viewer as the chooser's
 * opponent (Chronos Protocol: the Corp looks at the grip). Only the other
 * player looks; a spectator sees neither hand (CR 1.21.2, 10.2.2a), so the
 * usual hiding applies to them.
 */
export function shownTo(
  choice: { shownToOpponent?: boolean },
  viewer: Viewer,
): boolean {
  return choice.shownToOpponent === true && viewer !== "spectator";
}

/**
 * True when the Runner or a spectator may not see the face of one of the
 * Corp's `cardIds` (HQ, or the facedown cards in Archives: CR 4.4.6c,
 * 10.2.2a). A Corp choice over such cards opens whenever this holds, with
 * its option count hidden (`optionCountHidden`) and a "none" option when
 * no card qualifies: whether the choice opens, and how many options it
 * offers, would otherwise tell which of them qualify (CR 10.2.2b). When it
 * does not hold, every candidate is open information (CR 10.2.3a).
 */
export function corpCardsHiddenFromOpponent(
  state: GameState,
  cardIds: readonly string[],
): boolean {
  return (["runner", "spectator"] as const).some((viewer) => {
    const hidden = hiddenCards(state, viewer);
    return cardIds.some((id) => hidden.face.has(id));
  });
}

/**
 * True when the other player's open choice offers cards in a hand or deck
 * the viewer may not see (Rigging Up and Topan install from the grip,
 * Paule's Café hosts from it, a Corp choice over HQ), or a pick among
 * cards the chooser is looking at (a look at R&D): how many options there
 * are would tell how many of those cards qualify (CR 10.2.2a). The
 * viewer is shown that a choice is open, not its options.
 */
export function choiceCountHiddenFrom(
  state: GameState,
  viewer: Viewer,
  hidden: HiddenCards = hiddenCards(state, viewer),
): boolean {
  // A question of which credits to pay with stands in for the choice it
  // waits on, and tells no more than that choice would (CR 10.2.2b).
  return [state.pendingChoice, state.pendingCost?.credits?.choice].some(
    (choice) => choice && isHiddenChoice(state, viewer, hidden, choice),
  );
}

function isHiddenChoice(
  state: GameState,
  viewer: Viewer,
  hidden: HiddenCards,
  choice: PendingChoice,
): boolean {
  if (choice.chooser === viewer || shownTo(choice, viewer)) return false;
  if (choice.optionCountHidden) return true;
  // A pick among cards the chooser is looking at and the viewer may not see
  // (Psychokinesis, Poétrï, Architect, Accelerated Diagnostics at the top of
  // R&D), or the step that follows it: which cards qualify follows their
  // faces, so how many options there are, or that only "decline" is
  // offered, would tell the viewer about them (CR 1.21.2, 10.2.2a, 10.2.2b).
  // Such a pick offers the qualifying looked-at cards beside a way to
  // decline ("decline", "play-looked:none"), or only the decline when none
  // qualifies; either way the viewer sees one hidden option. A look that
  // offers every looked-at card beside "leave it" (Blueberry!™ Diesel and
  // Paragon at the top of the stack) is collapsed too: its count follows
  // the printed number, so the viewer loses nothing, and showing it only
  // when every card is offered would tell them every card qualified. A
  // choice with no decline beside the looked-at cards stays in view:
  // arranging every looked-at card, "leave it or trash it", naming a card
  // type, or a later choice of the same ability over cards on the table
  // (CR 10.2.3a, 10.2.3b).
  if (choice.look) {
    const looked = [...hidden.face].filter(
      (id) => state.cards[id].lookedBy === choice.chooser,
    );
    const namesLooked = choice.options.map((option) =>
      looked.some((id) => idNames(option.id, id)),
    );
    const offersLooked = namesLooked.some(Boolean);
    const offersDecline = namesLooked.some((names) => !names);
    // A lone option is the decline only when it names no card at all: a
    // later step of the same ability over one card on the table stays in
    // view (CR 10.2.3a).
    const onlyDecline =
      choice.options.length === 1 &&
      !Object.keys(state.cards).some((id) =>
        idNames(choice.options[0]!.id, id),
      );
    if (looked.length > 0 && offersDecline && (offersLooked || onlyDecline)) {
      return true;
    }
  }
  // An install from the grip or the stack the viewer may not see: which
  // cards can be installed follows their faces (CR 8.7.2e, 10.2.2a).
  const runnerSecret = new Set(
    [...state.runner.hand, ...state.runner.deck].filter((id) =>
      hidden.face.has(id),
    ),
  );
  if (
    choice.options.some((option) => installsOneOf(option.effect, runnerSecret))
  ) {
    return true;
  }
  // Any other choice over hidden cards in a hand (Paule's Café hosts a
  // program or hardware from the grip; Humanoid Resources plays an operation
  // from HQ): which cards qualify follows their faces, so how many options
  // there are would tell how many do, and a choice over every card would
  // tell that all of them qualify. The hand's size stays open in the view
  // (CR 10.2.2a, 10.2.2b, 10.2.3a).
  const named = (id: string) =>
    choice.options.some(
      (option) =>
        namesOneOf(option.effect, new Set([id])) || idNames(option.id, id),
    );
  // The facedown cards in Archives are seen by the Corp only (CR 4.4.6c), so
  // a choice over them (Regenesis, Plutus, Clone Suffrage Movement) is
  // counted the same way.
  for (const hand of [
    state.runner.hand,
    state.corp.hand,
    state.corp.discardPile,
  ]) {
    const secret = hand.filter((id) => hidden.face.has(id));
    const offered = secret.filter(named);
    if (offered.length > 0) return true;
  }
  return false;
}

/**
 * True when the open choice is the other player's and may not be shown to
 * the viewer at all: its source is facedown in Archives (a facedown
 * Subliminal Messaging's offer, decided 2026-11-21) or in a hand, or is a
 * facedown installed card accessed this breach, or it orders pending
 * abilities and one comes from a card the viewer may not see (CR 9.2.8d).
 * Seeing that the other player is asked would tell the viewer the card is
 * there (CR 10.2.2a, 10.2.2b). Other choices stay in view: open information
 * cannot be hidden from an opponent (CR 10.2.3a, 10.2.3b). They include one
 * from an installed card outside an access, such as its rez cost, and one
 * from a card being played or installed from HQ or the grip, such as which
 * program to trash for memory.
 */
export function choiceHiddenFrom(
  state: GameState,
  viewer: Viewer,
  hidden: HiddenCards = hiddenCards(state, viewer),
): boolean {
  const choice = state.pendingChoice;
  if (!choice || choice.chooser === viewer || shownTo(choice, viewer)) {
    return false;
  }
  if (
    hidden.face.has(choice.sourceId) &&
    state.corp.discardPile.includes(choice.sourceId)
  ) {
    return true;
  }
  // An ability that works from the grip or HQ (Eden Shard): seeing its
  // owner asked would tell the viewer the card is there (CR 10.2.2a).
  if (
    hidden.face.has(choice.sourceId) &&
    (state.runner.hand.includes(choice.sourceId) ||
      state.corp.hand.includes(choice.sourceId))
  ) {
    return true;
  }
  // A facedown installed card the Runner is accessing, or accessed earlier
  // in this breach, whose face the viewer may not see (an ambush such as
  // Ganked! or Snare! accessed in a remote): a choice from it, whoever makes
  // it, names or identifies the card. Only the Runner and the Corp may look
  // at an accessed card, and the Runner sees it while accessing (CR 7.1.2,
  // 1.21.2, 10.2.2a). A choice from a facedown installed card outside an
  // access, such as paying its rez cost, stays in view (CR 10.2.3a).
  const source = state.cards[choice.sourceId];
  if (
    hidden.face.has(choice.sourceId) &&
    // Stryker disable next-line ConditionalExpression: a card whose face is hidden is in state.cards; the check narrows the type
    source !== undefined &&
    inPlayLocation(state, source) &&
    runnerSeesAccessedCard(state, choice.sourceId)
  ) {
    return true;
  }
  const instances = hiddenInstances(state, viewer, hidden);
  return choice.options.some((option) => names(option.effect, instances));
}

/**
 * What a seat sees of pending abilities, the reaction windows that hold
 * them, and an effect's held-over remainder (CR 9.6.2, 9.2.8a, 10.2.2a).
 * The other player's instance from a card this seat may not see is left
 * out, with its id in the windows. A payload or a held-over effect that
 * names a card this seat may not see is left out too, except where the card
 * is, which is open (CR 10.2.3a).
 */
export function seatPendingView(
  state: GameState,
  viewer: Viewer,
  hidden: HiddenCards = hiddenCards(state, viewer),
): {
  pendingAbilities: PendingAbilityInstance[];
  reactionStack: ReactionWindowFrame[];
  pendingEffectContinuation: PendingEffectContinuation | null;
} {
  const instances = hiddenInstances(state, viewer, hidden);
  const unnamed = new Set(
    [...hidden.face].filter((id) => !inPlayLocation(state, state.cards[id]!)),
  );
  const pendingAbilities = state.pendingAbilities
    .filter((instance) => !instances.has(instance.id))
    .map((instance) => {
      const copy = structuredClone(instance);
      if (copy.payload && names(copy.payload, unnamed)) delete copy.payload;
      return copy;
    });
  // A window opened only for instances this seat may not know of is left
  // out too (CR 9.2.8, 10.2.2a).
  const reactionStack = state.reactionStack.flatMap((frame) => {
    const ids = frame.pendingInstanceIds.filter((id) => !instances.has(id));
    if (ids.length === 0 && frame.pendingInstanceIds.length > 0) return [];
    return [{ ...structuredClone(frame), pendingInstanceIds: ids }];
  });
  const segment = (
    held: PendingEffectContinuation | undefined | null,
  ): PendingEffectContinuation | null => {
    if (!held) return null;
    const rest = segment(held.followedBy);
    const controller = held.payerSide ?? state.cards[held.sourceId]?.side;
    if (controller !== viewer && hidden.face.has(held.sourceId)) return rest;
    const copy = structuredClone(held);
    delete copy.followedBy;
    // That other abilities wait in the same window is not shown.
    delete copy.windowId;
    if (names(copy.effects, unnamed)) copy.effects = [];
    return rest ? { ...copy, followedBy: rest } : copy;
  };
  return {
    pendingAbilities,
    reactionStack,
    pendingEffectContinuation: segment(state.pendingEffectContinuation),
  };
}
