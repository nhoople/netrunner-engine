/**
 * Dividends (CR 10.13) resolved a second time by 24/7 News Cycle, whose
 * printed text is "Resolve the 'when scored' ability on an agenda in your
 * score area." The ability "is marked pending as though the stipulation of
 * that class had occurred" (CR 9.6.14d), and it "checks its source agenda's
 * advancement requirement and number of hosted advancement counters at the
 * time that agenda began to be scored" (CR 10.13.2).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  corpInstall,
  newGame,
  play,
  score,
  takeOffer,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

const OFF_THE_BOOKS = "off-the-books-1";

/** Off the Books scored with `counters` advancement counters, then 24/7 News Cycle for it. */
function agendaCounters(counters: number): { scored: number; again: number } {
  let s: GameState = newGame({
    corpIdentity: "the-syndicate-profit-over-principle",
    hq: ["off-the-books", "24-7-news-cycle"],
    rd: Array<string>(12).fill("hedge-fund"),
  });
  putCard(s, "hostile-takeover", "corp:score", { id: "hostile-takeover-1" });
  s = corpInstall(s, OFF_THE_BOOKS, "new");
  // How the counters were placed does not matter here.
  s.cards[OFF_THE_BOOKS]!.advancementCounters = counters;
  s = score(s, OFF_THE_BOOKS);
  const hosted = (x: GameState) => x.cards[OFF_THE_BOOKS]!.agendaCounters ?? 0;
  const scored = hosted(s);
  s = play(toCorpAction(s), "24-7-news-cycle-1");
  s = takeOffer(s, "Forfeit Hostile Takeover");
  s = takeOffer(s, "Resolve when-scored on Off the Books");
  return { scored, again: hosted(s) };
}

describe("24/7 News Cycle resolves a dividends ability again (CR 9.6.14d, 10.13.2)", () => {
  it("Off the Books scored with 2 counters past its requirement has 2 agenda counters, then 4", () => {
    expect(agendaCounters(5)).toEqual({ scored: 2, again: 4 });
  });

  it("control: scored with none past its requirement, it has none either time", () => {
    expect(agendaCounters(3)).toEqual({ scored: 0, again: 0 });
  });
});
