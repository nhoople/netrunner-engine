/**
 * Azef Protocol's additional cost to score may not trash a card whose loss
 * would leave the agenda short of its advancement requirement.
 *
 * Azef Protocol (advancement requirement 3): "As an additional cost to
 * score this agenda, trash 1 of your other installed cards."
 * SanSan City Grid: "Each agenda in the root of this server gets -1
 * advancement requirement."
 *
 * CR 1.16.1c: a cost "cannot be paid in a way that would result in any
 * restriction no longer being met", with this example: Azef Protocol with
 * two advancement counters in the root of a server with a rezzed SanSan
 * City Grid cannot be scored by trashing the SanSan City Grid. The official
 * ruling on Azef Protocol says the same.
 */
import { describe, expect, it } from "vitest";
import { applyAction } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";

/**
 * Azef Protocol in Server 1 with SanSan City Grid in its root (rezzed when
 * `sanSanRezzed`), PAD Campaign alone in Server 2, and `counters`
 * advancement counters on Azef Protocol placed on the Corp's next turn.
 * Returns the state after the last advance, with the score not yet taken.
 */
function position(sanSanRezzed: boolean, counters: number): GameState {
  let s = newGame({
    hq: ["azef-protocol", "sansan-city-grid", "pad-campaign"],
    // Cards for Azef Protocol's 2 meat damage, so the score does not flatline
    // the Runner.
    grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  // Credits for SanSan's rez and the advances; how the Corp got them is not
  // what the test is about.
  s.corp.credits = 20;
  s = corpInstall(s, "azef-protocol-1", "new");
  const server1 = serverOf(s, "azef-protocol-1");
  s = corpInstall(s, "sansan-city-grid-1", { root: server1 });
  if (sanSanRezzed) s = rez(s, "sansan-city-grid-1");
  s = corpInstall(s, "pad-campaign-1", "new");
  s = toCorpAction(endTurn(s));
  for (let i = 0; i < counters; i++) s = advance(s, "azef-protocol-1");

  expect(s.servers[server1]!.root).toEqual([
    "azef-protocol-1",
    "sansan-city-grid-1",
  ]);
  expect(serverOf(s, "pad-campaign-1")).not.toBe(server1);
  expect(s.cards["sansan-city-grid-1"]!.rezzed).toBe(sanSanRezzed);
  expect(s.cards["azef-protocol-1"]!.advancementCounters).toBe(counters);
  return s;
}

/** Start scoring Azef Protocol and return the cards its cost offers to trash. */
function scoreOffers(s: GameState): { state: GameState; offered: string[] } {
  const result = applyAction(s, {
    type: "score_agenda",
    cardId: "azef-protocol-1",
  });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return {
    state: result.state,
    offered: anyOrder(
      (result.state.pendingChoice?.options ?? []).map((o) => o.id),
    ),
  };
}

describe("Azef Protocol's cost to score may not trash the card whose loss would make it unscorable (CR 1.16.1c)", () => {
  it("rezzed SanSan City Grid and 3 counters: SanSan is offered (3 >= 3 without it); trashing it scores Azef Protocol", () => {
    const { state, offered } = scoreOffers(position(true, 3));
    expect(offered).toEqual(
      anyOrder(["trash:sansan-city-grid-1", "trash:pad-campaign-1"]),
    );
    const paid = applyAction(state, {
      type: "choose_option",
      optionId: "trash:sansan-city-grid-1",
    });
    expect(paid.ok).toBe(true);
    if (!paid.ok) return;
    const s = paid.state;
    expect(s.corp.scoreArea).toEqual(["azef-protocol-1"]);
    expect(s.cards["sansan-city-grid-1"]!.zone).toBe("corp:archives");
    expect(s.corp.discardPile).toEqual(["sansan-city-grid-1"]);
    expect(s.cards["pad-campaign-1"]!.zone).toMatch(/^server:.+:root$/);
  });

  it("rezzed SanSan City Grid and 2 counters: PAD Campaign is offered and SanSan is not (2 < 3 without it)", () => {
    const { offered } = scoreOffers(position(true, 2));
    expect(offered).toEqual(["trash:pad-campaign-1"]);
  });

  it("unrezzed SanSan City Grid and 3 counters: SanSan is offered, since an unrezzed SanSan lowers nothing", () => {
    const { offered } = scoreOffers(position(false, 3));
    expect(offered).toEqual(
      anyOrder(["trash:sansan-city-grid-1", "trash:pad-campaign-1"]),
    );
  });
});
