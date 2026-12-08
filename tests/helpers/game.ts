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
import type { ServerId } from "../../src/state/types/servers.js";
import type { ZoneId } from "../../src/state/types/shared.js";
import { answerBreachOnly, passIdle } from "../../src/demo/passIdle.js";
import { putCard, replaceIdentity, startRunAt } from "./setup.js";
import type { ReachableRunPhase, StartRunAtOptions } from "./setup.js";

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

function take(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return passIdle(result.state);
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
): GameState {
  for (let step = 0; step < 50; step++) {
    const legal = legalActions(s);
    const action = find(legal);
    if (action) return take(s, action);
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
