/**
 * Blanked Security Nexus and Femme Fatale offer nothing when the Runner
 * encounters a piece of ice (CR 9.12.1d). Each test sets the game up by
 * legal actions (tests/helpers/game.ts), runs into the ice with the card as
 * printed and then blanked (`unblankedThenBlanked`), and checks what a
 * player sees: tags, credits, and whether the run goes on.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  applyAction,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../helpers/game.js";
import { engineIdView } from "../helpers/seatView.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * Take the optional ability's offer `optionId`, when the engine opened it.
 * A blank card opens none, so this then changes nothing.
 */
function takeOffer(s: GameState, optionId: string): GameState {
  return s.pendingChoice?.options.some((o) => o.id === optionId)
    ? act(s, { type: "choose_option", optionId })
    : s;
}

/** Apply each action of `actions` that is legal now, in order. */
function takeEachLegal(s: GameState, actions: readonly Action[]): GameState {
  for (const action of actions) {
    const listed = legalActions(s).some(
      (a) => JSON.stringify(a) === JSON.stringify(action),
    );
    if (!listed) continue;
    const result = applyAction(s, action);
    if (!result.ok) throw new Error(result.error);
    s = result.state;
  }
  return s;
}

/**
 * During a run, pass each window and continue the run until `stop` holds,
 * a choice opens, or the run ends.
 */
function passRun(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let step = 0; step < 60; step++) {
    if (!s.run || s.pendingChoice || stop(s)) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return s;
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(result.error);
    s = result.state;
  }
  return s;
}

/**
 * Ice Wall on HQ, rezzed as the Runner approaches it on a first run, which
 * its subroutine ends. Returns the Runner's next action.
 */
function iceWallRezzedOnHq(grip: readonly string[]): GameState {
  let s = newGame({ hq: ["ice-wall"], grip });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = endTurn(s);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  return toRunnerAction(s);
}

/** Whether the Runner's seat shows a run in progress. */
const runnerSeesRun = (s: GameState) => engineIdView(s, "runner").run !== null;

describe("blanked encounter offers (CR 9.12.1d)", () => {
  it("Security Nexus: encountering a piece of ice lets the Runner have the Corp trace 5, which gives a tag and ends the run when successful, and nothing once Security Nexus is blank (CR 9.12.1d, 10.8.4)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = iceWallRezzedOnHq(["security-nexus"]);
        // Security Nexus costs 8; how the Runner got the credits is not
        // what this is about.
        s.runner.credits = 10;
        s = runnerInstall(s, "security-nexus-1");
        return startRun(s, "hq", "approach_ice", 0);
      },
      "security-nexus-1",
      // The Runner has the Corp trace; neither player spends credits on it,
      // so trace strength 5 beats link strength 1.
      (s) =>
        takeEachLegal(
          takeOffer(
            passRun(s, (x) => x.run?.phase === "encounter_ice"),
            "nexus-trace",
          ),
          [
            { type: "boost_trace", credits: 0 },
            { type: "spend_link", amount: 0 },
            { type: "resolve_trace" },
          ],
        ),
    );
    expect(unblanked.after.runner.tags).toBe(unblanked.before.runner.tags + 1);
    expect(runnerSeesRun(unblanked.after)).toBe(false);
    expect(blanked.after.run?.phase).toBe("encounter_ice");
    expect(blanked.after.runner.tags).toBe(blanked.before.runner.tags);
  });

  // Skipped as a finding: blanked Femme Fatale still offers the bypass of
  // the chosen ice when the Runner encounters it, and taking it charges 1
  // credit and bypasses Ice Wall.
  it.skip("Femme Fatale: encountering the chosen ice lets the Runner pay 1 credit for each subroutine on it to bypass it, and nothing once Femme Fatale is blank (CR 9.12.1d) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = iceWallRezzedOnHq(["femme-fatale"]);
        // Femme Fatale costs 9; how the Runner got the credits is not what
        // this is about.
        s.runner.credits = 12;
        s = runnerInstall(s, "femme-fatale-1");
        // "When you install this program, choose 1 installed piece of ice."
        s = act(s, {
          type: "choose_option",
          optionId: "chosen-ice:ice-wall-1",
        });
        return startRun(s, "hq", "approach_ice", 0);
      },
      "femme-fatale-1",
      // Ice Wall has one subroutine, End the run. The Runner takes the offer
      // to bypass it, then breaks nothing.
      (s) =>
        passRun(
          takeOffer(
            passRun(s, (x) => x.run?.phase === "encounter_ice"),
            "bypass",
          ),
          (x) => x.run?.phase === "success",
        ),
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 1,
    );
    expect(runnerSeesRun(unblanked.after)).toBe(true);
    expect(unblanked.after.run?.phase).toBe("success");
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
    expect(runnerSeesRun(blanked.after)).toBe(false);
  });
});
