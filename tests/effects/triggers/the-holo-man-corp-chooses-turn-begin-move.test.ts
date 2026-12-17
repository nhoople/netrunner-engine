/**
 * The Holo Man's turn-begin move is the Corp's choice, and the Corp may
 * decline it.
 *
 * The Holo Man: "When your turn begins, you may move this upgrade to the
 * root of another server."
 *
 * - CR 1.15.2: the player resolving an instruction chooses its targets; the
 *   Corp controls The Holo Man, so the Corp chooses.
 * - CR 9.6.9: an ability with "may" is optional: its controller may choose
 *   not to apply its effects.
 *
 * The board is reached by legal moves: the Corp installs The Holo Man in a
 * new remote and rezzes it; the Runner spends its turn taking credits.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";
import { engineIdView } from "../../helpers/seatView.js";

const HOLO = "the-holo-man-1";

const rootOf = (s: GameState, server: string) =>
  engineIdView(s, "runner")
    .servers.find((x) => x.id === server)
    ?.root.map((c): [string, boolean] => [c.id, c.rezzed]);

describe("The Holo Man: the Corp makes the choice (CR 1.15.2, 9.6.9)", () => {
  it("when the Corp's turn begins, the Corp (not the Runner) is asked whether to move it, to HQ, R&D or Archives; the Corp declines and The Holo Man stays in its remote, rezzed", () => {
    let s = newGame({ hq: ["the-holo-man"] });
    s = corpInstall(s, HOLO, "new");
    const remote = serverOf(s, HOLO);
    s = rez(s, HOLO);
    s = endTurn(s);
    while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = drive(s, () => false);

    expect(s.activeSide).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe(HOLO);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("corp");
    const ids = (s.pendingChoice?.options ?? []).map((o) => o.id);
    expect(ids).toContain("decline");
    expect(ids.filter((id) => id.includes(remote))).toEqual([]);
    const moves = ids.filter((id) => id !== "decline");
    expect(moves).toHaveLength(3);
    for (const to of ["hq", "rd", "archives"]) {
      expect(
        moves.filter((id) => id.endsWith(to)),
        `a move to ${to}`,
      ).toHaveLength(1);
    }

    s = act(s, { type: "choose_option", optionId: "decline" });
    expect(s.pendingChoice).toBeNull();
    expect(rootOf(s, remote)).toEqual([[HOLO, true]]);
    for (const central of ["hq", "rd", "archives"]) {
      expect(rootOf(s, central)).toEqual([]);
    }
    s = toCorpAction(s);
    expect(rootOf(s, remote)).toEqual([[HOLO, true]]);
  });
});
