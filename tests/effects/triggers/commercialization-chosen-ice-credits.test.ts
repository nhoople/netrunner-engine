/**
 * Commercialization: the Corp chooses the ice it counts, written from the
 * CR and the printed text alone.
 *
 * - Commercialization (operation, play 0): "Choose a piece of ice. Gain
 *   1[credit] for each advancement token on that ice."
 * - Ice Wall: "You can advance this ice." CR 1.18.3: such a card "can be
 *   advanced even while it is unrezzed."
 * - CR 1.14.5: the Corp, the controller, chooses. CR 1.15.2b, 1.15.2c: any
 *   installed ice is a valid target. CR 1.15.2e: with no valid target the
 *   instruction chooses none, and the operation still resolves.
 */
import { describe, expect, it } from "vitest";
import { legalActions, queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

/** The seats `queryLegality` lets answer the open choice. */
function choosers(s: GameState): string[] {
  return [
    ...new Set(
      queryLegality(s)
        .legal.filter((e) => e.action.type === "choose_option")
        .map((e) => e.actor),
    ),
  ];
}

function optionIds(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "choose_option" ? [a.optionId] : [],
  );
}

/**
 * Ice Wall on HQ advanced twice (once each Corp turn), Enigma on R&D with
 * no counter, and Commercialization played on the second turn.
 */
function played(): { before: GameState; s: GameState } {
  let s = newGame({ hq: ["ice-wall", "enigma", "commercialization"] });
  // The Corp's credits for the advances: not under test.
  s.corp.credits = 10;
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "enigma-1", { ice: "rd" });
  s = advance(s, "ice-wall-1");
  s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
  s = advance(s, "ice-wall-1");
  const wall = engineIdView(s, "runner")
    .servers.find((x) => x.id === "hq")
    ?.ice.find((i) => i.id === "ice-wall-1");
  expect(wall?.advancementCounters).toBe(2);
  const before = snapshot(s);
  return { before, s: play(s, "commercialization-1") };
}

function choose(s: GameState, cardId: string): GameState {
  const option = optionIds(s).find((id) => id.includes(cardId));
  expect(option, `an option for ${cardId}`).toBeDefined();
  return act(s, { type: "choose_option", optionId: option! });
}

describe("Commercialization: the Corp chooses a piece of ice (CR 1.14.5, 1.15.2b)", () => {
  it("the Corp, not the Runner, chooses between exactly the two installed ice", () => {
    const { s } = played();
    expect(choosers(s)).toEqual(["corp"]);
    const named = optionIds(s).map(
      (id) =>
        ["ice-wall-1", "enigma-1"].find((card) => id.includes(card)) ?? id,
    );
    expect(anyOrder(named)).toEqual(anyOrder(["ice-wall-1", "enigma-1"]));
  });

  it("choosing Ice Wall, with 2 advancement counters, gains 2", () => {
    const { before, s } = played();
    const after = choose(s, "ice-wall-1");
    expectStateDelta(before, after, { "corp.credits": 2, "corp.clicks": -1 });
  });

  it("choosing Enigma, with none, gains 0", () => {
    const { before, s } = played();
    const after = choose(s, "enigma-1");
    expectStateDelta(before, after, { "corp.clicks": -1 });
    expect(after.corp.credits).toBe(before.corp.credits);
    expect(after.corp.discardPile).toContain("commercialization-1");
  });

  it("control: with no ice installed it still plays, with no choice, and gains 0 (CR 1.15.2e)", () => {
    const s = newGame({ hq: ["commercialization"] });
    const before = snapshot(s);
    const after = play(s, "commercialization-1");
    expect(optionIds(after)).toEqual([]);
    expectStateDelta(before, after, { "corp.clicks": -1 });
    expect(after.corp.credits).toBe(before.corp.credits);
    expect(after.corp.discardPile).toContain("commercialization-1");
    expect(after.corp.hand).not.toContain("commercialization-1");
  });
});
