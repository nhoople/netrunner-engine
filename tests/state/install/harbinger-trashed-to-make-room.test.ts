/**
 * Harbinger trashed to make room for a new program (CR 8.5.16c, 8.5.6c,
 * 9.2.9).
 *
 * Written from the rules and the printed text alone (TL-backfill-3).
 *
 * - Harbinger: "[interrupt] → When this program would be trashed, turn it
 *   facedown instead of adding it to your heap. (It is still considered
 *   trashed.)"
 * - CR 8.5.6c: "When installing a program, the Runner may first trash any
 *   number of programs already installed. They must do so if installing the
 *   new program would exceed their memory limit."
 * - CR 8.5.16c: "Trash like cards as described in section 8.5.6."
 *   CR 8.5.16d: "Pay the appropriate install cost."
 *   CR 8.5.16e: "Move the card to the chosen install location. It becomes
 *   installed."
 * - CR 9.2.9: "An interrupt window is a priority window that opens just
 *   before an instruction would resolve when one or more players have
 *   abilities that could modify that imminent instruction."
 *
 * So the trash at step 8.5.16c is modified by Harbinger's interrupt there:
 * the window opens before the install cost is paid (8.5.16d) and before the
 * new program is installed (8.5.16e), Harbinger ends up facedown and
 * installed rather than in the heap, and the new program's cost is paid
 * once.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import {
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** Take `action`, which `legalActions` must list, keeping its events. */
function step(s: GameState, action: Action, events: GameEvent[]): GameState {
  expect(legalActions(s), JSON.stringify(action)).toContainEqual(action);
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  events.push(...result.events);
  return result.state;
}

const choose = (optionId: string): Action => ({
  type: "choose_option",
  optionId,
});

/**
 * Harbinger (0 MU) and four Datasuckers (1 MU each) installed, filling the
 * Runner's 4 memory units, with a fifth Datasucker in the grip, at the
 * Runner's action on their second turn with 1 credit. Every card is
 * installed with the basic install action: Harbinger and three Datasuckers
 * on the first turn (5 credits, 3 spent), the fourth on the second (1 left).
 */
function memoryFullWithHarbinger(): GameState {
  let s = newGame({
    grip: [
      "harbinger",
      "datasucker",
      "datasucker",
      "datasucker",
      "datasucker",
      "datasucker",
    ],
  });
  s = toRunnerAction(endTurn(s));
  for (const id of [
    "harbinger-1",
    "datasucker-1",
    "datasucker-2",
    "datasucker-3",
  ]) {
    s = runnerInstall(s, id);
  }
  s = toRunnerAction(endTurn(s));
  return toRunnerAction(runnerInstall(s, "datasucker-4"));
}

describe("Harbinger trashed to make room for a new program (CR 8.5.16c, 8.5.6c, 9.2.9)", () => {
  it("Harbinger's interrupt resolves at step 8.5.16c: it ends facedown and installed, not in the heap, and the new program costs its install cost once", () => {
    const start = memoryFullWithHarbinger();
    expect(start.runner.credits).toBe(1);
    const view = engineIdView(start, "runner").self;
    expect(view.installed).toEqual(
      expect.arrayContaining([
        "harbinger-1",
        "datasucker-1",
        "datasucker-2",
        "datasucker-3",
        "datasucker-4",
      ]),
    );
    expect(view.hand).toContain("datasucker-5");

    const events: GameEvent[] = [];
    let s = step(
      start,
      {
        type: "basic_install",
        cardId: "datasucker-5",
        destination: { kind: "installed" },
      },
      events,
    );
    // Datasucker 5 would exceed the memory limit: trash Harbinger and one
    // Datasucker first (CR 8.5.6c).
    s = step(s, choose("cost-card:harbinger-1"), events);
    s = step(s, choose("cost-card:datasucker-1"), events);
    s = step(s, choose("cost-card-done"), events);

    // Harbinger's interrupt window is open before the trash resolves
    // (CR 9.2.9): the install cost is not paid yet and Datasucker 5 is not
    // installed yet (CR 8.5.16d, 8.5.16e come after 8.5.16c).
    expect(s.runner.credits).toBe(1);
    expect(engineIdView(s, "runner").self.installed).not.toContain(
      "datasucker-5",
    );

    // Play on: the Runner resolves Harbinger's interrupt and each player
    // passes, back to the Runner's next basic action (CR 5.7.1).
    const atBasicAction = (x: GameState) =>
      legalActions(x).some((a) => a.type === "basic_gain_credit");
    for (let i = 0; i < 20 && !atBasicAction(s); i++) {
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "trigger_pending_trash_interrupt") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) {
        throw new Error(
          `stuck at ${s.timingKey}: ${legal.map((a) => a.type).join(", ")}`,
        );
      }
      s = step(s, next, events);
    }
    expect(atBasicAction(s)).toBe(true);

    const after = engineIdView(s, "runner").self;
    // Harbinger: "turn it facedown instead of adding it to your heap".
    expect(after.installed).toContain("harbinger-1");
    expect(s.cards["harbinger-1"]!.faceup).toBe(false);
    expect(after.discardPile).not.toContain("harbinger-1");
    // The other trashed program goes to the heap; the new one is installed.
    expect(after.discardPile).toContain("datasucker-1");
    expect(after.installed).toContain("datasucker-5");
    expect(after.installed).not.toContain("datasucker-1");
    // Datasucker's install cost of 1 is paid once (CR 8.5.16d).
    expectStateDelta(snapshot(start), s, { "runner.credits": -1 });

    // Harbinger is trashed (CR 8.5.16c) before Datasucker 5 is installed
    // (CR 8.5.16e).
    const trashHarbinger = events.findIndex(
      (e) => e.kind === "trash_card" && e.card === "harbinger-1",
    );
    const installNew = events.findIndex(
      (e) => e.kind === "install_card" && e.card === "datasucker-5",
    );
    expect(trashHarbinger).toBeGreaterThanOrEqual(0);
    expect(installNew).toBeGreaterThan(trashHarbinger);
  });
});
