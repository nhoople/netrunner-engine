/**
 * TL-survivors-3a: Tracker's chosen server and the subroutine it prevents.
 *
 * Tracker: "When your turn begins, you may choose a server. [click],
 * 2[credit]: Run the chosen server. The first time a subroutine would resolve
 * during that run, prevent it from resolving."
 *
 * - CR 9.6.9: the Runner may decline the choice.
 * - CR 9.10.3b: a choice made by an ability that triggers "when your turn
 *   begins" and only makes a choice lasts until that turn ends. Its example,
 *   Security Testing: the ability looks for "the server chosen this turn".
 * - CR 9.9.3a: preventing a subroutine; a broken subroutine never would
 *   resolve (6.5.5), so it does not use up the first time.
 *
 * Enigma: "[subroutine] The Runner loses [click]. [subroutine] End the run."
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  atRunnerAction,
  drive,
  must,
  optionIds,
} from "../../rulings/rulings-helpers.js";

const TRACKER = "tracker-1";
const useTracker: Action = {
  type: "use_paid_ability",
  cardId: TRACKER,
  abilityId: "tracker-run",
};
const listed = (s: GameState, action: Action) =>
  legalActions(s).some((a) => JSON.stringify(a) === JSON.stringify(action));
const breaching = (s: GameState) =>
  legalActions(s).some((a) => a.type === "access_card");

/** The Runner's turn 1 with `rig` installed; `ice` protects R&D, unrezzed. */
function trackerInstalled(ice: string, rig: readonly string[] = []): GameState {
  let s = newGame({
    hq: [ice, "hedge-fund"],
    rd: Array<string>(8).fill("hedge-fund"),
    grip: ["tracker", ...rig],
    stack: Array<string>(10).fill("easy-mark"),
  });
  setZone(s, "corp:hq", [`${ice}-1`, "hedge-fund-1"]);
  s = corpInstall(s, `${ice}-1`, { ice: "rd" });
  s = endTurn(s);
  // Set directly: credits for the installs.
  s.runner.credits = 10;
  for (const id of [TRACKER, ...rig.map((c) => `${c}-1`)]) {
    s = runnerInstall(s, id);
  }
  return toRunnerAction(s);
}

/** Play on to the start of the Runner's next turn, where Tracker asks. */
function toTrackerChoice(s: GameState): GameState {
  s = toCorpAction(s);
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atRunnerAction);
  expect(
    s.pendingChoice?.sourceId,
    "when the Runner's turn begins, Tracker asks them to choose a server",
  ).toBe(TRACKER);
  expect(s.pendingChoice?.chooser).toBe("runner");
  expect(anyOrder(optionIds(s))).toEqual(["accept", "decline"]);
  return s;
}

/** The Runner chooses R&D with Tracker, with 10 credits for the turn. */
function chooseRd(s: GameState): GameState {
  s = must(toTrackerChoice(s), { type: "choose_option", optionId: "accept" });
  expect(s.pendingChoice?.chooser).toBe("runner");
  expect(anyOrder(optionIds(s))).toEqual(
    anyOrder(["server:archives", "server:hq", "server:rd"]),
  );
  s = must(s, { type: "choose_option", optionId: "server:rd" });
  s = drive(s, atRunnerAction);
  expect(s.runner.clicks).toBe(4);
  // Set directly: the credits the situation names.
  s.runner.credits = 10;
  s.corp.credits = 10;
  return s;
}

/** Play the run on to `stop`; the Corp rezzes the ice as it is approached. */
function go(s: GameState, stop: (s: GameState) => boolean): GameState {
  const rez = (x: GameState) =>
    legalActions(x).find((a) => a.type === "rez_ice");
  for (let i = 0; i < 5; i++) {
    s = drive(s, (x) => stop(x) || !!rez(x));
    if (stop(s)) return s;
    const next = rez(s);
    if (!next) break;
    s = must(s, next);
  }
  throw new Error(`no stop at ${s.timingKey}`);
}

const runOver = (s: GameState) => !s.run || breaching(s);

/** Tracker's ability starts no run on any server. */
function expectNoTrackerRun(s: GameState): void {
  if (!listed(s, useTracker)) return;
  let after = must(s, useTracker);
  expect(after.run, "Tracker starts no run").toBeNull();
  after = drive(after, (x) => !!x.run || atRunnerAction(x));
  expect(after.run, "Tracker starts no run").toBeNull();
}

/** An ordinary run on R&D into Quandary, which ends it. */
function expectQuandaryEndsRun(s: GameState): void {
  s = act(s, { type: "basic_run", serverId: "rd" });
  s = go(s, runOver);
  expect(s.run, "Quandary's End the run resolved").toBeNull();
  expect(s.cards["quandary-1"]!.rezzed).toBe(true);
}

describe("Tracker runs only the server chosen this turn (CR 9.10.3b)", () => {
  it.skip("R&D chosen last turn, none this turn: Tracker starts no run, and Quandary ends an ordinary run on R&D (filed, area 11, CR 9.6.9, 9.10.3b)", () => {
    let s = chooseRd(trackerInstalled("quandary"));
    s = toTrackerChoice(s);
    s = must(s, { type: "choose_option", optionId: "decline" });
    s = drive(s, atRunnerAction);
    expect(s.runner.clicks).toBe(4);
    expectNoTrackerRun(s);
    expectQuandaryEndsRun(s);
  });

  it("no server ever chosen, on the turn it is installed: Tracker starts no run, and Quandary ends an ordinary run on R&D (CR 9.10.3b)", () => {
    const s = trackerInstalled("quandary");
    expect(s.runner.installed).toEqual([TRACKER]);
    expectNoTrackerRun(s);
    expectQuandaryEndsRun(s);
  });
});

describe("Tracker prevents the first subroutine that would resolve in each of its runs (CR 1.2.1, 9.9.3a)", () => {
  it.skip("two uses in one turn against Enigma: each time the Runner keeps the click and Enigma ends the run (filed, area 11, CR 9.9.3a)", () => {
    let s = chooseRd(trackerInstalled("enigma"));
    for (const [clicks, credits] of [
      [3, 8],
      [2, 6],
    ]) {
      s = must(s, useTracker);
      s = drive(s, (x) => !!x.run || atRunnerAction(x));
      expect(s.run?.attackedServerId).toBe("rd");
      s = go(s, runOver);
      expect(s.run, "Enigma ended the run").toBeNull();
      s = toRunnerAction(s);
      expect(s.runner.clicks).toBe(clicks);
      expect(s.runner.credits).toBe(credits);
    }
  });

  it.skip('with Enigma\'s "loses [click]" broken, "End the run" is the one prevented and the run is successful (filed, area 11, CR 9.9.3a, 6.5.5)', () => {
    let s = chooseRd(trackerInstalled("enigma", ["gordian-blade"]));
    s = must(s, useTracker);
    const breakFirst: Action = {
      type: "break_subroutine",
      breakerId: "gordian-blade-1",
      subIndex: 0,
    };
    s = go(s, (x) => listed(x, breakFirst) || runOver(x));
    s = must(s, breakFirst);
    s = go(s, runOver);
    expect(s.run?.attackedServerId, "the run is successful").toBe("rd");
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(3);
    // 2 for Tracker, 1 for Gordian Blade.
    expect(s.runner.credits).toBe(7);
  });

  it("control: an ordinary run into Enigma loses the Runner a click and ends (CR 6.5.5)", () => {
    let s = trackerInstalled("enigma");
    const clicks = s.runner.clicks;
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = go(s, runOver);
    expect(s.run).toBeNull();
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(clicks - 2);
  });
});
