/**
 * Nasir Meidan: Cyber Explorer gains the encountered ice's current rez cost
 * (area 7, rez and derez; written from the rules and printed text alone).
 *
 * Nasir Meidan: Cyber Explorer: "Whenever you encounter a piece of ice
 * after an approach during which that ice was rezzed, lose all credits in
 * your credit pool. Gain credits equal to the rez cost of that ice."
 *
 * The rez cost of a card is the value after every active modifier
 * (CR 1.16.2, 1.16.2a: "determine the final value of that quantity by
 * taking its default value, applying each effect that increases the cost,
 * and then applying each effect that lowers the cost"; CR 8.1.2e: the Corp
 * pays "its rez cost (accounting for any modifiers or additional costs)").
 *
 * Xanadu: "The rez cost of each piece of ice is increased by 1[credit]."
 * Akitaro Watanabe: "The rez cost of ice protecting this server is lowered
 * by 2." Enigma prints a rez cost of 3, so its rez cost is 4 while Xanadu
 * is installed and 1 while Akitaro Watanabe is rezzed in HQ's root.
 *
 * In each test the Corp rezzes Enigma as the Runner approaches it, so the
 * ice is rezzed during that approach in every sense of Nasir's trigger.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";

const NASIR = "nasir-meidan-cyber-explorer";
const ENIGMA = "enigma-1";

/** The Runner, playing Nasir, encounters Enigma rezzed on that approach. */
function encounterEnigma(s: GameState): GameState {
  return startRun(s, "hq", "encounter_ice", 0, { rez: [ENIGMA] });
}

describe("Nasir Meidan: Cyber Explorer gains credits equal to the encountered ice's current rez cost, modifiers applied (CR 1.16.2a, 8.1.2e)", () => {
  it("with Xanadu installed, Nasir encountering Enigma ends with 4 credits (printed 3, raised by 1)", () => {
    let s = newGame({
      runnerIdentity: NASIR,
      hq: ["enigma"],
      grip: ["xanadu"],
    });
    s = corpInstall(s, ENIGMA, { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "xanadu-1");
    s = encounterEnigma(s);
    expect(s.cards[ENIGMA]?.rezzed).toBe(true);
    expect(s.runner.credits).toBe(4);
  });

  it("with Akitaro Watanabe rezzed in HQ's root, Nasir encountering Enigma ends with 1 credit (printed 3, lowered by 2)", () => {
    let s = newGame({
      runnerIdentity: NASIR,
      hq: ["enigma", "akitaro-watanabe"],
    });
    s = corpInstall(s, ENIGMA, { ice: "hq" });
    s = corpInstall(s, "akitaro-watanabe-1", { root: "hq" });
    s = rez(s, "akitaro-watanabe-1");
    s = endTurn(s);
    s = encounterEnigma(s);
    expect(s.cards[ENIGMA]?.rezzed).toBe(true);
    expect(s.cards["akitaro-watanabe-1"]?.rezzed).toBe(true);
    expect(s.runner.credits).toBe(1);
  });

  it("control: with no modifier, Nasir encountering Enigma ends with its printed rez cost, 3 credits", () => {
    let s = newGame({ runnerIdentity: NASIR, hq: ["enigma"] });
    s = corpInstall(s, ENIGMA, { ice: "hq" });
    s = endTurn(s);
    s = encounterEnigma(s);
    expect(s.cards[ENIGMA]?.rezzed).toBe(true);
    expect(s.runner.credits).toBe(3);
  });
});
