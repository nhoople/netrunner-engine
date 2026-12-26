/**
 * Game builder: set up a situation by legal actions (TL-test-quality).
 *
 * A test-quality audit (2026-12-07) found tests that put a card in a zone it
 * can never reach, wrote the turn by hand, or called a card's hook directly,
 * so they passed while checking nothing the engine does. This builder starts
 * a real game and plays it forward only with actions `legalActions` lists:
 *
 * - `newGame` deals named cards into the zones a player starts the game with
 *   them in (HQ, R&D, the grip, the stack: CR 1.6.4, 1.6.5) with `putCard`,
 *   keeps both starting hands (CR 1.6.6) and plays to the Corp's first
 *   action of turn 1 (CR 5.1, 5.6).
 * - `corpInstall`, `runnerInstall`, `play`, `rez`, `advance`, `score` and
 *   `act` take one action and throw when `legalActions` does not list it.
 * - `endTurn`, `toCorpAction` and `toRunnerAction` play the rest of a turn
 *   passively: each remaining click takes a credit (CR 5.6.1, 5.7.1), every
 *   window is passed, a run in progress goes on without jacking out and
 *   the Runner accesses what the breach offers (CR 6.9, 7.4) and steals an
 *   accessed agenda, paying any cost to steal it (CR 7.2.3, 1.17.3d), and a
 *   discard to hand size discards the cards last added to the hand (the
 *   player's choice, CR 5.5.4c).
 *
 * Every helper throws when a choice opens on the way it did not make (a
 * turn-begin ability, a trigger asking a question): that choice is the
 * test's to make, with `act`. Each returns the new state; none changes the
 * state it is given except `newGame`'s own.
 *
 * To reach and answer a choice: `toTurnBeginChoice` plays on to one that
 * opens as a turn begins, and `takeOffer` and `declineOffer` answer a "you
 * may"; `optionFor` is the action that picks an option by its label.
 *
 * To check one action: `takeListed` takes it only if it is listed right now,
 * and returns the state before it, the state after it and its events.
 * `actWithEvents` is `act` that also returns the events. `runToAccess` runs
 * a server and stops while the Runner is accessing a named card.
 *
 * What a test may still set directly, saying so in a comment: a number in a
 * player's pool (credits, tags, bad publicity) when how it got there is not
 * what the test is about.
 */
import {
  applyAction,
  createInitialState,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { GameEvent } from "../../src/state/types/events.js";
import type { ServerId } from "../../src/state/types/servers.js";
import type { ZoneId } from "../../src/state/types/shared.js";
import { answerBreachOnly, passIdle } from "../../src/demo/passIdle.js";
import { putCard, replaceIdentity, startRunAt } from "./setup.js";
import type { ReachableRunPhase, StartRunAtOptions } from "./setup.js";
import { walk } from "./walk.js";

/** Card definition ids to deal, each dealt as `<defId>-<n>` (`putCard`'s ids). */
export interface Deal {
  /** Into HQ, after the Corp's default card. */
  hq?: readonly string[];
  /** Into R&D, on top in this order (first is the top card). */
  rd?: readonly string[];
  /** Into the grip, after the Runner's default card. */
  grip?: readonly string[];
  /** Into the stack, on top in this order (first is the top card). */
  stack?: readonly string[];
  /** The Corp's identity, in place of the default one (CR 1.6.1). */
  corpIdentity?: string;
  /** The Runner's identity, in place of the default one (CR 1.6.1). */
  runnerIdentity?: string;
}

function deal(
  s: GameState,
  zone: ZoneId,
  defIds: readonly string[],
  top: boolean,
) {
  const ids: string[] = [];
  defIds.forEach((defId, i) => {
    ids.push(putCard(s, defId, zone, top ? { index: i } : {}).id);
  });
  return ids;
}

/**
 * A new game (`createInitialState`) with `cards` dealt into the zones a
 * player starts with them in (CR 1.6.4, 1.6.5), both starting hands kept
 * (CR 1.6.6), at the Corp's first action of turn 1, after the Corp's
 * mandatory draw (CR 5.6.2): a card dealt on top of R&D is in HQ by then.
 * Each card's id is `<defId>-<n>`, the first one not taken, so the first
 * Sure Gamble dealt is `sure-gamble-1`. An identity named in `cards`
 * replaces the side's default identity before the game begins.
 */
export function newGame(cards: Deal = {}): GameState {
  let s = createInitialState();
  s.config.stopAfterFirstCycle = false;
  deal(s, "corp:hq", cards.hq ?? [], false);
  deal(s, "corp:rd", cards.rd ?? [], true);
  deal(s, "runner:grip", cards.grip ?? [], false);
  deal(s, "runner:stack", cards.stack ?? [], true);
  for (const side of ["corp", "runner"] as const) {
    const defId = side === "corp" ? cards.corpIdentity : cards.runnerIdentity;
    if (defId) {
      replaceIdentity(s, side, putCard(s, defId, `${side}:identity`).id);
    }
  }
  s = playUntil(s, atAction("corp"));
  return s;
}

const atAction =
  (side: "corp" | "runner") =>
  (s: GameState): boolean =>
    s.activeSide === side &&
    s.timingKey === `${side}.takeAction` &&
    !s.run &&
    !s.pendingChoice;

function passiveStep(legal: readonly Action[]): Action | undefined {
  const of = (type: Action["type"]) => legal.find((a) => a.type === type);
  return (
    of("keep_starting_hand") ??
    of("basic_gain_credit") ??
    of("discard_to_hand_size") ??
    of("access_card") ??
    // An accessed agenda is stolen (CR 7.2.3).
    of("steal_agenda") ??
    of("finish_access") ??
    of("finish_breach") ??
    of("continue_run") ??
    of("pass_window")
  );
}

function playUntil(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let step = 0; step < 400; step++) {
    if (s.done) throw new Error(`the game ended at ${s.timingKey}`);
    s = answerBreachOnly(s);
    if (stop(s)) return s;
    const discard = discardChoice(s);
    if (discard) {
      s = take(s, { type: "choose_option", optionId: discard });
      continue;
    }
    if (s.pendingChoice) {
      throw new Error(
        `a choice opened at ${s.timingKey} (${s.pendingChoice.options.map((o) => o.id).join(", ")}): make it with act`,
      );
    }
    const legal = legalActions(s);
    const next = passiveStep(legal);
    if (!next) {
      throw new Error(
        `no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = take(s, next);
  }
  throw new Error(`the stop was not reached (at ${s.timingKey})`);
}

/**
 * In the discard step, the option that discards the card last added to the
 * hand of the player choosing, or undefined when no such choice is open.
 */
function discardChoice(s: GameState): string | undefined {
  const choice = s.pendingChoice;
  if (!choice || !s.timingKey.endsWith(".discard")) return undefined;
  // Only the discard to hand size, not another card's choice in this step.
  const purpose = (
    choice.options[0]?.effect as { action?: { purpose?: string } }
  )?.action?.purpose;
  if (purpose !== "discard_to_hand_size") return undefined;
  const hand = s[s.activeSide].hand;
  for (let i = hand.length - 1; i >= 0; i--) {
    const id = `choose-card:${hand[i]}`;
    if (choice.options.some((o) => o.id === id)) return id;
  }
  return undefined;
}

function take(
  s: GameState,
  action: Action,
  events: GameEvent[] = [],
): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  events.push(...result.events);
  return passIdle(result.state, (pass) => events.push(...pass.events));
}

/**
 * Play on to the first point where `find` picks a legal action, passing
 * each priority window on the way (both players pass, CR 9.2), and take it.
 * After an action the active player is in a paid ability window, where the
 * Corp may rez (CR 8.1.1); passing it returns to their next action. Throws
 * when a choice opens, a run starts, the game ends or the next action point
 * is reached with no such action listed.
 */
function takeWhenLegal(
  s: GameState,
  find: (legal: readonly Action[]) => Action | undefined,
  what: string,
  events?: GameEvent[],
): GameState {
  for (let step = 0; step < 50; step++) {
    const legal = legalActions(s);
    const action = find(legal);
    if (action) return take(s, action, events);
    const pass = legal.find((a) => a.type === "pass_window");
    if (
      !pass ||
      s.pendingChoice ||
      s.run ||
      s.done ||
      s.timingKey.endsWith(".takeAction")
    ) {
      break;
    }
    s = take(s, pass);
  }
  throw new Error(
    `${what} is not a legal action at ${s.timingKey} (${legalActions(s)
      .map((a) => a.type)
      .join(", ")})`,
  );
}

/**
 * Take `action` once `legalActions` lists it (compared field by field),
 * passing the priority windows before it, then pass for idle seats. Throws
 * when it is not listed by the next action point. Use it for any action
 * the other helpers do not name, and to answer a choice
 * (`{ type: "choose_option", optionId }`).
 */
export function act(s: GameState, action: Action): GameState {
  return takeWhenLegal(
    s,
    (legal) => legal.find((a) => sameAction(a, action)),
    JSON.stringify(action),
  );
}

/**
 * `act`, with the events the action recorded: its own, then those of the
 * passes made after it for a seat with nothing to do. The windows passed
 * before the action are not in the list.
 */
export function actWithEvents(
  s: GameState,
  action: Action,
): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  const state = takeWhenLegal(
    s,
    (legal) => legal.find((a) => sameAction(a, action)),
    JSON.stringify(action),
    events,
  );
  return { state, events };
}

/**
 * Take `action`, which must be listed at this moment, and nothing else: no
 * window is passed before or after it. Returns the state before it, the
 * state after it, and the events it recorded.
 */
export function takeListed(
  s: GameState,
  action: Action,
): { before: GameState; state: GameState; events: GameEvent[] } {
  const legal = legalActions(s);
  const listed = legal.find((a) => sameAction(a, action));
  if (!listed) {
    throw new Error(
      `takeListed: ${JSON.stringify(action)} is not listed at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
    );
  }
  const before = structuredClone(s);
  const result = applyAction(s, listed);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return { before, state: result.state, events: result.events };
}

/** The action that picks the open choice's one option labelled `label`. */
export function optionFor(s: GameState, label: string): Action {
  const options = s.pendingChoice?.options ?? [];
  const found = options.filter((o) => o.label === label);
  if (found.length !== 1) {
    throw new Error(
      `optionFor: ${found.length} options are labelled "${label}" at ${s.timingKey} (${options.map((o) => o.label).join(", ")})`,
    );
  }
  return { type: "choose_option", optionId: found[0]!.id };
}

/** An option that turns an offer down, or stops choosing. */
const DECLINES = /^(decline|done|none)(-|$)/;

/** The open choice's options, after passing the priority windows before it. */
function openOffer(s: GameState, who: string) {
  for (let step = 0; step < 50 && !s.pendingChoice; step++) {
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass || s.done || s.timingKey.endsWith(".takeAction")) break;
    s = take(s, pass);
  }
  if (!s.pendingChoice) {
    throw new Error(`${who}: no choice is open at ${s.timingKey}`);
  }
  return { s, options: s.pendingChoice.options };
}

/**
 * Say yes to the open "you may" (or the next one to open in the windows
 * before the next action). With one way to accept, that option is taken;
 * with more, `which` names one by its id or by part of its label. Throws
 * when no choice opens or the option is not exactly one.
 */
export function takeOffer(state: GameState, which?: string): GameState {
  const { s, options } = openOffer(state, "takeOffer");
  const accepts = options.filter((o) => !DECLINES.test(o.id));
  const exact = accepts.filter((o) => o.id === which);
  const found =
    which === undefined
      ? accepts
      : exact.length > 0
        ? exact
        : accepts.filter((o) => o.label.includes(which));
  if (found.length !== 1) {
    throw new Error(
      `takeOffer: ${found.length} options match at ${s.timingKey} (${options.map((o) => `${o.id}: ${o.label}`).join(", ")})`,
    );
  }
  return act(s, { type: "choose_option", optionId: found[0]!.id });
}

/**
 * Answer each open question of which credits pay (CR 1.10.3c): `counts` in
 * the order asked, one number of credits for each source outside the pool.
 */
export function payWith(s: GameState, ...counts: number[]): GameState {
  for (const n of counts) {
    s = act(s, { type: "choose_option", optionId: `credit-source:${n}` });
  }
  return s;
}

/** Pay with as many credits from outside the pool as each source allows, if asked. */
export function payFromCards(s: GameState): GameState {
  while (s.pendingCost?.credits) {
    const counts = s.pendingChoice!.options.map((o) =>
      Number(o.id.slice("credit-source:".length)),
    );
    s = payWith(s, Math.max(...counts));
  }
  return s;
}

/** `act`, paying with `payFromCards` if the action asks. */
export function actFromCards(s: GameState, action: Action): GameState {
  return payFromCards(act(s, action));
}

/** Say no to the open "you may" (or the next to open, as `takeOffer`). Throws when it cannot be declined. */
export function declineOffer(state: GameState): GameState {
  const { s, options } = openOffer(state, "declineOffer");
  const found = options.filter((o) => DECLINES.test(o.id));
  if (found.length !== 1) {
    throw new Error(
      `declineOffer: the choice at ${s.timingKey} cannot be declined (${options.map((o) => `${o.id}: ${o.label}`).join(", ")})`,
    );
  }
  return act(s, { type: "choose_option", optionId: found[0]!.id });
}

/** The same action: the same fields with the same values, none left out. */
function sameAction(listed: Action, wanted: Action): boolean {
  const fields = (x: Action) =>
    JSON.stringify(
      Object.entries(x)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b)),
    );
  return fields(listed) === fields(wanted);
}

/** Where the Corp installs: a new remote, the root of a server, or protecting one. */
export type CorpInstallTo = "new" | { root: ServerId } | { ice: ServerId };

/**
 * The Corp's install action (CR 5.6.1, 8.5): `cardId` from HQ to `to`,
 * paying its install cost. A new remote is created by the engine
 * (CR 8.5.16e); `serverOf` names it. Into a root that already holds a
 * card, the engine lists the install with the offer to trash cards there
 * first (CR 8.5.6, 8.5.16c); this takes it and trashes none when it may, else
 * returns with the choice open.
 */
export function corpInstall(
  s: GameState,
  cardId: string,
  to: CorpInstallTo,
): GameState {
  const destination =
    to === "new"
      ? { kind: "new_remote" as const }
      : "root" in to
        ? { kind: "remote_root" as const, serverId: to.root }
        : { kind: "protect" as const, serverId: to.ice };
  const plain: Action = { type: "basic_install", cardId, destination };
  const listed = (legal: readonly Action[]) =>
    legal.find((a) => sameAction(a, plain)) ??
    legal.find((a) => sameAction(a, { ...plain, trashFirst: true } as Action));
  s = takeWhenLegal(s, listed, JSON.stringify(plain));
  const done = s.pendingChoice?.options.find((o) => o.id === "cost-card-done");
  return done ? act(s, { type: "choose_option", optionId: done.id }) : s;
}

/** The Runner's install action (CR 5.7.1, 8.5): `cardId` from the grip into the rig. */
export function runnerInstall(s: GameState, cardId: string): GameState {
  return act(s, {
    type: "basic_install",
    cardId,
    destination: { kind: "installed" },
  });
}

/** Play an operation (Corp) or an event (Runner) from the hand (CR 5.6.1, 5.7.1, 8.4). */
export function play(s: GameState, cardId: string): GameState {
  const card = s.cards[cardId];
  if (!card) throw new Error(`play: no card ${cardId}`);
  return act(
    s,
    card.side === "corp"
      ? { type: "play_operation", cardId }
      : { type: "play_event", cardId },
  );
}

/**
 * Rez an installed Corp card, paying its rez cost (CR 8.1), at the first
 * priority window where it may be rezzed: right after the Corp's action,
 * for an asset or upgrade (CR 8.1.1), or as the Runner approaches the ice.
 */
export function rez(s: GameState, cardId: string): GameState {
  return takeWhenLegal(
    s,
    (legal) =>
      legal.find(
        (a) =>
          (a.type === "rez_asset" || a.type === "rez_ice") &&
          a.cardId === cardId,
      ),
    `rez ${cardId}`,
  );
}

/** The Corp's advance action (CR 5.6.1, 8.3). */
export function advance(s: GameState, cardId: string): GameState {
  return act(s, { type: "advance", cardId });
}

/** Score an agenda the Corp may score now (CR 8.2.1). */
export function score(s: GameState, cardId: string): GameState {
  return act(s, { type: "score_agenda", cardId });
}

/**
 * From the Corp's action, install the agenda `cardId` from HQ in a new
 * remote, advance it to its advancement requirement over as many Corp turns
 * as it takes (ending each turn with `endTurn` and playing the Runner's
 * passively), and score it (CR 8.2.1, 8.3.1). Returns the state after the
 * score, which may hold a "when scored" choice. Advancing costs 1 credit
 * each: give the Corp the credits first if it may run short.
 */
export function installAndScore(s: GameState, cardId: string): GameState {
  s = toCorpAction(s);
  s = corpInstall(s, cardId, "new");
  for (let turn = 0; turn < 10; turn++) {
    const needed = s.cards[cardId]!.advancementRequirement ?? 0;
    while (
      (s.cards[cardId]!.advancementCounters ?? 0) < needed &&
      s.corp.clicks > 0
    ) {
      s = advance(s, cardId);
    }
    if ((s.cards[cardId]!.advancementCounters ?? 0) >= needed) {
      return score(s, cardId);
    }
    s = toCorpAction(endTurn(s));
  }
  throw new Error(`installAndScore: ${cardId} was not scored`);
}

/**
 * End the active player's turn: each click left takes a credit, every
 * window is passed, and play goes on to the other player's first action.
 * A turn-begin choice of that player throws (make it with `act`).
 */
export function endTurn(s: GameState): GameState {
  const next = s.activeSide === "corp" ? "runner" : "corp";
  return playUntil(s, atAction(next));
}

/** Play on passively to the Corp's next action (this one, if it is the Corp's action now). */
export function toCorpAction(s: GameState): GameState {
  return playUntil(s, atAction("corp"));
}

/** Play on passively to the Runner's next action (this one, if it is the Runner's action now). */
export function toRunnerAction(s: GameState): GameState {
  return playUntil(s, atAction("runner"));
}

/**
 * Play on passively to `side`'s next turn beginning with a choice open: a
 * "when your turn begins" ability asking its question, or the order of
 * several (CR 5.6.1d, 5.7.1d, 9.2.8d). From inside that player's turn it is
 * their next turn. Throws when their action comes first, so no choice opened.
 */
export function toTurnBeginChoice(
  s: GameState,
  side: "corp" | "runner",
): GameState {
  // Both players' turns share a turn number, so watch for the other's turn.
  let fresh = false;
  return playUntil(s, (x) => {
    if (x.activeSide !== side) fresh = true;
    if (x.activeSide !== side || !fresh) return false;
    if (atAction(side)(x)) {
      throw new Error(
        `toTurnBeginChoice: no choice opened as the ${side}'s turn began`,
      );
    }
    return !!x.pendingChoice && !discardChoice(x);
  });
}

/**
 * Play on to the Runner's next action and start a run there, walking it to
 * `phase` at `position` with `startRunAt` (tests/helpers/setup.ts), whose
 * options name the ice the Corp rezzes on approach.
 */
export function startRun(
  s: GameState,
  server: ServerId,
  phase: ReachableRunPhase,
  position: number | null,
  options: StartRunAtOptions = {},
): GameState {
  return startRunAt(toRunnerAction(s), server, phase, position, options);
}

/**
 * Run `server` from the Runner's next action and stop while they are
 * accessing `cardId` (CR 7.2.2), before they steal it, trash it or finish.
 * Cards the breach offers first are accessed on the way, and an agenda among
 * them is stolen. Throws when a choice opens after the breach begins, or the
 * run ends without accessing the card.
 */
export function runToAccess(
  s: GameState,
  server: ServerId,
  cardId: string,
  options: StartRunAtOptions = {},
): GameState {
  // One listed step at a time: `passIdle` would go on past an access where
  // finishing it is all the Runner may do.
  const at = walk(
    startRun(s, server, "breach", null, options),
    (x) => !x.run || x.run.accessingCardId === cardId,
  );
  if (!at.run) {
    throw new Error(`runToAccess: the run ended without accessing ${cardId}`);
  }
  return at;
}

/**
 * Walk the run in progress passively (every window passed, no jack out, the
 * breach accessed as offered) until a choice opens or the run ends, and
 * return there. Throws when no run is in progress.
 */
export function passRun(s: GameState): GameState {
  if (!s.run) throw new Error("passRun: no run in progress");
  return playUntil(s, (x) => !x.run || !!x.pendingChoice);
}

/** The id of the remote server `cardId` is installed in or protects. */
export function serverOf(s: GameState, cardId: string): ServerId {
  const zone = s.cards[cardId]?.zone ?? "";
  const match = /^server:(.+):(root|ice)$/.exec(zone);
  if (!match)
    throw new Error(
      `serverOf: ${cardId} is not installed in a server (${zone})`,
    );
  return match[1] as ServerId;
}
