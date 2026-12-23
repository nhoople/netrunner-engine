/**
 * Gang Sign: "Whenever the Corp scores an agenda, breach HQ. You cannot
 * access cards in the root of HQ during this breach." With two copies
 * installed, both abilities trigger on the one score. A breach that would
 * start while another is in progress takes place when the current breach
 * ends (CR 7.3.8), so the Runner breaches HQ twice, each breach with a
 * random access limit of 1 (CR 7.3.5a).
 *
 * HQ holds only Hostile Takeovers, so each card accessed there is stolen
 * (CR 7.2.3) and the Runner's score area counts the HQ accesses. Every
 * test sets the game up by legal actions (tests/helpers/game.ts).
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
  advance,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  score,
  toCorpAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * The Runner installs `gangSigns` copies of Gang Sign on their first turn;
 * on the Corp's second turn the Corp installs, advances twice and scores a
 * Hostile Takeover (advancement requirement 2). HQ then holds four Hostile
 * Takeovers and nothing else. Returns the state at the Runner's next
 * action, with every breach played: each access steals what it accesses.
 */
function scoreWithGangSigns(gangSigns: 1 | 2): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "hostile-takeover", "hostile-takeover"],
    rd: ["hostile-takeover", "hostile-takeover"],
    grip: Array<string>(gangSigns).fill("gang-sign"),
  });
  s = endTurn(s);
  for (let i = 1; i <= gangSigns; i++) s = runnerInstall(s, `gang-sign-${i}`);
  s = toCorpAction(s);
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = advance(s, "hostile-takeover-1");
  s = advance(s, "hostile-takeover-1");
  expect(s.corp.hand.length).toBe(4);
  expect(
    s.corp.hand.every((id) => s.cards[id]!.defId === "hostile-takeover"),
  ).toBe(true);
  s = score(s, "hostile-takeover-1");
  // The default Corp identity offers to add a card from Archives to HQ
  // when an agenda is scored; the Corp declines.
  if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
    s = act(s, { type: "choose_option", optionId: "decline" });
  }
  return endTurn(s);
}

describe("each Gang Sign gives its own breach of HQ (CR 7.3.8)", () => {
  it("with two Gang Signs, the Corp scoring an agenda gives the Runner two breaches of HQ, one access each (CR 7.3.8, 7.3.5a)", () => {
    const s = scoreWithGangSigns(2);
    expect(s.runner.scoreArea.length).toBe(2);
    expect(s.corp.hand.length).toBe(2);
  });

  it("control: with one Gang Sign, the Corp scoring an agenda gives the Runner one breach of HQ, one access (CR 7.3.5a)", () => {
    const s = scoreWithGangSigns(1);
    expect(s.runner.scoreArea.length).toBe(1);
    expect(s.corp.hand.length).toBe(3);
  });
});
