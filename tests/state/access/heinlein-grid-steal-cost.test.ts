/**
 * Stealing Ikawah Project past Heinlein Grid.
 *
 * Ikawah Project: "As an additional cost to steal Ikawah Project, the Runner
 * must spend [click] and 2[credit]." Heinlein Grid: "Whenever the Runner loses
 * or spends [click] during a run on this server, they lose all credits in
 * their credit pool."
 *
 * The click and the 2 credits are one payment (CR 1.16.10b), and Heinlein Grid
 * meets its trigger condition only once it is paid (CR 1.16.3, 1.16.10c), so
 * it takes what is left in the pool, never the 2 credits being paid.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Action } from "../../../src/state/types/actions.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  runToAccess,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";

const AGENDA = "ikawah-project-1";
const GRID = "heinlein-grid-1";
const STEAL: Action = { type: "steal_agenda", cardId: AGENDA };

/**
 * The Runner accessing Ikawah Project in a remote server with `credits` in
 * the pool, with a rezzed Heinlein Grid in that server's root or in another's.
 */
function accessingIkawah(
  grid: "same server" | "another server",
  credits: number,
): GameState {
  let s = newGame({ hq: ["ikawah-project", "heinlein-grid"] });
  s = corpInstall(s, AGENDA, "new");
  const server = serverOf(s, AGENDA);
  s = corpInstall(s, GRID, grid === "same server" ? { root: server } : "new");
  s = rez(s, GRID);
  s = toRunnerAction(s);
  // The size of the pool is the test's input; how it was earned is not.
  s.runner.credits = credits;
  s = runToAccess(s, server, AGENDA);
  // The run's own click was spent to start it, not during it.
  expect(s.runner.credits, "credits while accessing").toBe(credits);
  expect(s.runner.clicks, "clicks while accessing").toBeGreaterThan(0);
  expect(s.cards[GRID]!.rezzed, "Heinlein Grid is rezzed").toBe(true);
  return s;
}

describe("Stealing Ikawah Project during a run on Heinlein Grid's server (CR 1.16.10b)", () => {
  it("with 7 credits, the click and 2 credits steal it, then Heinlein Grid takes the other 5 (CR 1.16.10b, 1.16.10c)", () => {
    const s = accessingIkawah("same server", 7);
    const before = snapshot(s);
    const after = act(s, STEAL);
    expect(after.runner.credits, "credits left").toBe(0);
    expectStateDelta(before, after, {
      "runner.credits": -7,
      "runner.clicks": -1,
      "runner.scoreArea": { from: [], to: [AGENDA] },
    });
  });

  it("with exactly 2 credits, the click and 2 credits steal it and the pool is empty, not below 0 (CR 1.16.10b, 1.10.3b)", () => {
    const s = accessingIkawah("same server", 2);
    const before = snapshot(s);
    const after = act(s, STEAL);
    expect(after.runner.credits, "credits left").toBe(0);
    expectStateDelta(before, after, {
      "runner.credits": -2,
      "runner.clicks": -1,
      "runner.scoreArea": { from: [], to: [AGENDA] },
    });
  });

  it("control: with Heinlein Grid on another server, the steal costs the click and only 2 of 7 credits (CR 1.16.10)", () => {
    const s = accessingIkawah("another server", 7);
    const before = snapshot(s);
    const after = act(s, STEAL);
    expectStateDelta(before, after, {
      "runner.credits": -2,
      "runner.clicks": -1,
      "runner.scoreArea": { from: [], to: [AGENDA] },
    });
  });

  it("control: with 1 credit, it cannot be stolen, and no click or credit is spent (CR 1.16.10b)", () => {
    const s = accessingIkawah("same server", 1);
    const { clicks } = s.runner;
    expect(legalActions(s).map((a) => a.type)).not.toContain("steal_agenda");
    expect(applyAction(s, STEAL).ok, "the steal is refused").toBe(false);
    // The access goes on without the steal.
    const after = act(s, { type: "finish_access" });
    expect(after.runner.credits, "credits").toBe(1);
    expect(after.runner.clicks, "clicks").toBe(clicks);
    expect(after.runner.scoreArea).toEqual([]);
  });
});

describe("Stealing for credits alone during a run on Heinlein Grid's server", () => {
  it("NAPD Contract's 4 credits are all the Runner pays: no click was spent, so none of the rest is lost (CR 1.11.3b)", () => {
    const agenda = "napd-contract-1";
    let s = newGame({ hq: ["napd-contract", "heinlein-grid"] });
    s = corpInstall(s, agenda, "new");
    const server = serverOf(s, agenda);
    s = corpInstall(s, GRID, { root: server });
    s = toRunnerAction(rez(s, GRID));
    s.runner.credits = 7;
    s = runToAccess(s, server, agenda);
    const after = act(s, { type: "steal_agenda", cardId: agenda });
    expect(after.runner.scoreArea).toEqual([agenda]);
    expect(after.runner.credits).toBe(3);
  });
});
