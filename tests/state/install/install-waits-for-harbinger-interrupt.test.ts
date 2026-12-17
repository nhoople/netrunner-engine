/**
 * A basic install of a program that first trashes Harbinger waits for
 * Harbinger's interrupt, then finishes, even on the Runner's last click.
 * Expected values come from the rules and the printed text only:
 *
 * - CR 8.5.6c: "When installing a program, the Runner may first trash any
 *   number of programs already installed. They must do so if installing the
 *   new program would exceed their memory limit."
 * - CR 8.5.16c: "Trash like cards as described in section 8.5.6."; 8.5.16d:
 *   "Pay the appropriate install cost."; 8.5.16e: "Move the card to the
 *   chosen install location. It becomes installed."
 * - CR 9.2.9: "An interrupt window is a priority window that opens just
 *   before an instruction would resolve when one or more players have
 *   abilities that could modify that imminent instruction."
 * - CR 5.2.2a: "Once an action is initiated, it must be completed before
 *   the game can advance to the next step or open another action window."
 * - Harbinger: "When this program would be trashed, turn it facedown
 *   instead of adding it to your heap. (It is still considered trashed.)"
 * - Corroder: install cost 2, 1 MU; it fits beside Harbinger (0 MU).
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** Runner's last click, Harbinger installed, Corroder in the grip, 7 credits. */
function lastClickWithHarbinger(): GameState {
  let s = newGame({
    grip: ["harbinger", "corroder", "sure-gamble", "sure-gamble"],
  });
  s = toRunnerAction(s);
  // The Runner's starting pool: how it got to 5 is not what the test is about.
  s.runner.credits = 5;
  s = toRunnerAction(runnerInstall(s, "harbinger-1"));
  s = toRunnerAction(act(s, { type: "basic_gain_credit" }));
  s = toRunnerAction(act(s, { type: "basic_gain_credit" }));
  expect(s.runner.clicks).toBe(1);
  expect(s.runner.credits).toBe(7);
  return s;
}

/** Install Corroder with the last click, choosing to trash Harbinger first. */
function installCorroderTrashingHarbinger(s: GameState): GameState {
  s = act(s, {
    type: "basic_install",
    cardId: "corroder-1",
    destination: { kind: "installed" },
    trashFirst: true,
  });
  // CR 8.5.6c: Harbinger may be trashed though Corroder fits; trashing
  // nothing is offered too.
  expect(s.pendingChoice?.chooser).toBe("runner");
  expect(anyOrder(s.pendingChoice!.options.map((o) => o.id))).toEqual(
    anyOrder(["cost-card:harbinger-1", "cost-card-done"]),
  );
  return act(s, {
    type: "choose_option",
    optionId: "cost-card:harbinger-1",
  });
}

describe("A basic install waits for Harbinger's interrupt, then finishes (CR 8.5.6c, 8.5.16c, 9.2.9, 5.2.2a)", () => {
  it("opens Harbinger's interrupt before Corroder is installed (CR 9.2.9, 8.5.16c)", () => {
    const s = installCorroderTrashingHarbinger(lastClickWithHarbinger());
    expect(
      legalActions(s).some(
        (a) =>
          a.type === "trigger_pending_trash_interrupt" &&
          a.cardId === "harbinger-1",
      ),
      "Harbinger's interrupt is offered",
    ).toBe(true);
    expect(s.runner.installed).not.toContain("corroder-1");
    expect(s.runner.installed).toContain("harbinger-1");
  });

  it("installs Corroder for 2 credits once Harbinger turns facedown, on the Runner's last click (CR 8.5.16c-e)", () => {
    const start = lastClickWithHarbinger();
    const before = snapshot(start);
    let s = installCorroderTrashingHarbinger(start);
    s = act(s, {
      type: "trigger_pending_trash_interrupt",
      cardId: "harbinger-1",
    });
    expectStateDelta(before, s, {
      "runner.clicks": -1,
      "runner.credits": -2,
      "cards.harbinger-1.faceup": { from: true, to: false },
    });
    expect(s.runner.clicks).toBe(0);
    expect(s.runner.credits).toBe(5);
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.hand).not.toContain("corroder-1");
    // Harbinger stays installed, facedown, and nothing goes to the heap.
    expect(s.cards["harbinger-1"]!.zone).toBe("runner:installed");
    expect(s.runner.installed).toContain("harbinger-1");
    expect(s.runner.discardPile).toEqual([]);
  });

  it("completes the action, so the turn goes on to the Corp's and Corroder stays installed (CR 5.2.2a)", () => {
    let s = installCorroderTrashingHarbinger(lastClickWithHarbinger());
    s = act(s, {
      type: "trigger_pending_trash_interrupt",
      cardId: "harbinger-1",
    });
    // Throws if the Runner is left with a choice or no way on.
    s = toCorpAction(s);
    expect(s.activeSide).toBe("corp");
    expect(s.timingKey).toBe("corp.takeAction");
    // Control for the Test Run case: a basic install does not send the
    // program back to the stack when the turn ends.
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.deck).not.toContain("corroder-1");
    expect(s.cards["harbinger-1"]!.zone).toBe("runner:installed");
    expect(s.cards["harbinger-1"]!.faceup).toBe(false);
    expect(s.runner.credits).toBe(5);
  });
});
