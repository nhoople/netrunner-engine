/**
 * Additional costs to steal an agenda: when the Runner may pay them, and what
 * they lose (written from the rules and the printed text alone).
 *
 * - CR 1.16.1b: "If a static ability or a mandatory conditional ability
 *   interrupt would prevent the steps of paying a cost from being carried out
 *   if they were performed as an effect, that cost cannot be paid."
 * - CR 1.16.10a: a player forced to carry out an effect with an additional
 *   cost "may decline to pay the additional cost, even if they are able to".
 * - CR 1.16.10b: "If they cannot pay for all of the costs at once, then they do
 *   not pay any of the costs and the corresponding effects cannot occur."
 * - CR 1.17.3d, 7.1.6: without such a cost, the Runner must steal. CR 1.8.3c,
 *   9.1.7: an unrezzed upgrade is inactive, so it adds no cost.
 * - CR 10.4.2a: each point of net damage trashes 1 randomly-chosen card from
 *   the grip.
 *
 * Ben Musashi: "Persistent -> As an additional cost to steal an agenda from
 * this server or its root, the Runner must suffer 2 net damage." Strongbox:
 * the same, "must spend [click]". Red Herrings: the same, "must pay 5[credit]".
 * Guru Davinder: "[interrupt] -> Whenever you would take net or meat damage,
 * prevent all of that damage. Whenever this resource prevents 1 or more damage,
 * trash it unless you pay 4[credit]."
 *
 * Every game is played forward with actions `legalActions` lists. The Runner's
 * 5 credits are set directly: how they got them is not tested.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  corpInstall,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { step, walk } from "../../helpers/walk.js";

const TAKEOVER = "hostile-takeover-1";
const GURU = "guru-davinder-1";
/** The Runner card a new game deals to the grip. */
const DEFAULT_CARD = "runner-program-1";

const FINISH: Action = { type: "finish_access" };
const STEAL: Action = { type: "steal_agenda", cardId: TAKEOVER };

/** `action` is not offered, is refused if tried, and changes nothing. */
function expectRefused(s: GameState, action: Action): void {
  const before = snapshot(s);
  expect(legalActions(s)).not.toContainEqual(action);
  expect(applyAction(s, action).ok, `${action.type} is refused`).toBe(false);
  expect(s).toEqual(before);
}

/** The Runner may steal, or decline to pay and end the access: nothing else. */
function expectStealOrDecline(s: GameState): void {
  const legal = legalActions(s);
  expect(legal).toHaveLength(2);
  expect(legal).toEqual(expect.arrayContaining([STEAL, FINISH]));
  expect(s.pendingChoice).toBeNull();
}

interface Board {
  /** Upgrades installed and rezzed in Hostile Takeover's remote. */
  upgrades: string[];
  /** The resource the Runner installs, if any. */
  resource?: string;
  /** Cards in the grip once that is done. */
  grip: number;
  /** The upgrades stay facedown. */
  facedown?: boolean;
}

/**
 * The Runner, with 5 credits, is accessing Hostile Takeover in a remote with
 * the upgrades.
 */
function accessTakeover(board: Board): GameState {
  const { upgrades, resource, grip, facedown = false } = board;
  let s = newGame({
    hq: ["hostile-takeover", ...upgrades],
    grip: [
      ...(resource ? [resource] : []),
      ...Array<string>(grip - 1).fill("sure-gamble"),
    ],
  });
  s = corpInstall(s, TAKEOVER, "new");
  const server = serverOf(s, TAKEOVER);
  for (const id of upgrades) {
    s = corpInstall(s, `${id}-1`, { root: server });
    if (!facedown) s = rez(s, `${id}-1`);
  }
  s = toRunnerAction(s);
  if (resource) s = runnerInstall(s, `${resource}-1`);
  s = toRunnerAction(s);
  s.runner.credits = 5;
  s = startRun(s, server, "breach", null);
  s = step(s, { type: "access_card", cardId: TAKEOVER });
  expect(s.runner.hand).toHaveLength(grip);
  expect(s.runner.hand).toContain(DEFAULT_CARD);
  expect(s.runner.credits).toBe(5);
  expect(s.runner.discardPile).toEqual([]);
  return s;
}

/** The upgrades are accessed and left there, and the run ends. */
function endRun(s: GameState): GameState {
  s = walk(s, (x) => !x.run);
  expect(s.pendingChoice).toBeNull();
  return s;
}

/** Ending the access costs nothing, and Hostile Takeover stays where it is. */
function expectDeclined(s: GameState): void {
  const after = endRun(step(s, FINISH));
  expect(after.cards[TAKEOVER]!.zone).toBe(s.cards[TAKEOVER]!.zone);
  expect(after.cards[TAKEOVER]!.faceup).toBe(false);
  expect(after.runner.scoreArea).toEqual([]);
  expect(after.runner.clicks).toBe(s.runner.clicks);
  expect(after.runner.credits).toBe(s.runner.credits);
  expect(after.runner.hand).toEqual(s.runner.hand);
  expect(after.runner.discardPile).toEqual([]);
  expect(after.runner.installed).toEqual(s.runner.installed);
  expect(toRunnerAction(after).runner.clicks).toBe(s.runner.clicks);
}

/** Hostile Takeover is in the Runner's score area, worth 1 point, in both seats' views. */
function expectStolen(s: GameState): void {
  for (const seen of [
    engineIdView(s, "runner").self,
    engineIdView(s, "corp").opponent,
  ]) {
    expect(seen.scoreArea).toEqual([TAKEOVER]);
    expect(seen.scorePoints).toBe(1);
  }
}

/** `n` cards went from the grip in `before` to the heap, and the rest stayed. */
function expectLostFromGrip(before: GameState, s: GameState, n: number): void {
  expect(s.runner.discardPile).toHaveLength(n);
  expect(s.runner.hand).toHaveLength(before.runner.hand.length - n);
  expect([...s.runner.hand, ...s.runner.discardPile].sort()).toEqual(
    [...before.runner.hand].sort(),
  );
}

describe("Guru Davinder and Ben Musashi's cost: net damage that would be prevented cannot be paid (CR 1.16.1b, 1.16.10b)", () => {
  const upgrades = ["ben-musashi", "strongbox"];

  it("with Guru Davinder, Hostile Takeover with Ben Musashi and Strongbox cannot be stolen, and neither the click nor any card is lost (CR 1.16.1b, 1.16.10b)", () => {
    const s = accessTakeover({ upgrades, resource: "guru-davinder", grip: 4 });
    expect(s.runner.clicks).toBe(2);
    expect(s.runner.installed).toEqual([GURU]);
    expect(legalActions(s)).toEqual([FINISH]);
    expectRefused(s, STEAL);
    expectDeclined(s);
  });

  it("control: with Kati Jones instead, both costs can be paid at once: 1 click and 2 cards from the grip (CR 1.16.10b)", () => {
    const s = accessTakeover({ upgrades, resource: "kati-jones", grip: 4 });
    expect(s.runner.clicks).toBe(2);
    expectStealOrDecline(s);
    expectDeclined(s);

    const after = endRun(step(s, STEAL));
    expectStolen(after);
    expectStateDelta(s, after, { "runner.clicks": -1 });
    expectLostFromGrip(s, after, 2);
    expect(after.runner.credits).toBe(5);
    expect(after.runner.installed).toEqual(["kati-jones-1"]);
    expect(toRunnerAction(after).runner.clicks).toBe(1);
  });

  it("Guru Davinder does not stop a credit cost: with Red Herrings, Hostile Takeover may be stolen for 5 credits (CR 1.16.1b, 1.16.10a)", () => {
    const s = accessTakeover({
      upgrades: ["red-herrings"],
      resource: "guru-davinder",
      grip: 4,
    });
    expectStealOrDecline(s);
    expectDeclined(s);

    const after = endRun(step(s, STEAL));
    expectStolen(after);
    expectStateDelta(s, after, { "runner.credits": { from: 5, to: 0 } });
    expectLostFromGrip(s, after, 0);
    expect(after.runner.clicks).toBe(s.runner.clicks);
    expect(after.runner.installed).toEqual([GURU]);
  });
});

describe("Ben Musashi: the Runner may pay 2 net damage to steal, or decline (CR 1.16.10, 1.16.10a)", () => {
  const board: Board = { upgrades: ["ben-musashi"], grip: 3 };

  it("declining to steal Hostile Takeover does no damage, and it stays in the server (CR 1.16.10a)", () => {
    const s = accessTakeover(board);
    expectStealOrDecline(s);
    expectDeclined(s);
  });

  it("stealing Hostile Takeover trashes exactly 2 of the 3 cards in the grip, with no choice of which (CR 1.16.10, 10.4.2a)", () => {
    const s = accessTakeover(board);
    const paid = step(s, STEAL);
    expect(paid.pendingChoice).toBeNull();
    const after = endRun(paid);
    expectStolen(after);
    expectLostFromGrip(s, after, 2);
    expect(after.runner.hand).toHaveLength(1);
    expect(after.runner.clicks).toBe(s.runner.clicks);
    expect(after.runner.credits).toBe(5);
    expect(after.cards["ben-musashi-1"]!.zone).toBe(s.cards[TAKEOVER]!.zone);
  });
});

describe("A facedown upgrade adds no cost to steal, so the Runner must steal (CR 1.8.3c, 9.1.7, 1.17.3d)", () => {
  function mustStealForNothing(upgrade: string): void {
    const s = accessTakeover({
      upgrades: [upgrade],
      grip: 3,
      facedown: true,
    });
    expect(s.cards[`${upgrade}-1`]!.rezzed).toBe(false);
    expect(legalActions(s)).toEqual([STEAL]);
    expectRefused(s, FINISH);
    const after = endRun(step(s, STEAL));
    expectStolen(after);
    expectLostFromGrip(s, after, 0);
    expect(after.runner.clicks).toBe(s.runner.clicks);
    expect(after.runner.credits).toBe(5);
  }

  it("with Strongbox unrezzed in its server, Hostile Takeover must be stolen, and the Runner pays nothing (CR 9.1.7, 7.1.6)", () => {
    mustStealForNothing("strongbox");
  });

  it.skip.each(["ben-musashi", "red-herrings"])(
    "with %s unrezzed in its server, Hostile Takeover must be stolen, and the Runner pays nothing (filed, area 10, CR 9.1.7, 7.1.6)",
    mustStealForNothing,
  );
});
