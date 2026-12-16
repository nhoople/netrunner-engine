/**
 * TL-rulings batch d, item 1: where a played operation is while it
 * resolves, and where one that removes itself from the game ends.
 *
 * CR 8.6.7a: "Place the card faceup into the play area." CR 8.6.7f:
 * "Resolve the play abilities of the card." CR 8.6.7g: "Trash the card if
 * applicable." CR 8.6.6a: "If the played card is no longer in the play area
 * when step 8.6.7g is reached, it is not trashed." (Example: Ashen Epilogue,
 * whose last ability removes it from the game.)
 *
 * Kakurenbo prints: "Trash any number of cards from HQ. Turn all cards in
 * Archives facedown. You may install 1 card from Archives ... Remove this
 * operation from the game."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../src/index.js";
import { newGame, play } from "../helpers/game.js";
import { engineIdView } from "../helpers/seatView.js";
import { drive, atCorpAction, pick } from "../rulings/rulings-helpers.js";

/**
 * Where the seats see `id`: in Archives (the Corp's own view, which shows
 * facedown cards there too) or in the play area (the Runner's view).
 */
function seen(s: GameState, id: string) {
  return {
    inArchives: engineIdView(s, "corp").self.discardPile.includes(id),
    inPlayArea: engineIdView(s, "runner").opponent.playArea.some(
      (c) => c.id === id,
    ),
  };
}

describe("a played operation is in the play area while it resolves (CR 8.6.7a, 8.6.7f)", () => {
  // TL-rulings finding: Kakurenbo is put in Archives (corp:archives) as soon as it is played, while its first choice is still open, CR 8.6.7a, 8.6.6a. Owner: area 11 (CR 8.6, playing operations).
  it.skip("Kakurenbo is not in Archives while its play abilities resolve, and is removed from the game, never trashed (CR 8.6.7a, 8.6.6a; filed, area 11)", () => {
    // The Corp has 3 clicks and 5 credits: Kakurenbo costs [click] to play,
    // [click][click] more and 2 credits.
    let s = newGame({ hq: ["kakurenbo", "hedge-fund"] });
    s = play(s, "kakurenbo-1");
    // Its first instruction asks which cards to trash from HQ.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.corp.discardPile).not.toContain("kakurenbo-1");
    expect(seen(s, "kakurenbo-1")).toEqual({
      inArchives: false,
      inPlayArea: true,
    });
    // Trash nothing; Archives is then empty, so nothing can be installed.
    s = pick(s, "done");
    s = drive(s, atCorpAction);
    expect(s.corp.discardPile).not.toContain("kakurenbo-1");
    expect(s.cards["kakurenbo-1"]!.zone).toBe("removed-from-game");
    expect(seen(s, "kakurenbo-1")).toEqual({
      inArchives: false,
      inPlayArea: false,
    });
  });

  it("control: Hedge Fund, which does not remove itself, is trashed to Archives once it has resolved (CR 8.6.7g)", () => {
    let s = newGame({ hq: ["hedge-fund"] });
    s = play(s, "hedge-fund-1");
    s = drive(s, atCorpAction);
    expect(s.corp.discardPile).toContain("hedge-fund-1");
    expect(seen(s, "hedge-fund-1")).toEqual({
      inArchives: true,
      inPlayArea: false,
    });
  });
});
