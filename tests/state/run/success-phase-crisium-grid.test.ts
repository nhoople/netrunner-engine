/**
 * The Success Phase and Crisium Grid (TL-backfill-6), written from the
 * Comprehensive Rules and the printed text alone.
 *
 * Crisium Grid: "Runs against this server cannot be declared successful.
 * (This effect does not cause runs to become unsuccessful.)"
 * Desperado: "Gain 1[credit] whenever you make a successful run."
 *
 * - CR 6.9.5a: "The run is declared successful. Conditions related to a
 *   successful run are met." 6.9.5b: "The Runner breaches the attacked
 *   server."
 * - CR 6.8.4a: "If the run reached step 6.9.5, the Success Phase, it is not
 *   declared unsuccessful. This is the case regardless of whether the run
 *   was actually declared successful." (Example: Crisium Grid.)
 * - Crisium Grid ruling (2022-04-24): "If the Runner breaches a server that
 *   has a rezzed Crisium Grid, do they access cards as normal? Yes."
 * - CR 6.9.4g: "The Runner approaches the attacked server." It is a step
 *   of the Movement Phase; 6.9.4h then continues to the Success Phase. CR
 *   6.9.4e: "A paid ability window occurs, in which players may use paid
 *   abilities and the Corp may rez non-ice cards."
 *
 * Each game is set up by legal actions (tests/helpers/game.ts). HQ holds
 * only a Hostile Takeover (1 agenda point) when the Runner runs it, so a
 * breach of HQ shows as that agenda in the Runner's score area (CR 7.2.3).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * Crisium Grid installed in the root of HQ (rezzed when `rezzed`), an
 * unrezzed Ice Wall protecting HQ, a Hostile Takeover alone in HQ, and the
 * Runner at their first action with Desperado installed.
 */
function crisiumOnHq(rezzed: boolean): GameState {
  let s = newGame({
    hq: ["crisium-grid", "ice-wall"],
    rd: ["hostile-takeover"],
    grip: ["desperado"],
  });
  s = corpInstall(s, "crisium-grid-1", { root: "hq" });
  if (rezzed) s = rez(s, "crisium-grid-1");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  return runnerInstall(s, "desperado-1");
}

/** Run HQ passively to the end: the Corp rezzes nothing, the Runner accesses all. */
function runHq(s: GameState): GameState {
  return passRun(startRun(s, "hq", "approach_ice", 0));
}

describe("Crisium Grid stops the run being declared successful, not the breach (CR 6.9.5a, 6.9.5b, 6.8.4a)", () => {
  it("control: with Crisium Grid unrezzed, the run on HQ is successful: Desperado gains 1 credit and the Runner steals the agenda in HQ (CR 6.9.5a, 6.9.5b)", () => {
    const s = crisiumOnHq(false);
    const credits = s.runner.credits;
    const after = runHq(s);
    expect(after.run).toBeNull();
    expect(after.runner.credits).toBe(credits + 1);
    expect(after.runner.scoreArea).toEqual(["hostile-takeover-1"]);
  });

  it("with Crisium Grid rezzed, the run on HQ is not declared successful: Desperado gains nothing (CR 6.9.5a)", () => {
    const s = crisiumOnHq(true);
    const credits = s.runner.credits;
    const after = runHq(s);
    expect(after.run).toBeNull();
    expect(after.runner.credits).toBe(credits);
  });

  it("with Crisium Grid rezzed, the Runner still breaches HQ and accesses its card: the agenda is stolen (CR 6.9.5b, 6.8.4a; Crisium Grid ruling)", () => {
    const after = runHq(crisiumOnHq(true));
    expect(after.runner.scoreArea).toEqual(["hostile-takeover-1"]);
  });
});

describe("approaching the server is a step of the Movement Phase, before the Success Phase (CR 6.9.4g, 6.9.4h)", () => {
  it("control: as the Runner approaches HQ the run is still in the Movement Phase and Desperado has not paid yet; it pays once the run is successful (CR 6.9.4g, 6.9.5a)", () => {
    const s = crisiumOnHq(false);
    const credits = s.runner.credits;
    const approaching = startRun(s, "hq", "movement", null, {
      step: "run.approachServerPaw",
    });
    expect(getPublicView(approaching, "runner").run?.phase).toBe("movement");
    expect(approaching.runner.credits).toBe(credits);
    const after = passRun(approaching);
    expect(after.runner.credits).toBe(credits + 1);
  });

  it("the Corp rezzes Crisium Grid in the Movement Phase window before the Runner approaches HQ, and the run is then not declared successful: Desperado gains nothing, and HQ is still breached (CR 6.9.4e, 6.9.4g, 6.9.5a, 6.9.5b)", () => {
    const s = crisiumOnHq(false);
    const credits = s.runner.credits;
    let run = startRun(s, "hq", "movement", null, {
      step: "run.afterMovePaw",
    });
    // The Runner, the active player, passes priority first (CR 9.2.7a);
    // the Corp then rezzes Crisium Grid in the same window.
    run = act(run, { type: "pass_window" });
    run = rez(run, "crisium-grid-1");
    const after = passRun(run);
    expect(after.run).toBeNull();
    expect(after.runner.credits).toBe(credits);
    expect(after.runner.scoreArea).toEqual(["hostile-takeover-1"]);
  });
});
