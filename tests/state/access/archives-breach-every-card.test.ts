/**
 * A breach of Archives has no random access limit: the limit applies only
 * to HQ and R&D (CR 7.3.5), every card in the Corp's discard pile is a
 * candidate (CR 7.4.1d), and the Runner accesses candidates until none is
 * left (CR 7.3.4). A card that enters the discard pile during the breach
 * becomes a candidate (CR 7.4.6d), as the example under CR 7.4.5 shows
 * with an upgrade trashed from the root of Archives.
 *
 * The Corp's discard pile is filled the way a game fills it: the Corp ends
 * its turn over its hand size and discards Hostile Takeovers (CR 5.5.4).
 * Every test sets the game up by legal actions (tests/helpers/game.ts).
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
  passRun,
  startRun,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const GRID = "sansan-city-grid-1";

/** The card ids `legalActions` offers the Runner to access now. */
function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

/**
 * HQ dealt 7 Hostile Takeovers and the Corp draws an eighth: the Corp
 * ends its first turn 3 over its maximum hand size of 5 and discards 3 of
 * them to Archives. Returns the state at the Runner's first action.
 */
function threeAgendasInArchives(): GameState {
  let s = newGame({
    hq: Array<string>(7).fill("hostile-takeover"),
    rd: ["hostile-takeover"],
  });
  s = endTurn(s);
  expect(s.corp.discardPile.length).toBe(3);
  return s;
}

describe("a breach of Archives accesses every card in Archives (CR 7.3.5, 7.4.1d)", () => {
  it("breaching Archives with 3 agendas in it, the Runner accesses and steals all 3 (CR 7.3.4, 7.3.5, 7.4.1d)", () => {
    let s = threeAgendasInArchives();
    const discarded = [...s.corp.discardPile];
    s = passRun(startRun(s, "archives", "breach", null));
    expect(s.run).toBeNull();
    expect([...s.runner.scoreArea].sort()).toEqual([...discarded].sort());
  });

  it("control: breaching HQ in the same game, the Runner accesses only 1 card, its random access limit (CR 7.3.5a)", () => {
    let s = threeAgendasInArchives();
    s = passRun(startRun(s, "hq", "breach", null));
    expect(s.run).toBeNull();
    expect(s.runner.scoreArea.length).toBe(1);
  });
});

describe("a card entering Archives during its breach becomes a candidate (CR 7.4.6d, 7.4.5)", () => {
  /**
   * SanSan City Grid installed unrezzed in the root of Archives on the
   * Corp's first turn, 2 Hostile Takeovers discarded to Archives at its end.
   * Returns the state at the start of the Runner's breach of Archives.
   */
  function breachArchivesWithGrid(): GameState {
    let s = newGame({
      hq: ["sansan-city-grid", ...Array<string>(6).fill("hostile-takeover")],
      rd: ["hostile-takeover"],
    });
    s = corpInstall(s, GRID, { root: "archives" });
    s = endTurn(s);
    expect(s.corp.discardPile.length).toBe(2);
    // The Runner starts with 5 credits: the grid's trash cost.
    expect(s.runner.credits).toBe(5);
    return startRun(s, "archives", "breach", null);
  }

  it("an upgrade the Runner trashes from the root of Archives during the breach is then a candidate in Archives (CR 7.4.6d, 7.4.5)", () => {
    let s = breachArchivesWithGrid();
    s = act(s, { type: "access_card", cardId: GRID });
    s = act(s, { type: "trash_accessed", cardId: GRID });
    expect(s.cards[GRID]!.zone).toBe("corp:archives");
    expect(s.run).not.toBeNull();
    expect(accessOffers(s)).toContain(GRID);
  });

  it("control: an upgrade the Runner accesses and leaves in the root of Archives is not a candidate again (CR 7.4.3)", () => {
    let s = breachArchivesWithGrid();
    s = act(s, { type: "access_card", cardId: GRID });
    s = act(s, { type: "finish_access" });
    expect(s.cards[GRID]!.zone).toBe("server:archives:root");
    expect(s.run).not.toBeNull();
    expect(accessOffers(s)).not.toContain(GRID);
    expect(accessOffers(s).length).toBe(2);
  });
});
