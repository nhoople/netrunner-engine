/**
 * Test setup through the engine (CR audit tool 1.21).
 *
 * A test that writes a card's `zone` or a run object by hand can build a
 * state the engine never reaches, and then it passes while checking nothing
 * real. These helpers set up a state only through the engine's own
 * procedures, so a test sets up only states the engine can reach:
 *
 * - `putCard` creates a card and places it with `moveCard`
 *   (`src/state/zones.ts`), the one writer of a card's zone and its list
 *   (CR 4.1.1c, 4.1.2b). It refuses a zone the card can never be in
 *   (`unreachableZone`): the other player's zones, and an install zone its
 *   type cannot be installed in. `newRemote` creates an empty remote server
 *   for it with the engine's own `createRemoteServer` (CR 4.6.8b).
 * - `hostCard` hosts a new card with the engine's own `hostCard`
 *   (`src/state/hostingAndTrash/host.ts`, CR 1.13).
 * - `playToRunnerAction` and `startRunAt` play the game forward with legal
 *   actions: the run starts with the Runner's basic run action (CR 6.1,
 *   6.9.1) and walks the steps of a run (CR 6.9) to the phase and position
 *   asked for.
 * - `accessFromHq` takes the breach's random card from HQ with the draw
 *   falling on a named card, for a test about what follows that access
 *   rather than about the draw (CR 7.3.4a).
 *
 * `tests/repo/hand-built-state.test.ts` keeps a shrink-only baseline of the
 * tests that still write `s.run` or `zone` by hand; each CR audit area
 * converts its own tests to these helpers.
 */
import { runnerLink } from "../../src/state/keywordsAndCredits/link.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { instantiateCard } from "../../src/cards/instantiateCard.js";
import { getCardDef } from "../../src/cards/load.js";
import { applyAction, legalActions } from "../../src/index.js";
import type { Action, CardInstance, GameState } from "../../src/index.js";
import type { GameEvent } from "../../src/state/types/events.js";
import { hostCard as engineHostCard } from "../../src/state/hostingAndTrash/host.js";
import type { RunState } from "../../src/state/types/run.js";
import type { ServerId } from "../../src/state/types/servers.js";
import type { ZoneId } from "../../src/state/types/shared.js";
import { cardsInZone, moveCard, zoneIdForHand } from "../../src/state/zones.js";
import {
  createRemoteServer,
  installCorpCard,
} from "../../src/state/install/installCorp.js";
import {
  HQ_RANDOM_CANDIDATE,
  eligibleForRandomAccess,
} from "../../src/state/access/candidateZones.js";
import { setRng } from "../../src/state/rng.js";
import { createInitialState } from "../../src/state/setupAndEnd/createGame.js";
import { checkInvariants } from "../../src/debug/invariants.js";
import { answerBreachOnly } from "../../src/demo/passIdle.js";

export interface PutCardOptions {
  /** The new card's id. Defaults to `<defId>-<n>`, the first one not taken. */
  id?: string;
  /**
   * Its location in the zone (CR 4.1.7): in a deck 0 is the top, in a
   * server's ice 0 is outermost. Defaults to last (`moveCard`'s `index`).
   */
  index?: number;
}

function freshId(s: GameState, defId: string): string {
  for (let n = 1; ; n++) {
    const id = `${defId}-${n}`;
    if (!s.cards[id]) return id;
  }
}

const CENTRAL_SERVERS = new Set(["hq", "rd", "archives"]);

/**
 * Why a faceup card of `defId` can never be in `zone`, or null when it can
 * (TL-test-quality). A test that puts a card where the game cannot put it
 * checks a state no game reaches: Sure Gamble installed, a Corp card in the
 * Runner's rig, Ice Wall in the stack. Refused:
 * - a card in the other player's zone, by the state invariants' own
 *   wrong-side check (`checkInvariants`, `WRONG_SIDE`, CR 1.14.1, 1.14.2):
 *   only a score area holds the other player's cards;
 * - an event, operation or identity installed, which is never done
 *   (CR 8.5.1): in the Runner's rig or a server;
 * - a card other than ice protecting a server, and ice in a root
 *   (CR 4.6.6d, 4.6.6e, 4.6.9);
 * - an asset or agenda in the root of a central server (CR 4.6.6e).
 * A facedown install (Apex) puts any Runner card in the rig; `putCard` puts
 * cards faceup, so a test of one installs the card the way the engine does.
 */
export function unreachableZone(
  defId: string,
  zone: ZoneId,
  type: CardInstance["type"] = getCardDef(defId).type,
): string | null {
  const def = { ...getCardDef(defId), type };
  const what = `${def.title} (${def.type})`;
  const server = /^server:(.+):(root|ice)$/.exec(zone);
  const installed = zone === "runner:installed" || server !== null;
  if (
    installed &&
    (def.type === "event" ||
      def.type === "operation" ||
      def.type === "identity")
  ) {
    return `${what} cannot be in ${zone}: events, operations and identities are never installed (CR 8.5.1)`;
  }
  if (server?.[2] === "ice" && def.type !== "ice") {
    return `${what} cannot be in ${zone}: only ice is installed protecting a server (CR 4.6.6d, 4.6.9)`;
  }
  if (server?.[2] === "root" && def.type === "ice") {
    return `${what} cannot be in ${zone}: ice protects a server, it is not installed in its root (CR 4.6.6e)`;
  }
  if (
    server?.[2] === "root" &&
    CENTRAL_SERVERS.has(server[1]!) &&
    (def.type === "asset" || def.type === "agenda")
  ) {
    return `${what} cannot be in ${zone}: assets and agendas cannot be installed in the root of a central server (CR 4.6.6e)`;
  }
  // The side: ask the invariants' wrong-side check about the card alone in
  // that kind of zone on a new board (a remote stands in as HQ: the Corp
  // owns every server).
  const probeZone: ZoneId = server
    ? (`server:hq:${server[2]}` as ZoneId)
    : zone;
  const key = `${defId}\n${probeZone}`;
  let wrongSide = wrongSideSeen.get(key);
  if (wrongSide === undefined) {
    const probe = createInitialState({ log: false });
    const id = "__zone-probe__";
    probe.cards[id] = instantiateCard(defId, id, probeZone);
    const problem = moveCard(probe, id, probeZone)
      ? checkInvariants(probe).find(
          (p) => p.code === "WRONG_SIDE" && p.id === id,
        )
      : undefined;
    wrongSide = problem
      ? `${def.title} cannot be in ${zone}: it is a ${def.side === "corp" ? "Corp" : "Runner"} card, and only a score area holds the other player's cards (CR ${problem.rules.join(", ")})`
      : null;
    wrongSideSeen.set(key, wrongSide);
  }
  return wrongSide;
}

/** `unreachableZone`'s side verdicts, by card and zone: the card data does not change during a run. */
const wrongSideSeen = new Map<string, string | null>();

/**
 * Create a card from its definition and put it in `zone` with `moveCard`,
 * so its `zone` and the zone's list agree (CR 4.1.1c, 4.1.2b). The card has
 * the face and rez state `instantiateCard` gives it: a Corp card facedown and
 * unrezzed, a Runner card faceup. A hosted zone is refused: use `hostCard`.
 * Throws when the card can never be in the zone (`unreachableZone`), the
 * zone does not exist (a remote server the engine has not created: make one
 * with `newRemote`) or the id is taken.
 */
export function putCard(
  s: GameState,
  defId: string,
  zone: ZoneId,
  options: PutCardOptions = {},
): CardInstance {
  return placeNewCard(s, defId, zone, options, "putCard");
}

/** The printed characteristics a made-up card may have instead of its base card's. */
type TestCardStats = Partial<
  Pick<
    CardInstance,
    | "type"
    | "subtypes"
    | "subroutines"
    | "paidAbilities"
    | "agendaPoints"
    | "advancementRequirement"
    | "rezCost"
    | "installCost"
    | "playCost"
    | "trashCost"
    | "memoryCost"
    | "strength"
  >
>;

export interface TestCardOptions extends TestCardStats {
  /** The card's id: it starts with `test-`. */
  id: string;
  /**
   * The card's title, which the log and both seats' views show: it starts
   * with `Test card: ` and says what the card is for.
   */
  title: string;
  /** As for `putCard`. */
  index?: number;
}

/**
 * A made-up card, for a test of a rule that no real card shows on its own
 * (TL-test-quality). It is built from `base`'s definition, so it keeps the
 * abilities it does not replace, with the characteristics given instead of
 * the printed ones, and put in `zone` as `putCard` puts a card (refusing a
 * zone a card of its type and side can never be in).
 *
 * A test about a real card uses that card as printed. Rewriting a real
 * card's characteristics (Sure Gamble made hardware, Tyr's Hand without its
 * paid ability) checks a card that does not exist, under the real card's
 * name; `tests/repo/hand-built-state.test.ts` fails such a write. A made-up
 * card is named as one: its id starts with `test-` and its title with
 * `Test card: `. Throws when either does not.
 *
 * Tests use real cards by default (Nathaniel, 2026-12-08): a made-up card
 * is allowed only when no printed card exercises the rule, and its id must
 * be on the allow list, tests/baselines/test-cards.json, with a reason and
 * the area whose rules it tests. Throws when it is not, except in this
 * helper's own tests (tests/helpers/setup.test.ts).
 */
export function testCard(
  s: GameState,
  base: string,
  zone: ZoneId,
  options: TestCardOptions,
): CardInstance {
  const { id, title, index, ...stats } = options;
  if (!id.startsWith("test-")) {
    throw new Error(
      `testCard: a made-up card's id starts with "test-", not ${id}`,
    );
  }
  if (!title.startsWith("Test card: ")) {
    throw new Error(
      `testCard: a made-up card's title starts with "Test card: ", not "${title}"`,
    );
  }
  if (!allowedTestCardIds().has(id) && !calledFromHelpers()) {
    throw new Error(
      `testCard: made-up card ${id} is not on the allow list (tests/baselines/test-cards.json). Use a real card that prints what the test needs; a made-up card is allowed only when none does (Nathaniel, 2026-12-08)`,
    );
  }
  return placeNewCard(s, base, zone, { id, index }, "testCard", {
    ...stats,
    title,
  });
}

let allowedIds: Set<string> | undefined;

/** The ids on tests/baselines/test-cards.json. */
function allowedTestCardIds(): Set<string> {
  allowedIds ??= new Set(
    (
      JSON.parse(
        readFileSync(
          fileURLToPath(
            new URL("../baselines/test-cards.json", import.meta.url),
          ),
          "utf8",
        ),
      ) as { cards: { id: string }[] }
    ).cards.map((c) => c.id),
  );
  return allowedIds;
}

/**
 * Whether `testCard`'s caller is the helper's own tests
 * (tests/helpers/setup.test.ts). Only they are exempt: another helper that
 * makes a card for a test passes the test's id through, and that id must be
 * on the list.
 */
function calledFromHelpers(): boolean {
  const frames = (new Error().stack ?? "").split("\n").slice(1);
  const caller = frames.find(
    (f) => !f.includes("/tests/helpers/setup.ts") && f.includes("/tests/"),
  );
  return caller?.includes("/tests/helpers/setup.test.ts") ?? false;
}

function placeNewCard(
  s: GameState,
  defId: string,
  zone: ZoneId,
  options: PutCardOptions,
  caller: string,
  madeUp?: TestCardStats & { title: string },
): CardInstance {
  if (zone.startsWith("hosted:")) {
    throw new Error(
      `${caller}: ${zone} is a hosted zone; host the card with hostCard (CR 1.13)`,
    );
  }
  const unreachable = unreachableZone(defId, zone, madeUp?.type);
  if (unreachable) throw new Error(`${caller}: ${unreachable}`);
  const id = options.id ?? freshId(s, defId);
  if (s.cards[id]) throw new Error(`${caller}: card id ${id} is taken`);
  const card = instantiateCard(defId, id, zone);
  if (madeUp) Object.assign(card, madeUp);
  s.cards[id] = card;
  if (!moveCard(s, id, zone, { index: options.index })) {
    delete s.cards[id];
    throw new Error(
      `${caller}: zone ${zone} does not exist; a remote server exists only once the engine creates it (newRemote, or install a card there)`,
    );
  }
  return card;
}

/**
 * Make `zone` hold exactly `ids`, in that order (in a deck 0 is the top),
 * moving each card that is not already in its place with `moveCard` so its `zone` and its list agree
 * (CR 4.1.1c, 4.1.2b). A card the zone held that `ids` leaves out, such as a
 * placeholder card of `createInitialState`, is removed from the game
 * (CR 4.9), out of the way of every procedure that uses the game's zones,
 * and still in exactly one list. It cannot come back (CR 4.9.5): put a new
 * card with `putCard`. Throws when an id is not a card, the zone has no
 * list, or the card cannot move there.
 */
export function setZone(
  s: GameState,
  zone: ZoneId,
  ids: readonly string[],
): void {
  const keep = new Set(ids);
  for (const id of [...cardsInZone(s, zone)]) {
    if (!keep.has(id)) moveCard(s, id, "removed-from-game");
  }
  for (const id of ids) {
    if (!s.cards[id]) throw new Error(`setZone: ${id} is not a card`);
  }
  // Cards already there in the order asked stay put, so they stay the same
  // objects (CR 1.12.3); the others are put at their place.
  const there = cardsInZone(s, zone);
  const inOrder =
    ids.filter((id) => there.includes(id)).join("\n") === there.join("\n");
  ids.forEach((id, index) => {
    if (inOrder && there.includes(id)) return;
    if (!moveCard(s, id, zone, inOrder ? { index } : {})) {
      throw new Error(`setZone: ${zone} has no list to put ${id} in`);
    }
  });
}

/**
 * Make `id` the side's identity, faceup in the play area (CR 1.6.1, 4.6.4a),
 * with `moveCard`. The identity it replaces leaves the game (CR 4.9), so
 * each card stays in exactly one zone. Throws when `id` is not a card.
 */
export function replaceIdentity(
  s: GameState,
  side: "corp" | "runner",
  id: string,
): void {
  if (!s.cards[id]) throw new Error(`replaceIdentity: ${id} is not a card`);
  const old = s[side].identityId;
  if (old && old !== id && s.cards[old]) {
    moveCard(s, old, "removed-from-game");
  }
  moveCard(s, id, side === "corp" ? "corp:identity" : "runner:identity");
  s[side].identityId = id;
}

/** Give the Runner a link value of `link`: their identity's base link, made to fit (CR 10.7.1). */
export function setLink(s: GameState, link: number): void {
  const identity = s.cards[s.runner.identityId]!;
  identity.link = (identity.link ?? 0) + link - runnerLink(s);
}

/**
 * Create an empty remote server with the engine's own `createRemoteServer`
 * (CR 4.6.8b) and return its id, for `putCard` to put cards in. Like any
 * remote, it ceases to exist at the next checkpoint while it holds no card
 * (CR 8.5.8), so put a card in it before playing on. A test that names the
 * server passes the id it expects; this throws when the engine numbers the
 * new remote differently.
 */
export function newRemote(s: GameState, expected?: ServerId): ServerId {
  const id = createRemoteServer(s).id;
  if (expected !== undefined && id !== expected) {
    throw new Error(`newRemote: the engine created ${id}, not ${expected}`);
  }
  return id;
}

export interface HostCardOptions {
  /** The new card's id, as for `putCard`. */
  id?: string;
  /**
   * The card is installed onto its host (CR 1.13.7a, 8.5.16b): it is put in
   * `runner:installed` first and keeps that zone. Without this it is hosted
   * without being installed (CR 1.13.2a) and moves to `hosted:<hostId>`.
   * Only a Runner card can be installed onto a host here; a Corp card is
   * installed onto its host through the engine's Corp install
   * (`installCorpOnHost`).
   */
  installed?: boolean;
  /** The zone the card is in before it is hosted. Defaults to its owner's hand. */
  from?: ZoneId;
  /** Faceup or facedown on its host (CR 1.13.7b), as the engine's `hostCard` takes it. */
  faceup?: boolean;
}

/**
 * Create a card from its definition, put it in a zone with `putCard`, and
 * host it on `hostId` with the engine's own `hostCard` (CR 1.13.1). Throws
 * when the host does not exist or the engine did not host it (a card that
 * cannot leave its zone, CR 1.2.1); the new card then stays in `from`.
 */
export function hostCard(
  s: GameState,
  defId: string,
  hostId: string,
  options: HostCardOptions = {},
): CardInstance {
  if (!s.cards[hostId]) throw new Error(`hostCard: no host ${hostId}`);
  const side = getCardDef(defId).side;
  if (options.installed && side !== "runner") {
    throw new Error(
      `hostCard: ${defId} is a Corp card; install it onto its host through the engine (installCorpOnHost)`,
    );
  }
  if (
    options.installed &&
    options.from !== undefined &&
    options.from !== "runner:installed"
  ) {
    throw new Error(
      `hostCard: a card installed onto a host is in runner:installed, not ${options.from} (CR 8.5.16b)`,
    );
  }
  const from =
    options.from ??
    (options.installed ? "runner:installed" : zoneIdForHand(side));
  const card = putCard(s, defId, from, { id: options.id });
  engineHostCard(s, card.id, hostId, {
    installed: options.installed,
    faceup: options.faceup,
  });
  if (card.hostId !== hostId) {
    throw new Error(`hostCard: the engine did not host ${card.id}`);
  }
  return card;
}

/**
 * Create a Corp card in HQ and install it onto the Corp card `hostId` with
 * the engine's own Corp install (`installCorpCard`, CR 8.5.1a, 8.5.16b),
 * the way an ability installs it: no click, and no install cost. The host
 * must let the card be installed onto it (bioroid ice onto Awakening
 * Center, an asset or agenda onto Full Immersion RecStudio, each rezzed),
 * or this throws with the engine's reason and the new card stays in HQ. It
 * is facedown and unrezzed on its host, as the engine leaves it.
 */
export function installCorpOnHost(
  s: GameState,
  defId: string,
  hostId: string,
  options: { id?: string } = {},
): CardInstance {
  const host = s.cards[hostId];
  if (!host) throw new Error(`installCorpOnHost: no host ${hostId}`);
  if (getCardDef(defId).side !== "corp") {
    throw new Error(
      `installCorpOnHost: ${defId} is a Runner card; use hostCard`,
    );
  }
  const card = putCard(s, defId, "corp:hq", { id: options.id });
  const result = installCorpCard(
    s,
    card.id,
    { kind: "host_card", hostId },
    { byAbility: true, costMode: "ignore" },
  );
  if (!result.ok || card.hostId !== hostId) {
    throw new Error(
      `installCorpOnHost: the engine has no Corp install of ${card.title} onto ${host.title}${result.ok ? "" : ` (${result.error})`}`,
    );
  }
  return card;
}

function apply(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return result.state;
}

function find<T extends Action["type"]>(
  legal: readonly Action[],
  type: T,
): Extract<Action, { type: T }> | undefined {
  return legal.find((a) => a.type === type) as
    Extract<Action, { type: T }> | undefined;
}

/**
 * Play on from `s` until the Runner may take an action (CR 5.2), taking only
 * passive steps through the engine: each player keeps their starting hand
 * (CR 1.6.6), every window is passed, each Corp click takes a credit
 * (CR 5.6.1), and a discard to hand size takes the engine's default. Throws
 * when a choice opens on the way, since that is the test's to make.
 */
export function playToRunnerAction(s: GameState): GameState {
  for (let step = 0; step < 200; step++) {
    if (s.pendingChoice) {
      throw new Error(
        `playToRunnerAction: a choice opened at ${s.timingKey} (${s.pendingChoice.options.map((o) => o.id).join(", ")})`,
      );
    }
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    if (s.activeSide === "runner" && find(legal, "basic_run")) return s;
    const next =
      find(legal, "keep_starting_hand") ??
      find(legal, "basic_gain_credit") ??
      find(legal, "discard_to_hand_size") ??
      find(legal, "pass_window");
    if (!next) {
      throw new Error(
        `playToRunnerAction: no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = apply(s, next);
  }
  throw new Error("playToRunnerAction: the Runner's action was not reached");
}

/**
 * Play the run in progress to its end, passively: the Runner accesses each
 * card the breach offers (CR 7.4) and then finishes, does not jack out
 * (CR 6.9.4c), and both players pass every window. `onEvents` gets each
 * step's events. Throws when a choice opens or the run does not end.
 */
export function playRunToEnd(
  s: GameState,
  onEvents?: (events: readonly GameEvent[]) => void,
): GameState {
  for (let step = 0; step < 100 && s.run; step++) {
    if (s.pendingChoice) {
      throw new Error(`playRunToEnd: a choice opened at ${s.timingKey}`);
    }
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next =
      find(legal, "access_card") ??
      find(legal, "finish_access") ??
      find(legal, "finish_breach") ??
      find(legal, "continue_run") ??
      find(legal, "pass_window");
    if (!next) {
      throw new Error(`playRunToEnd: no passive step at ${s.timingKey}`);
    }
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(`${next.type}: ${result.error}`);
    onEvents?.(result.events);
    s = result.state;
  }
  if (s.run) throw new Error("playRunToEnd: the run did not end");
  return s;
}

/**
 * Where `startRunAt` can stop: a run phase with a window the engine stops at
 * on a run nobody acts in (`success` only while some ice is installed
 * unrezzed: the engine opens its approach-server window,
 * `run.approachServerPaw`, only then), or `"breach"`, the Success Phase's
 * breach step (CR 6.9.5b, `RunState.breaching`). The engine passes through
 * the Run Ends Phase without a stop, so a test cannot be set up there.
 */
export type ReachableRunPhase =
  Exclude<RunState["phase"], "run_ends"> | "breach";

export interface StartRunAtOptions {
  /**
   * Ice the Corp rezzes when the Runner approaches it (CR 6.9.2b), through
   * the engine's rez, paying its cost. The Runner encounters only rezzed ice
   * (CR 6.9.2c), so an `encounter` needs its ice here or already rezzed.
   */
  rez?: readonly string[];
  /**
   * The timing step to stop at (`s.timingKey`), when the phase and position
   * have more than one: in the movement phase the Runner is at a passed
   * ice's position in `run.passIcePaw` (CR 6.9.4b) and `run.jackOutWindow`
   * (6.9.4c), and at the next ice's in `run.afterMovePaw` (6.9.4e). Without
   * it the walk stops at the first step in the phase and position.
   */
  step?: string;
  /**
   * Answers a choice that opens before the stop, with an option's id (a
   * "when a run begins" ability, an upgrade the Runner passes). Without it,
   * or when it returns undefined, such a choice throws. A choice open at the
   * stop itself is left open for the test.
   */
  answer?: (s: GameState) => string | undefined;
}

/**
 * Start a run on `server` with the Runner's basic run action (CR 6.1.1) and
 * walk its steps (CR 6.9) until the run is in `phase` at `position`, the
 * index in the server's ice (0 is outermost, CR 6.9.1d) or null once the
 * Runner is past all ice. Returns the state at the first priority window,
 * choice or breach stop there. The walk is passive: every window is passed,
 * the Runner does not jack out (CR 6.9.4c), no subroutine is broken, and
 * the Corp rezzes only the ice in `options.rez`.
 *
 * `s` must be at a point where the Runner may take the run action; reach it
 * with `playToRunnerAction`. Throws when the run ends, a choice opens that
 * `options.answer` does not answer, or the walk passes the phase and
 * position without stopping there.
 */
export function startRunAt(
  s: GameState,
  server: ServerId,
  phase: ReachableRunPhase,
  position: number | null,
  options: StartRunAtOptions = {},
): GameState {
  const start = legalActions(s).some(
    (a) => a.type === "basic_run" && a.serverId === server,
  );
  if (!start) {
    throw new Error(
      `startRunAt: the Runner may not run on ${server} at ${s.timingKey}; reach the Runner's action with playToRunnerAction`,
    );
  }
  s = apply(s, { type: "basic_run", serverId: server });
  const at = (state: GameState) =>
    state.run !== null &&
    (phase === "breach"
      ? Boolean(state.run.breaching)
      : state.run.phase === phase && !state.run.breaching) &&
    state.run.position === position &&
    (options.step === undefined || state.timingKey === options.step);
  const seen: string[] = [];
  for (let step = 0; step < 200; step++) {
    s = answerBreachOnly(s);
    if (!s.run) {
      throw new Error(
        `startRunAt: the run ended before ${phase}/${position} (stops: ${seen.join(" → ")})`,
      );
    }
    seen.push(`${s.timingKey} ${s.run.phase}/${s.run.position}`);
    if (at(s)) return s;
    if (s.pendingChoice) {
      const optionId = options.answer?.(s);
      if (optionId === undefined) {
        throw new Error(
          `startRunAt: a choice opened at ${s.timingKey} before ${phase}/${position} (${s.pendingChoice.options.map((o) => o.id).join(", ")}): answer it with options.answer`,
        );
      }
      s = apply(s, { type: "choose_option", optionId });
      continue;
    }
    const legal = legalActions(s);
    const rez = legal.find(
      (a) => a.type === "rez_ice" && options.rez?.includes(a.cardId),
    );
    const next =
      rez ?? find(legal, "continue_run") ?? find(legal, "pass_window");
    if (!next) {
      throw new Error(
        `startRunAt: the walk stopped at ${s.timingKey} ${s.run.phase}/${s.run.position} before ${phase}/${position} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = apply(s, next);
  }
  throw new Error(`startRunAt: ${phase}/${position} was not reached`);
}

/**
 * Take the random card from HQ (`HQ_RANDOM_CANDIDATE`, CR 7.3.4a) with the
 * draw falling on `cardId`, which must be one the Runner could draw. The
 * Runner cannot choose a card in HQ by name, so a test about what follows a
 * given card's access steers the seeded draw instead. Throws when the engine
 * refuses the access or draws another card.
 */
export function accessFromHq(s: GameState, cardId: string): GameState {
  const pool = eligibleForRandomAccess(s, s.corp.hand);
  const at = pool.indexOf(cardId);
  if (at < 0) {
    throw new Error(
      `accessFromHq: ${cardId} is not a card the Runner can draw from HQ`,
    );
  }
  // `pickRandomSubset` takes the element at floor(r * n) for one pick.
  setRng(() => (at + 0.5) / pool.length);
  try {
    const result = applyAction(s, {
      type: "access_card",
      cardId: HQ_RANDOM_CANDIDATE,
    });
    if (!result.ok) throw new Error(`accessFromHq: ${result.error}`);
    if (result.accessedCardId !== cardId) {
      throw new Error(
        `accessFromHq: drew ${result.accessedCardId}, not ${cardId}`,
      );
    }
    return result.state;
  } finally {
    setRng(null);
  }
}

/**
 * The Corp declines the offer to rez a Zaibatsu Loyalty-class asset before
 * a card is exposed. It opens whenever a card in a root is facedown, so
 * its opening tells the Runner nothing (CR 10.2.2a). Changes `s` in place
 * and returns it; changes nothing when no such offer is open.
 */
export function declineExposeRezOffer(s: GameState): GameState {
  if (s.pendingExpose?.phase !== "may_rez") return s;
  const result = applyAction(s, {
    type: "choose_option",
    optionId: "decline-rez",
  });
  if (!result.ok) throw new Error(result.error);
  for (const key of Object.keys(s)) {
    if (!(key in result.state))
      delete (s as unknown as Record<string, unknown>)[key];
  }
  return Object.assign(s, result.state);
}
