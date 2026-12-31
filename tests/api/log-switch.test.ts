/**
 * The text log's switch in the library API (TL-log-off): `createGame` with
 * `log: false` writes no log line, whichever setup the host passes, as
 * the game host plays; the log is on by default. No CR rule governs a log.
 */
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  createGame,
  createInitialState,
  createShortGameState,
  queryLegality,
} from "../../src/index.js";
import { passIdle } from "../../src/demo/passIdle.js";
import type { GameState } from "../../src/state/types/game.js";

/** The quiet actions `playFirst` takes, first listed first. */
const QUIET = [
  "keep_starting_hand",
  "basic_gain_credit",
  "discard_to_hand_size",
  "pass_window",
];

/** Plays `n` quiet actions: keep hands, take credits, pass. */
function playFirst(state: GameState, n: number): GameState {
  let s = state;
  for (let i = 0; i < n && !s.winner; i++) {
    const legal = queryLegality(s).legal.map((e) => e.action);
    const action = QUIET.map((t) => legal.find((a) => a.type === t)).find(
      Boolean,
    );
    if (!action) break;
    const result = applyIntent(s, action);
    if (!result.ok) throw new Error(result.error);
    s = passIdle(result.state);
  }
  return s;
}

describe("the log switch in createGame", () => {
  // The scripted short game's cards; the older demo stub breaks an invariant.
  const setup = () => createShortGameState();

  it("a game is logged by default", () => {
    const state = playFirst(createGame({ setup }), 20);
    expect(state.config.log).toBeUndefined();
    expect(state.log.length).toBeGreaterThan(1);
  });

  it("log: false writes no log line as the game plays", () => {
    const on = playFirst(createGame({ setup }), 20);
    const off = playFirst(createGame({ setup, log: false }), 20);
    expect(off.config.log).toBe(false);
    // Only the setup's starting line.
    expect(off.log).toEqual(createShortGameState().log);
    // The same game otherwise.
    expect(off.timingKey).toBe(on.timingKey);
    expect(off.corp.credits).toBe(on.corp.credits);
    expect(off.runner.credits).toBe(on.runner.credits);
  });

  it("the demo setup keeps the switch it is given", () => {
    expect(createInitialState().config).not.toHaveProperty("log");
    expect(createInitialState({ log: true }).config).not.toHaveProperty("log");
    expect(createInitialState({ log: false }).config.log).toBe(false);
  });

  it("log: false turns off the log of a host's own setup too", () => {
    const own = () => {
      const state = createShortGameState();
      state.log = ["A host's start line."];
      return state;
    };
    const on = playFirst(createGame({ setup: own }), 10);
    const off = playFirst(createGame({ setup: own, log: false }), 10);
    expect(on.log.length).toBeGreaterThan(1);
    // Only the setup's own starting line.
    expect(off.log).toEqual(["A host's start line."]);
  });
});
