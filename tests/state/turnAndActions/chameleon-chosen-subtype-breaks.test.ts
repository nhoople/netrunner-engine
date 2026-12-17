/**
 * Chameleon breaks subroutines only on ice with the subtype chosen when it
 * was installed, and keeps its printed icebreaker subtype. Expected values
 * come from the rules and the printed text only:
 *
 * - Chameleon: "When you install this program, choose barrier, code gate,
 *   or sentry. ... Interface -> 1[credit]: Break 1 subroutine on a piece of
 *   ice that has the chosen subtype." Program: Icebreaker, strength 3.
 * - CR 8.5.16f: "Any 'When installed...' abilities that apply to the
 *   installation meet their trigger conditions, including those on the
 *   installed card".
 * - CR 9.12.1b: a subtype is counted as added "(including from the card's
 *   printed text)"; nothing removes Icebreaker from Chameleon, so it keeps
 *   that printed subtype after the choice.
 * - Ice Wall: Barrier, strength 1, rez cost 1, "[subroutine] End the run."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const BREAK_ICE_WALL = {
  type: "break_subroutine",
  breakerId: "chameleon-1",
  subIndex: 0,
} as const;

/** The run is in its Success Phase, or over. */
const reachedSuccessOrEnded = (s: GameState) =>
  !s.run || s.run.phase === "success";

/** Chameleon installed with `subtype` chosen, encountering rezzed Ice Wall on HQ. */
function encounterIceWall(subtype: string): GameState {
  let s = newGame({ hq: ["ice-wall"], grip: ["chameleon"] });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = toRunnerAction(s);
  s = runnerInstall(s, "chameleon-1");
  // CR 8.5.16f: the "when you install" choice opens as the install ends.
  expect(s.pendingChoice?.chooser).toBe("runner");
  expect(anyOrder(s.pendingChoice!.options.map((o) => o.id))).toEqual(
    anyOrder(["subtype:barrier", "subtype:code-gate", "subtype:sentry"]),
  );
  s = act(s, { type: "choose_option", optionId: `subtype:${subtype}` });
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
  return s;
}

describe("Chameleon's chosen subtype decides what it breaks (CR 8.5.16f, 9.12.1b)", () => {
  it("with barrier chosen, breaks Ice Wall's subroutine for 1 credit and the run goes on to succeed", () => {
    let s = encounterIceWall("barrier");
    expect(
      legalActions(s).some(
        (a) =>
          a.type === "break_subroutine" &&
          a.breakerId === "chameleon-1" &&
          a.subIndex === 0,
      ),
      "Chameleon may break Ice Wall's subroutine",
    ).toBe(true);
    const before = snapshot(s);
    const result = applyAction(s, BREAK_ICE_WALL);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    s = result.state;
    expectStateDelta(before, s, { "runner.credits": -1 });
    expect(s.run, "the run goes on").not.toBeNull();

    // Passing on, the run reaches its Success Phase (CR 6.9.5).
    s = drive(s, reachedSuccessOrEnded);
    expect(s.run?.phase).toBe("success");
  });

  it("keeps its printed icebreaker subtype after the choice (CR 9.12.1b)", () => {
    const s = encounterIceWall("barrier");
    expect(s.cards["chameleon-1"]!.subtypes).toContain("icebreaker");
  });

  it("control: with code gate chosen, cannot break Ice Wall's subroutine", () => {
    const s = encounterIceWall("code-gate");
    expect(
      legalActions(s).some(
        (a) => a.type === "break_subroutine" && a.breakerId === "chameleon-1",
      ),
      "Chameleon may not break Ice Wall's subroutine",
    ).toBe(false);
    const result = applyAction(s, BREAK_ICE_WALL);
    expect(result.ok).toBe(false);
    expect(s.runner.credits).toBe(3);
    // Unbroken, Ice Wall ends the run before it reaches the server.
    const after = drive(s, reachedSuccessOrEnded);
    expect(after.run).toBeNull();
  });
});
