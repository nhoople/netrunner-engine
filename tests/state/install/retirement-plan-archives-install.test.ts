/**
 * Retirement Plan's install from Archives is a normal Corp install (CR 8.5).
 * Expected values come from the rules and the printed text only:
 *
 * - Retirement Plan: "As an additional cost to play this operation, spend
 *   [click]. Install 1 agenda, asset, or piece of ice from Archives."
 *   Play cost 1. No destination is named and no cost is waived.
 * - CR 8.5.2a: "the Corp chooses which server will be the destination for
 *   that card. The Corp can either choose an already existing server as the
 *   destination or announces that the card will create a new remote
 *   server." CR 8.5.2b: an agenda or asset goes in the root of a remote
 *   server. CR 4.6.6d: "All servers can have ice installed protecting
 *   them." CR 4.6.6e: "Assets and agendas cannot be installed in the root of
 *   a central server."
 * - CR 8.5.6a: "If the card to be installed is an asset or agenda, the Corp
 *   must trash any other asset or agenda from that server." CR 8.5.6b: the
 *   Corp may first trash ice protecting that server; "Ice trashed in this
 *   way will not be counted when determining the install cost".
 * - CR 8.5.11a: "The install cost of a piece of ice is 1 credit for each
 *   piece of ice already installed protecting the destination server".
 *   CR 1.16.4a: install costs apply "unless that ability stipulates
 *   otherwise".
 * - CR 8.5.2: "Corp cards are installed facedown, unrezzed". CR 8.5.7: cards
 *   trashed during an install go to Archives "with the same faceup or
 *   facedown status they had while installed".
 * - CR 8.5.16e: "If the card is to be the first card in the root of or
 *   protecting a new remote server, that server is created." Astrolabe:
 *   "Draw 1 card whenever the Corp creates a server."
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
  rez,
  runnerInstall,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { atCorpAction, drive, must } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";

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

/** The servers the open destination choice offers ("new" for a new remote). */
function destinations(s: GameState): string[] {
  const out = new Set<string>();
  for (const o of s.pendingChoice?.options ?? []) {
    const m = /^install-dest(?:-trash)?:(.+)$/.exec(o.id);
    if (m) out.add(m[1] === "__new_remote__" ? "new" : m[1]!);
  }
  return anyOrder([...out]);
}

/**
 * Turn 1: PAD Campaign in a new remote (remote-1), Ice Wall protecting HQ;
 * the discard to hand size puts Enigma and Melange Mining Corp. facedown in
 * Archives (CR 5.5.2a). The Runner installs Astrolabe on their turn when
 * asked. Returns the Corp's first action of turn 2.
 */
function turnTwo(withAstrolabe = false): GameState {
  let s = newGame({
    hq: [
      "retirement-plan",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "pad-campaign",
      "ice-wall",
      "enigma",
      "melange-mining-corp",
    ],
    rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
    grip: ["astrolabe"],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  // HQ is unordered (CR 4.3.3): the cards to discard go last.
  const last = ["enigma-1", "melange-mining-corp-1"];
  setZone(s, "corp:hq", [
    ...s.corp.hand.filter((id) => !last.includes(id)),
    ...last,
  ]);
  s = corpInstall(s, "pad-campaign-1", "new");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = endTurn(s);
  expect(s.corp.discardPile).toEqual(expect.arrayContaining(last));
  if (withAstrolabe) s = runnerInstall(s, "astrolabe-1");
  return passRunnerTurn(s);
}

/**
 * Play Retirement Plan and choose `cardId` in Archives (the engine skips the
 * choice when `cardId` is the only card it may install).
 */
function retire(s: GameState, cardId: string): GameState {
  s = play(s, "retirement-plan-1");
  const offered = s.pendingChoice?.options.some((o) =>
    o.id.startsWith("choose-card:"),
  );
  return offered ? choose(s, `choose-card:${cardId}`) : s;
}

describe("Retirement Plan installs from Archives as a normal install (CR 8.5.2a)", () => {
  it("an asset may go in the root of the existing remote or a new remote, not a central root (CR 8.5.2a, 4.6.6e)", () => {
    const s = retire(turnTwo(), "melange-mining-corp-1");
    expect(destinations(s)).toEqual(anyOrder(["remote-1", "new"]));
  });

  it("ice may protect any existing server or a new remote (CR 8.5.2a, 4.6.6d)", () => {
    const s = retire(turnTwo(), "enigma-1");
    expect(destinations(s)).toEqual(
      anyOrder(["hq", "rd", "archives", "remote-1", "new"]),
    );
  });

  it("an asset installed in the existing remote trashes the asset in its root, and goes in facedown and unrezzed (CR 8.5.6a, 8.5.2)", () => {
    let s = retire(turnTwo(), "melange-mining-corp-1");
    s = choose(s, "install-dest-trash:remote-1");
    s = choose(s, "choose-card:pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    const melange = s.cards["melange-mining-corp-1"]!;
    expect(melange.zone).toBe("server:remote-1:root");
    expect(melange.faceup).toBe(false);
    expect(melange.rezzed).toBe(false);
  });

  it("ice protecting HQ pays 1 credit for the ice already there, besides the play cost and the extra click (CR 8.5.11a, 1.16.4a)", () => {
    const start = turnTwo();
    const before = snapshot(start);
    let s = retire(start, "enigma-1");
    s = choose(s, "install-dest:hq");
    expectStateDelta(before, s, { "corp.credits": -2, "corp.clicks": -2 });
    expect(s.servers.hq!.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expect(s.cards["enigma-1"]!.faceup).toBe(false);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
  });

  it("the Corp may first trash the ice protecting HQ, and the trashed ice is not counted in the install cost (CR 8.5.6b)", () => {
    const start = turnTwo();
    const before = snapshot(start);
    let s = retire(start, "enigma-1");
    s = choose(s, "install-dest-trash:hq");
    s = choose(s, "choose-card:ice-wall-1");
    expect(s.cards["ice-wall-1"]!.zone).toBe("corp:archives");
    expect(s.servers.hq!.ice).toEqual(["enigma-1"]);
    // Only the play cost: no ice is left protecting HQ to count.
    expectStateDelta(before, s, { "corp.credits": -1 });
  });

  it("ice installed protecting a new remote creates a server, and the Runner's Astrolabe draws 1 card (CR 8.5.16e)", () => {
    const start = turnTwo(true);
    const before = snapshot(start);
    let s = retire(start, "enigma-1");
    s = choose(s, "install-dest:__new_remote__");
    expect(s.cards["enigma-1"]!.zone).toMatch(/^server:remote-\d+:ice$/);
    expect(s.cards["enigma-1"]!.zone).not.toBe("server:remote-1:ice");
    // No ice protects the new server: only the play cost is paid.
    expectStateDelta(before, s, {
      "corp.credits": -1,
      "runner.hand.length": 1,
    });
  });
});

describe("Retirement Plan installs a faceup card from Archives facedown (CR 8.5.2)", () => {
  it("a rezzed PAD Campaign trashed during an install is faceup in Archives, and Retirement Plan installs it facedown and unrezzed", () => {
    let s = newGame({
      hq: ["retirement-plan", "pad-campaign", "melange-mining-corp"],
      rd: [
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = rez(s, "pad-campaign-1");
    s = corpInstall(s, "melange-mining-corp-1", { root: "remote-1" });
    // The basic install's own trash step (CR 8.5.6a).
    s = choose(s, "cost-card:pad-campaign-1");
    // CR 8.5.7: it keeps the faceup status it had while installed.
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    expect(s.cards["pad-campaign-1"]!.faceup).toBe(true);
    s = passRunnerTurn(endTurn(s));
    s = retire(s, "pad-campaign-1");
    s = choose(s, "install-dest:__new_remote__");
    const pad = s.cards["pad-campaign-1"]!;
    expect(pad.zone).toMatch(/^server:remote-\d+:root$/);
    expect(pad.faceup).toBe(false);
    expect(pad.rezzed).toBe(false);
  });
});
