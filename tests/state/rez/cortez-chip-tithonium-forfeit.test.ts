/**
 * Cortez Chip's additional cost when Tithonium is rezzed by forfeiting an
 * agenda (area 7, rez and derez; written from the rules and printed text
 * alone).
 *
 * Cortez Chip: "[trash]: Choose a piece of ice. The Corp must pay 2[credit]
 * as an additional cost to rez that ice until the end of the turn."
 * Tithonium: "You may forfeit an agenda to rez Tithonium instead of paying
 * its rez cost."
 *
 * Forfeiting replaces the rez cost only. CR 1.16.10: "An additional cost
 * adds something to the regular cost of initiating a particular game
 * effect. A player must pay all additional costs along with any regular
 * costs in order to initiate an effect." CR 1.16.5a: costs "that are not
 * specified to be ignored still apply normally." CR 8.1.2e: the Corp pays
 * the rez cost "accounting for any modifiers or additional costs".
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  actWithEvents,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  runnerInstall,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { must, pick } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const TITHONIUM = "tithonium-1";
const AGENDA = "hostile-takeover-1";
const CORTEZ = "cortez-chip-1";

/**
 * The Corp scores Hostile Takeover and installs Tithonium protecting HQ on
 * its next turn. On the Runner's turn the Runner installs Cortez Chip and,
 * when `cortez` is set, trashes it choosing Tithonium (the only ice). The
 * Runner runs HQ and passes priority as it approaches Tithonium unrezzed
 * (CR 6.9.2b), where the Corp may rez it.
 */
function approachTithonium(corpCredits: number, cortez: boolean): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "tithonium"],
    grip: ["cortez-chip"],
    corpIdentity: "weyland-consortium-building-a-better-world",
  });
  s = installAndScore(s, AGENDA);
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, TITHONIUM, { ice: "hq" });
  if (cortez) {
    s = runnerInstall(endTurn(s), CORTEZ);
    s = must(s, {
      type: "use_paid_ability",
      cardId: CORTEZ,
      abilityId: "cortez-chip-rez",
    });
    if (s.pendingChoice) s = pick(s, TITHONIUM);
    expect(s.runner.discardPile).toContain(CORTEZ);
  }
  s = startRun(s, "hq", "approach_ice", 0);
  s = must(s, { type: "pass_window" });
  expect(
    legalActions(s).some((a) => a.type === "rez_ice" && a.cardId === TITHONIUM),
  ).toBe(true);
  // The Corp's credit pool: how it got there is not what this test is about.
  s.corp.credits = corpCredits;
  return s;
}

/** The Corp starts to rez Tithonium: returns at the choice of how to pay. */
function rezTithoniumOnApproach(
  corpCredits: number,
  cortez: boolean,
): GameState {
  return must(approachTithonium(corpCredits, cortez), {
    type: "rez_ice",
    cardId: TITHONIUM,
  });
}

describe("Cortez Chip's 2 credits are an additional cost, paid when Tithonium is rezzed by forfeit (CR 1.16.10, 1.16.5a, 8.1.2e)", () => {
  it("forfeiting an agenda to rez Tithonium after Cortez Chip chose it costs the Corp 2 credits", () => {
    const s = rezTithoniumOnApproach(12, true);
    const before = snapshot(s);
    const after = pick(s, `rez-forfeit:${AGENDA}`);
    expect(after.cards[TITHONIUM]?.rezzed).toBe(true);
    expect(after.corp.scoreArea).not.toContain(AGENDA);
    expectStateDelta(before, after, { "corp.credits": -2 });
  });

  it("with 1 credit the Corp cannot rez Tithonium by forfeit after Cortez Chip chose it (CR 1.16.10b)", () => {
    const s = approachTithonium(1, true);
    const started = applyAction(s, { type: "rez_ice", cardId: TITHONIUM });
    // Refused outright, or the forfeit offered and refused or not rezzing.
    const result = started.ok
      ? applyAction(started.state, {
          type: "choose_option",
          optionId: `rez-forfeit:${AGENDA}`,
        })
      : started;
    const rezzed = result.ok && result.state.cards[TITHONIUM]?.rezzed === true;
    expect(rezzed, "Tithonium rezzed with 1 of Cortez Chip's 2 credits").toBe(
      false,
    );
  });

  it("with exactly 2 credits the Corp rezzes Tithonium by forfeit after Cortez Chip chose it", () => {
    const s = rezTithoniumOnApproach(2, true);
    const after = pick(s, `rez-forfeit:${AGENDA}`);
    expect(after.cards[TITHONIUM]?.rezzed).toBe(true);
    expect(after.corp.credits).toBe(0);
  });

  it("control: forfeiting an agenda to rez Tithonium without Cortez Chip costs no credits", () => {
    const s = rezTithoniumOnApproach(12, false);
    const after = pick(s, `rez-forfeit:${AGENDA}`);
    expect(after.cards[TITHONIUM]?.rezzed).toBe(true);
    expect(after.corp.credits).toBe(12);
  });

  it("control: paying credits to rez Tithonium after Cortez Chip chose it costs 9 + 2", () => {
    const s = rezTithoniumOnApproach(12, true);
    const before = snapshot(s);
    const after = pick(s, "rez-pay-credits");
    expect(after.cards[TITHONIUM]?.rezzed).toBe(true);
    expectStateDelta(before, after, { "corp.credits": -11 });
  });

  it.each([
    [`rez-forfeit:${AGENDA}`, 2],
    ["rez-pay-credits", 11],
  ])(
    "the rez is recorded with what the Corp paid: %s, %i credits",
    (way, paid) => {
      const s = rezTithoniumOnApproach(12, true);
      const { events } = actWithEvents(s, {
        type: "choose_option",
        optionId: way,
      });
      expect(events.filter((e) => e.kind === "rez_card")).toEqual([
        expect.objectContaining({ by: "action", paid }),
      ]);
    },
  );
});

describe("The Corp is told what each way of paying a rez cost costs (CR 1.16.2e)", () => {
  /** The labels of the choice when the Corp rezzes `ice` as the Runner approaches it, with Hostile Takeover scored. */
  function ways(ice: string): Record<string, string> {
    let s = newGame({
      hq: ["hostile-takeover", ice],
      corpIdentity: "weyland-consortium-building-a-better-world",
    });
    s = toCorpAction(endTurn(installAndScore(s, AGENDA)));
    s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    s = startRun(s, "hq", "approach_ice", 0);
    s = must(s, { type: "pass_window" });
    s.corp.credits = 20;
    s = must(s, { type: "rez_ice", cardId: `${ice}-1` });
    return Object.fromEntries(
      s.pendingChoice!.options.map((o) => [o.id, o.label]),
    );
  }

  it("Tithonium: forfeiting an agenda pays all of its 9", () => {
    expect(ways("tithonium")).toEqual({
      "rez-pay-credits": "Pay 9¢",
      [`rez-forfeit:${AGENDA}`]: "Forfeit Hostile Takeover",
    });
  });

  it("Biawak: forfeiting an agenda pays 10 of its 14", () => {
    expect(ways("biawak")).toEqual({
      "rez-pay-credits": "Pay 14¢",
      [`rez-forfeit:${AGENDA}`]: "Forfeit Hostile Takeover and pay 4¢",
    });
  });
});
