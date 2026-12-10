/**
 * Running Interference's additional cost to rez ice (area 7, rez and
 * derez; written from the rules and printed text alone).
 *
 * Running Interference: "Make a run. During this run, the Corp must pay
 * X[credit] as an additional cost to rez each piece of ice, where X is the
 * rez cost of that ice."
 *
 * CR 8.1.2e: "To resolve rezzing a card, the Corp pays its rez cost
 * (accounting for any modifiers or additional costs)". CR 1.16.10: "A
 * player must pay all additional costs along with any regular costs in
 * order to initiate an effect." CR 1.16.10b: "If they cannot pay for all
 * of the costs at once, then they do not pay any of the costs and the
 * corresponding effects cannot occur."
 *
 * Enigma has a rez cost of 3, so during that run it costs 3 + 3 = 6.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  startRun,
} from "../../helpers/game.js";
import { drive, must } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const ENIGMA = "enigma-1";
const RUNNING_INTERFERENCE = "running-interference-1";

const enigmaRezListed = (s: GameState) =>
  legalActions(s).some((a) => a.type === "rez_ice" && a.cardId === ENIGMA);

/** Enigma installed protecting HQ, at the Runner's first action. */
function enigmaOnHq(): GameState {
  let s = newGame({ hq: ["enigma"], grip: ["running-interference"] });
  s = corpInstall(s, ENIGMA, { ice: "hq" });
  return endTurn(s);
}

/**
 * The Runner plays Running Interference on HQ and the run goes on to the
 * Corp's chance to rez Enigma as the Runner approaches it (CR 6.9.2b).
 */
function approachEnigmaWithRunningInterference(corpCredits: number) {
  let s = enigmaOnHq();
  s = act(s, {
    type: "play_event",
    cardId: RUNNING_INTERFERENCE,
    serverId: "hq",
  });
  expect(s.run?.attackedServerId).toBe("hq");
  s = drive(s, enigmaRezListed);
  expect(s.run?.phase).toBe("approach_ice");
  // The Corp's credit pool: how it got there is not what this test is about.
  s.corp.credits = corpCredits;
  return s;
}

describe("Running Interference: the Corp pays each ice's rez cost again to rez it during that run (CR 1.16.10, 8.1.2e)", () => {
  it("rezzing Enigma (rez cost 3) during the Running Interference run costs 6 credits", () => {
    const s = approachEnigmaWithRunningInterference(10);
    const before = snapshot(s);
    const after = must(s, { type: "rez_ice", cardId: ENIGMA });
    expect(after.cards[ENIGMA]?.rezzed).toBe(true);
    expectStateDelta(before, after, { "corp.credits": -6 });
  });

  it("with 5 credits the Corp cannot rez Enigma during the Running Interference run (CR 1.16.10b)", () => {
    const s = approachEnigmaWithRunningInterference(5);
    const result = applyAction(s, { type: "rez_ice", cardId: ENIGMA });
    const rezzed = result.ok && result.state.cards[ENIGMA]?.rezzed === true;
    expect(rezzed, "Enigma rezzed with 5 of the 6 credits").toBe(false);
    if (result.ok) expect(result.state.corp.credits).toBe(5);
  });

  it("control: rezzing Enigma during a run made with the basic run action costs 3 credits", () => {
    let s = startRun(enigmaOnHq(), "hq", "approach_ice", 0);
    s = drive(s, enigmaRezListed);
    // The Corp's credit pool: how it got there is not what this test is about.
    s.corp.credits = 10;
    const before = snapshot(s);
    const after = must(s, { type: "rez_ice", cardId: ENIGMA });
    expect(after.cards[ENIGMA]?.rezzed).toBe(true);
    expectStateDelta(before, after, { "corp.credits": -3 });
  });
});
