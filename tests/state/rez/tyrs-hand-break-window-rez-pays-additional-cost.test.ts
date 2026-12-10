/**
 * TL-backfill-1, D2. Rezzing Tyr's Hand in the interrupt window before a
 * bioroid subroutine is broken is a rez like any other: the Corp pays its
 * rez cost accounting for any modifiers or additional costs (CR 8.1.2e,
 * 1.16.2a), and all additional costs with it, or none (CR 1.16.10b).
 *
 * Hacktivist Meeting: "As an additional cost to rez non-ice cards, the Corp
 * must randomly trash a card from HQ." So while it is active, rezzing Tyr's
 * Hand ("rezCost 1") there costs 1 credit and a random card from HQ, and
 * with HQ empty the Corp cannot pay, so cannot rez it (CR 1.16.1).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  corpInstall,
  newGame,
  play,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const TYR = "tyrs-hand-1";
const ELI = "eli-1-0-1";
const rezTyr: Action = { type: "rez_asset", cardId: TYR };

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Turn 1: the Corp installs Tyr's Hand in a new remote and Eli 1.0 protecting
 * it (and, with `emptyHq`, its last HQ card in another remote). The Runner
 * plays Hacktivist Meeting, runs the remote, encounters Eli (rezzed on
 * approach) and breaks its first subroutine; the Runner passes, so the Corp
 * holds priority in the interrupt window (CR 9.2.9c).
 */
function corpPriorityInBreakWindow(emptyHq: boolean): GameState {
  let s = newGame({
    hq: ["tyrs-hand", "eli-1-0"],
    grip: ["hacktivist-meeting"],
  });
  s = corpInstall(s, TYR, "new");
  const server = serverOf(s, TYR);
  s = corpInstall(s, ELI, { ice: server });
  if (emptyHq) {
    for (const id of [...s.corp.hand]) s = corpInstall(s, id, "new");
    expect(s.corp.hand).toEqual([]);
  }
  s = toRunnerAction(s);
  s = play(s, "hacktivist-meeting-1");
  s = startRun(s, server, "encounter_ice", 0, { rez: [ELI] });
  s = step(s, { type: "break_bioroid_subroutine", subIndex: 0 });
  s = step(s, { type: "pass_window" });
  expect(engineIdView(s, "runner").pendingSubroutineBreak).toMatchObject({
    priorityHolder: "corp",
  });
  return s;
}

describe("Tyr's Hand rezzed in the break window pays Hacktivist Meeting's additional cost (CR 8.1.2e, 1.16.10b)", () => {
  it("rezzing Tyr's Hand costs 1 credit and trashes a card from HQ while Hacktivist Meeting is active (CR 8.1.2e, 1.16.10b)", () => {
    const s = corpPriorityInBreakWindow(false);
    expect(s.corp.hand.length).toBeGreaterThan(0);
    expect(legalActions(s)).toContainEqual(rezTyr);
    const before = snapshot(s);
    const after = step(s, rezTyr);
    expect(after.cards[TYR]?.rezzed).toBe(true);
    expectStateDelta(before, after, {
      "corp.credits": -1,
      "corp.hand.length": -1,
      "corp.discardPile.length": 1,
    });
  });

  it("with HQ empty the Corp cannot pay the additional cost, so cannot rez Tyr's Hand there (CR 1.16.1, 1.16.10b)", () => {
    const s = corpPriorityInBreakWindow(true);
    expect(s.corp.credits).toBeGreaterThanOrEqual(1);
    expect(legalActions(s)).not.toContainEqual(rezTyr);
    expect(applyAction(s, rezTyr).ok).toBe(false);
  });
});
