/**
 * The legality agreement check (`src/debug/legalityAgreement.ts`) on a
 * finished game: the match takes no move once a player has won (CR 1.7.1),
 * so the check reports nothing, whatever list it is given.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { legalityDisagreements } from "../../src/debug/legalityAgreement.js";
import { act, newGame, toRunnerAction } from "../helpers/game.js";
import { accessFromHq } from "../helpers/setup.js";
import { atRunnerAction, drive, must } from "../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
});

/** Run HQ and access `agenda` there, at the steal. */
function accessInHq(s: GameState, agenda: string): GameState {
  s = must(s, { type: "basic_run", serverId: "hq" });
  s = drive(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
  return accessFromHq(s, agenda);
}

/**
 * HQ holds Vanity Project (4 points) and Government Takeover (6 points).
 * The Runner steals Vanity Project, then runs HQ again and is at the steal
 * of Government Takeover, which brings its score to 10 (CR 1.7.2a).
 */
function beforeTheWinningSteal(): GameState {
  let s = newGame({ hq: ["vanity-project", "government-takeover"] });
  s = toRunnerAction(s);
  s = act(accessInHq(s, "vanity-project-1"), {
    type: "steal_agenda",
    cardId: "vanity-project-1",
  });
  s = drive(s, atRunnerAction);
  return accessInHq(s, "government-takeover-1");
}

describe("a finished game reports nothing (CR 1.7.1, 1.7.2a)", () => {
  it("control: one move before the end, the check with an empty list reports the steal", () => {
    const s = beforeTheWinningSteal();
    expect(s.done).toBeFalsy();
    expect(legalityDisagreements(s, [])).toContainEqual(
      expect.objectContaining({
        code: "ACCEPTED_UNLISTED",
        action: { type: "steal_agenda", cardId: "government-takeover-1" },
      }),
    );
  });

  it("once the Runner steals its 7th agenda point, the check reports nothing with the real list or an empty one", () => {
    const s = act(beforeTheWinningSteal(), {
      type: "steal_agenda",
      cardId: "government-takeover-1",
    });
    expect(s.done).toBe(true);
    expect(s.winner).toBe("runner");
    expect(legalityDisagreements(s)).toEqual([]);
    expect(legalityDisagreements(s, [])).toEqual([]);
  });
});
