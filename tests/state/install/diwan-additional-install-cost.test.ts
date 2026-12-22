/**
 * Diwan's additional cost against installs that ignore costs (R32).
 *
 * Diwan: "When you install this program, choose a server. As an additional
 * cost to install a card in the root of or protecting that server, the Corp
 * must pay 1[credit]."
 *
 * - "Ignoring the install cost" removes only the install cost; any other
 *   cost, such as an additional cost, still applies (CR 1.16.5a).
 * - "Ignoring all costs" removes every element, additional costs included
 *   (CR 1.16.5c).
 * - The Corp chooses the destination before paying (CR 8.5.16b, 8.5.16d);
 *   it is not forced to pay an additional cost (CR 1.16.4c), and a server
 *   Diwan did not choose has no additional cost.
 *
 * Team Sponsorship: "Whenever you score an agenda, you may install a card
 * from Archives or HQ, ignoring the install cost."
 * Eminent Domain: "When you score this agenda, you may search R&D for 1
 * card. ... Install and rez that card, ignoring all costs."
 *
 * The Corp's identity is NBN: Making News, whose only ability is credits
 * for traces, so no identity ability answers a score.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  score,
  toCorpAction,
} from "../../helpers/game.js";
import {
  atCorpAction,
  drive,
  must,
  optionIds,
} from "../../rulings/rulings-helpers.js";

const IDENTITY = "nbn-making-news";

const choose = (s: GameState, optionId: string): GameState => {
  expect(optionIds(s), `option ${optionId}`).toContain(optionId);
  return must(s, { type: "choose_option", optionId });
};

/**
 * From the Runner's action, take a credit with each Runner click left and
 * play on to the Corp's next action. The one-option "Continue" choice the
 * engine opens at the Corp's turn start while Archives holds a card is
 * answered.
 */
function runnerTurnToCorpAction(s: GameState): GameState {
  while (s.activeSide === "runner" && !s.pendingChoice && s.runner.clicks > 0) {
    s = act(s, { type: "basic_gain_credit" });
  }
  for (let i = 0; i < 5; i++) {
    s = drive(s, atCorpAction);
    if (!s.pendingChoice) return s;
    expect(optionIds(s)).toEqual(["continue"]);
    s = must(s, { type: "choose_option", optionId: "continue" });
  }
  return s;
}

/** The Runner installs Diwan at its turn, choosing HQ, and passes the rest. */
function diwanOnHq(s: GameState): GameState {
  s = runnerInstall(s, "diwan-1");
  s = choose(s, "diwan:hq");
  return runnerTurnToCorpAction(s);
}

/**
 * Ice Wall protects HQ, Diwan chose HQ, Team Sponsorship is rezzed and
 * Private Security Force is scored: Team Sponsorship's install is offered.
 * `credits` is the Corp's pool when the agenda is scored.
 */
function teamSponsorshipOffer(credits: number): GameState {
  let s = newGame({
    corpIdentity: IDENTITY,
    hq: ["team-sponsorship", "private-security-force", "ice-wall", "enigma"],
    grip: ["diwan"],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "team-sponsorship-1", "new");
  s = corpInstall(s, "private-security-force-1", "new");
  s = rez(s, "team-sponsorship-1");
  s = diwanOnHq(endTurn(s));
  // Credits set so the Corp can advance; how it got them is not under test.
  s.corp.credits = 20;
  for (let i = 0; i < 3; i++) s = advance(s, "private-security-force-1");
  s = toCorpAction(endTurn(s));
  s = advance(s, "private-security-force-1");
  // The Corp's pool at the score, set for the test; how it got there is
  // not under test.
  s.corp.credits = credits;
  s = score(s, "private-security-force-1");
  if (optionIds(s).includes("accept")) s = choose(s, "accept");
  return choose(s, "choose-card:enigma-1");
}

describe("Diwan's additional cost against installs that ignore costs (CR 1.16.5a, 1.16.5c, 1.16.4c)", () => {
  it("Team Sponsorship's install protecting HQ, ignoring the install cost of 1, still pays Diwan's 1 (CR 1.16.5a)", () => {
    let s = teamSponsorshipOffer(10);
    s = choose(s, "install-dest:hq");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.servers.hq!.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expect(s.corp.credits).toBe(10 - 1);
  });

  it("control: Team Sponsorship's install protecting R&D, a server Diwan did not choose, costs nothing", () => {
    let s = teamSponsorshipOffer(10);
    s = choose(s, "install-dest:rd");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.servers.rd!.ice).toEqual(["enigma-1"]);
    expect(s.corp.credits).toBe(10);
  });

  it("with no credits to pay Diwan's 1, the Corp may still install with Team Sponsorship protecting another server (CR 1.16.4c, 8.5.16b)", () => {
    let s = teamSponsorshipOffer(0);
    s = choose(s, "install-dest:rd");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.servers.rd!.ice).toEqual(["enigma-1"]);
    expect(s.corp.credits).toBe(0);
  });

  it("Eminent Domain's install and rez protecting HQ, ignoring all costs, pays neither the install cost nor Diwan's 1 (CR 1.16.5c)", () => {
    let s = newGame({
      corpIdentity: IDENTITY,
      hq: ["eminent-domain", "ice-wall"],
      grip: ["diwan"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hadrians-wall"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "eminent-domain-1", "new");
    s = advance(s, "eminent-domain-1");
    s = diwanOnHq(endTurn(s));
    s = advance(s, "eminent-domain-1");
    s = advance(s, "eminent-domain-1");
    s = score(s, "eminent-domain-1");
    const credits = s.corp.credits;
    s = choose(s, "search");
    s = choose(s, "choose-card:hadrians-wall-1");
    s = choose(s, "install-dest:hq");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.servers.hq!.ice).toEqual(["hadrians-wall-1", "ice-wall-1"]);
    expect(s.cards["hadrians-wall-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits);
  });
});
