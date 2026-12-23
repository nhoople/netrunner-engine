/**
 * IP Enforcement: "As an additional cost to play this operation, remove X
 * tags. Install 1 agenda from the Runner's score area with a printed agenda
 * point value equal to X. If the Runner is still tagged, place 1
 * advancement counter on that agenda."
 *
 * - CR 1.16.2c: the Corp chooses X before paying the cost.
 * - CR 8.5.2: Corp cards are installed facedown and unrezzed. CR 8.5.2a:
 *   the Corp "can either choose an already existing server as the
 *   destination or announces that the card will create a new remote
 *   server". CR 8.5.2b: an agenda goes in the root of a remote server.
 * - The agenda leaves the Runner's score area, so its points no longer
 *   count for the Runner.
 * - With no agenda worth X points in the score area, nothing is installed.
 *
 * The Runner gets Hostile Takeover (1 agenda point) by stealing it from a
 * remote on their first turn.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { passIdle } from "../../../src/demo/passIdle.js";
import {
  corpInstall,
  endTurn,
  newGame,
  passRun,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HT = "hostile-takeover-1";

function apply(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return passIdle(r.state);
}

/** Choose the listed option whose id ends with `suffix`. */
function choose(s: GameState, suffix: string): GameState {
  const option = legalActions(s).find(
    (a) => a.type === "choose_option" && a.optionId.endsWith(suffix),
  );
  if (!option) {
    throw new Error(
      `no option ending ${suffix}: ${JSON.stringify(legalActions(s))}`,
    );
  }
  return apply(s, option);
}

/**
 * Turn 1: the Corp installs Hostile Takeover in a remote (and Ash 2X3ZB9CY
 * in another, when asked); the Runner steals Hostile Takeover. Turn 2: the
 * Corp's first action, with `tags` tags on the Runner.
 */
function runnerStoleHostileTakeover(tags: number, withAsh = false): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "ip-enforcement", "ash-2x3zb9cy"],
  });
  s = corpInstall(s, HT, "new");
  if (withAsh) s = corpInstall(s, "ash-2x3zb9cy-1", "new");
  s = startRun(s, serverOf(s, HT), "breach", null);
  s = passRun(s);
  expect(s.cards[HT]?.zone).toBe("runner:score");
  s = endTurn(s);
  // How the Runner came to be tagged is not what these tests are about.
  s.runner.tags = tags;
  return s;
}

/** Play IP Enforcement choosing X. */
function playWithX(s: GameState, x: number): GameState {
  s = apply(s, { type: "play_operation", cardId: "ip-enforcement-1" });
  return choose(s, `:${x}`);
}

const runnerPoints = (s: GameState) =>
  getPublicView(s, "runner").self.scorePoints;

describe("IP Enforcement installs an agenda from the Runner's score area (CR 1.16.2c, 8.5.2)", () => {
  it("X = 1 with 2 tags: Hostile Takeover is installed facedown and unrezzed in a remote root with 1 advancement counter, and the Runner loses its point (CR 8.5.2, 8.5.2b)", () => {
    const s = runnerStoleHostileTakeover(2);
    expect(runnerPoints(s)).toBe(1);
    const before = snapshot(s);
    const after = playWithX(s, 1);
    expect(after.pendingChoice ?? null).toBeNull();
    expect(after.cards[HT]?.zone).toMatch(/^server:remote-\d+:root$/);
    expect(after.cards[HT]?.faceup).toBe(false);
    expect(after.cards[HT]?.rezzed).toBe(false);
    expect(after.runner.scoreArea).toEqual([]);
    expect(runnerPoints(after)).toBe(0);
    expectStateDelta(before, after, {
      "runner.tags": -1,
      [`cards.${HT}.advancementCounters`]: { to: 1 },
    });
  });

  it("control: X = 1 with 1 tag, the Runner is no longer tagged, so Hostile Takeover is installed with no advancement counter", () => {
    const s = runnerStoleHostileTakeover(1);
    const after = playWithX(s, 1);
    expect(after.runner.tags).toBe(0);
    expect(after.cards[HT]?.zone).toMatch(/^server:remote-\d+:root$/);
    expect(after.cards[HT]?.advancementCounters ?? 0).toBe(0);
    expect(runnerPoints(after)).toBe(0);
  });

  it("with a remote holding Ash 2X3ZB9CY, the Corp is offered a new remote and that remote's root, and may install Hostile Takeover beside Ash (CR 8.5.2a, 8.5.2b)", () => {
    const s = runnerStoleHostileTakeover(2, true);
    const ashServer = serverOf(s, "ash-2x3zb9cy-1");
    let after = playWithX(s, 1);
    const offered = legalActions(after)
      .filter((a) => a.type === "choose_option")
      .map((a) => (a.type === "choose_option" ? a.optionId : ""));
    expect(offered.some((id) => id.includes("new_remote"))).toBe(true);
    expect(offered.some((id) => id.endsWith(`:${ashServer}`))).toBe(true);

    after = choose(after, `:${ashServer}`);
    // Ash is an upgrade, which the Corp need not trash (CR 8.5.6a).
    while (after.pendingChoice) {
      const keep = legalActions(after).find(
        (a) =>
          a.type === "choose_option" && !a.optionId.endsWith(":ash-2x3zb9cy-1"),
      );
      if (!keep) throw new Error("no way to keep Ash");
      after = apply(after, keep);
    }
    expect([...(after.servers[ashServer]?.root ?? [])].sort()).toEqual([
      "ash-2x3zb9cy-1",
      HT,
    ]);
    expect(runnerPoints(after)).toBe(0);
  });

  it("X = 2 with no 2-point agenda in the score area: Hostile Takeover stays in the Runner's score area and still counts (CR 1.16.2c)", () => {
    const s = runnerStoleHostileTakeover(2);
    const after = playWithX(s, 2);
    expect(after.cards[HT]?.zone).toBe("runner:score");
    expect(after.runner.scoreArea).toEqual([HT]);
    expect(runnerPoints(after)).toBe(1);
  });
});
