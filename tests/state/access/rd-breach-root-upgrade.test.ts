/**
 * A breach of R&D with an upgrade in R&D's root. Each card in the root is a
 * candidate (CR 7.4.1a); the random access limit, 1 by default (CR 7.3.5,
 * 7.3.5a), counts only the candidates chosen from the Corp's deck. So the
 * Runner accesses the upgrade and exactly one card from the top of R&D, in
 * either order, and once one R&D card is chosen no other card in R&D can
 * be a candidate (CR 7.4.4, 7.4.7a).
 *
 * R&D's top two cards are Hostile Takeovers, so each R&D card accessed is
 * stolen (CR 7.2.3) and shows in the Runner's score area. Every test sets
 * the game up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  startRun,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const GRID = "sansan-city-grid-1";
const TOP = "hostile-takeover-1";
const SECOND = "hostile-takeover-2";

/** The card ids `legalActions` offers the Runner to access now. */
function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

/**
 * Hedge Fund is drawn at the Corp's first turn, leaving two Hostile
 * Takeovers on top of R&D. With `grid`, the Corp installs SanSan City Grid
 * (unrezzed) in the root of R&D. Returns the state at the start of the
 * Runner's breach of R&D.
 */
function breachRd(grid: boolean): GameState {
  let s = newGame({
    hq: ["sansan-city-grid"],
    rd: ["hedge-fund", "hostile-takeover", "hostile-takeover"],
  });
  if (grid) s = corpInstall(s, GRID, { root: "rd" });
  s = endTurn(s);
  expect(s.corp.deck.slice(0, 2)).toEqual([TOP, SECOND]);
  return startRun(s, "rd", "breach", null);
}

/** Access the top card of R&D and steal it. */
function stealTop(s: GameState): GameState {
  s = act(s, { type: "access_card", cardId: TOP });
  return act(s, { type: "steal_agenda", cardId: TOP });
}

/** Access the grid and leave it. */
function leaveGrid(s: GameState): GameState {
  s = act(s, { type: "access_card", cardId: GRID });
  return act(s, { type: "finish_access" });
}

describe("an upgrade in R&D's root does not change the R&D access count (CR 7.3.5, 7.4.1a)", () => {
  it("with an upgrade in R&D's root, the Runner accesses the upgrade, then exactly 1 card from R&D (CR 7.3.5, 7.4.1a)", () => {
    let s = breachRd(true);
    expect([...accessOffers(s)].sort()).toEqual([GRID, TOP].sort());
    s = leaveGrid(s);
    expect(accessOffers(s)).toEqual([TOP]);
    s = stealTop(s);
    expect(accessOffers(s)).toEqual([]);
    expect(s.runner.scoreArea).toEqual([TOP]);
    expect(s.cards[SECOND]!.zone).toBe("corp:rd");
  });

  it("with an upgrade in R&D's root, the Runner accesses 1 card from R&D, then the upgrade, and no second R&D card (CR 7.3.5, 7.4.4)", () => {
    let s = breachRd(true);
    s = stealTop(s);
    expect(accessOffers(s)).toEqual([GRID]);
    s = leaveGrid(s);
    expect(accessOffers(s)).toEqual([]);
    expect(s.runner.scoreArea).toEqual([TOP]);
    expect(s.cards[SECOND]!.zone).toBe("corp:rd");
  });

  it("control: with no upgrade in R&D's root, the Runner accesses exactly 1 card from R&D (CR 7.3.5a)", () => {
    let s = breachRd(false);
    expect(accessOffers(s)).toEqual([TOP]);
    s = stealTop(s);
    expect(accessOffers(s)).toEqual([]);
    expect(s.runner.scoreArea).toEqual([TOP]);
    expect(s.cards[SECOND]!.zone).toBe("corp:rd");
  });
});
