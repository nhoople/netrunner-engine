/**
 * Blackguard still makes the Corp rez an exposed card after a Satellite
 * Uplink that exposed nothing earlier the same turn (written from the
 * rules and the printed text alone).
 *
 * Blackguard (hardware): "Whenever you expose a card, the Corp must rez it
 * by paying its rez cost, if able."
 * Satellite Uplink (event, play cost 2): "Expose up to 2 cards."
 * Emergency Shutdown (event, play cost 0): "Play only if you made a
 * successful run on HQ this turn. Derez 1 installed piece of ice."
 * Infiltration (event, play cost 0): "Gain 2[credit] or expose 1 card."
 * Ice Wall (ice, rez cost 1).
 *
 * CR 9.6.4b: "If the trigger condition of an ability is met more than once
 * between consecutive checkpoints, multiple instances of that ability
 * become pending", with its example of Blackguard and Satellite Uplink:
 * Blackguard triggers once for each card exposed, and an Uplink that
 * exposes no card meets the condition no time at all; nothing in
 * Blackguard's text limits it to once a turn. CR 1.21.4: only installed,
 * unrezzed cards can be exposed.
 *
 * Ice Wall protects R&D and is rezzed on the Runner's first turn as the
 * Runner approaches it; HQ is unprotected. On the Runner's second turn:
 * click 1 Satellite Uplink (nothing unrezzed, so nothing exposed), or a
 * credit in the control; click 2 a successful run on HQ; click 3 Emergency
 * Shutdown derezzes Ice Wall; click 4 Infiltration exposes Ice Wall.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const ICE_WALL = "ice-wall-1";
const UPLINK = "satellite-uplink-1";

function playTurn(clickOneUplink: boolean): {
  before: GameState;
  after: GameState;
} {
  let s = newGame({
    hq: ["ice-wall"],
    grip: [
      "blackguard",
      "satellite-uplink",
      "emergency-shutdown",
      "infiltration",
    ],
  });
  s = corpInstall(s, ICE_WALL, { ice: "rd" });
  s = endTurn(s);
  s = toRunnerAction(s);
  // Blackguard costs 11; how the Runner came by the credits is not what
  // this test is about.
  s.runner.credits = 20;
  s = runnerInstall(s, "blackguard-1");
  // The Corp rezzes Ice Wall as the Runner approaches it; it ends the run.
  s = startRun(s, "rd", "encounter_ice", 0, { rez: [ICE_WALL] });
  s = passRun(s);
  s = endTurn(s);
  s = endTurn(s);
  s = toRunnerAction(s);
  expect(s.cards[ICE_WALL]?.rezzed).toBe(true);
  expect(s.runner.clicks).toBe(4);
  // The Corp's pool before the expose: how it came to 3 is not what this
  // test is about.
  s.corp.credits = 3;

  // Click 1.
  if (clickOneUplink) {
    s = play(s, UPLINK);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[UPLINK]?.zone).toBe("runner:heap");
    expect(s.cards[ICE_WALL]?.rezzed).toBe(true);
  } else {
    s = act(s, { type: "basic_gain_credit" });
  }
  // Click 2: a successful run on HQ, the accessed card left where it is.
  s = startRun(s, "hq", "breach", null);
  s = passRun(s);
  // Click 3: Emergency Shutdown derezzes Ice Wall, the only installed ice.
  s = play(s, "emergency-shutdown-1");
  if (s.pendingChoice) {
    const wall = s.pendingChoice.options.find((o) => o.id.includes(ICE_WALL));
    s = act(s, { type: "choose_option", optionId: wall!.id });
  }
  expect(s.cards[ICE_WALL]?.rezzed).toBe(false);
  expect(s.corp.credits).toBe(3);

  // Click 4: Infiltration, choosing to expose; Ice Wall is the only card
  // that can be exposed.
  s = play(s, "infiltration-1");
  const before = snapshot(s);
  const expose = s.pendingChoice?.options.find((o) => /expose/i.test(o.label));
  expect(expose).toBeDefined();
  s = act(s, { type: "choose_option", optionId: expose!.id });
  if (s.pendingChoice) {
    const wall = s.pendingChoice.options.find((o) => o.id.includes(ICE_WALL));
    s = act(s, { type: "choose_option", optionId: wall!.id });
  }
  return { before, after: s };
}

describe("Blackguard after a Satellite Uplink that exposed nothing (CR 9.6.4b)", () => {
  it("the Corp must rez the Ice Wall Infiltration exposes, paying 1, after an Uplink earlier the same turn exposed nothing (CR 9.6.4b)", () => {
    const { before, after } = playTurn(true);
    expectStateDelta(before, after, {
      "corp.credits": -1,
      [`cards.${ICE_WALL}.rezzed`]: { from: false, to: true },
    });
    expect(after.corp.credits).toBe(2);
  });

  it("control: with a credit taken at click 1 instead, the exposed Ice Wall is rezzed the same way (CR 9.6.4b)", () => {
    const { before, after } = playTurn(false);
    expectStateDelta(before, after, {
      "corp.credits": -1,
      [`cards.${ICE_WALL}.rezzed`]: { from: false, to: true },
    });
    expect(after.corp.credits).toBe(2);
  });
});
