/**
 * Neurospike counts only the agendas the Corp scored this turn (area 9,
 * damage; written from the rules and the printed text alone).
 *
 * Neurospike: "Do X net damage, where X is equal to the sum of the printed
 * agenda points on agendas you scored this turn."
 *
 * CR 10.4.2a: each point of net damage trashes 1 card from the grip.
 * CR 9.12.2b: an amount of 0 does not take place at all. No rule stops the
 * Corp playing an operation that will do nothing (CR 8.6.7). Merger prints 2
 * agenda points.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  endTurn,
  installAndScore,
  newGame,
  play,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const NEUROSPIKE = "neurospike-1";
const MERGER = "merger-1";

function game(): GameState {
  const s = newGame({
    hq: ["merger", "neurospike"],
    grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    // No ability, so nothing else happens when an agenda is scored.
    corpIdentity: "the-syndicate-profit-over-principle",
  });
  // The Corp's credit pool: how it got there is not what this test is about.
  s.corp.credits = 20;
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

/** Play Neurospike and check it did `damage` net damage. */
function expectNeurospikeDamage(s: GameState, damage: number) {
  const was = runnerSees(s);
  expect(was.handCount).toBe(5);
  const after = play(s, NEUROSPIKE);
  expect(after.corp.credits).toBe(s.corp.credits - 3);
  expect(engineIdView(after, "corp").self.discardPile).toContain(NEUROSPIKE);
  expect(runnerSees(after)).toEqual({
    ...was,
    handCount: was.handCount - damage,
    heapCount: was.heapCount + damage,
  });
}

describe("Neurospike: X is the printed agenda points the Corp scored this turn (CR 1.2.1, 10.4.2a)", () => {
  it("with no agenda scored, it does no damage (CR 9.12.2b)", () => {
    expectNeurospikeDamage(game(), 0);
  });

  it("with a 2-point agenda scored this turn, it does 2 net damage (CR 10.4.2a)", () => {
    const s = installAndScore(game(), MERGER);
    expect(s.corp.scoreArea).toEqual([MERGER]);
    expectNeurospikeDamage(s, 2);
  });

  it("with a 2-point agenda scored last turn and none this turn, it does no damage (CR 9.12.2b)", () => {
    const s = toCorpAction(endTurn(installAndScore(game(), MERGER)));
    expect(s.corp.scoreArea).toEqual([MERGER]);
    expectNeurospikeDamage(s, 0);
  });
});
