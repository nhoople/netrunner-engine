/**
 * Tithonium rezzed by forfeiting an agenda against Reina Roja: Freedom
 * Fighter (area 7, rez and derez; written from the rules and printed text
 * alone).
 *
 * Tithonium: "You may forfeit an agenda to rez Tithonium instead of paying
 * its rez cost."
 * Reina Roja: Freedom Fighter: "The first piece of ice the Corp rezzes each
 * turn costs 1[credit] more to rez."
 *
 * Reina's text modifies the rez cost (CR 1.16.2a: "taking its default
 * value, applying each effect that increases the cost"); it is not an
 * additional cost (CR 1.16.10). Forfeiting instead of paying the rez cost
 * leaves no rez cost to increase. Reina Roja ruling (2022-04-22): "This
 * increase in rez cost is not an additional cost, so by using Tithonium's
 * first ability you do not need to pay 1 extra credit."
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { must, pick } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const TITHONIUM = "tithonium-1";
const AGENDA = "hostile-takeover-1";

/**
 * Reina Roja is the Runner's identity. The Corp scores Hostile Takeover,
 * installs Tithonium protecting HQ on its next turn, and the Runner runs HQ
 * and approaches Tithonium unrezzed (CR 6.9.2b). The Runner passes priority
 * in the approach window, so the Corp may rez it: no ice has been rezzed
 * this turn. Returns the state with the Corp's rez of Tithonium started,
 * at the choice of how to pay for it.
 */
function rezTithoniumOnApproach(corpCredits: number): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "tithonium"],
    corpIdentity: "weyland-consortium-building-a-better-world",
    runnerIdentity: "reina-roja-freedom-fighter",
  });
  s = installAndScore(s, AGENDA);
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, TITHONIUM, { ice: "hq" });
  s = startRun(s, "hq", "approach_ice", 0);
  s = must(s, { type: "pass_window" });
  expect(
    legalActions(s).some((a) => a.type === "rez_ice" && a.cardId === TITHONIUM),
  ).toBe(true);
  // The Corp's credit pool: how it got there is not what this test is about.
  s.corp.credits = corpCredits;
  return must(s, { type: "rez_ice", cardId: TITHONIUM });
}

describe("Tithonium rezzed by forfeit ignores Reina Roja's increase (CR 1.16.2a, 1.16.10)", () => {
  it("forfeiting an agenda to rez Tithonium as the turn's first ice rez costs the Corp no credits", () => {
    const s = rezTithoniumOnApproach(12);
    const before = snapshot(s);
    const after = pick(s, `rez-forfeit:${AGENDA}`);
    expect(after.cards[TITHONIUM]?.rezzed).toBe(true);
    expect(after.corp.scoreArea).not.toContain(AGENDA);
    expect(after.corp.credits, "credits spent on the rez").toBe(
      before.corp.credits,
    );
  });

  it("forfeiting an agenda rezzes Tithonium as the turn's first ice rez even with 0 credits", () => {
    const s = rezTithoniumOnApproach(0);
    const after = pick(s, `rez-forfeit:${AGENDA}`);
    expect(after.cards[TITHONIUM]?.rezzed).toBe(true);
    expect(after.corp.credits).toBe(0);
  });

  it("control: paying credits to rez Tithonium as the turn's first ice rez costs 9 + 1", () => {
    const s = rezTithoniumOnApproach(12);
    const before = snapshot(s);
    const after = pick(s, "rez-pay-credits");
    expect(after.cards[TITHONIUM]?.rezzed).toBe(true);
    expectStateDelta(before, after, { "corp.credits": -10 });
  });
});
