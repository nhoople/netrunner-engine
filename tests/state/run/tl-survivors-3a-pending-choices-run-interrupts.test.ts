/**
 * TL-survivors-3a, pending choices: interrupts during an encounter.
 *
 * - CR 9.9.3a: an interrupt is relevant if it could prevent part of what the
 *   imminent instruction does. CR 1.16.1c: a cost cannot be paid unless the
 *   ability's other restrictions are met. CR 9.2.9c: priority in an interrupt window starts with
 *   the active player and passes back and forth.
 *
 * Tyr's Hand: "[interrupt] → [trash]: Prevent 1 subroutine from being broken
 * on a piece of bioroid ice protecting this server." Eli 1.0 (barrier,
 * bioroid): "Lose [click]: Break 1 subroutine on this ice. Only the Runner
 * can use this ability.", and two "[subroutine] End the run." Corroder:
 * "1[credit]: Break 1 barrier subroutine."
 *
 * Lucky Charm: "[interrupt] → Remove this hardware from the game: Prevent a
 * Corp card ability from ending the run. Use this ability only if you made a
 * successful run on HQ this turn." Its use after a run on HQ, and the run
 * ending when it is not used, are in lucky-charm-prevents-end-the-run.test.ts.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { must } from "../../rulings/rulings-helpers.js";

const HAND = "tyrs-hand-1";
const PREVENT_BREAK: Action = {
  type: "use_paid_ability",
  cardId: HAND,
  abilityId: "tyrs-hand-prevent",
};
const CHARM = "lucky-charm-1";
const PREVENT_END: Action = {
  type: "use_paid_ability",
  cardId: CHARM,
  abilityId: "lucky-charm-prevent-etr",
};

const offersUseOf = (s: GameState, cardId: string) =>
  legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );

/** The ability is not offered, and trying it changes nothing. */
function expectRefused(s: GameState, action: Action & { cardId: string }) {
  const before = snapshot(s);
  expect(offersUseOf(s, action.cardId)).toBe(false);
  expect(applyAction(s, action).ok).toBe(false);
  expect(s).toEqual(before);
}

/** The subroutines the Runner can break now. */
const breakable = (s: GameState) =>
  legalActions(s)
    .flatMap((a) =>
      a.type === "break_bioroid_subroutine" || a.type === "break_subroutine"
        ? [a.subIndex]
        : [],
    )
    .sort((a, b) => a - b);

/** Pass until the encounter is over, checking `card` can never be used. */
function passEncounter(
  s: GameState,
  never: Action & { cardId: string },
): GameState {
  for (let i = 0; i < 10 && s.run?.phase === "encounter_ice"; i++) {
    expectRefused(s, never);
    const next = legalActions(s).find(
      (a) => a.type === "pass_window" || a.type === "accept_end_the_run",
    );
    s = must(s, next!);
  }
  expect(s.run?.phase).not.toBe("encounter_ice");
  return s;
}

/** The Runner encounters `ice` on HQ with Tyr's Hand rezzed in `root`. */
function atIce(ice: string, root: "hq" | "rd", grip: string[]): GameState {
  let s = newGame({ hq: [ice, "tyrs-hand"], grip });
  s.corp.credits = 10; // enough to rez both; not what the test is about
  s = corpInstall(s, `${ice}-1`, { ice: "hq" });
  s = corpInstall(s, HAND, { root });
  s = rez(s, HAND);
  s = endTurn(s);
  for (const c of grip) s = runnerInstall(s, `${c}-1`);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
  expect(s.cards[HAND]!.faceup).toBe(true);
  return s;
}

describe("Tyr's Hand protects only bioroid ice protecting its own server", () => {
  const breakSub = (subIndex: number): Action => ({
    type: "break_bioroid_subroutine",
    subIndex,
  });

  it("Eli 1.0 on HQ, Tyr's Hand in the root of R&D: it cannot be used, both subroutines are broken and the run goes on (CR 9.9.3a)", () => {
    let s = atIce("eli-1-0", "rd", []);
    const before = snapshot(s);
    expect(breakable(s)).toEqual([0, 1]);
    s = must(s, breakSub(0));
    expectStateDelta(before, s, { "runner.clicks": -1 });
    expect(breakable(s)).toEqual([1]);
    expectRefused(s, PREVENT_BREAK);
    s = must(s, breakSub(1));
    expect(breakable(s)).toEqual([]);
    s = passEncounter(s, PREVENT_BREAK);
    expect(s.run?.phase).toBe("movement");
    expect(serverOf(s, HAND)).toBe("rd");
  });

  it("Ice Wall on HQ, Tyr's Hand in the root of HQ: Ice Wall is not a bioroid, so Corroder's break stands and the run goes on (CR 9.9.3a)", () => {
    let s = atIce("ice-wall", "hq", ["corroder"]);
    const before = snapshot(s);
    s = must(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    expectStateDelta(before, s, { "runner.credits": -1 });
    expect(breakable(s)).toEqual([]);
    s = passEncounter(s, PREVENT_BREAK);
    expect(s.run?.phase).toBe("movement");
    expect(serverOf(s, HAND)).toBe("hq");
  });

  /** Eli 1.0 and Tyr's Hand on HQ, the Runner breaking its first subroutine. */
  function atBreak(): GameState {
    const s = atIce("eli-1-0", "hq", []);
    return must(s, breakSub(0));
  }

  it("Eli 1.0 and Tyr's Hand on HQ: the Runner has priority first; when they pass, the Corp trashes Tyr's Hand, the subroutine is not broken and the click stays spent (CR 9.2.9c)", () => {
    let s = atBreak();
    const clicks = s.runner.clicks;
    // 4 clicks, less the run and the break.
    expect(clicks).toBe(2);
    // The Runner's priority: the Corp cannot act yet.
    expectRefused(s, PREVENT_BREAK as Action & { cardId: string });
    expect(legalActions(s).map((a) => a.type)).toEqual(["pass_window"]);
    s = must(s, { type: "pass_window" });
    // The Corp's priority: use it or pass.
    expect(offersUseOf(s, HAND)).toBe(true);
    expect(legalActions(s).some((a) => a.type === "pass_window")).toBe(true);
    s = must(s, PREVENT_BREAK);
    expect(s.corp.discardPile).toEqual([HAND]);
    expect(s.runner.clicks).toBe(clicks);
    expect(s.run?.phase).toBe("encounter_ice");
    expect(breakable(s)).toEqual([0, 1]);
    // Unbroken, it ends the run.
    s = passRun(s);
    expect(s.run).toBeFalsy();
    expect(s.corp.hand.length).toBeGreaterThan(0);
    expect(s.runner.discardPile).toEqual([]);
  });

  it("control: the Corp passes instead: the subroutine is broken and Tyr's Hand stays (CR 9.2.9c)", () => {
    let s = must(atBreak(), { type: "pass_window" });
    expect(offersUseOf(s, HAND)).toBe(true);
    s = must(s, { type: "pass_window" });
    expect(breakable(s)).toEqual([1]);
    expect(serverOf(s, HAND)).toBe("hq");
    expect(s.corp.discardPile).toEqual([]);
  });
});

describe("Lucky Charm needs a successful run on HQ this turn", () => {
  it("after a successful run on R&D only, it cannot be used when Ice Wall's subroutine resolves, and the run ends (CR 1.16.1c)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["lucky-charm"] });
    s = corpInstall(s, "corp-asset-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: serverOf(s, "corp-asset-1") });
    s = endTurn(s);
    s = runnerInstall(s, CHARM);
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "rd" });
    s = passRun(s);
    s = startRun(s, serverOf(s, "corp-asset-1"), "encounter_ice", 0, {
      rez: ["ice-wall-1"],
    });
    s = passEncounter(s, PREVENT_END);
    expect(s.run).toBeFalsy();
    expect(s.runner.installed).toEqual([CHARM]);
    expect(s.runner.discardPile).toEqual([]);
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(1);
  });
});
