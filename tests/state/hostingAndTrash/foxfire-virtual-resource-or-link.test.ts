/**
 * Foxfire trashes only a virtual resource or a link card, written from the
 * CR and the printed text alone.
 *
 * Foxfire: "Trace[7]. If successful, trash 1 virtual resource or 1 link."
 * Fan Site is a virtual resource; Daily Casts is a resource that is not
 * virtual; Akamatsu Mem Chip is hardware with no link subtype; Rabbit Hole
 * is link hardware ("+1[link]").
 *
 * - CR 10.8.4: "If the trace strength exceeds the link strength, the trace
 *   attempt is successful". Trace[7] against a link strength of 0 or 1,
 *   with the Runner spending nothing, succeeds.
 * - CR 1.15.2b: the player resolving the instruction (the Corp, whose
 *   operation it is) can only choose valid targets.
 * - CR 1.19.1: trashing moves a card to its owner's discard pile.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import { queryLegality } from "../../../src/api/library.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  play,
  runnerInstall,
  toCorpAction,
} from "../../helpers/game.js";
import { must } from "../../rulings/rulings-helpers.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";

const zoneOf = (s: GameState, id: string) => s.cards[id]!.zone;

/**
 * Runner turn 1: `cards` installed (Rabbit Hole's search declined). Corp
 * turn 2: Foxfire played, its trace resolved with neither player spending
 * credits.
 */
function foxfirePlayed(cards: readonly string[]): GameState {
  let s = newGame({ hq: ["foxfire"], grip: [...cards] });
  s = endTurn(s);
  // Credits for the installs: how the Runner got them is not under test.
  s.runner.credits = 10;
  for (const c of cards) {
    s = runnerInstall(s, `${c}-1`);
    if (c === "rabbit-hole") {
      s = act(s, { type: "choose_option", optionId: "do-not-search" });
    }
  }
  s = toCorpAction(endTurn(s));
  s = play(s, "foxfire-1");
  // The trace: the Corp spends 0, then the Runner spends 0 on link.
  for (let i = 0; i < 10 && s.trace; i++) {
    const legal = legalActions(s);
    const next: Action | undefined =
      legal.find((a) => a.type === "boost_trace" && a.credits === 0) ??
      legal.find((a) => a.type === "spend_link" && a.amount === 0) ??
      legal.find((a) => a.type === "resolve_trace") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) break;
    s = must(s, next);
  }
  expect(s.trace).toBeNull();
  return s;
}

const trashOffers = (s: GameState) =>
  legalActions(s).filter((a) => a.type === "choose_trash_program");

describe("Foxfire trashes 1 virtual resource or 1 link card (CR 10.8.4, 1.15.2b)", () => {
  it("with Fan Site, Daily Casts and Akamatsu Mem Chip installed, Fan Site is trashed with no choice offered; the other two stay", () => {
    const s = foxfirePlayed(["fan-site", "daily-casts", "akamatsu-mem-chip"]);
    expect(trashOffers(s)).toEqual([]);
    expect(engineIdView(s, "corp").pendingTrashProgram).toBeNull();
    expect(zoneOf(s, "fan-site-1")).toBe("runner:heap");
    expect(s.runner.discardPile).toEqual(["fan-site-1"]);
    expect(zoneOf(s, "daily-casts-1")).toBe("runner:installed");
    expect(zoneOf(s, "akamatsu-mem-chip-1")).toBe("runner:installed");
  });

  it("with Fan Site and Rabbit Hole installed, the Corp is offered exactly those two, picks Rabbit Hole, and Fan Site stays", () => {
    let s = foxfirePlayed(["fan-site", "rabbit-hole"]);
    const pending = engineIdView(s, "corp").pendingTrashProgram;
    expect(anyOrder(pending?.candidates ?? [])).toEqual(
      anyOrder(["fan-site-1", "rabbit-hole-1"]),
    );
    expect(
      anyOrder(
        trashOffers(s).map((a) =>
          a.type === "choose_trash_program" ? a.cardId : "",
        ),
      ),
    ).toEqual(anyOrder(["fan-site-1", "rabbit-hole-1"]));
    // The Corp resolves its operation's instruction and picks (CR 1.15.2).
    const actors = queryLegality(s)
      .legal.filter((e) => e.action.type === "choose_trash_program")
      .map((e) => e.actor);
    expect(actors).toEqual(["corp", "corp"]);

    s = act(s, { type: "choose_trash_program", cardId: "rabbit-hole-1" });
    expect(zoneOf(s, "rabbit-hole-1")).toBe("runner:heap");
    expect(s.runner.discardPile).toEqual(["rabbit-hole-1"]);
    expect(zoneOf(s, "fan-site-1")).toBe("runner:installed");
    expect(trashOffers(s)).toEqual([]);
  });

  it("with only Daily Casts installed, Foxfire resolves and nothing is trashed", () => {
    const s = foxfirePlayed(["daily-casts"]);
    expect(s.cards["foxfire-1"]!.zone).toBe("corp:archives");
    expect(trashOffers(s)).toEqual([]);
    expect(zoneOf(s, "daily-casts-1")).toBe("runner:installed");
    expect(s.runner.discardPile).toEqual([]);
  });
});
