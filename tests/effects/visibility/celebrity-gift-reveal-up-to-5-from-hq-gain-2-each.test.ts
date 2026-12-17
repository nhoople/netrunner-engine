/**
 * Celebrity Gift: the Corp reveals up to 5 cards in HQ and gains 2 credits
 * for each card revealed. Expected values come from the printed text and
 * the Comprehensive Rules (v26.03) alone.
 *
 * - Celebrity Gift: "As an additional cost to play this operation, spend
 *   [click]. Reveal up to 5 cards in HQ. Gain 2[credit] for each card you
 *   revealed this way." Play cost 3.
 * - CR 1.21.3: "To reveal a card is to show its front face to all players,
 *   then return it to its previous state."
 * - CR 10.2.2a: hidden information includes "cards in HQ or R&D"; a card
 *   in HQ the Corp does not reveal stays hidden from the Runner.
 *
 * Set up by legal play: Celebrity Gift, Ice Wall and Hostile Takeover are
 * dealt to HQ and Hedge Fund is the Corp's first-turn draw; the Corp plays
 * Celebrity Gift with its first action (5 credits, 3 clicks).
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { engineIdView } from "../../helpers/seatView.js";
import { act, newGame, play, toCorpAction } from "../../helpers/game.js";

const GIFT = "celebrity-gift-1";
const HQ_AFTER_PLAY = ["ice-wall-1", "hostile-takeover-1", "hedge-fund-1"];

function revealsSince(before: GameState, after: GameState, viewer: Viewer) {
  const last = Math.max(
    0,
    ...getPublicView(before, viewer).reveals.map((r) => r.seq),
  );
  return getPublicView(after, viewer).reveals.filter((r) => r.seq > last);
}

function pickTitle(s: GameState, title: string): GameState {
  const found = (s.pendingChoice?.options ?? []).filter(
    (o) => o.label === title,
  );
  expect(found, title).toHaveLength(1);
  return act(s, { type: "choose_option", optionId: found[0]!.id });
}

/** The option that ends the picking: the one that names no card in HQ. */
function finish(s: GameState): GameState {
  const titles = HQ_AFTER_PLAY.map((id) => s.cards[id]!.title);
  const rest = s.pendingChoice!.options.filter(
    (o) => !titles.includes(o.label),
  );
  expect(rest).toHaveLength(1);
  return act(s, { type: "choose_option", optionId: rest[0]!.id });
}

function corpPlaysGift(): { start: GameState; s: GameState } {
  const start = newGame({
    hq: ["celebrity-gift", "ice-wall", "hostile-takeover"],
    rd: ["hedge-fund"],
  });
  expect([...start.corp.hand].sort()).toEqual([GIFT, ...HQ_AFTER_PLAY].sort());
  const s = play(start, GIFT);
  expect(s.corp.clicks).toBe(start.corp.clicks - 2);
  expect(s.corp.credits).toBe(start.corp.credits - 3);
  return { start, s };
}

describe("Celebrity Gift reveals up to 5 cards in HQ, gaining 2 credits for each (card text, CR 1.21.3, 10.2.2a)", () => {
  it("the Corp, not the Runner, picks among the cards in HQ, and the Runner's view names none of them", () => {
    const { s } = corpPlaysGift();
    expect(s.pendingChoice?.chooser).toBe("corp");
    const labels = s.pendingChoice!.options.map((o) => o.label);
    for (const title of ["Ice Wall", "Hostile Takeover", "Hedge Fund"]) {
      expect(labels).toContain(title);
    }
    const runnerView = JSON.stringify(engineIdView(s, "runner"));
    for (const title of ["Ice Wall", "Hostile Takeover", "Hedge Fund"]) {
      expect(runnerView).not.toContain(title);
    }
  });

  it("revealing Hostile Takeover and Hedge Fund shows those 2 to both seats, keeps them in HQ, gains 4 credits, and Ice Wall stays hidden from the Runner", () => {
    const { start, s: played } = corpPlaysGift();
    let s = pickTitle(played, "Hostile Takeover");
    s = pickTitle(s, "Hedge Fund");
    s = finish(s);
    expect(s.pendingChoice).toBeNull();
    for (const viewer of ["corp", "runner"] as const) {
      const titles = revealsSince(start, s, viewer).flatMap((r) =>
        r.cards.map((c) => c.title),
      );
      expect(titles.sort(), `${viewer}'s view`).toEqual([
        "Hedge Fund",
        "Hostile Takeover",
      ]);
      for (const r of revealsSince(start, s, viewer)) {
        expect(r.revealedBy).toBe("corp");
      }
    }
    expect([...s.corp.hand].sort()).toEqual([...HQ_AFTER_PLAY].sort());
    expect(s.corp.credits).toBe(start.corp.credits - 3 + 4);
    expect(JSON.stringify(engineIdView(s, "runner"))).not.toContain("Ice Wall");
    s = toCorpAction(s);
    expect(s.corp.credits).toBe(start.corp.credits - 3 + 4);
  });

  it("revealing all 3 cards in HQ gains 6 credits", () => {
    const { start, s: played } = corpPlaysGift();
    let s = pickTitle(played, "Ice Wall");
    s = pickTitle(s, "Hostile Takeover");
    s = pickTitle(s, "Hedge Fund");
    if (s.pendingChoice) s = finish(s);
    expect(s.pendingChoice).toBeNull();
    const titles = revealsSince(start, s, "runner").flatMap((r) =>
      r.cards.map((c) => c.title),
    );
    expect(titles.sort()).toEqual([
      "Hedge Fund",
      "Hostile Takeover",
      "Ice Wall",
    ]);
    expect(s.corp.credits).toBe(start.corp.credits - 3 + 6);
  });

  it("control: revealing no card shows nothing and gains nothing", () => {
    const { start, s: played } = corpPlaysGift();
    const s = finish(played);
    expect(s.pendingChoice).toBeNull();
    expect(revealsSince(start, s, "corp")).toEqual([]);
    expect(revealsSince(start, s, "runner")).toEqual([]);
    expect(s.corp.credits).toBe(start.corp.credits - 3);
  });
});
