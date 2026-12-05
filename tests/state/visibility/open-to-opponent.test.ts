/**
 * What one player sees of the other's cards, outside the seat view.
 *
 * `openToOpponent` decides whether a pick among cards is hidden from the
 * other player. A card faceup where both players can see it (set aside
 * faceup, hosted faceup, scored) is open to both (CR 10.2.3a, 10.2.3b); a
 * facedown hosted card is not (CR 10.2.2a).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { openToOpponent } from "../../../src/effects/triggers/chooseCards.js";
import { hostCard, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

function board(): GameState {
  return createInitialState();
}

describe("a card both players see is open to the other player (CR 10.2.3a, 10.2.3b)", () => {
  it("a faceup set-aside card is open to the other player, and a facedown one is not", () => {
    const s = board();
    putCard(s, "pad-campaign", "corp:set-aside", { id: "up" }).faceup = true;
    putCard(s, "pad-campaign", "corp:set-aside", { id: "down" }).faceup = false;
    expect(openToOpponent(s, "up")).toBe(true);
    expect(openToOpponent(s, "down")).toBe(false);
  });

  it("a faceup hosted card is open to the other player, and a facedown hosted card is not (CR 10.2.2a)", () => {
    const s = board();
    putCard(s, "ice-wall", "server:hq:ice", { id: "host" });
    hostCard(s, "sure-gamble", "host", { id: "up", faceup: true });
    hostCard(s, "sure-gamble", "host", { id: "down", faceup: false });
    expect(openToOpponent(s, "up")).toBe(true);
    expect(openToOpponent(s, "down")).toBe(false);
  });

  it("an agenda in a score area is open to the other player", () => {
    const s = board();
    putCard(s, "hostile-takeover", "corp:score", { id: "scored" }).faceup =
      true;
    expect(openToOpponent(s, "scored")).toBe(true);
  });

  it("a card in HQ stays hidden from the other player (CR 10.2.2a)", () => {
    const s = board();
    putCard(s, "pad-campaign", "corp:hq", { id: "in-hq" });
    expect(openToOpponent(s, "in-hq")).toBe(false);
  });

  it("a card in HQ being revealed is open to the other player (CR 1.21.3)", () => {
    const s = board();
    putCard(s, "pad-campaign", "corp:hq", { id: "shown" }).revealing = true;
    expect(openToOpponent(s, "shown")).toBe(true);
  });
});
