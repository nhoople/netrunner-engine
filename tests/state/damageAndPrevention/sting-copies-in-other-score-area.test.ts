/**
 * Sting! counts only the copies of Sting! in the other player's score area
 * (area 9, damage; written from the rules and the printed text alone).
 *
 * Sting!: "When a player scores or steals this agenda, do X net damage. X is
 * equal to 1 plus the number of copies of Sting! in the other player's score
 * area."
 *
 * CR 9.12.2b: "plus" makes one aggregated amount. CR 10.4.2a: each point of
 * net damage trashes 1 card from the grip. Merger is an agenda with no
 * ability that meets a condition when it is scored or stolen.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  installAndScore,
  newGame,
  passRun,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

const STING_1 = "sting-1";
const STING_2 = "sting-2";
const MERGER = "merger-1";

function game(): GameState {
  const s = newGame({
    hq: ["sting", "sting", "merger"],
    grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    // No ability, so nothing else happens when an agenda is scored.
    corpIdentity: "the-syndicate-profit-over-principle",
  });
  // The Corp's credit pool: how it got there is not what this test is about.
  s.corp.credits = 20;
  return s;
}

/** The Corp installs `id` in a new remote; the Runner runs it and steals. */
function steal(s: GameState, id: string): GameState {
  s = corpInstall(toCorpAction(s), id, "new");
  const remote = serverOf(s, id);
  s = act(toRunnerAction(s), { type: "basic_run", serverId: remote });
  s = passRun(s);
  expect(s.runner.scoreArea).toContain(id);
  return s;
}

function scoreIt(s: GameState, id: string): GameState {
  s = installAndScore(s, id);
  expect(s.corp.scoreArea).toContain(id);
  return s;
}

/** What the Runner sees of their own hand size, grip and heap. */
function runnerSees(s: GameState) {
  const self = getPublicView(s, "runner").self;
  return {
    coreDamage: self.coreDamage,
    maxHandSize: self.maxHandSize,
    handCount: self.handCount,
    heapCount: self.discardPile.length,
  };
}

/**
 * `before` to `after` is one Sting! scored or stolen: the Runner's turns on
 * the way only take credits and run, so the grip changes by its damage alone.
 */
function expectNetDamage(before: GameState, after: GameState, damage: number) {
  const was = runnerSees(before);
  expect(runnerSees(after)).toEqual({
    ...was,
    handCount: was.handCount - damage,
    heapCount: was.heapCount + damage,
  });
}

describe("Sting!: 1 net damage plus 1 for each copy in the other player's score area (CR 1.2.1, 9.12.2b, 10.4.2a)", () => {
  it("scored with no copy in the Runner's score area, it does 1 net damage", () => {
    const s = game();
    expectNetDamage(s, scoreIt(s, STING_1), 1);
  });

  it("scored with 1 copy in the Runner's score area, it does 2 net damage", () => {
    const s = steal(game(), STING_1);
    expect(s.runner.scoreArea).toEqual([STING_1]);
    expectNetDamage(s, scoreIt(s, STING_2), 2);
  });

  it("scored with only Merger in the Runner's score area, it does 1 net damage", () => {
    const s = steal(game(), MERGER);
    expect(s.runner.scoreArea).toEqual([MERGER]);
    expectNetDamage(s, scoreIt(s, STING_1), 1);
  });

  it("stolen with no copy in the Corp's score area, it does 1 net damage", () => {
    const s = game();
    expectNetDamage(s, steal(s, STING_1), 1);
  });

  it("stolen with 1 copy in the Corp's score area, it does 2 net damage", () => {
    const s = scoreIt(game(), STING_1);
    expect(s.corp.scoreArea).toEqual([STING_1]);
    expectNetDamage(s, steal(s, STING_2), 2);
  });

  it("stolen with only Merger in the Corp's score area, it does 1 net damage", () => {
    const s = scoreIt(game(), MERGER);
    expect(s.corp.scoreArea).toEqual([MERGER]);
    expectNetDamage(s, steal(s, STING_1), 1);
  });
});
