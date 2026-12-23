/**
 * By Any Means: "For the remainder of the turn, whenever you access a card
 * not in Archives, trash it and suffer 1 meat damage." The instruction has
 * no "if able", so as much of it as possible is carried out (CR 1.2.4):
 * when the accessed card cannot be trashed, the Runner still suffers the
 * 1 meat damage.
 *
 * The trash is stopped with Vertigo: "When the Runner passes this ice, if
 * they have no [click] remaining, they cannot steal or trash Corp cards for
 * the remainder of this run." The Runner plays By Any Means as their first
 * click, and either spends every click before running HQ past Vertigo (no
 * trash) or keeps clicks (the control). Every test sets the game up by
 * legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  startRun,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HEDGE = "hedge-fund-1";

/**
 * Vertigo protecting HQ, Hedge Fund in HQ. The Runner plays By Any Means as
 * their first click, takes `credits` credits with the next clicks, runs HQ
 * (the Corp rezzes Vertigo) and reaches the breach.
 */
function breachHqWithByAnyMeans(credits: number): GameState {
  let s = newGame({
    hq: ["vertigo", "hedge-fund"],
    grip: ["by-any-means", "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, "vertigo-1", { ice: "hq" });
  s = endTurn(s);
  s = play(s, "by-any-means-1");
  for (let i = 0; i < credits; i++) s = act(s, { type: "basic_gain_credit" });
  return startRun(s, "hq", "breach", null, { rez: ["vertigo-1"] });
}

describe("By Any Means does as much as possible (CR 1.2.4)", () => {
  it("By Any Means: an accessed card the Runner cannot trash stays in HQ and the Runner still suffers 1 meat damage (CR 1.2.4)", () => {
    // Clicks: By Any Means, 2 credits, the run: none left as Vertigo is passed.
    let s = breachHqWithByAnyMeans(2);
    expect(s.runner.clicks).toBe(0);
    const before = s;
    s = accessFromHq(s, HEDGE);
    if (s.run) s = act(s, { type: "finish_access" });
    // Vertigo: the Runner cannot trash Corp cards this run.
    expect(s.cards[HEDGE]!.zone).toBe("corp:hq");
    // 1 meat damage: 1 random card from the grip to the heap (CR 10.4).
    expect(s.runner.hand.length).toBe(before.runner.hand.length - 1);
    expect(s.runner.discardPile.length).toBe(
      before.runner.discardPile.length + 1,
    );
  });

  it("control: with a click left as Vertigo is passed, By Any Means trashes the accessed card and the Runner suffers 1 meat damage (CR 1.2.4)", () => {
    // Clicks: By Any Means, the run: 2 left, 1 lost to Vertigo's subroutine.
    let s = breachHqWithByAnyMeans(0);
    expect(s.runner.clicks).toBeGreaterThan(0);
    const before = s;
    s = accessFromHq(s, HEDGE);
    if (s.run) s = act(s, { type: "finish_access" });
    expect(s.cards[HEDGE]!.zone).toBe("corp:archives");
    expect(s.runner.hand.length).toBe(before.runner.hand.length - 1);
    expect(s.runner.discardPile.length).toBe(
      before.runner.discardPile.length + 1,
    );
  });
});
