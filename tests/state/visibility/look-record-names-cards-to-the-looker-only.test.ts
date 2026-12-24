/**
 * The record of a look, in each seat's view.
 *
 * CR 1.21.2: a player looking at a card sees its front face, "without
 * showing it to the other player if it is not normally visible to that
 * player." So the player who looked may have the cards named, and the other
 * player may not (CR 10.2.2a).
 *
 * Precognition: "Look at the top 5 cards of R&D and arrange them in any
 * order." Express Delivery: "Look at the top 4 cards of your stack and add 1
 * of those cards to your grip. Shuffle your stack."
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
import { endTurn, newGame, play, toRunnerAction } from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const CASES = [
  {
    card: "Precognition",
    looker: "corp" as const,
    others: ["runner", "spectator"] as const,
    looked: [
      "Ice Wall",
      "Hedge Fund",
      "Tollbooth",
      "PAD Campaign",
      "Adonis Campaign",
    ],
    look: (): GameState =>
      play(
        newGame({
          hq: ["precognition"],
          rd: [
            // The Corp's mandatory draw takes Enigma (CR 5.6.2).
            "enigma",
            "ice-wall",
            "hedge-fund",
            "tollbooth",
            "pad-campaign",
            "adonis-campaign",
            "rototurret",
          ],
        }),
        "precognition-1",
      ),
  },
  {
    card: "Express Delivery",
    looker: "runner" as const,
    others: ["corp", "spectator"] as const,
    looked: ["Sure Gamble", "Diesel", "Corroder", "Gordian Blade"],
    look: (): GameState =>
      play(
        toRunnerAction(
          endTurn(
            newGame({
              grip: ["express-delivery"],
              stack: [
                "sure-gamble",
                "diesel",
                "corroder",
                "gordian-blade",
                "ninja",
              ],
            }),
          ),
        ),
        "express-delivery-1",
      ),
  },
];

describe.each(CASES)("$card: the $looker looks at the top of a deck", (c) => {
  it.skip("the looker's own record names the source, the looker and every card (filed, area 13, CR 1.21.2)", () => {
    const looks = getPublicView(c.look(), c.looker).looks;
    expect(looks).toHaveLength(1);
    expect(looks[0]!.by).toBe(c.looker);
    expect(looks[0]!.sourceTitle).toBe(c.card);
    expect(anyOrder(looks[0]!.cards.map((card) => card.title))).toEqual(
      anyOrder(c.looked),
    );
  });

  it.skip("the other player's and a spectator's view of the look names none of the cards (filed, area 13, CR 1.21.2, 10.2.2a)", () => {
    const s = c.look();
    for (const viewer of c.others) {
      const looks = JSON.stringify(getPublicView(s, viewer).looks);
      for (const title of c.looked) {
        expect(looks, `${viewer}: ${title}`).not.toContain(title);
      }
    }
  });
});
