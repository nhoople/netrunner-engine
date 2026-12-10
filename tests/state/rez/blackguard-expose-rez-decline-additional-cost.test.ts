/**
 * Blackguard's "must rez" cannot force the Corp to pay an additional cost
 * to rez (area 7, rez; TL-backfill-1 B4, written from the rules and
 * printed text alone).
 *
 * Blackguard: "Whenever you expose a card, the Corp must rez it by paying
 * its rez cost, if able."
 * Infiltration: "Gain 2[credit] or expose 1 card."
 *
 * CR 9.12.3e: "A singular "must" ability cannot force a player to pay an
 * additional cost they wish to decline". CR 1.2.3: "If an instruction
 * includes the words "if able," it can only be carried out fully or not at
 * all. If any part of the instruction is not possible to carry out, the
 * entire instruction is ignored." CR 8.1.2e: "To resolve rezzing a card,
 * the Corp pays its rez cost (accounting for any modifiers or additional
 * costs) ... then the Corp turns the card faceup."
 *
 * So: an exposed Ice Wall (rez cost 1, no additional cost) is rezzed and 1
 * credit paid. Valentão ("As an additional cost to rez this ice, take 1
 * bad publicity or remove 1 tag.") and Archer ("As an additional cost to
 * rez this ice, forfeit 1 agenda.") may be left unrezzed when the Corp
 * declines the additional cost, with nothing paid. Archer with no agenda
 * to forfeit cannot be rezzed at all, so the instruction is ignored.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const BLACKGUARD = "blackguard-1";
const INFILTRATION = "infiltration-1";
const AGENDA = "hostile-takeover-1";

function step(s: GameState, action: Action): GameState {
  const listed = legalActions(s).some(
    (a) => JSON.stringify(a) === JSON.stringify(action),
  );
  if (!listed) throw new Error(`${JSON.stringify(action)} is not listed`);
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * `ice` installed unrezzed in a new remote (after the Corp scores Hostile
 * Takeover, when `withAgenda`), and Blackguard installed, at the Runner's
 * action with Infiltration in the grip.
 */
function board(ice: string, withAgenda: boolean): GameState {
  let s = newGame({
    hq: ["hostile-takeover", ice],
    grip: ["blackguard", "infiltration"],
  });
  if (withAgenda) {
    s = installAndScore(s, AGENDA);
    // A choice of the Corp's identity on scoring, not what this test is
    // about: the Corp declines it.
    const decline = s.pendingChoice?.options.find((o) => o.id === "decline");
    if (decline) s = act(s, { type: "choose_option", optionId: decline.id });
    s = toCorpAction(endTurn(s));
  }
  s = corpInstall(s, `${ice}-1`, "new");
  s = toRunnerAction(s);
  // The pools: the Runner can pay Blackguard's 11 and the Corp any rez
  // cost; how they got there is not what this test is about.
  s.runner.credits = 11;
  s.corp.credits = 10;
  s = runnerInstall(s, BLACKGUARD);
  return toRunnerAction(s);
}

/** The Runner plays Infiltration and exposes `cardId`. */
function exposeWithInfiltration(s: GameState, cardId: string): GameState {
  s = step(s, { type: "play_event", cardId: INFILTRATION });
  s = step(s, { type: "choose_option", optionId: "expose" });
  const pick = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (pick && s.pendingChoice?.chooser === "runner") {
    s = step(s, { type: "choose_option", optionId: pick.id });
  }
  return s;
}

/** The Corp declines to pay the additional cost, if it is asked. */
function corpDeclines(s: GameState): GameState {
  const decline = s.pendingChoice?.options.find((o) =>
    o.id.includes("decline"),
  );
  return decline ? step(s, { type: "choose_option", optionId: decline.id }) : s;
}

describe("Blackguard: the Corp must rez an exposed card by paying its rez cost, if able, but may decline an additional cost (CR 9.12.3e, 1.2.3, 8.1.2e)", () => {
  it("control: an exposed Ice Wall (no additional cost) is rezzed and its rez cost of 1 paid", () => {
    const s = board("ice-wall", false);
    const before = snapshot(s);
    const after = exposeWithInfiltration(s, "ice-wall-1");
    expect(after.cards["ice-wall-1"]?.rezzed).toBe(true);
    expectStateDelta(before, after, { "corp.credits": -1 });
  });

  it("an exposed Valentão stays unrezzed when the Corp declines its additional cost: no credits paid, no bad publicity taken", () => {
    const s = board("valentao", false);
    const credits = s.corp.credits;
    const badPublicity = s.corp.badPublicity ?? 0;
    const after = corpDeclines(exposeWithInfiltration(s, "valentao-1"));
    expect(after.cards["valentao-1"]?.rezzed).toBe(false);
    expect(after.corp.credits).toBe(credits);
    expect(after.corp.badPublicity ?? 0).toBe(badPublicity);
  });

  it("an exposed Archer stays unrezzed when the Corp declines to forfeit an agenda: the agenda stays scored and no credits are paid", () => {
    const s = board("archer", true);
    expect(s.corp.scoreArea).toContain(AGENDA);
    const credits = s.corp.credits;
    const after = corpDeclines(exposeWithInfiltration(s, "archer-1"));
    expect(after.cards["archer-1"]?.rezzed).toBe(false);
    expect(after.corp.scoreArea).toContain(AGENDA);
    expect(after.corp.credits).toBe(credits);
  });

  it("control: the Corp may choose to pay Archer's additional cost: Archer is rezzed, the agenda forfeited and 4 credits paid", () => {
    let s = board("archer", true);
    const credits = s.corp.credits;
    s = exposeWithInfiltration(s, "archer-1");
    const pay = s.pendingChoice?.options.find((o) => o.id.includes(AGENDA));
    expect(
      pay,
      "the Corp is offered to forfeit Hostile Takeover",
    ).toBeDefined();
    s = step(s, { type: "choose_option", optionId: pay!.id });
    expect(s.cards["archer-1"]?.rezzed).toBe(true);
    expect(s.corp.scoreArea).not.toContain(AGENDA);
    expect(s.corp.credits).toBe(credits - 4);
  });

  it("an exposed Archer with no agenda to forfeit cannot be rezzed, so it stays unrezzed and nothing is paid (if able, CR 1.2.3)", () => {
    const s = board("archer", false);
    const credits = s.corp.credits;
    const after = corpDeclines(exposeWithInfiltration(s, "archer-1"));
    expect(after.cards["archer-1"]?.rezzed).toBe(false);
    expect(after.corp.credits).toBe(credits);
  });
});
