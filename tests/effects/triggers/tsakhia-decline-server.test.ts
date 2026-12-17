/**
 * Tsakhia "Bankhar" Gantulga: the Runner may decline to choose a server,
 * written from the CR and the printed text alone.
 *
 * Tsakhia "Bankhar" Gantulga: "When your turn begins, you may choose a
 * server. During the first encounter each turn with a piece of ice
 * protecting the chosen server, whenever the Corp would resolve a
 * subroutine, instead they resolve "[subroutine] Do 1 net damage."."
 *
 * Ice Wall: "[subroutine] End the run."
 *
 * - CR 1.14.5: the Runner controls Tsakhia, so the Runner makes the choice;
 *   "you may" lets the Runner choose no server.
 * - With no server chosen, no ice protects "the chosen server", so Ice
 *   Wall's subroutine resolves as printed.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

/**
 * Corp turn 1: Ice Wall protecting HQ. Runner turn 1: Tsakhia installed.
 * Corp turn 2: three clicks for credits. Returns the start of Runner turn
 * 2 with Tsakhia's choice open. The grip holds 3 cards (the Runner's
 * starting program and 2 Sure Gambles) to take net damage from.
 */
function tsakhiaChoice(): GameState {
  let s = newGame({
    hq: ["ice-wall"],
    grip: ["tsakhia-bankhar-gantulga", "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "tsakhia-bankhar-gantulga-1");
  s = toCorpAction(endTurn(s));
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  // The game builder throws on a turn-begin choice; drive stops at it.
  return drive(s, (x) => x.timingKey === "runner.takeAction" && !x.run);
}

/**
 * Run HQ, the Corp rezzes Ice Wall on approach, and the Runner encounters
 * it without breaking; play on until the encounter is over. Returns the
 * state before the encounter's subroutine and after the encounter.
 */
function throughIceWall(s: GameState): { before: GameState; s: GameState } {
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  const before = snapshot(s);
  for (let step = 0; step < 30; step++) {
    if (!s.run || s.run.phase !== "encounter_ice") break;
    expect(s.pendingChoice).toBeNull();
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "accept_damage") ??
      legal.find((a) => a.type === "accept_end_the_run") ??
      legal.find((a) => a.type === "pass_window");
    expect(next, `a passive step at ${s.timingKey}`).toBeDefined();
    s = act(s, next!);
  }
  return { before, s };
}

describe('Tsakhia "Bankhar" Gantulga: the Runner may choose no server (CR 1.14.5)', () => {
  it("when the Runner's turn begins, the Runner chooses and may decline (CR 1.14.5)", () => {
    const s = tsakhiaChoice();
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options.some((o) => /decline/i.test(o.label))).toBe(
      true,
    );
    expect(s.pendingChoice?.options.some((o) => /hq$/.test(o.id))).toBe(true);
  });

  it("when the Runner declines, Ice Wall's End the run resolves as printed: the run ends and no net damage is done (CR 1.14.5)", () => {
    let s = tsakhiaChoice();
    const decline = s.pendingChoice!.options.find((o) =>
      /decline/i.test(o.label),
    )!;
    s = act(s, { type: "choose_option", optionId: decline.id });
    expect(s.pendingChoice).toBeNull();
    const after = throughIceWall(s);
    expect(after.s.run).toBeNull();
    expect(after.s.runner.hand).toEqual(after.before.runner.hand);
    expect(after.s.runner.discardPile).toEqual(after.before.runner.discardPile);
  });

  it("control: when the Runner chooses HQ, Ice Wall's subroutine becomes 1 net damage and the run goes on (card text)", () => {
    let s = tsakhiaChoice();
    const hq = s.pendingChoice!.options.find((o) => /hq$/.test(o.id))!;
    s = act(s, { type: "choose_option", optionId: hq.id });
    const after = throughIceWall(s);
    expect(after.s.run).not.toBeNull();
    expectStateDelta(after.before, after.s, {
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
    });
  });
});
