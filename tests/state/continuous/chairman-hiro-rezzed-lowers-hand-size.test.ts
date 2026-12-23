/**
 * A rezzed Chairman Hiro gives the Runner -2 maximum hand size; an
 * unrezzed one gives nothing (CR 3.3.2, 9.12.1a).
 *
 * - CR 3.3.2: assets "are installed unrezzed and remain inactive until the
 *   Corp rezzes them by paying their rez costs".
 * - CR 9.12.1a: increases are applied, then decreases.
 * - Chairman Hiro: an asset, rez cost 2. "The Runner gets -2 maximum hand
 *   size."
 * - Public Sympathy: "Your maximum hand size is increased by 2."
 *
 * Set up by legal actions only: the Corp installs Chairman Hiro in a new
 * remote server on its first turn and rezzes it (or not), and the Runner
 * installs Public Sympathy on their first turn, which makes the game work
 * the hand size out again.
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
import {
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HIRO = "chairman-hiro-1";

function afterPublicSympathy(rezHiro: boolean): GameState {
  let s = newGame({ hq: ["chairman-hiro"], grip: ["public-sympathy"] });
  s = corpInstall(s, HIRO, "new");
  expect(serverOf(s, HIRO)).toMatch(/^remote-/);
  if (rezHiro) {
    s = rez(s, HIRO);
    expect(s.corp.credits).toBe(3);
  }
  expect(s.cards[HIRO]!.rezzed).toBe(rezHiro);
  s = endTurn(s);
  s = runnerInstall(s, "public-sympathy-1");
  expect(s.runner.credits).toBe(3);
  expect(s.cards[HIRO]!.rezzed).toBe(rezHiro);
  return s;
}

function maxHandSize(s: GameState): number {
  const seen = getPublicView(s, "runner").self.maxHandSize;
  expect(getPublicView(s, "corp").opponent.maxHandSize).toBe(seen);
  return seen;
}

describe("A rezzed Chairman Hiro lowers the Runner's maximum hand size; an unrezzed one does not (CR 3.3.2, 9.12.1a)", () => {
  it("rezzed Chairman Hiro and Public Sympathy: maximum hand size 5 (5 + 2 - 2) (CR 3.3.2, 9.12.1a)", () => {
    expect(maxHandSize(afterPublicSympathy(true))).toBe(5);
  });

  it("control: unrezzed Chairman Hiro is inactive, Public Sympathy gives maximum hand size 7 (5 + 2) (CR 3.3.2)", () => {
    expect(maxHandSize(afterPublicSympathy(false))).toBe(7);
  });
});
