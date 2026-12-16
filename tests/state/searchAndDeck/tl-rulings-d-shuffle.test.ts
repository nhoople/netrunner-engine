/**
 * TL-rulings batch d, item 13: R&D is shuffled as soon as a search of it is
 * complete, before the found card is installed, played or added to HQ.
 *
 * CR 8.7.3: "Once a search through a deck is complete, whether or not any
 * cards are found, the deck must be immediately reshuffled before continuing
 * to resolve any remaining effects from the ability that initiated the
 * search. The shuffling takes precedence over anything that would be done
 * with the found card(s) ..."
 *
 * Each test stops at the first choice after the search, while the found
 * card is still waiting, and compares the order of the rest of R&D with its
 * order before the search. R&D holds a dozen cards, so a shuffle that leaves
 * the order unchanged is not a practical outcome.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  score,
  toCorpAction,
} from "../../helpers/game.js";
import { drive, pick } from "../../rulings/rulings-helpers.js";

const RD = [
  "hedge-fund",
  "hedge-fund",
  "raman-rai",
  "pad-campaign",
  "tollbooth",
  "kakurenbo",
  "casting-call",
  "jinja-city-grid",
  "enigma",
  "ice-wall",
];

/** R&D's order, leaving out the found card. */
const rest = (s: GameState, found: string) =>
  s.corp.deck.filter((id) => id !== found);

describe("R&D is shuffled before the found card is used (CR 8.7.3)", () => {
  it("Secure and Protect: R&D is shuffled before the found ice is installed", () => {
    let s = newGame({ hq: ["secure-and-protect"], rd: RD });
    const before = rest(s, "ice-wall-1");
    s = play(s, "secure-and-protect-1");
    s = pick(s, "ice-wall-1");
    // The ice is not installed yet: the Corp is choosing its server.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.cards["ice-wall-1"]!.zone).not.toMatch(/^server:/);
    expect(rest(s, "ice-wall-1")).not.toEqual(before);
  });

  it("Mumbad City Hall: R&D is shuffled before the found alliance card is installed, though the card prints 'Shuffle R&D' last", () => {
    let s = newGame({ hq: ["mumbad-city-hall"], rd: RD });
    s = corpInstall(s, "mumbad-city-hall-1", "new");
    s = rez(s, "mumbad-city-hall-1");
    const before = rest(s, "raman-rai-1");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "mumbad-city-hall-1",
      abilityId: "mumbad-city-hall-alliance",
    });
    s = pick(s, "raman-rai-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.cards["raman-rai-1"]!.zone).not.toMatch(/^server:/);
    expect(rest(s, "raman-rai-1")).not.toEqual(before);
  });

  it("Off the Books: R&D is shuffled before the Corp chooses to install the found card or add it to HQ", () => {
    let s = newGame({ hq: ["off-the-books"], rd: RD });
    // Four advances cost 4; how the Corp got the credits is not the point.
    s.corp.credits = 10;
    s = corpInstall(s, "off-the-books-1", "new");
    s = advance(s, "off-the-books-1");
    s = advance(s, "off-the-books-1");
    s = toCorpAction(endTurn(s));
    s = advance(s, "off-the-books-1");
    s = advance(s, "off-the-books-1");
    // 4 counters on a 3: Dividends 1 puts 1 agenda counter on it.
    s = score(s, "off-the-books-1");
    // The default Corp identity offers a choice on scoring; the Corp declines.
    if (s.pendingChoice) s = pick(s, "decline");
    // The last click, then to the end of the discard phase.
    s = act(s, { type: "basic_gain_credit" });
    s = drive(s, () => false);
    s = pick(s, "search");
    const before = rest(s, "jinja-city-grid-1");
    s = pick(s, "jinja-city-grid-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.cards["jinja-city-grid-1"]!.zone).not.toMatch(/^server:/);
    expect(s.corp.hand).not.toContain("jinja-city-grid-1");
    expect(rest(s, "jinja-city-grid-1")).not.toEqual(before);
  });
});
