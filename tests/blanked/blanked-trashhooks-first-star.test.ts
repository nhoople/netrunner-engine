/**
 * Blanked Reaver and Hostile Infrastructure do nothing when a card is
 * trashed (CR 9.12.1d). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), trashes a card with the card as printed and then
 * blanked (`unblankedThenBlanked`), and checks what a player sees: cards
 * drawn, or cards lost to damage.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("blanked trash triggers (CR 9.12.1d)", () => {
  it("Reaver: the first time the Runner trashes an installed card each turn they draw 1 card, and nothing once Reaver is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          grip: ["reaver", "sports-hopper"],
          stack: [
            "sure-gamble",
            "sure-gamble",
            "sure-gamble",
            "sure-gamble",
            "sure-gamble",
          ],
        });
        s = endTurn(s);
        s = runnerInstall(s, "reaver-1");
        return runnerInstall(s, "sports-hopper-1");
      },
      "reaver-1",
      // Sports Hopper: "[trash]: Draw 3 cards." The Runner trashes their
      // installed Sports Hopper.
      (s) =>
        act(s, {
          type: "use_paid_ability",
          cardId: "sports-hopper-1",
          abilityId: s.cards["sports-hopper-1"]!.paidAbilities![0]!.id,
        }),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.runner.discardPile).toContain("sports-hopper-1");
    }
    expect(unblanked.after.runner.hand).toHaveLength(
      unblanked.before.runner.hand.length + 3 + 1,
    );
    expect(blanked.after.runner.hand).toHaveLength(
      blanked.before.runner.hand.length + 3,
    );
  });

  it("Hostile Infrastructure: when the Runner trashes a Corp card the Corp does 1 net damage, and nothing once Hostile Infrastructure is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["hostile-infrastructure", "pad-campaign"],
          grip: ["sure-gamble", "sure-gamble"],
        });
        s = corpInstall(s, "hostile-infrastructure-1", "new");
        s = corpInstall(s, "pad-campaign-1", "new");
        s = rez(s, "hostile-infrastructure-1");
        return endTurn(s);
      },
      "hostile-infrastructure-1",
      // The Runner accesses PAD Campaign in its own server and pays its
      // trash cost, 4.
      (s) => {
        s = startRun(s, serverOf(s, "pad-campaign-1"), "breach", null);
        s = act(s, { type: "access_card", cardId: "pad-campaign-1" });
        return act(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
      },
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.corp.discardPile).toContain("pad-campaign-1");
    }
    // Net damage trashes a random card from the grip (CR 10.4.2a).
    expect(unblanked.after.runner.hand).toHaveLength(
      unblanked.before.runner.hand.length - 1,
    );
    expect(unblanked.after.runner.discardPile).toHaveLength(
      unblanked.before.runner.discardPile.length + 1,
    );
    expect(blanked.after.runner.hand).toEqual(blanked.before.runner.hand);
    expect(blanked.after.runner.discardPile).toEqual(
      blanked.before.runner.discardPile,
    );
  });
});
