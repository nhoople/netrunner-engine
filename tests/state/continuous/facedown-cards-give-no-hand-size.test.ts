/**
 * Facedown Runner cards give no hand size and are not copies of Origami
 * (CR 8.1.4a, 1.4.7, 5.5.3a).
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active."
 * - CR 1.4.7: copies of a card are counted "by name".
 * - Apex: Invasive Predator: "When your turn begins, you may install 1 card
 *   from your grip facedown."
 * - Brain Cage: "You get +3 maximum hand size. When you install this
 *   hardware, suffer 1 core damage."
 * - Origami: "Your maximum hand size is increased by 1 for each copy of
 *   Origami installed."
 * - T400 Memory Diamond: "+1[mu] You get +1 maximum hand size."
 *
 * Set up by legal actions only: Apex installs Brain Cage facedown as the
 * Runner's first turn begins and the Runner installs one Origami faceup;
 * Apex installs the other Origami facedown as the second turn begins and
 * the Runner installs T400 Memory Diamond, whose hand size makes the game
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
import type { GameState } from "../../../src/index.js";
import { act, endTurn, newGame, runnerInstall } from "../../helpers/game.js";
import { atRunnerAction, drive, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * From the Corp's action, take a credit with each Corp click and play on
 * to the Runner's turn; there Apex installs `cardId` from the grip
 * facedown, and play goes on to the Runner's first action.
 */
function apexInstallsFacedown(s: GameState, cardId: string): GameState {
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atRunnerAction);
  expect(s.pendingChoice?.sourceId).toBe("apex-invasive-predator-1");
  s = pick(s, "accept");
  s = pick(s, cardId);
  return drive(s, atRunnerAction);
}

describe("Facedown cards give no hand size and do not count as a copy of Origami (CR 8.1.4a, 1.4.7)", () => {
  it("facedown Brain Cage and Origami, faceup Origami and T400 Memory Diamond: no core damage, maximum hand size 7 (5 + 1 + 1) (CR 8.1.4a, 1.4.7, 5.5.3a)", () => {
    let s = newGame({
      runnerIdentity: "apex-invasive-predator",
      grip: ["brain-cage", "origami", "origami", "t400-memory-diamond"],
    });

    // Runner turn 1: Brain Cage facedown, then one Origami faceup.
    s = apexInstallsFacedown(s, "brain-cage-1");
    expect(s.cards["brain-cage-1"]!.zone).toBe("runner:installed");
    expect(s.cards["brain-cage-1"]!.faceup).toBe(false);
    // A facedown card has no abilities: Brain Cage's install damage does not happen.
    expect(s.runner.coreDamage).toBe(0);
    s = runnerInstall(s, "origami-1");
    s = endTurn(s);

    // Runner turn 2: the other Origami facedown, then T400 Memory Diamond.
    s = apexInstallsFacedown(s, "origami-2");
    expect(s.cards["origami-2"]!.zone).toBe("runner:installed");
    expect(s.cards["origami-2"]!.faceup).toBe(false);
    s = runnerInstall(s, "t400-memory-diamond-1");

    expect(s.cards["origami-1"]!.faceup).toBe(true);
    expect(s.cards["t400-memory-diamond-1"]!.zone).toBe("runner:installed");
    expect(s.runner.coreDamage).toBe(0);
    const runnerSeat = getPublicView(s, "runner").self;
    expect(runnerSeat.coreDamage).toBe(0);
    expect(runnerSeat.maxHandSize).toBe(7);
    expect(getPublicView(s, "corp").opponent.maxHandSize).toBe(7);
  });
});
