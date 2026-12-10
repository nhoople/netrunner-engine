/**
 * Punitive Counterstrike counts only the agendas the Runner stole during
 * their last turn, and Midseason Replacements can be played only after a
 * Runner turn with a steal (area 9, damage; written from the rules and the
 * printed text alone, TL-backfill-1 F4).
 *
 * Punitive Counterstrike: "Trace[5]. If successful, do X meat damage. X is
 * equal to the sum of the printed agenda points on all agendas the Runner
 * stole during their last turn." CR 10.4.1 (example): "When the Corp plays
 * Punitive Counterstrike on their next turn" after the Runner stole on
 * theirs, the damage counts that steal. CR 10.4.2a: "For each point of
 * damage suffered, the player responsible for the damage trashes 1
 * randomly-chosen card from the grip." CR 10.8.6c-e: the Corp may spend
 * credits on trace strength, the Runner on link strength, then the trace is
 * successful or not; here neither spends (the Runner's link is 0), so a
 * strength of 5 succeeds.
 *
 * Midseason Replacements: "Play only if the Runner stole an agenda during
 * their last turn."
 *
 * Each game: on the Corp's turn 1 the Corp installs Project Atlas (printed
 * agenda points 2) in a new remote; on the Runner's turn 1 the Runner runs
 * the remote and steals it. Corp turn 2 is right after that steal; Corp
 * turn 3 follows a Runner turn 2 with no steal.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  endTurn,
  corpInstall,
  newGame,
  passRun,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const ATLAS = "project-atlas-1";
const PUNITIVE = "punitive-counterstrike-1";
const MIDSEASON = "midseason-replacements-1";

/**
 * Take a listed action that `pick` finds, or throw with what is listed.
 */
function take(
  s: GameState,
  pick: (a: Action) => boolean,
  what: string,
): GameState {
  const action = legalActions(s).find(pick);
  if (!action) {
    throw new Error(
      `${what} is not legal at ${s.timingKey} (${legalActions(s)
        .map((a) => JSON.stringify(a))
        .join(", ")})`,
    );
  }
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

/**
 * The Corp's action on the Corp's turn right after the Runner stole
 * Project Atlas, with the Runner's default card and three Sure Gambles in
 * the grip.
 */
function corpTurnAfterSteal(): GameState {
  let s = newGame({
    hq: ["project-atlas", "punitive-counterstrike", "midseason-replacements"],
    grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, ATLAS, "new");
  const remote = serverOf(s, ATLAS);
  s = toRunnerAction(s);
  s = take(
    s,
    (a) => a.type === "basic_run" && a.serverId === remote,
    `run ${remote}`,
  );
  s = passRun(s);
  expect(s.runner.scoreArea).toEqual([ATLAS]);
  s = toCorpAction(s);
  // The Corp's credit pool, enough for either operation: how it got there
  // is not what this test is about.
  s.corp.credits = 20;
  return s;
}

/** The Corp's action on the turn after a Runner turn with no steal. */
function corpTurnAfterRunnerTurnWithoutSteal(): GameState {
  const stolenEarlier = corpTurnAfterSteal();
  const s = toCorpAction(endTurn(stolenEarlier));
  expect(s.runner.scoreArea).toEqual([ATLAS]);
  expect(s.turnNumber).toBeGreaterThan(stolenEarlier.turnNumber);
  // As above: credits for the play cost.
  s.corp.credits = 20;
  return s;
}

/**
 * Play Punitive Counterstrike; if the trace waits on the players, the Corp
 * spends nothing and the Runner spends nothing (CR 10.8.6c, 10.8.6d);
 * the Runner takes any damage they are offered to prevent. Returns the
 * state back at the Corp's next action.
 */
function playPunitiveUnboosted(s: GameState): GameState {
  s = take(
    s,
    (a) => a.type === "play_operation" && a.cardId === PUNITIVE,
    "play Punitive Counterstrike",
  );
  for (let i = 0; i < 20; i++) {
    if (s.timingKey === "corp.takeAction" && !s.trace && !s.pendingChoice) {
      return s;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "boost_trace" && a.credits === 0) ??
      legal.find((a) => a.type === "spend_link" && a.amount === 0) ??
      legal.find((a) => a.type === "resolve_trace") ??
      legal.find((a) => a.type === "accept_damage") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(result.error);
    s = result.state;
  }
  throw new Error(`the Corp's next action was not reached (${s.timingKey})`);
}

function runnerGripAndHeap(s: GameState) {
  const self = getPublicView(s, "runner").self;
  return { handCount: self.handCount, heapCount: self.discardPile.length };
}

const playable = (s: GameState, cardId: string) =>
  legalActions(s).some(
    (a) => a.type === "play_operation" && a.cardId === cardId,
  );

describe("Punitive Counterstrike: X is the printed agenda points the Runner stole during their last turn (CR 10.4.1, 10.4.2a)", () => {
  it("on the Corp's turn right after the Runner stole Project Atlas (2 points), a successful trace does 2 meat damage", () => {
    const s = corpTurnAfterSteal();
    const was = runnerGripAndHeap(s);
    expect(was.handCount).toBe(4);
    const after = playPunitiveUnboosted(s);
    expect(runnerGripAndHeap(after)).toEqual({
      handCount: was.handCount - 2,
      heapCount: was.heapCount + 2,
    });
  });

  it("after a Runner turn with no steal, X is 0 and the Runner suffers no damage, though they stole Project Atlas in an earlier turn", () => {
    const s = corpTurnAfterRunnerTurnWithoutSteal();
    const was = runnerGripAndHeap(s);
    const after = playPunitiveUnboosted(s);
    // It was played and its trace resolved.
    expect(engineIdView(after, "corp").self.discardPile).toContain(PUNITIVE);
    expect(runnerGripAndHeap(after)).toEqual(was);
  });
});

describe("Midseason Replacements: play only if the Runner stole an agenda during their last turn", () => {
  it("control: it is playable on the Corp's turn right after the Runner stole Project Atlas", () => {
    expect(playable(corpTurnAfterSteal(), MIDSEASON)).toBe(true);
  });

  it("it is not playable after a Runner turn with no steal, though the Runner stole in an earlier turn", () => {
    const s = corpTurnAfterRunnerTurnWithoutSteal();
    expect(playable(s, PUNITIVE)).toBe(true);
    expect(playable(s, MIDSEASON)).toBe(false);
    const refused = applyAction(s, {
      type: "play_operation",
      cardId: MIDSEASON,
    });
    expect(refused.ok).toBe(false);
  });
});
