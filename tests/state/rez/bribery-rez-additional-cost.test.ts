/**
 * Bribery: "Make a run. During this run, the Corp must pay X[credit] as an
 * additional cost to rez the first unrezzed piece of ice approached."
 * (CR 8.1.2d, 8.1.2e, 1.16.10, 1.16.2c)
 *
 * Written from the rules and the printed text alone (TL-backfill-sample,
 * behavior 18). CR 8.1.2e: "To resolve rezzing a card, the Corp pays its
 * rez cost (accounting for any modifiers or additional costs)". CR 1.16.10:
 * "An additional cost adds something to the regular cost ... A player must
 * pay all additional costs along with any regular costs". CR 1.16.2c: the
 * player chooses X before paying a cost that contains it.
 *
 * Ice Wall's printed rez cost is 1.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive, must } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const ICE_WALL = "ice-wall-1";
const ICE_WALL_REZ_COST = 1;
const X = 2;

/** Ice Wall unrezzed protecting HQ, at the Runner's first action, Bribery in the grip. */
function board(): GameState {
  let s = newGame({ hq: ["ice-wall"], grip: ["bribery"] });
  s = corpInstall(s, ICE_WALL, { ice: "hq" });
  return toRunnerAction(endTurn(s));
}

/** Whether Ice Wall is rezzed, as the Runner's seat sees it. */
function iceWallRezzed(s: GameState): boolean | undefined {
  return engineIdView(s, "runner")
    .servers.flatMap((server) => server.ice)
    .find((ice) => ice.id === ICE_WALL)?.rezzed;
}

/** Walk the run in progress, passing, until the Corp may rez Ice Wall. */
function toIceWallRez(s: GameState): GameState {
  s = drive(s, (x) =>
    legalActions(x).some((a) => a.type === "rez_ice" && a.cardId === ICE_WALL),
  );
  expect(
    legalActions(s).some((a) => a.type === "rez_ice" && a.cardId === ICE_WALL),
    `the Corp may rez Ice Wall on approach (at ${s.timingKey})`,
  ).toBe(true);
  return s;
}

/** Play Bribery on HQ choosing X. */
function playBribery(s: GameState, x: number): GameState {
  s = act(s, { type: "play_event", cardId: "bribery-1", serverId: "hq" });
  const option = legalActions(s).find(
    (a) => a.type === "choose_option" && a.optionId.endsWith(`:${x}`),
  );
  expect(option, `X = ${x} may be chosen`).toBeDefined();
  return act(s, option!);
}

describe("Bribery adds X credits to the rez cost of the first unrezzed ice approached (CR 8.1.2e, 1.16.10)", () => {
  it(`the Corp pays Ice Wall's rez cost plus X = ${X} to rez it during the Bribery run (CR 8.1.2e, 1.16.10)`, () => {
    let s = playBribery(board(), X);
    s = toIceWallRez(s);
    const before = snapshot(s);
    s = must(s, { type: "rez_ice", cardId: ICE_WALL });
    expectStateDelta(before, s, {
      "corp.credits": -(ICE_WALL_REZ_COST + X),
    });
    expect(iceWallRezzed(s)).toBe(true);
  });

  it(`playing Bribery with X = ${X} costs the Runner ${X} credits (CR 1.16.2c)`, () => {
    let s = board();
    const before = snapshot(s);
    s = playBribery(s, X);
    expectStateDelta(before, s, { "runner.credits": -X });
  });

  it("control: in a run without Bribery the Corp pays Ice Wall's printed rez cost (CR 8.1.2d)", () => {
    let s = board();
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = toIceWallRez(s);
    const before = snapshot(s);
    s = must(s, { type: "rez_ice", cardId: ICE_WALL });
    expectStateDelta(before, s, { "corp.credits": -ICE_WALL_REZ_COST });
    expect(iceWallRezzed(s)).toBe(true);
  });
});
