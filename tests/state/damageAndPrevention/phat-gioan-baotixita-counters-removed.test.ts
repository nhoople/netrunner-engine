/**
 * Phật Gioan Baotixita: how many power counters the Corp may remove when an
 * agenda is scored, and the net damage for each number (area 9, damage;
 * written from the rules and the printed text alone).
 *
 * Phật Gioan Baotixita: "When your discard phase ends, place 1 power counter
 * on this asset. The first time each turn an agenda is scored or stolen, you
 * may remove up to 2 hosted power counters. Do 1 net damage plus 1 net
 * damage for each power counter removed this way."
 *
 * Its rulings: only the removal is optional, and with no hosted counters the
 * Corp still does 1 net damage. CR 9.12.2b: "plus" and "for each" make one
 * aggregated amount. CR 10.4.2a: each point of net damage trashes 1 card
 * from the grip.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  score,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";

const PHAT = "phat-gioan-baotixita-1";
const MERGER = "merger-1";

const countersOn = (s: GameState) => s.cards[PHAT]!.powerCounters ?? 0;

/**
 * Merger scored with `counters` power counters on the rezzed Phật Gioan
 * Baotixita, 1 for each Corp discard phase that ended since the rez, where
 * the Corp is asked how many to remove.
 */
function scoredWith(counters: number): GameState {
  let s = newGame({
    hq: ["phat-gioan-baotixita", "merger"],
    grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    // No ability, so nothing else happens when an agenda is scored.
    corpIdentity: "the-syndicate-profit-over-principle",
  });
  // The Corp's credit pool: how it got there is not what this test is about.
  s.corp.credits = 20;
  s = corpInstall(s, MERGER, "new");
  s = advance(advance(s, MERGER), MERGER);
  s = toCorpAction(endTurn(s));
  s = rez(corpInstall(s, PHAT, "new"), PHAT);
  for (let i = 0; i < counters; i++) s = toCorpAction(endTurn(s));
  s = score(advance(s, MERGER), MERGER);
  expect(s.corp.scoreArea).toEqual([MERGER]);
  expect(countersOn(s)).toBe(counters);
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

const removals = (s: GameState) =>
  legalActions(s).flatMap((a) =>
    a.type === "choose_option" ? [a.optionId] : [],
  );

describe("Phật Gioan Baotixita: remove up to 2 hosted power counters, then 1 net damage plus 1 for each removed (CR 1.2.1, 9.12.2b)", () => {
  it.each([
    { counters: 0, allowed: [0] },
    { counters: 1, allowed: [0, 1] },
    { counters: 3, allowed: [0, 1, 2] },
  ])(
    "with $counters hosted counters when an agenda is scored, the Corp may remove any of $allowed and no more (CR 1.2.1)",
    ({ counters, allowed }) => {
      const s = scoredWith(counters);
      expect(anyOrder(removals(s))).toEqual(
        anyOrder(allowed.map((n) => `remove-${n}`)),
      );
      const tooMany = `remove-${allowed.length}`;
      expect(
        applyAction(s, { type: "choose_option", optionId: tooMany }).ok,
      ).toBe(false);
    },
  );

  it.each([
    { counters: 0, removed: 0, left: 0, damage: 1 },
    { counters: 1, removed: 0, left: 1, damage: 1 },
    { counters: 1, removed: 1, left: 0, damage: 2 },
    { counters: 3, removed: 0, left: 3, damage: 1 },
    { counters: 3, removed: 1, left: 2, damage: 2 },
    { counters: 3, removed: 2, left: 1, damage: 3 },
  ])(
    "removing $removed of $counters hosted counters leaves $left and does $damage net damage (CR 9.12.2b, 10.4.2a)",
    ({ counters, removed, left, damage }) => {
      const s = scoredWith(counters);
      const was = runnerSees(s);
      expect(was.handCount).toBe(5);
      const after = act(s, {
        type: "choose_option",
        optionId: `remove-${removed}`,
      });
      expect(countersOn(after)).toBe(left);
      expect(runnerSees(after)).toEqual({
        ...was,
        handCount: was.handCount - damage,
        heapCount: was.heapCount + damage,
      });
      expect(after.pendingChoice).toBeNull();
    },
  );
});
