/**
 * TL-rulings batch e: Haas-Bioroid: Precision Design's maximum hand size.
 * Expected values come from the rules and the printed text only:
 *
 * - Haas-Bioroid: Precision Design: "You get +1 maximum hand size."
 * - Haas-Bioroid: Engineering the Future: "The first time you install a
 *   card each turn, gain 1[credit]." (no hand size change: the control).
 * - CR 5.5.3a: "Players begin the game with a maximum hand size of five
 *   cards." CR 5.5.3b: "Other abilities can modify a player's maximum hand
 *   size directly."
 * - CR 5.5.4b: "If the number of cards in the active player's hand is less
 *   than or equal to their maximum hand size, nothing else happens in this
 *   step." CR 5.5.4c: if greater, "they discard a number of cards from
 *   their hand equal to the difference."
 * - CR 10.2.3a: a player's maximum hand size is not hidden, so every seat
 *   may see it.
 *
 * The Corp draws 1 card at turn 1, so `hedgeFunds` Hedge Funds dealt into
 * HQ leave it `hedgeFunds + 1` cards at the end of its turn (it takes
 * credits with its clicks and plays nothing).
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { endTurn, newGame } from "../../helpers/game.js";

const PRECISION_DESIGN = "haas-bioroid-precision-design";
const ENGINEERING_THE_FUTURE = "haas-bioroid-engineering-the-future";

function endTurnWith(
  identity: string,
  hedgeFunds: number,
): { before: GameState; after: GameState } {
  const before = newGame({
    corpIdentity: identity,
    hq: Array.from({ length: hedgeFunds }, () => "hedge-fund"),
  });
  return { before, after: endTurn(before) };
}

/** The Corp's maximum hand size in each seat's view (a spectator's `self` is the Corp). */
function viewedMaxHandSize(s: GameState): number[] {
  return [
    getPublicView(s, "corp").self.maxHandSize,
    getPublicView(s, "runner").opponent.maxHandSize,
    getPublicView(s, "spectator").self.maxHandSize,
  ];
}

describe("Haas-Bioroid: Precision Design gives the Corp a maximum hand size of 6 (CR 5.5.3, 5.5.4)", () => {
  it("control: with Engineering the Future, 6 cards in HQ at the end of the Corp's turn: it discards 1 and keeps 5, and every seat sees a maximum hand size of 5 (CR 5.5.3a, 5.5.4c)", () => {
    const { before, after } = endTurnWith(ENGINEERING_THE_FUTURE, 5);
    expect(before.corp.hand).toHaveLength(6);
    expect(after.corp.discardPile).toHaveLength(1);
    expect(after.corp.hand).toHaveLength(5);
    expect(viewedMaxHandSize(after)).toEqual([5, 5, 5]);
  });

  // TL-rulings finding: with Precision Design as its identity, the Corp's
  // maximum hand size is still 5: it discards from 6 cards to 5, and every
  // seat's view shows 5; filed, area 11, CR 5.5.3b
  it.skip("with 6 cards in HQ at the end of its turn, the Corp discards nothing, and the Corp's, the Runner's and the spectator's views show a maximum hand size of 6 (CR 5.5.3b, 5.5.4b, 10.2.3a; filed, area 11)", () => {
    const { before, after } = endTurnWith(PRECISION_DESIGN, 5);
    expect(before.corp.hand).toHaveLength(6);
    expect(after.corp.discardPile).toHaveLength(0);
    expect(after.corp.hand).toHaveLength(6);
    expect(viewedMaxHandSize(after)).toEqual([6, 6, 6]);
  });

  // TL-rulings finding: the same as above: with 7 cards the Corp discards
  // 2, to 5, not 1; filed, area 11, CR 5.5.3b, 5.5.4c
  it.skip("with 7 cards in HQ at the end of its turn, the Corp discards 1 and keeps 6 (CR 5.5.3b, 5.5.4c; filed, area 11)", () => {
    const { before, after } = endTurnWith(PRECISION_DESIGN, 6);
    expect(before.corp.hand).toHaveLength(7);
    expect(after.corp.discardPile).toHaveLength(1);
    expect(after.corp.hand).toHaveLength(6);
  });
});
