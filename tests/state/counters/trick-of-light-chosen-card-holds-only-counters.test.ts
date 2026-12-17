/**
 * Trick of Light when the card the Corp chooses holds the only advancement
 * counters on the board.
 *
 * Trick of Light: "Choose 1 installed card you can advance. Move up to 2
 * advancement counters from 1 other card to the chosen card."
 *
 * - CR 1.2.4: "as much of that instruction as possible is carried out. Any
 *   parts of the instruction that are not possible to carry out are
 *   ignored." With no other card holding a counter, there is no card to
 *   move counters from, so nothing moves and nothing more is asked.
 * - CR 1.18.3: "Agendas can always be advanced." Ice Wall: "You can advance
 *   this ice."
 *
 * The board is reached by legal moves over three Corp turns: Priority
 * Requisition in a remote advanced 3 times, Ice Wall protecting HQ never
 * advanced, PAD Campaign in another remote.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const TRICK = "trick-of-light-1";
const PRIO = "priority-requisition-1";
const WALL = "ice-wall-1";
const PAD = "pad-campaign-1";

/** The advancement counters on an installed card, as the Runner sees them. */
function countersOn(s: GameState, cardId: string): number {
  for (const server of engineIdView(s, "runner").servers) {
    for (const card of [...server.ice, ...server.root]) {
      if (card.id === cardId) return card.advancementCounters ?? 0;
    }
  }
  throw new Error(`${cardId} is not installed`);
}

describe("Trick of Light when the chosen card holds the only counters (CR 1.2.4, 1.18.3)", () => {
  it("choosing Priority Requisition, the only card with counters, asks nothing more, moves nothing, puts Trick of Light in Archives and leaves the Corp at its next action", () => {
    let s = newGame({
      hq: [
        "priority-requisition",
        "ice-wall",
        "pad-campaign",
        "trick-of-light",
      ],
    });
    s = corpInstall(s, PRIO, "new");
    s = corpInstall(s, WALL, { ice: "hq" });
    s = advance(s, PRIO);
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, PAD, "new");
    s = advance(s, PRIO);
    s = advance(s, PRIO);
    s = toCorpAction(endTurn(s));
    expect(countersOn(s, PRIO)).toBe(3);
    expect(countersOn(s, WALL)).toBe(0);
    expect(countersOn(s, PAD)).toBe(0);

    s = play(s, TRICK);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const choose = s.pendingChoice?.options.find((o) => o.id.includes(PRIO));
    if (!choose) throw new Error("Priority Requisition is not offered");
    s = act(s, { type: "choose_option", optionId: choose.id });

    // No further question of either player.
    expect(s.pendingChoice).toBeNull();
    expect(engineIdView(s, "corp").pendingChoice).toBeNull();
    expect(engineIdView(s, "runner").pendingChoice).toBeNull();
    expect(countersOn(s, PRIO)).toBe(3);
    expect(countersOn(s, WALL)).toBe(0);
    expect(countersOn(s, PAD)).toBe(0);
    expect(engineIdView(s, "corp").self.discardPile).toContain(TRICK);

    // The Corp goes on to its next action (it has 2 clicks left).
    s = toCorpAction(s);
    expect(s.corp.clicks).toBe(2);
    expect(legalActions(s).some((a) => a.type === "basic_gain_credit")).toBe(
      true,
    );
  });
});
