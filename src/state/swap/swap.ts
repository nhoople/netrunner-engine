/**
 * Swapping cards (CR 8.8). `swapCards(state, a, b)` is the one procedure
 * that exchanges two cards' locations (CR 8.8.1). Every swap effect calls
 * it; a card's own text that changes a swap is an option here, not a copy
 * (CR 1.2.1).
 *
 * - A swap moves a card only into a location it may occupy, and does
 *   nothing when the exchange is not legal (CR 8.8.2): `canSwapCards`.
 * - Two installed cards trade places at once and stay installed, rezzed or
 *   not as they were; cards hosted on them stay hosted (CR 8.8.3, 8.8.3a).
 *   An encountered ice that moves takes the Runner with it (CR 6.2.7d).
 * - When only one card is installed, it is uninstalled to the other card's
 *   zone with `uninstallCard` (`uninstallAndPosition/uninstall.ts`): the
 *   cards and counters it hosted are trashed (CR 8.8.4b, 10.3.1g), and an
 *   encounter of it ends (CR 6.2.7c). The other card is installed in the
 *   exact place it left, unrezzed, with no install cost (CR 8.8.4a,
 *   8.8.4b); the Runner keeps their position and approaches the new ice
 *   (CR 6.2.4, 6.2.7b, 6.2.7e). The checkpoint that follows meets the
 *   install and uninstall trigger conditions (CR 8.8.4b).
 * - Two cards in other zones each enter the other's zone as a card
 *   normally enters it (CR 8.8.4, 8.8.4a): Archives takes a card facedown
 *   unless the Runner could see it. Agendas swapped between score areas
 *   keep their hosted cards and counters (CR 8.8.4c). A card swapped into a
 *   set-aside group joins that group (CR 8.8.4d, 8.4.3b).
 *
 * Locations move only through `moveCard` (`state/zones.ts`), host links
 * only through `hostingAndTrash/host.ts`, and the Runner's position only
 * through `uninstallAndPosition/runPosition.ts`.
 */
import { placeCounters } from "../counters/counters.js";
import { replaceInPausedDraw } from "../searchAndDeck/pausedDraws.js";
import { markNotRezzed } from "../rez/active.js";
import { fireOnFirstRemoteInstallThisTurn } from "../triggers/miscConditionalHooks.js";
import { occurCheckpoint } from "../../legality/checkpoints.js";
import { CR } from "../../timing/labels.js";
import { runnerHeapLocked } from "../cardFlags/cardDeclarations.js";
import { log } from "../setupAndEnd/createGame.js";
import { commitCheckpointSnapshot } from "../triggers/checkpointSnapshot.js";
import { fireOnAgendaAddedToRunnerScore } from "../hostingAndTrash/trashHooks.js";
import {
  hostCard,
  installOnHost,
  unhostCard,
} from "../hostingAndTrash/host.js";
import { visibleToRunnerBeforeMove } from "../hostingAndTrash/trash.js";
import { removeCardFromCurrentZone } from "../turnAndActions/scoring.js";
import { endEffectsOnPreviousObject } from "../turnAndActions/turn.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type { Server, ServerId } from "../types/servers.js";
import type { Side, ZoneId } from "../types/shared.js";
import {
  followEncounteredIce,
  holdRunnerPositionThroughSwap,
  iceAtRunnerPosition,
} from "../uninstallAndPosition/runPosition.js";
import {
  isInstalled,
  uninstallCard,
  type UninstallDestination,
} from "../uninstallAndPosition/uninstall.js";
import { openCardName } from "../visibility/seatVisibility.js";
import { cardsInZone, moveCard } from "../zones.js";
import { recordEvent } from "../events.js";

/** Where a card is, for a swap (CR 8.8.1). */
export interface SwapLocation {
  zone: ZoneId;
  /**
   * Its index in the zone's list (CR 4.1.7): an ice position, a place in
   * R&D. -1 where the place does not matter: a hosted zone, or a card the
   * zone's list does not hold (the draw's set-aside list, area 13).
   */
  index: number;
  /**
   * The card is installed: protecting a server, in a root, in the rig, or
   * ice installed onto an installed host (CR 4.6.9a, 8.5.1a).
   */
  installed: boolean;
  /** Its host, when it is hosted (CR 1.13). */
  hostId?: string;
}

/** Zones whose order is part of a card's location (CR 4.1.7). */
function ordered(zone: ZoneId): boolean {
  return zone.endsWith(":ice") || zone === "corp:rd" || zone === "runner:stack";
}

/** Where `cardId` is, or null when it is not a card or not in its zone. */
export function swapLocationOf(
  state: GameState,
  cardId: string,
): SwapLocation | null {
  const card = state.cards[cardId];
  if (!card) return null;
  if (card.zone.startsWith("hosted:")) {
    if (!card.hostId) return null;
    return {
      zone: card.zone,
      index: -1,
      // A Corp card installed onto an installed host (Awakening Center's
      // ice, CR 8.5.1a).
      installed: isInstalled(state, cardId),
      hostId: card.hostId,
    };
  }
  const index = cardsInZone(state, card.zone).indexOf(cardId);
  if (index < 0 && ordered(card.zone)) return null;
  return {
    zone: card.zone,
    index,
    installed: isInstalled(state, cardId),
    ...(card.hostId ? { hostId: card.hostId } : {}),
  };
}

const SERVER_ZONE = /^server:(.+):(ice|root)$/;

/**
 * May `incoming` take the place of `outgoing` in `server`'s root (CR 8.8.2)?
 * A root takes an upgrade, or an agenda or asset on a remote holding no
 * other agenda or asset (CR 3.3.1, 8.5.2b, 8.5.2c). A card limited to
 * particular servers keeps that limit (CR 8.5.12), and a root holds at most
 * one region (CR 3.6.5).
 */
function rootAccepts(
  state: GameState,
  server: Server,
  incoming: CardInstance,
  outgoingId: string,
): boolean {
  const named = incoming.installServers ?? [];
  if (named.length && !named.includes(server.id as "hq" | "rd" | "archives")) {
    return false;
  }
  if (incoming.remoteOnly && server.kind !== "remote") return false;
  const others = server.root
    .filter((id) => id !== outgoingId)
    .map((id) => state.cards[id]);
  if (incoming.type === "upgrade") {
    const oneOfAKind = (c: CardInstance | undefined) =>
      (c?.subtypes ?? []).includes("region") || Boolean(c?.limitOnePerServer);
    return !(oneOfAKind(incoming) && others.some(oneOfAKind));
  }
  if (incoming.type !== "agenda" && incoming.type !== "asset") return false;
  if (server.kind !== "remote" && !named.length) return false;
  return !others.some((c) => c?.type === "agenda" || c?.type === "asset");
}

/**
 * Who judges whether a swap is legal: the player choosing; "open", by what
 * everyone can work out; or "any-facedown", for whom a facedown ice could be
 * any ice.
 */
type SwapJudge = Side | "open" | "any-facedown";

/**
 * May `incoming` be hosted where `outgoing` is (CR 8.8.2)? Awakening Center
 * hosts only bioroid ice; the Runner can rely only on a subtype they may
 * see, so for the Runner the ice must be rezzed (Tāo Salonga ruling 2).
 * Another host takes a card of the outgoing card's type.
 */
function hostAccepts(
  state: GameState,
  hostId: string,
  incoming: CardInstance,
  outgoing: CardInstance,
  judge: SwapJudge | undefined,
): boolean {
  const host = state.cards[hostId];
  if (!host) return false;
  if (host.hostsBioroidIceIgnoreInstallCost) {
    if (incoming.type !== "ice") return false;
    if (judge === "any-facedown" && !incoming.rezzed) return true;
    if (!(incoming.subtypes ?? []).includes("bioroid")) return false;
    // Only a bioroid could have come to such a host, so everyone knows a
    // facedown ice on one is a bioroid (CR 8.8.2, 10.2.3a).
    if (judge === "open") {
      // Stryker disable next-line StringLiteral: equivalent: no card has the placeholder's id
      const on = state.cards[incoming.hostId ?? ""];
      return Boolean(incoming.rezzed || on?.hostsBioroidIceIgnoreInstallCost);
    }
    return judge !== "runner" || Boolean(incoming.rezzed);
  }
  return incoming.type === outgoing.type;
}

const RIG_TYPES = new Set(["program", "hardware", "resource"]);

/** May `incomingId` take `outgoingId`'s location `at` (CR 8.8.2)? */
function canOccupy(
  state: GameState,
  incomingId: string,
  at: SwapLocation,
  outgoingId: string,
  judge: SwapJudge | undefined,
): boolean {
  const incoming = state.cards[incomingId];
  const outgoing = state.cards[outgoingId];
  if (!incoming || !outgoing) return false;
  // A hosted place keeps its host's rule, installed onto it or not
  // (CR 8.8.2, 1.13).
  if (at.hostId) {
    if (!hostAccepts(state, at.hostId, incoming, outgoing, judge)) {
      return false;
    }
    if (at.zone.startsWith("hosted:")) return at.installed;
  }
  const server = SERVER_ZONE.exec(at.zone);
  if (server) {
    const srv = state.servers[server[1] as ServerId];
    if (!srv) return false;
    if (server[2] === "ice") return incoming.type === "ice";
    return rootAccepts(state, srv, incoming, outgoingId);
  }
  if (incoming.type === "identity") return false;
  switch (at.zone) {
    case "runner:installed":
      return incoming.side === "runner" && RIG_TYPES.has(incoming.type);
    case "corp:score":
    case "runner:score":
      return incoming.type === "agenda";
    case "corp:hq":
    case "corp:rd":
    case "corp:archives":
    case "corp:set-aside":
      return incoming.side === "corp";
    case "runner:grip":
    case "runner:stack":
    case "runner:heap":
    case "runner:set-aside":
      return incoming.side === "runner";
    default:
      return false;
  }
}

/** Where `uninstallCard` sends an installed card swapped into `zone`. */
function uninstallDestinationFor(zone: ZoneId): UninstallDestination | null {
  switch (zone) {
    case "corp:hq":
    case "runner:grip":
      return "hand";
    case "corp:archives":
    case "runner:heap":
      return "discard-pile";
    case "corp:rd":
    case "runner:stack":
      return "deck-bottom";
    case "corp:score":
    case "runner:score":
      return "score-area";
    default:
      return null;
  }
}

export interface SwapOptions {
  /**
   * The player making the swap's choices (CR 8.8.2): the Runner can rely
   * only on what they may see (Tāo Salonga ruling 2).
   */
  chooser?: Side;
  /** The ability's source, named by the checkpoint after the swap (CR 8.8.4b). */
  sourceId?: string;
  /**
   * Printed: the card swapped in keeps the advancement tokens of the card
   * swapped out (Toshiyuki Sakai, CR 1.2.1). Otherwise they are trashed
   * with it (CR 8.8.4b).
   */
  keepAdvancements?: boolean;
}

/**
 * Is swapping `a` and `b` legal (CR 8.8.2)? Each must be able to occupy the
 * other's location. Two cards in one zone trade places without changing
 * what the zone holds.
 */
export function canSwapCards(
  state: GameState,
  a: string,
  b: string,
  options: SwapOptions = {},
): boolean {
  return swapIsLegal(state, a, b, options.chooser);
}

/**
 * What everyone can tell about whether ice `a` and ice `b` may swap
 * (CR 8.8.2): that it is legal, that it is not, or that it turns on what a
 * facedown one of them is, since Awakening Center hosts only bioroid ice.
 * What a facedown card is stays hidden information (CR 10.2.2a, 10.2.2b).
 */
export function iceSwapInOpenView(
  state: GameState,
  a: string,
  b: string,
): "legal" | "illegal" | "turns on a facedown ice" {
  if (swapIsLegal(state, a, b, "open")) return "legal";
  if (!swapIsLegal(state, a, b, "any-facedown")) {
    // Stryker disable next-line StringLiteral: equivalent: callers only compare the answer with the other two
    return "illegal";
  }
  return "turns on a facedown ice";
}

function swapIsLegal(
  state: GameState,
  a: string,
  b: string,
  judge: SwapJudge | undefined,
): boolean {
  if (a === b) return false;
  const at = swapLocationOf(state, a);
  const bt = swapLocationOf(state, b);
  if (!at || !bt) return false;
  if (at.installed !== bt.installed) {
    const outside = at.installed ? bt : at;
    if (!uninstallDestinationFor(outside.zone)) return false;
  }
  if (at.zone === bt.zone && at.hostId === bt.hostId) return true;
  return canOccupy(state, a, bt, b, judge) && canOccupy(state, b, at, a, judge);
}

export type SwapResult =
  | { swapped: false }
  | {
      swapped: true;
      /**
       * A choice opened at the checkpoint after the swap; the rest of the
       * ability waits for it (CR 8.8.4b).
       */
      choiceOpened: boolean;
    };

/**
 * Swap `a` and `b` (CR 8.8.1). Does nothing and returns `{ swapped: false }`
 * when the swap is not legal (CR 8.8.2).
 */
export function swapCards(
  state: GameState,
  a: string,
  b: string,
  options: SwapOptions = {},
): SwapResult {
  if (!canSwapCards(state, a, b, options)) {
    log(
      state,
      `That swap does nothing: a card cannot be swapped into a location it may not occupy (CR ${CR.swapOnlyToValidLocation.number}).`,
    );
    return { swapped: false };
  }
  // A legal swap has a location for both cards.
  const at = swapLocationOf(state, a)!;
  const bt = swapLocationOf(state, b)!;
  const names = `${openCardName(state, a, "runner")} and ${openCardName(state, b, "runner")}`;
  if (at.installed && bt.installed) {
    const runRule = runRuleOfSwap(state, [a, b], null);
    recordSwap(state, a, b);
    exchangePlaces(state, a, at, b, bt);
    relink(state, a, bt);
    relink(state, b, at);
    // The encountered ice takes the Runner with it (CR 6.2.7d).
    followEncounteredIce(state, a);
    followEncounteredIce(state, b);
    log(
      state,
      `Swap ${names}; both stay installed (CR ${CR.swapInstalledCards.number}).`,
    );
    if (runRule) log(state, runRule);
    return { swapped: true, choiceOpened: false };
  }
  if (at.installed || bt.installed) {
    const [out, outAt, inn, innAt] = at.installed
      ? [a, at, b, bt]
      : [b, bt, a, at];
    return swapIntoPlay(state, out, outAt, inn, innAt, options, names);
  }
  return swapBetweenZones(state, a, at, b, bt, names);
}

/** The swap goes ahead (CR 8.8.1); the moves it makes follow. */
function recordSwap(state: GameState, a: string, b: string): void {
  recordEvent(state, { kind: "swap_cards", cards: [a, b] });
}

/**
 * Say what a swap did to the run (CR 6.2.7). Read before the swap: which of
 * the swapped cards is the ice the Runner is approaching or encountering, or
 * the ice in their position outside an encounter.
 */
function runRuleOfSwap(
  state: GameState,
  ids: readonly string[],
  outOfPlay: string | null,
): string | null {
  const run = state.run;
  if (!run) return null;
  const encountered = run.encounter?.iceId;
  if (encountered && ids.includes(encountered)) {
    // Onto a host (Awakening Center), the ice is in no run position: the
    // encounter ends as for ice that left its position (decided 2026-12-07).
    const ontoHost = ids.some(
      (id) => id !== encountered && state.cards[id]?.hostId,
    );
    return encountered === outOfPlay || ontoHost
      ? `The encountered ice leaves its position, so the encounter ends (CR ${CR.encounteredIceLeaves.number}).`
      : `The Runner stays with the encountered ice (CR ${CR.encounteredIceMoves.number}).`;
  }
  const atPosition = iceAtRunnerPosition(state);
  if (!atPosition || !ids.includes(atPosition)) return null;
  if (run.phase === "approach_ice") {
    return `The Runner approaches the ice now in their position (CR ${CR.approachedIceSwapped.number}).`;
  }
  if (run.phase === "initiation" || run.phase === "movement") {
    return `The Runner stays in position (CR ${CR.iceChangeDuringMovement.number}).`;
  }
  return null;
}

/** Say how a card swapped into Archives entered it (CR 8.8.4a). */
function logArchivesFace(state: GameState, cardId: string, name: string): void {
  const card = state.cards[cardId];
  if (card?.zone !== "corp:archives") return;
  log(
    state,
    card.faceup
      ? `${name} enters Archives faceup (CR ${CR.swapIntoZone.number}).`
      : `A card enters Archives facedown (CR ${CR.swapIntoZone.number}).`,
  );
}

function indexOption(at: SwapLocation): { index?: number } {
  return at.index >= 0 ? { index: at.index } : {};
}

/**
 * Move `a` to `bt` and `b` to `at`, each into the other's place in its list
 * (CR 8.8.3, 8.8.4). `a` goes in at `b`'s index, which pushes `b` one place
 * along; `b` then leaves and goes in at `a`'s old index, which puts `a` back
 * on `b`'s. This holds in one list as in two.
 */
function exchangePlaces(
  state: GameState,
  a: string,
  at: SwapLocation,
  b: string,
  bt: SwapLocation,
): void {
  moveCard(state, a, bt.zone, indexOption(bt));
  moveCard(state, b, at.zone, indexOption(at));
}

/** Give `cardId` the host link of the location it moved to (CR 8.8.3). */
function relink(state: GameState, cardId: string, to: SwapLocation): void {
  if (to.hostId) linkToHost(state, cardId, to);
  else if (state.cards[cardId]?.hostId) unhostCard(state, cardId);
}

/**
 * Host `cardId` where `to` is: a Corp card taking an installed place on a
 * host is installed onto it (CR 8.5.1a, 8.8.4b); any other card keeps its
 * install zone and gets the link (CR 1.13.2).
 */
function linkToHost(state: GameState, cardId: string, to: SwapLocation): void {
  if (!to.hostId) return;
  if (to.installed && state.cards[cardId]?.side === "corp") {
    installOnHost(state, cardId, to.hostId);
  } else {
    hostCard(state, cardId, to.hostId, { installed: true });
  }
}

/**
 * Only `out` is installed: it is uninstalled into `inn`'s zone, and `inn` is
 * installed in the exact place `out` left (CR 8.8.4b).
 */
function swapIntoPlay(
  state: GameState,
  out: string,
  outAt: SwapLocation,
  inn: string,
  innAt: SwapLocation,
  options: SwapOptions,
  names: string,
): SwapResult {
  const outCard = state.cards[out]!;
  const innCard = state.cards[inn]!;
  if (state.runner.discardPile.includes(inn) && runnerHeapLocked(state)) {
    log(state, `Cards cannot leave the Runner's heap; that swap does nothing.`);
    return { swapped: false };
  }
  // Archives takes the card facedown unless the Runner could see it
  // (CR 8.8.4a).
  const outFaceup = visibleToRunnerBeforeMove(state, outCard);
  const outName = openCardName(state, out, "runner");
  const advancements = options.keepAdvancements
    ? (outCard.advancementCounters ?? 0)
    : 0;
  const hosted = [...(outCard.hostedCardIds ?? [])];
  const runRule = runRuleOfSwap(state, [out], out);
  recordSwap(state, out, inn);
  // The checkpoint's zone diff sees both cards move (CR 8.8.4b, 10.3.1a).
  if (!state.previousCheckpointSnapshot) commitCheckpointSnapshot(state, null);
  removeCardFromCurrentZone(state, inn);
  endEffectsOnPreviousObject(state, inn);
  const restorePosition = holdRunnerPositionThroughSwap(state, out);
  uninstallCard(state, out, uninstallDestinationFor(innAt.zone)!, {
    ...indexOption(innAt),
    faceup: outFaceup,
    scoreSide: innAt.zone === "runner:score" ? "runner" : "corp",
  });
  moveCard(state, inn, outAt.zone, indexOption(outAt));
  if (outAt.hostId) linkToHost(state, inn, outAt);
  // A card swapped into the play area enters it unrezzed; an installed Corp
  // card is facedown until rezzed (CR 8.8.4a).
  markNotRezzed(innCard);
  innCard.faceup = innCard.side === "runner";
  placeCounters(state, inn, "advancement", advancements);
  restorePosition();
  log(
    state,
    `Swap ${names}: one is uninstalled and the other installed in its place, with no install cost (CR ${CR.swapBecomeInstalled.number}).`,
  );
  logArchivesFace(state, out, outName);
  if (runRule) log(state, runRule);
  for (const id of hosted) {
    log(
      state,
      `${openCardName(state, id, "runner")} will be trashed at the next checkpoint (CR ${CR.swapBecomeInstalled.number}).`,
    );
  }
  if (advancements > 0) {
    log(
      state,
      `The new card keeps ${advancements} advancement token(s) (CR ${CR.cardTextWins.number}).`,
    );
  }
  const choiceOpened = occurSwapCheckpoint(state, options.sourceId ?? out);
  return { swapped: true, choiceOpened };
}

/**
 * Neither card is installed: each enters the other's zone as a card
 * normally enters it (CR 8.8.4, 8.8.4a).
 */
function swapBetweenZones(
  state: GameState,
  a: string,
  at: SwapLocation,
  b: string,
  bt: SwapLocation,
  names: string,
): SwapResult {
  const cardA = state.cards[a]!;
  const cardB = state.cards[b]!;
  const score = (zone: ZoneId) =>
    zone === "corp:score" || zone === "runner:score";
  if (score(at.zone) && score(bt.zone)) {
    // Agendas keep their hosted cards and counters (CR 8.8.4c). Each one
    // that changes score areas is a new object (CR 1.12.1).
    recordSwap(state, a, b);
    exchangePlaces(state, a, at, b, bt);
    if (at.zone !== bt.zone) {
      endEffectsOnPreviousObject(state, a);
      endEffectsOnPreviousObject(state, b);
      fireOnAgendaAddedToRunnerScore(state);
    }
    log(
      state,
      `Swap ${names} between the score areas (CR ${CR.swapScoreAreas.number}).`,
    );
    return { swapped: true, choiceOpened: false };
  }
  // Two cards in one zone only trade places (CR 8.8.1).
  if (at.zone === bt.zone) {
    recordSwap(state, a, b);
    exchangePlaces(state, a, at, b, bt);
    log(state, `Swap ${names} (CR ${CR.swapSimultaneous.number}).`);
    return { swapped: true, choiceOpened: false };
  }
  const heapLocked = runnerHeapLocked(state);
  if (
    heapLocked &&
    (state.runner.discardPile.includes(a) ||
      state.runner.discardPile.includes(b))
  ) {
    log(state, `Cards cannot leave the Runner's heap; that swap does nothing.`);
    return { swapped: false };
  }
  const faceA = enteringFace(state, cardA, bt.zone, cardB);
  const faceB = enteringFace(state, cardB, at.zone, cardA);
  const groupA = cardA.setAsideGroupId;
  const groupB = cardB.setAsideGroupId;
  // Named as the Runner sees them before the move: a revealed card stays
  // visible until it moves (CR 1.21.6).
  const nameA = openCardName(state, a, "runner");
  const nameB = openCardName(state, b, "runner");
  recordSwap(state, a, b);
  removeCardFromCurrentZone(state, a);
  removeCardFromCurrentZone(state, b);
  endEffectsOnPreviousObject(state, a);
  endEffectsOnPreviousObject(state, b);
  // Both lists have lost their card, so each index is the place left free.
  moveCard(state, a, bt.zone, indexOption(bt));
  moveCard(state, b, at.zone, indexOption(at));
  cardA.faceup = faceA;
  cardB.faceup = faceB;
  log(state, `Swap ${names} (CR ${CR.swapSimultaneous.number}).`);
  logArchivesFace(state, a, nameA);
  logArchivesFace(state, b, nameB);
  joinSetAsideGroup(state, a, nameA, bt.zone, groupB, b);
  joinSetAsideGroup(state, b, nameB, at.zone, groupA, a);
  return { swapped: true, choiceOpened: false };
}

/**
 * The face `card` takes entering `zone` from a swap with `other` (CR 8.8.4a):
 * Archives takes it facedown unless the Runner could see it (the trash
 * helper's test: rezzed, faceup outside HQ and R&D, revealed, looked at, or
 * accessed this breach, CR 4.4.6b, 7.3.1a), HQ, R&D and
 * the stack facedown, a score area, the grip and the heap faceup. A card
 * joining a set-aside group takes the face of the card it replaces
 * (CR 8.8.4d).
 */
function enteringFace(
  state: GameState,
  card: CardInstance,
  zone: ZoneId,
  other: CardInstance,
): boolean {
  switch (zone) {
    case "corp:archives":
      return visibleToRunnerBeforeMove(state, card);
    case "corp:hq":
    case "corp:rd":
    case "runner:stack":
      return false;
    case "corp:set-aside":
    case "runner:set-aside":
      return Boolean(other.faceup);
    default:
      return true;
  }
}

/**
 * A card swapped into a set-aside group joins it, and the card swapped out
 * leaves it: the ability that set the group aside now acts on the new card
 * (CR 8.8.4d). A drawn card swapped this way is drawn (CR 8.4.3b).
 */
function joinSetAsideGroup(
  state: GameState,
  cardId: string,
  name: string,
  zone: ZoneId,
  group: string | undefined,
  replaced: string,
): void {
  if (!zone.endsWith(":set-aside")) return;
  const card = state.cards[cardId];
  if (card && group) card.setAsideGroupId = group;
  // Stryker disable next-line ConditionalExpression: equivalent: with no draw paused nothing is replaced, and only a log line differs
  if (!state.pendingDrawSetAside) return;
  replaceInPausedDraw(state, replaced, cardId);
  log(
    state,
    `${name} joins the set-aside cards (CR ${CR.swapToSetAside.number}, ${CR.drawnCardSwapped.number}).`,
  );
}

/**
 * The checkpoint after a swap that installed a card (CR 8.8.4b): its install
 * and uninstall trigger conditions are met, and the cards the uninstalled
 * card hosted are trashed (CR 10.3.1g). The zone diff at 10.3.1a marks a
 * first install in a remote this turn. Returns true when that ability left
 * a choice open; the rest of the swapping ability waits for it.
 */
function occurSwapCheckpoint(state: GameState, sourceId: string): boolean {
  occurCheckpoint(
    state,
    "instruction",
    "Swap",
    [CR.swapBecomeInstalled],
    sourceId,
  );
  const swapPending = state.pendingAbilities.find(
    (p) => p.status === "pending" && p.payload?.kind === "swap_install_trigger",
  );
  if (!swapPending) return false;
  state.turn.firstRemoteInstallThisTurnUsed = true;
  swapPending.status = "resolving";
  swapPending.independentOfSource = true;
  const idCard = state.cards[state.corp.identityId];
  let choiceOpened = false;
  if (idCard?.onFirstRemoteInstallThisTurn) {
    fireOnFirstRemoteInstallThisTurn(state, idCard.id);
    choiceOpened = Boolean(state.pendingChoice);
  }
  // A Teia's ability now resolves through its own choice, if it opened
  // one; the swap's trigger instance is done either way.
  swapPending.status = "done";
  state.pendingAbilities = state.pendingAbilities.filter(
    (p) =>
      p.status === "pending" ||
      p.status === "imminent" ||
      p.status === "resolving",
  );
  return choiceOpened;
}
