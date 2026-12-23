/**
 * Origami counts only copies of Origami, with Public Sympathy installed
 * before it and Brain Cage after it (CR 5.5.3a, 5.5.3b, 9.12.1a).
 *
 * - CR 5.5.3a: "Players begin the game with a maximum hand size of five
 *   cards."
 * - CR 5.5.3b: "Each point of core damage the Runner suffers permanently
 *   reduces their maximum hand size by 1 card."
 * - CR 9.12.1a: set effects first, then "each effect that increases the
 *   value", then each effect that lowers it.
 * - Public Sympathy: "Your maximum hand size is increased by 2."
 * - Origami: "Your maximum hand size is increased by 1 for each copy of
 *   Origami installed."
 * - Brain Cage: "You get +3 maximum hand size. When you install this
 *   hardware, suffer 1 core damage."
 *
 * Set up by legal actions only (tests/helpers/game.ts): the Runner's first
 * turn installs the three cards from the grip in that order. The hand size
 * is read after Brain Cage's install, whose core damage makes the game
 * work the hand size out again.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import { endTurn, newGame, runnerInstall } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("Origami counts only Origami, with another hand-size card installed before it (CR 5.5.3b, 9.12.1a)", () => {
  it("Public Sympathy, then one Origami, then Brain Cage: 1 core damage, 2 credits left, maximum hand size 10 (5 - 1 + 2 + 1 + 3) (CR 5.5.3a, 5.5.3b, 9.12.1a)", () => {
    let s = newGame({ grip: ["public-sympathy", "origami", "brain-cage"] });
    s = endTurn(s);
    expect(s.activeSide).toBe("runner");
    expect(s.runner.credits).toBe(5);
    expect(s.runner.clicks).toBe(4);

    s = runnerInstall(s, "public-sympathy-1");
    s = runnerInstall(s, "origami-1");
    s = runnerInstall(s, "brain-cage-1");

    expect(s.runner.coreDamage).toBe(1);
    expect(s.runner.credits).toBe(2);
    expect(s.runner.clicks).toBe(1);
    for (const id of ["public-sympathy-1", "origami-1", "brain-cage-1"]) {
      expect(s.cards[id]!.zone).toBe("runner:installed");
      expect(s.cards[id]!.faceup).toBe(true);
    }
    const runnerSeat = getPublicView(s, "runner").self;
    expect(runnerSeat.coreDamage).toBe(1);
    expect(runnerSeat.maxHandSize).toBe(10);
    expect(getPublicView(s, "corp").opponent.maxHandSize).toBe(10);
  });
});
