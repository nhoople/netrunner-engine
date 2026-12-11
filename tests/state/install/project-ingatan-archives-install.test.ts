/**
 * Project Ingatan's install from Archives is a normal Corp install that
 * ignores all costs (CR 8.5). Expected values come from the rules and the
 * printed text only:
 *
 * - Project Ingatan: "Dividends 1 (When you score this agenda, place 1
 *   agenda counter on it for each excess advancement counter.) When your
 *   discard phase ends, you may remove 1 hosted agenda counter to install 1
 *   card from Archives, ignoring all costs." Advancement requirement 3.
 * - CR 3.6.1: "The Corp may install upgrades in the root of any server."
 *   CR 8.5.2a: the Corp may choose an existing server or a new remote.
 *   CR 4.6.6d: "All servers can have ice installed protecting them."
 * - CR 8.5.11: an install cost "must be paid before the card can become
 *   installed, unless an ability indicates that this cost should be
 *   ignored." CR 8.5.11a: ice costs "1 credit for each piece of ice already
 *   installed protecting the destination server".
 * - CR 8.5.6a: "If the card to be installed is an asset or agenda, the Corp
 *   must trash any other asset or agenda from that server."
 * - CR 8.5.2: "Corp cards are installed facedown, unrezzed".
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  score,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { atCorpAction, drive, must } from "../../rulings/rulings-helpers.js";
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
 * Turn 1: Project Ingatan in a new remote, advanced twice; the discard to
 * hand size puts Ash 2X3ZB9CY, Enigma and Melange Mining Corp. facedown in
 * Archives (CR 5.5.2a). Turn 2: Ingatan advanced twice more (4 counters)
 * and scored, so Dividends places 1 agenda counter; the identity's offer to
 * add a card from Archives to HQ is declined; the last click installs PAD
 * Campaign in a new remote or Ice Wall protecting HQ. Play goes on to the
 * end of the discard phase, and the Corp uses Ingatan to install `cardId`.
 */
function ingatanInstalls(third: "pad" | "ice-wall", cardId: string) {
  let s = newGame({
    hq: [
      "project-ingatan",
      "pad-campaign",
      "ice-wall",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "ash-2x3zb9cy",
      "enigma",
      "melange-mining-corp",
    ],
    rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
  });
  // HQ is unordered (CR 4.3.3): the cards to discard go last.
  const last = ["ash-2x3zb9cy-1", "enigma-1", "melange-mining-corp-1"];
  setZone(s, "corp:hq", [
    ...s.corp.hand.filter((id) => !last.includes(id)),
    ...last,
  ]);
  s = corpInstall(s, "project-ingatan-1", "new");
  s = advance(s, "project-ingatan-1");
  s = advance(s, "project-ingatan-1");
  s = endTurn(s);
  expect(s.corp.discardPile).toEqual(expect.arrayContaining(last));
  s = passRunnerTurn(s);
  s = advance(s, "project-ingatan-1");
  s = advance(s, "project-ingatan-1");
  s = score(s, "project-ingatan-1");
  expect(s.cards["project-ingatan-1"]!.agendaCounters).toBe(1);
  // Haas-Bioroid: Precision Design's offer when an agenda is scored.
  s = act(s, { type: "choose_option", optionId: "decline" });
  s =
    third === "pad"
      ? corpInstall(s, "pad-campaign-1", "new")
      : corpInstall(s, "ice-wall-1", { ice: "hq" });
  // Pass on through the discard phase (HQ holds 5 cards: nothing to discard).
  for (let i = 0; i < 50 && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "discard_to_hand_size");
    if (!next) break;
    s = must(s, next);
  }
  expect(s.pendingChoice?.sourceId).toBe("project-ingatan-1");
  s = choose(s, "install");
  return choose(s, `choose-card:${cardId}`);
}

describe("Project Ingatan installs from Archives ignoring all costs (CR 8.5.11)", () => {
  it("an upgrade may go in the root of any server, and in HQ's root goes in facedown and unrezzed, for 1 agenda counter (CR 3.6.1, 8.5.2)", () => {
    let s = ingatanInstalls("pad", "ash-2x3zb9cy-1");
    expect(destinations(s)).toEqual(
      anyOrder(["hq", "rd", "archives", "remote-2", "new"]),
    );
    const credits = s.corp.credits;
    s = choose(s, "install-dest:hq");
    const ash = s.cards["ash-2x3zb9cy-1"]!;
    expect(ash.zone).toBe("server:hq:root");
    expect(ash.faceup).toBe(false);
    expect(ash.rezzed).toBe(false);
    expect(s.cards["project-ingatan-1"]!.agendaCounters).toBe(0);
    expect(s.corp.credits).toBe(credits);
  });

  it("ice may protect a new remote (CR 8.5.2a)", () => {
    let s = ingatanInstalls("pad", "enigma-1");
    s = choose(s, "install-dest:__new_remote__");
    const enigma = s.cards["enigma-1"]!;
    expect(enigma.zone).toMatch(/^server:remote-\d+:ice$/);
    expect(enigma.zone).not.toBe("server:remote-2:ice");
    expect(enigma.faceup).toBe(false);
    expect(s.cards["project-ingatan-1"]!.agendaCounters).toBe(0);
  });

  it("ice protecting HQ pays nothing for the Ice Wall already there (CR 8.5.11, 8.5.11a)", () => {
    let s = ingatanInstalls("ice-wall", "enigma-1");
    const credits = s.corp.credits;
    // The Corp could pay the 1 credit the install would cost.
    expect(credits).toBeGreaterThanOrEqual(1);
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq!.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expect(s.corp.credits).toBe(credits);
  });

  it("an asset in the existing remote trashes the asset in its root (CR 8.5.6a)", () => {
    let s = ingatanInstalls("pad", "melange-mining-corp-1");
    s = choose(s, "install-dest-trash:remote-2");
    s = choose(s, "choose-card:pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    const melange = s.cards["melange-mining-corp-1"]!;
    expect(melange.zone).toBe("server:remote-2:root");
    expect(melange.faceup).toBe(false);
    expect(melange.rezzed).toBe(false);
  });
});
