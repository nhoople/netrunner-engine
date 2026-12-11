/**
 * Kakurenbo's install from Archives is a normal Corp install into the root
 * of a remote server (CR 8.5). Expected values come from the rules and the
 * printed text only:
 *
 * - Kakurenbo: "As an additional cost to play this operation, spend
 *   [click][click]. Trash any number of cards from HQ. Turn all cards in
 *   Archives facedown. You may install 1 card from Archives in the root of
 *   a remote server and place 2 advancement counters on it. Remove this
 *   operation from the game."
 * - CR 8.5.2a: the Corp may choose "an already existing server as the
 *   destination or announces that the card will create a new remote
 *   server." The text allows any remote server's root, existing or new.
 *   CR 8.5.2d: ice is installed protecting a server, not in a root.
 * - CR 8.5.6a: "If the card to be installed is an asset or agenda, the Corp
 *   must trash any other asset or agenda from that server."
 * - CR 8.5.2: "Corp cards are installed facedown, unrezzed".
 * - CR 8.5.16e: a new remote server "is created" for the first card in it.
 *   Astrolabe: "Draw 1 card whenever the Corp creates a server."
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
  runnerInstall,
} from "../../helpers/game.js";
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
 * Turn 1: PAD Campaign in a new remote (remote-1). The Runner installs
 * Astrolabe on their turn when asked. Turn 2: the Corp plays Kakurenbo,
 * trashes Hostile Takeover and Ice Wall from HQ, and is offered a card from
 * Archives to install.
 */
function kakurenbo(withAstrolabe = false): GameState {
  let s = newGame({
    hq: ["kakurenbo", "pad-campaign", "hostile-takeover", "ice-wall"],
    rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
    grip: ["astrolabe"],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = endTurn(s);
  if (withAstrolabe) s = runnerInstall(s, "astrolabe-1");
  s = passRunnerTurn(s);
  s = play(s, "kakurenbo-1");
  s = choose(s, "trash-hq:hostile-takeover-1");
  s = choose(s, "trash-hq:ice-wall-1");
  s = choose(s, "done");
  expect(s.cards["hostile-takeover-1"]!.zone).toBe("corp:archives");
  expect(s.cards["ice-wall-1"]!.zone).toBe("corp:archives");
  return s;
}

describe("Kakurenbo installs from Archives in the root of a remote server (CR 8.5.2a)", () => {
  it("offers the agenda trashed from HQ, but not the ice, which cannot go in a root (CR 8.5.2d)", () => {
    const ids = kakurenbo().pendingChoice!.options.map((o) => o.id);
    expect(ids).toContain("choose-card:hostile-takeover-1");
    expect(ids).not.toContain("choose-card:ice-wall-1");
  });

  it("the agenda may go in the root of the existing remote or a new remote, and nowhere else (CR 8.5.2a)", () => {
    const s = choose(kakurenbo(), "choose-card:hostile-takeover-1");
    expect(destinations(s)).toEqual(anyOrder(["remote-1", "new"]));
  });

  it("in the existing remote, the asset there is trashed and the agenda goes in facedown, unrezzed, with 2 advancement counters (CR 8.5.6a, 8.5.2)", () => {
    let s = choose(kakurenbo(), "choose-card:hostile-takeover-1");
    s = choose(s, "install-dest-trash:remote-1");
    s = choose(s, "choose-card:pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    const agenda = s.cards["hostile-takeover-1"]!;
    expect(agenda.zone).toBe("server:remote-1:root");
    expect(agenda.faceup).toBe(false);
    expect(agenda.rezzed).toBe(false);
    expect(agenda.advancementCounters).toBe(2);
  });

  it("in a new remote, the server is created and the Runner's Astrolabe draws 1 card (CR 8.5.16e)", () => {
    const start = choose(kakurenbo(true), "choose-card:hostile-takeover-1");
    const before = snapshot(start);
    const s = choose(start, "install-dest:__new_remote__");
    const agenda = s.cards["hostile-takeover-1"]!;
    expect(agenda.zone).toMatch(/^server:remote-\d+:root$/);
    expect(agenda.zone).not.toBe("server:remote-1:root");
    expect(agenda.advancementCounters).toBe(2);
    expect(s.cards["pad-campaign-1"]!.zone).toBe("server:remote-1:root");
    expectStateDelta(before, s, { "runner.hand.length": 1 });
  });
});
