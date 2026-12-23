/**
 * With two copies of Origami installed the Runner's maximum hand size is
 * 9, and the Runner discards down to exactly 9 at the end of their turn
 * (CR 9.12.1a, 5.5.3a, 5.5.4c).
 *
 * - Origami: "Your maximum hand size is increased by 1 for each copy of
 *   Origami installed." Each installed copy has this ability, so with two
 *   copies installed each one increases the hand size by 2.
 * - CR 9.12.1a: "applying each effect that increases the value": both
 *   increases apply, 5 + 2 + 2 = 9.
 * - CR 5.5.3a: the maximum hand size starts at 5.
 * - CR 5.5.4c: "If the number of cards in the active player's hand is
 *   greater than their maximum hand size, they discard a number of cards
 *   from their hand equal to the difference."
 *
 * Set up by legal actions only: the Runner's first turn installs both
 * copies of Origami from the grip, and the game builder ends the turn with
 * 11 cards in the grip, discarding the cards last added to it.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import { endTurn, newGame, runnerInstall } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Cards that change no hand size, at most 3 copies of each (CR 1.4.7). */
const FILLER = [
  "sure-gamble",
  "sure-gamble",
  "sure-gamble",
  "easy-mark",
  "easy-mark",
  "easy-mark",
  "dirty-laundry",
  "dirty-laundry",
  "dirty-laundry",
  "diesel",
];

describe("Two copies of Origami give maximum hand size 9 (CR 9.12.1a)", () => {
  it.skip("with two Origami installed and 11 cards in the grip, the Runner discards 2 at the end of the turn, down to exactly 9 (CR 9.12.1a, 5.5.4c; filed, area 10)", () => {
    let s = newGame({ grip: ["origami", "origami", ...FILLER] });
    s = endTurn(s);
    s = runnerInstall(s, "origami-1");
    s = runnerInstall(s, "origami-2");
    expect(s.cards["origami-1"]!.zone).toBe("runner:installed");
    expect(s.cards["origami-2"]!.zone).toBe("runner:installed");
    expect(s.runner.hand).toHaveLength(11);
    expect(s.runner.discardPile).toEqual([]);

    s = endTurn(s);
    expect(s.activeSide).toBe("corp");
    expect(s.runner.hand).toHaveLength(9);
    expect(s.runner.discardPile).toHaveLength(2);
  });
});
