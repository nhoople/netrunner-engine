/**
 * The timing walk (CR audit tool 1.15) in the saved-decklist playouts (Standard and Startup tournament lists, NSG sample decks). See
 * tests/playout/timing-walk-suite.ts.
 */
import { beforeAll, describe, it } from "vitest";
import { cardsDataPresent, crDataPresent } from "../../src/index.js";
import { TIMING_WALK_GROUPS, checkTimingWalk } from "./timing-walk-suite.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
});

describe("timing walk in the seeded playouts (CR audit tool 1.15)", () => {
  it("every turn, run, breach and access in the saved-decklist playouts (Standard and Startup tournament lists, NSG sample decks) follows the chapter 11 charts (CR 5.6, 5.7, 6.9, 7.2, 7.3.4, 9.2.7)", () => {
    checkTimingWalk(TIMING_WALK_GROUPS.decklists);
  }, 300_000);
});
