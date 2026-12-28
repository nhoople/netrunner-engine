/**
 * What Social Engineering pays the Runner. Written from the rules and the
 * printed cards alone.
 *
 * Social Engineering: "Play only as your first [click]. Choose an unrezzed
 * piece of ice. If the Corp rezzes that piece of ice this turn, gain credits
 * equal to its rez cost."
 * - The text says "its rez cost", not "its printed rez cost", so the number
 *   is the rez cost with every modifier in force as the ice is rezzed.
 * - CR 1.16.2a (and 9.12.1a): that number is the default value, then each increase, then
 *   each decrease, "if the value determined by this process is less than 0,
 *   set the value to 0."
 * - The gain is read once the ice is rezzed, from the ice. That is usually what
 *   the Corp paid, but not always: a rez that ignores all costs still leaves
 *   the ice its rez cost (CR 1.16.5a), and forfeiting Braintrust to rez Archer
 *   ends the reduction Braintrust gave.
 *
 * The modifiers, as printed:
 * - Xanadu: "The rez cost of each piece of ice is increased by 1[credit]."
 * - Reina Roja: "The first piece of ice the Corp rezzes each turn costs
 *   1[credit] more to rez."
 * - Asteroid Belt (rez cost 9): "Asteroid Belt can be advanced and its rez
 *   cost is lowered by 3 for each advancement token on it."
 * - Akitaro Watanabe: "The rez cost of ice protecting this server is lowered
 *   by 2."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  score,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

const EVENT = "social-engineering-1";

/**
 * The Runner plays Social Engineering as their first click and chooses
 * `iceId`. Playing it costs 2, and the choice alone gives nothing.
 */
function playChoosing(s: GameState, iceId: string): GameState {
  s = toRunnerAction(s);
  const before = s.runner.credits;
  s = takeOffer(play(s, EVENT), `soc:${iceId}`);
  expect(s.runner.credits).toBe(before - 2);
  return s;
}

/**
 * The Runner runs `server` and the Corp rezzes `iceId`, its only ice, on
 * approach. Returns the credits the Corp paid and the Runner gained.
 */
function rezOnApproach(s: GameState, server: ServerId, iceId: string) {
  s = startRun(s, server, "approach_ice", 0);
  // The Runner has priority first; they pass it to the Corp.
  s = act(s, { type: "pass_window" });
  const before = snapshot(s);
  s = rez(s, iceId);
  expect(s.cards[iceId]!.rezzed).toBe(true);
  return {
    corpPaid: before.corp.credits - s.corp.credits,
    runnerGained: s.runner.credits - before.runner.credits,
    runnerCredits: s.runner.credits,
  };
}

describe("Social Engineering pays the ice's rez cost as modified when it is rezzed (CR 1.16.2a, 8.1.2e)", () => {
  it("control: with no modifier, the Runner gains the printed rez cost, 3 for Wall of Static (CR 1.16.8)", () => {
    let s = newGame({ hq: ["wall-of-static"], grip: ["social-engineering"] });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = playChoosing(s, "wall-of-static-1");
    // Runner: 5 to start - 2 for the event = 3, then + 3 = 6.
    expect(rezOnApproach(s, "hq", "wall-of-static-1")).toEqual({
      corpPaid: 3,
      runnerGained: 3,
      runnerCredits: 6,
    });
  });

  it("control: rezzing another piece of ice than the chosen one gives the Runner nothing (CR 1.15.2)", () => {
    let s = newGame({
      hq: ["wall-of-static", "enigma"],
      grip: ["social-engineering"],
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = playChoosing(s, "wall-of-static-1");
    // Runner: 5 - 2 = 3, and Enigma was not chosen.
    expect(rezOnApproach(s, "rd", "enigma-1")).toEqual({
      corpPaid: 3,
      runnerGained: 0,
      runnerCredits: 3,
    });
  });

  it("with Xanadu installed, the Runner gains the raised rez cost, 4 for Wall of Static (CR 1.16.2a)", () => {
    let s = newGame({
      hq: ["wall-of-static"],
      grip: ["social-engineering", "xanadu"],
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = playChoosing(s, "wall-of-static-1");
    s = runnerInstall(s, "xanadu-1");
    // Runner: 5 - 2 for the event - 3 for Xanadu = 0, then + (3 + 1) = 4.
    expect(rezOnApproach(s, "hq", "wall-of-static-1")).toEqual({
      corpPaid: 4,
      runnerGained: 4,
      runnerCredits: 4,
    });
  });

  it("as Reina Roja, the Runner gains the raised rez cost of the first ice rezzed this turn, 4 for Wall of Static (CR 1.16.2a)", () => {
    let s = newGame({
      hq: ["wall-of-static"],
      grip: ["social-engineering"],
      runnerIdentity: "reina-roja-freedom-fighter",
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = playChoosing(s, "wall-of-static-1");
    // Runner: 5 - 2 = 3, then + (3 + 1) = 7.
    expect(rezOnApproach(s, "hq", "wall-of-static-1")).toEqual({
      corpPaid: 4,
      runnerGained: 4,
      runnerCredits: 7,
    });
  });

  it("with 2 advancement counters on Asteroid Belt, the Runner gains the rez cost its own text lowered, 3 and not 9 (CR 1.16.2a)", () => {
    let s = newGame({ hq: ["asteroid-belt"], grip: ["social-engineering"] });
    s = corpInstall(s, "asteroid-belt-1", { ice: "hq" });
    s = advance(s, "asteroid-belt-1");
    s = advance(s, "asteroid-belt-1");
    // Corp: 5 - 2 for the advances = 3, exactly the lowered cost.
    s = playChoosing(s, "asteroid-belt-1");
    // Runner: 5 - 2 = 3, then + (9 - 3 - 3) = 6.
    expect(rezOnApproach(s, "hq", "asteroid-belt-1")).toEqual({
      corpPaid: 3,
      runnerGained: 3,
      runnerCredits: 6,
    });
  });

  it("with Akitaro Watanabe rezzed in the server, the Runner gains the lowered rez cost, 1 for Wall of Static (CR 1.16.2a)", () => {
    let s = newGame({
      hq: ["wall-of-static", "akitaro-watanabe"],
      grip: ["social-engineering"],
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = corpInstall(s, "akitaro-watanabe-1", { root: "hq" });
    s = rez(s, "akitaro-watanabe-1");
    s = playChoosing(s, "wall-of-static-1");
    // Runner: 5 - 2 = 3, then + (3 - 2) = 4.
    expect(rezOnApproach(s, "hq", "wall-of-static-1")).toEqual({
      corpPaid: 1,
      runnerGained: 1,
      runnerCredits: 4,
    });
  });

  it("when Akitaro Watanabe lowers Ice Wall's rez cost of 1 below 0, it is 0 and the Runner gains nothing (CR 1.16.2a)", () => {
    let s = newGame({
      hq: ["ice-wall", "akitaro-watanabe"],
      grip: ["social-engineering"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "akitaro-watanabe-1", { root: "hq" });
    s = rez(s, "akitaro-watanabe-1");
    s = playChoosing(s, "ice-wall-1");
    // Runner: 5 - 2 = 3, then + 0 (1 - 2 is less than 0, so 0) = 3.
    expect(rezOnApproach(s, "hq", "ice-wall-1")).toEqual({
      corpPaid: 0,
      runnerGained: 0,
      runnerCredits: 3,
    });
  });

  it("a rez ignoring all costs (Lightning Laboratory) still gives the Runner the ice's rez cost, 3 for Wall of Static (CR 1.16.5a)", () => {
    let s = newGame({
      hq: ["lightning-laboratory", "wall-of-static"],
      grip: ["social-engineering"],
      corpIdentity: "weyland-consortium-building-a-better-world",
    });
    s.corp.credits = 20;
    s = installAndScore(s, "lightning-laboratory-1");
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = playChoosing(s, "wall-of-static-1");
    const before = snapshot(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = takeOffer(s);
    s = takeOffer(s, "Wall of Static");
    expect(s.cards["wall-of-static-1"]!.rezzed).toBe(true);
    expect({
      corpPaid: before.corp.credits - s.corp.credits,
      runnerGained: s.runner.credits - before.runner.credits,
    }).toEqual({ corpPaid: 0, runnerGained: 3 });
  });

  it("forfeiting Braintrust to rez Archer: the Corp pays the 3 it was lowered to, and the Runner gains 4 because Braintrust is gone (CR 1.16.10b, 1.16.2a)", () => {
    let s = newGame({
      hq: ["braintrust", "archer"],
      grip: ["social-engineering"],
      corpIdentity: "weyland-consortium-building-a-better-world",
    });
    s.corp.credits = 20;
    s = corpInstall(s, "braintrust-1", "new");
    s = advance(s, "braintrust-1");
    s = advance(s, "braintrust-1");
    s = toCorpAction(endTurn(s));
    for (let i = 0; i < 3; i++) s = advance(s, "braintrust-1");
    // 5 advancement counters are 2 over 3, so 1 agenda counter.
    s = score(s, "braintrust-1");
    expect(s.cards["braintrust-1"]!.agendaCounters).toBe(1);
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "archer-1", { ice: "hq" });
    s = playChoosing(s, "archer-1");
    expect(rezOnApproach(s, "hq", "archer-1")).toMatchObject({
      corpPaid: 3,
      runnerGained: 4,
    });
  });

  // Ivik: "The rez cost of this ice is lowered by 1[credit] for each rezzed
  // piece of code gate ice." With Tinkering it is a code gate itself once it is
  // rezzed. The card data cannot tell its "each" from NEXT Diamond's "each other".
  it.skip("Ivik made a code gate by Tinkering counts itself once rezzed: the Corp pays 7 and the Runner gains 6 (CR 1.16.2a; filed, cut C)", () => {
    let s = newGame({
      hq: ["ivik"],
      grip: ["social-engineering", "tinkering"],
    });
    s.corp.credits = 10;
    s = corpInstall(s, "ivik-1", { ice: "hq" });
    s = playChoosing(s, "ivik-1");
    s = takeOffer(play(s, "tinkering-1"));
    expect(rezOnApproach(s, "hq", "ivik-1")).toMatchObject({
      corpPaid: 7,
      runnerGained: 6,
    });
  });
});
