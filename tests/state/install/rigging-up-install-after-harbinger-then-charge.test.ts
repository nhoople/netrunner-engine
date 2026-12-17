/**
 * Rigging Up installs a program after Harbinger's interrupt, then offers to
 * charge it. Expected values come from the rules and the printed text only:
 *
 * - Rigging Up: "Install 1 program or piece of hardware from your grip,
 *   paying 3[credit] less. You may charge that card if able. (If it has a
 *   power counter on it, add another.)" Play cost 0.
 * - Nyashia: "When you install this program, place 3 power counters on
 *   it." Install cost 2, so 0 after Rigging Up's discount.
 * - CR 8.5.6c: "When installing a program, the Runner may first trash any
 *   number of programs already installed."
 * - CR 8.5.16c: "Trash like cards as described in section 8.5.6."; 8.5.16f:
 *   "Any 'When installed...' abilities that apply to the installation meet
 *   their trigger conditions".
 * - CR 9.2.9: an interrupt window "opens just before an instruction would
 *   resolve when one or more players have abilities that could modify that
 *   imminent instruction."
 * - CR 10.10.1: "To charge is to place 1 power counter on a card that
 *   already has at least 1 hosted power counter."; 10.10.3: that part "can
 *   only be resolved if the card has at least 1 hosted power counter at the
 *   time the instruction becomes imminent."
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
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/**
 * Play Rigging Up with Harbinger installed, pick Nyashia, trash Harbinger
 * first and let its interrupt resolve. Returns at the charge offer.
 */
function riggingUpNyashiaTrashingHarbinger(): GameState {
  let s = newGame({ grip: ["harbinger", "rigging-up", "nyashia"] });
  s = toRunnerAction(s);
  // The Runner's pool: how it got to 5 is not what the test is about.
  s.runner.credits = 5;
  s = toRunnerAction(runnerInstall(s, "harbinger-1"));
  s = play(s, "rigging-up-1");
  s = choose(s, "install-nyashia-1");
  // CR 8.5.6c: Harbinger may be trashed first, or nothing.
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
    "Harbinger's interrupt is offered before Nyashia installs",
  ).toBe(true);
  expect(s.runner.installed).not.toContain("nyashia-1");
  return act(s, {
    type: "trigger_pending_trash_interrupt",
    cardId: "harbinger-1",
  });
}

describe("Rigging Up installs after Harbinger's interrupt, then may charge (CR 8.5.16c, 9.2.9, 10.10.1, 10.10.3)", () => {
  it("installs Nyashia with 3 power counters for 0 credits and offers to charge it", () => {
    const s = riggingUpNyashiaTrashingHarbinger();
    expect(s.cards["nyashia-1"]!.zone).toBe("runner:installed");
    expect(s.cards["nyashia-1"]!.powerCounters).toBe(3);
    expect(s.cards["harbinger-1"]!.zone).toBe("runner:installed");
    expect(s.cards["harbinger-1"]!.faceup).toBe(false);
    expect(s.runner.credits).toBe(5);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(s.pendingChoice!.options.map((o) => o.id))).toEqual(
      anyOrder(["charge", "decline"]),
    );
  });

  it("charging leaves Nyashia with 4 power counters (CR 10.10.1)", () => {
    const s = choose(riggingUpNyashiaTrashingHarbinger(), "charge");
    expect(s.cards["nyashia-1"]!.powerCounters).toBe(4);
    expect(s.cards["nyashia-1"]!.zone).toBe("runner:installed");
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["rigging-up-1"]);
  });

  it("control: declining the charge leaves Nyashia with 3 power counters", () => {
    const s = choose(riggingUpNyashiaTrashingHarbinger(), "decline");
    expect(s.cards["nyashia-1"]!.powerCounters).toBe(3);
    expect(s.cards["nyashia-1"]!.zone).toBe("runner:installed");
    expect(s.pendingChoice).toBeNull();
  });
});
