/**
 * Public Health Portal: when the Corp's turn begins, the top card of R&D is
 * revealed and the Corp gains 2 credits, even with R&D empty. Expected
 * values come from the printed text and the Comprehensive Rules (v26.03)
 * alone.
 *
 * - Public Health Portal: "When your turn begins, reveal the top card of
 *   R&D and gain 2[credit]." Rez cost 3.
 * - CR 1.2.4: "If an instruction does not include the words "if able," as
 *   much of that instruction as possible is carried out. Any parts of the
 *   instruction that are not possible to carry out are ignored."
 * - CR 1.21.3: "To reveal a card is to show its front face to all players,
 *   then return it to its previous state."
 * - CR 5.6.1: the Corp's turn begins (5.6.1d) before its mandatory draw
 *   (5.6.1e).
 * - CR 1.7.2c: "The Runner wins if the Corp is required to draw a card from
 *   R&D but cannot because R&D is empty."
 *
 * Set up by legal play: the Corp installs and rezzes Public Health Portal
 * on its first turn (Ice Wall is its first-turn draw, Hedge Fund then on
 * top of R&D) and ends the turn; the Runner spends their clicks on credits.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { drive } from "../../rulings/rulings-helpers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

const PORTAL = "public-health-portal-1";

function revealsSince(before: GameState, after: GameState, viewer: Viewer) {
  const last = Math.max(
    0,
    ...getPublicView(before, viewer).reveals.map((r) => r.seq),
  );
  return getPublicView(after, viewer).reveals.filter((r) => r.seq > last);
}

/** The Runner's first turn, Public Health Portal rezzed. */
function runnerTurn(emptyRd: boolean): GameState {
  let s = newGame({
    hq: ["public-health-portal"],
    rd: ["ice-wall", "hedge-fund"],
  });
  s = corpInstall(s, PORTAL, "new");
  s = rez(s, PORTAL);
  s = endTurn(s);
  // R&D is emptied: how it ran out is not what this test is about.
  if (emptyRd) setZone(s, "corp:rd", []);
  return toRunnerAction(s);
}

/** The Runner clicks for credits until their turn ends; walk to the Corp's action or the game's end. */
function toCorpTurn(s: GameState): GameState {
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return drive(s, (x) => x.timingKey === "corp.takeAction" || x.done);
}

describe("Public Health Portal reveals the top of R&D and gains 2 credits when the Corp's turn begins (card text, CR 1.2.4, 1.21.3, 5.6.1, 1.7.2c)", () => {
  it("control: with Hedge Fund on top of R&D, it is shown to both seats and the Corp gains 2 credits", () => {
    const start = runnerTurn(false);
    expect(start.cards[start.corp.deck[0]!]!.title).toBe("Hedge Fund");
    const s = toCorpTurn(start);
    expect(s.done).toBe(false);
    for (const viewer of ["corp", "runner"] as const) {
      const shown = revealsSince(start, s, viewer);
      expect(shown, `${viewer}'s view`).toHaveLength(1);
      expect(shown[0]!.revealedBy).toBe("corp");
      expect(shown[0]!.cards.map((c) => c.title)).toEqual(["Hedge Fund"]);
    }
    expect(s.corp.credits).toBe(start.corp.credits + 2);
  });

  it("with R&D empty, the Corp still gains 2 credits, nothing is revealed, and the Runner then wins on the Corp's mandatory draw (CR 1.2.4, 1.7.2c)", () => {
    const start = runnerTurn(true);
    const s = toCorpTurn(start);
    expect(s.corp.credits).toBe(start.corp.credits + 2);
    expect(revealsSince(start, s, "corp")).toEqual([]);
    expect(revealsSince(start, s, "runner")).toEqual([]);
    expect(s.done).toBe(true);
    expect(s.winner).toBe("runner");
  });
});
