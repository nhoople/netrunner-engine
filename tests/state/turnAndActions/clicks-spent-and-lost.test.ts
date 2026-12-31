/**
 * Whose clicks count, and that no click counts as none (CR 1.11.3, 1.11.3b):
 * the one place clicks are taken from a player. Cards that watch the Runner's
 * clicks say nothing when the Corp spends or loses one, or when no click was
 * there to take.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  loseClicks,
  spendClicks,
  takeSpentClicks,
} from "../../../src/state/turnAndActions/clickHooks.js";
import {
  corpInstall,
  newGame,
  rez,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";

const SUNDEW = "sundew-1";
const GRID = "heinlein-grid-1";

/** The Runner's first action, with Sundew rezzed and no click used yet. */
function withSundew(): GameState {
  let s = newGame({ hq: ["sundew"] });
  s.corp.credits = 20;
  s = toRunnerAction(rez(corpInstall(s, SUNDEW, "new"), SUNDEW));
  expect(s.cards[SUNDEW]!.rezzed).toBe(true);
  return s;
}

/** A run on HQ with Heinlein Grid rezzed in its root and the Runner on 8 credits. */
function runWithGrid(): GameState {
  let s = newGame({ hq: ["heinlein-grid"] });
  s.corp.credits = 20;
  s = rez(corpInstall(s, GRID, { root: "hq" }), GRID);
  s = startRun(s, "hq", "movement", null);
  s.runner.credits = 8;
  expect(s.run?.attackedServerId).toBe("hq");
  return s;
}

describe("Clicks spent (CR 1.11.3)", () => {
  it("the turn's count adds up the clicks the Runner spends (CR 1.11.3)", () => {
    const s = withSundew();
    takeSpentClicks(s, "runner", 1);
    expect(s.turn.runnerClicksSpentThisTurn).toBe(1);
    takeSpentClicks(s, "runner", 2);
    expect(s.turn.runnerClicksSpentThisTurn).toBe(3);
    expect(s.runner.clicks).toBe(1);
  });

  it("a click the Corp spends is not one the Runner spent (CR 1.11.3)", () => {
    const s = withSundew();
    s.corp.clicks = 2;
    const before = s.corp.credits;
    spendClicks(s, "corp", 1);
    expect(s.corp.clicks).toBe(1);
    expect(s.turn.runnerClicksSpentThisTurn ?? 0).toBe(0);
    expect(s.corp.credits, "Sundew gains nothing").toBe(before);
    spendClicks(s, "runner", 1);
    expect(s.corp.credits, "the Runner's first click does").toBe(before + 2);
  });

  it("spending 0 clicks spends none, so Sundew still waits for the first (CR 1.11.3)", () => {
    const s = withSundew();
    const before = s.corp.credits;
    spendClicks(s, "runner", 0);
    expect(s.corp.credits).toBe(before);
    spendClicks(s, "runner", 1);
    expect(s.corp.credits).toBe(before + 2);
  });
});

describe("Clicks lost in a run on Heinlein Grid's server (CR 1.11.3b)", () => {
  it("control: a click the Runner loses takes their credits (CR 1.11.3b)", () => {
    const s = runWithGrid();
    s.runner.clicks = 1;
    expect(loseClicks(s, "runner", 2)).toBe(1);
    expect(s.runner.clicks).toBe(0);
    expect(s.runner.credits).toBe(0);
  });

  it("a Runner with no click left loses none, and keeps their credits (CR 1.11.3b)", () => {
    const s = runWithGrid();
    s.runner.clicks = 0;
    expect(loseClicks(s, "runner", 1)).toBe(0);
    expect(s.runner.credits).toBe(8);
  });

  it("a click the Corp loses does not take the Runner's credits (CR 1.11.3b)", () => {
    const s = runWithGrid();
    s.corp.clicks = 1;
    expect(loseClicks(s, "corp", 1)).toBe(1);
    expect(s.corp.clicks).toBe(0);
    expect(s.runner.credits).toBe(8);
  });
});
