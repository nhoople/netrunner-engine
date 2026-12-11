/**
 * Off the Books installs the card it finds in R&D ignoring all costs, or
 * adds it to HQ. Expected values come from the rules and the printed text
 * only:
 *
 * - Off the Books (advancement requirement 3): "Dividends 1 (When you score
 *   this agenda, place 1 agenda counter on it for each excess advancement
 *   counter.) When your discard phase ends, you may remove 1 hosted agenda
 *   counter to search R&D for 1 card and reveal it. ... You may install that
 *   card, ignoring all costs. If you do not, add it to HQ."
 * - CR 1.16.5c: ignoring "all costs", "the total cost becomes 0".
 *   CR 1.16.6b: ice would otherwise cost 1 per ice protecting the server.
 * - CR 8.5.2: "Corp cards are installed facedown, unrezzed". CR 8.5.2a: the
 *   Corp may choose any existing server or a new remote. CR 8.5.2d: ice goes
 *   "to the outermost position protecting the destination server".
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  score,
  toCorpAction,
} from "../../helpers/game.js";
import { atRunnerAction, drive, pick } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";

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
 * Off the Books is installed and advanced twice on turn 1, advanced twice
 * more on turn 2 (4 counters, 1 past its requirement), Ice Wall is installed
 * protecting HQ, and Off the Books is scored with 1 agenda counter
 * (Dividends 1). The Corp's identity is one with no ability on scoring.
 * Play goes on to the end of the discard phase; returns the choice to
 * remove a counter and search R&D, which holds Enigma.
 */
function discardPhaseEnds(): GameState {
  let s = newGame({
    corpIdentity: "weyland-consortium-building-a-better-world",
    hq: ["off-the-books", "ice-wall"],
    rd: [
      "hedge-fund",
      "hedge-fund",
      "project-atlas",
      "enigma",
      "ash-2x3zb9cy",
      "pad-campaign",
    ],
  });
  s = corpInstall(s, "off-the-books-1", "new");
  s = advance(s, "off-the-books-1");
  s = advance(s, "off-the-books-1");
  s = toCorpAction(endTurn(s));
  s = advance(s, "off-the-books-1");
  s = advance(s, "off-the-books-1");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = score(s, "off-the-books-1");
  expect(s.cards["off-the-books-1"]!.agendaCounters).toBe(1);
  s = drive(s, atRunnerAction);
  expect(s.pendingChoice?.sourceId).toBe("off-the-books-1");
  return s;
}

describe("Off the Books installs the card it finds ignoring all costs, else adds it to HQ (CR 1.16.5c)", () => {
  it("found ice may protect any server or a new remote, goes outermost on HQ facedown and unrezzed, and costs nothing though Ice Wall protects HQ (CR 8.5.2a, 1.16.5c)", () => {
    let s = pick(discardPhaseEnds(), "search");
    expect(s.cards["off-the-books-1"]!.agendaCounters ?? 0).toBe(0);
    s = pick(pick(s, "enigma-1"), "install-found");
    // Off the Books left the remote when scored, so remote-1 is gone.
    expect(destinations(s)).toEqual(anyOrder(["hq", "rd", "archives", "new"]));
    const before = snapshot(s);
    s = pick(s, "install-dest:hq");
    expect(s.servers.hq!.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expect(s.cards["enigma-1"]!.faceup).toBe(false);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  it("a found asset installed in a new remote is facedown and unrezzed, and costs nothing (CR 8.5.2, 1.16.5c)", () => {
    let s = pick(pick(discardPhaseEnds(), "search"), "pad-campaign-1");
    const before = snapshot(s);
    s = pick(s, "install-found");
    // With no remote left (CR 8.5.2b), a new remote is the only destination;
    // pick it if the Corp is asked.
    if (s.pendingChoice) {
      expect(destinations(s)).toEqual(["new"]);
      s = pick(s, "install-dest:__new_remote__");
    }
    expect(s.cards["pad-campaign-1"]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards["pad-campaign-1"]!.faceup).toBe(false);
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(false);
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  it("a found card not installed is added to HQ", () => {
    const start = pick(discardPhaseEnds(), "search");
    const before = snapshot(start);
    const s = pick(pick(start, "enigma-1"), "leave-in-hq");
    expect(s.cards["enigma-1"]!.zone).toBe("corp:hq");
    expectStateDelta(before, s, { "corp.hand.length": 1 });
  });
});
