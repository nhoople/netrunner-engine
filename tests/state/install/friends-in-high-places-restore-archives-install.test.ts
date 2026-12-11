/**
 * Friends in High Places and Restore install from Archives as normal Corp
 * installs (CR 8.5), paying all costs. Expected values come from the rules
 * and the printed text only:
 *
 * - Friends in High Places (play cost 2): "After you resolve this
 *   operation, end your action phase. Install up to 2 cards from Archives
 *   (paying all install costs)."
 * - Restore (play cost 1): "Install and rez 1 card from Archives (paying
 *   all costs). Remove all other copies of that card in Archives from the
 *   game."
 * - CR 8.5.5: an effect that installs more than one card installs them one
 *   at a time, each following all the install steps. CR 8.5.11a: "The
 *   install cost of a piece of ice is 1 credit for each piece of ice
 *   already installed protecting the destination server". CR 8.5.2d: ice
 *   goes in the outermost position.
 * - CR 8.5.2a: the Corp may choose an existing server or a new remote.
 *   CR 8.5.6a: "If the card to be installed is an asset or agenda, the Corp
 *   must trash any other asset or agenda from that server."
 * - CR 8.5.2: "Corp cards are installed facedown, unrezzed". CR 8.5.15:
 *   for "install and rez", "the Corp first installs the card normally.
 *   After the installation is complete, the Corp rezzes the card."
 * - PAD Campaign rez cost 2; Enigma rez cost 3.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { atCorpAction, drive, must } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/**
 * Test-local: the Runner takes a credit with each click and passes every
 * window, then play goes on to the Corp's next action. A one-option
 * "Continue" choice that opens as the Corp's turn begins is answered
 * (`endTurn` throws on it).
 */
function passRunnerTurn(s: GameState): GameState {
  for (
    let i = 0;
    i < 50 && s.activeSide === "runner" && !s.pendingChoice;
    i++
  ) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) break;
    s = must(s, next);
  }
  s = drive(s, atCorpAction);
  while (
    s.pendingChoice?.options.length === 1 &&
    s.pendingChoice.options[0]!.id === "continue"
  ) {
    s = act(s, { type: "choose_option", optionId: "continue" });
    s = drive(s, atCorpAction);
  }
  return s;
}

/** Take the open choice's option `optionId`, which must be offered. */
function choose(s: GameState, optionId: string): GameState {
  const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
  expect(ids, `option ${optionId} is offered`).toContain(optionId);
  return act(s, { type: "choose_option", optionId } as Action);
}

/**
 * Turn 1: Ice Wall protecting HQ, Melange Mining Corp. in a new remote
 * (remote-1); the discard to hand size puts both Enigmas and both PAD
 * Campaigns facedown in Archives (CR 5.5.2a). Returns the Corp's first
 * action of turn 2, with 6 credits.
 */
function turnTwo(): GameState {
  let s = newGame({
    hq: [
      "friends-in-high-places",
      "restore",
      "ice-wall",
      "melange-mining-corp",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "enigma",
      "enigma",
      "pad-campaign",
      "pad-campaign",
    ],
    rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
  });
  // HQ is unordered (CR 4.3.3): the cards to discard go last.
  const last = ["enigma-1", "enigma-2", "pad-campaign-1", "pad-campaign-2"];
  setZone(s, "corp:hq", [
    ...s.corp.hand.filter((id) => !last.includes(id)),
    ...last,
  ]);
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "melange-mining-corp-1", "new");
  s = endTurn(s);
  expect(s.corp.discardPile).toEqual(expect.arrayContaining(last));
  s = passRunnerTurn(s);
  expect(s.corp.credits).toBe(6);
  return s;
}

describe("Friends in High Places installs up to 2 cards from Archives, paying install costs (CR 8.5.5, 8.5.11a)", () => {
  it("two ice protecting HQ pay 1 credit and then 2, besides the play cost, and go in facedown and unrezzed", () => {
    const start = turnTwo();
    const before = snapshot(start);
    let s = play(start, "friends-in-high-places-1");
    s = choose(s, "choose-card:enigma-1");
    s = choose(s, "install-dest:hq");
    s = choose(s, "choose-card:enigma-2");
    s = choose(s, "install-dest:hq");
    expectStateDelta(before, s, { "corp.credits": -5 });
    expect(s.servers.hq!.ice).toEqual(["enigma-2", "enigma-1", "ice-wall-1"]);
    for (const id of ["enigma-1", "enigma-2"]) {
      expect(s.cards[id]!.faceup).toBe(false);
      expect(s.cards[id]!.rezzed).toBe(false);
    }
  });

  it("an asset in the existing remote trashes the asset there, and ice may then protect a new remote (CR 8.5.6a, 8.5.2a)", () => {
    const start = turnTwo();
    const before = snapshot(start);
    let s = play(start, "friends-in-high-places-1");
    s = choose(s, "choose-card:pad-campaign-1");
    s = choose(s, "install-dest-trash:remote-1");
    s = choose(s, "choose-card:melange-mining-corp-1");
    s = choose(s, "choose-card:enigma-1");
    s = choose(s, "install-dest:__new_remote__");
    expect(s.cards["melange-mining-corp-1"]!.zone).toBe("corp:archives");
    expect(s.cards["pad-campaign-1"]!.zone).toBe("server:remote-1:root");
    expect(s.cards["pad-campaign-1"]!.faceup).toBe(false);
    expect(s.cards["enigma-1"]!.zone).toMatch(/^server:remote-\d+:ice$/);
    expect(s.cards["enigma-1"]!.zone).not.toBe("server:remote-1:ice");
    // No ice protects either destination: only the play cost.
    expectStateDelta(before, s, { "corp.credits": -2 });
  });
});

describe("Restore installs and rezzes 1 card from Archives, paying all costs (CR 8.5.15)", () => {
  it("PAD Campaign in the existing remote trashes the asset there, is rezzed for 2 credits, and the other PAD Campaign leaves the game (CR 8.5.6a)", () => {
    const start = turnTwo();
    const before = snapshot(start);
    let s = play(start, "restore-1");
    s = choose(s, "choose-card:pad-campaign-1");
    s = choose(s, "install-dest-trash:remote-1");
    s = choose(s, "choose-card:melange-mining-corp-1");
    expect(s.cards["melange-mining-corp-1"]!.zone).toBe("corp:archives");
    const pad = s.cards["pad-campaign-1"]!;
    expect(pad.zone).toBe("server:remote-1:root");
    expect(pad.rezzed).toBe(true);
    expect(pad.faceup).toBe(true);
    expect(s.cards["pad-campaign-2"]!.zone).toBe("removed-from-game");
    expect(s.cards["enigma-1"]!.zone).toBe("corp:archives");
    expectStateDelta(before, s, { "corp.credits": -3 });
  });

  it("Enigma protecting HQ pays 1 credit to install and 3 to rez, and the other Enigma leaves the game (CR 8.5.11a, 8.5.15)", () => {
    const start = turnTwo();
    const before = snapshot(start);
    let s = play(start, "restore-1");
    s = choose(s, "choose-card:enigma-1");
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq!.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    expect(s.cards["enigma-2"]!.zone).toBe("removed-from-game");
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    expectStateDelta(before, s, { "corp.credits": -5 });
  });
});
