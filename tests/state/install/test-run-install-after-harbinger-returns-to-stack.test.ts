/**
 * Test Run installs a program after Harbinger's interrupt, and that program
 * goes to the top of the stack when the Runner's turn ends. Expected values
 * come from the rules and the printed text only:
 *
 * - Test Run: "Search either your stack or your heap for 1 program.
 *   (Shuffle your stack after searching it.) Install that program, ignoring
 *   all costs. When your turn ends, if that program has not been
 *   uninstalled, add it to the top of your stack." Play cost 3.
 * - CR 8.5.6c: "When installing a program, the Runner may first trash any
 *   number of programs already installed."
 * - CR 8.5.16c: "Trash like cards as described in section 8.5.6."
 * - CR 9.2.9: an interrupt window "opens just before an instruction would
 *   resolve when one or more players have abilities that could modify that
 *   imminent instruction."
 * - CR 1.12.1: "When a card or counter moves from one zone to another, it
 *   becomes a new object." Harbinger turning facedown does not move
 *   Corroder, so Corroder is still "that program" when the turn ends.
 * - Harbinger: "When this program would be trashed, turn it facedown
 *   instead of adding it to your heap."
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  play,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/** The Runner's action, Harbinger installed, Test Run in the grip, Corroder in the stack. */
function harbingerAndTestRun(): GameState {
  let s = newGame({
    grip: ["harbinger", "test-run", "corroder"],
    stack: ["sure-gamble", "corroder", "sure-gamble"],
  });
  s = toRunnerAction(s);
  // The Runner's pool: how it got to 5 is not what the test is about.
  s.runner.credits = 5;
  return toRunnerAction(runnerInstall(s, "harbinger-1"));
}

/** Play Test Run, find Corroder in the stack, trash Harbinger first. */
function testRunCorroderTrashingHarbinger(s: GameState): GameState {
  s = play(s, "test-run-1");
  s = choose(s, "search-stack");
  s = choose(s, "choose-card:corroder-2");
  // CR 8.5.6c: Harbinger may be trashed first, or nothing.
  expect(s.pendingChoice?.chooser).toBe("runner");
  expect(anyOrder(s.pendingChoice!.options.map((o) => o.id))).toEqual(
    anyOrder(["choose-card:harbinger-1", "choose-cards-done"]),
  );
  s = choose(s, "choose-card:harbinger-1");
  expect(
    legalActions(s).some(
      (a) =>
        a.type === "trigger_pending_trash_interrupt" &&
        a.cardId === "harbinger-1",
    ),
    "Harbinger's interrupt is offered before Corroder installs",
  ).toBe(true);
  expect(s.runner.installed).not.toContain("corroder-2");
  return act(s, {
    type: "trigger_pending_trash_interrupt",
    cardId: "harbinger-1",
  });
}

describe("Test Run's program installs after Harbinger's interrupt and returns to the stack (CR 8.5.16c, 9.2.9, 1.12.1)", () => {
  it("installs Corroder at no cost once Harbinger turns facedown (CR 8.5.16c, 9.2.9)", () => {
    const s = testRunCorroderTrashingHarbinger(harbingerAndTestRun());
    expect(s.cards["corroder-2"]!.zone).toBe("runner:installed");
    expect(s.runner.installed).toContain("corroder-2");
    expect(s.runner.deck).not.toContain("corroder-2");
    expect(s.cards["harbinger-1"]!.zone).toBe("runner:installed");
    expect(s.cards["harbinger-1"]!.faceup).toBe(false);
    // 5 credits less Test Run's 3; Corroder's 2 is ignored.
    expect(s.runner.credits).toBe(2);
    // One click for Test Run, none for the install.
    expect(s.runner.clicks).toBe(2);
    expect(s.runner.discardPile).toEqual(["test-run-1"]);
  });

  it("adds Corroder to the top of the stack when the Runner's turn ends (Test Run, CR 1.12.1)", () => {
    let s = testRunCorroderTrashingHarbinger(harbingerAndTestRun());
    s = toCorpAction(s);
    expect(s.activeSide).toBe("corp");
    expect(s.runner.installed).not.toContain("corroder-2");
    expect(s.cards["corroder-2"]!.zone).toBe("runner:stack");
    expect(s.runner.deck[0]).toBe("corroder-2");
    // Harbinger was not installed by Test Run: it stays, facedown.
    expect(s.cards["harbinger-1"]!.zone).toBe("runner:installed");
    expect(s.cards["harbinger-1"]!.faceup).toBe(false);
  });

  it("control: Corroder installed by the install action after the same Harbinger wait stays installed past the turn's end", () => {
    let s = harbingerAndTestRun();
    s = act(s, {
      type: "basic_install",
      cardId: "corroder-1",
      destination: { kind: "installed" },
      trashFirst: true,
    });
    s = choose(s, "cost-card:harbinger-1");
    s = act(s, {
      type: "trigger_pending_trash_interrupt",
      cardId: "harbinger-1",
    });
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
    s = toCorpAction(s);
    expect(s.activeSide).toBe("corp");
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.deck).not.toContain("corroder-1");
  });
});
