/**
 * Eureka!: the Runner reveals the top card of the stack, then may install it
 * 10 credits cheaper or else trashes it. Expected values come from the
 * printed text and the Comprehensive Rules (v26.03) alone.
 *
 * - Eureka!: "As an additional cost to play this event, spend [click].
 *   Reveal the top card of your stack. You may install that card, lowering
 *   the install cost by 10[credit], if able; otherwise, trash it."
 *   Play cost 3.
 * - CR 1.2.4: "If an instruction does not include the words "if able," as
 *   much of that instruction as possible is carried out. Any parts of the
 *   instruction that are not possible to carry out are ignored."
 * - CR 1.21.3: "To reveal a card is to show its front face to all players,
 *   then return it to its previous state."
 *
 * Set up by legal play: the game starts with Eureka! in the grip and the
 * named card on top of the stack, the Corp's first turn passes, and the
 * Runner plays Eureka! from their first action.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { act, newGame, play, toRunnerAction } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

const EUREKA = "eureka-1";
const CORRODER = "corroder-1";

/** The reveals a seat's view gained between `before` and `after`. */
function revealsSince(before: GameState, after: GameState, viewer: Viewer) {
  const last = Math.max(
    0,
    ...getPublicView(before, viewer).reveals.map((r) => r.seq),
  );
  return getPublicView(after, viewer).reveals.filter((r) => r.seq > last);
}

/** The one option whose label matches, failing when none or several do. */
function optionId(s: GameState, label: RegExp): string {
  const all = (s.pendingChoice?.options ?? []).map((o) => o.label);
  const found = (s.pendingChoice?.options ?? []).filter((o) =>
    label.test(o.label),
  );
  expect(found, `${String(label)} among ${all.join(" | ")}`).toHaveLength(1);
  return found[0]!.id;
}

/** The Runner's first action, Eureka! in the grip, `stack` on top of the stack. */
function runnerWithEureka(stack: string[]): GameState {
  let s = newGame({ grip: ["eureka"], stack });
  s = toRunnerAction(s);
  // The pool is set so 3 credits are left after Eureka!'s play cost of 3;
  // how the Runner came by them is not what this test is about.
  s.runner.credits = 6;
  return s;
}

describe("Eureka! reveals the top card of the stack and installs or trashes it (card text, CR 1.2.4, 1.21.3)", () => {
  it("with an empty stack Eureka! resolves: it is in the heap, nothing is revealed, installed or trashed, and no choice opens (CR 1.2.4)", () => {
    let s = runnerWithEureka([]);
    // The stack is emptied: how it ran out is not what this test is about.
    setZone(s, "runner:stack", []);
    const before = snapshot(s);
    s = play(s, EUREKA);
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      "runner.credits": -3,
      "runner.clicks": -2,
      [`cards.${EUREKA}.zone`]: { from: "runner:grip", to: "runner:heap" },
    });
    expect(s.runner.discardPile).toEqual([EUREKA]);
    expect(s.runner.installed).toEqual(before.runner.installed);
    expect(s.runner.deck).toEqual([]);
    expect(revealsSince(before, s, "corp")).toEqual([]);
    expect(revealsSince(before, s, "runner")).toEqual([]);
  });

  it("Corroder on top is shown to both seats, and the Runner, not the Corp, is asked to install it or trash it", () => {
    let s = runnerWithEureka(["corroder"]);
    const before = snapshot(s);
    s = play(s, EUREKA);
    for (const viewer of ["corp", "runner"] as const) {
      const shown = revealsSince(before, s, viewer);
      expect(shown, `${viewer}'s view`).toHaveLength(1);
      expect(shown[0]!.by, `${viewer}'s view`).toBe("runner");
      expect(shown[0]!.revealedBy, `${viewer}'s view`).toBe("runner");
      expect(
        shown[0]!.cards.map((c) => c.title),
        `${viewer}'s view`,
      ).toEqual(["Corroder"]);
    }
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options).toHaveLength(2);
    optionId(s, /install.*Corroder/i);
    optionId(s, /trash.*Corroder/i);
    expect(s.runner.credits).toBe(3);
  });

  it("choosing to trash puts Corroder in the heap, not installed, and spends no credits", () => {
    let s = runnerWithEureka(["corroder"]);
    s = play(s, EUREKA);
    const before = snapshot(s);
    s = act(s, {
      type: "choose_option",
      optionId: optionId(s, /trash.*Corroder/i),
    });
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      [`cards.${CORRODER}.zone`]: { from: "runner:stack", to: "runner:heap" },
    });
    expect([...s.runner.discardPile].sort()).toEqual([CORRODER, EUREKA].sort());
    expect(s.runner.installed).not.toContain(CORRODER);
    expect(s.runner.deck).not.toContain(CORRODER);
    expect(s.runner.credits).toBe(3);
  });

  it("choosing to install installs Corroder for its install cost of 2 lowered by 10, so no credits are spent", () => {
    let s = runnerWithEureka(["corroder"]);
    s = play(s, EUREKA);
    const before = snapshot(s);
    s = act(s, {
      type: "choose_option",
      optionId: optionId(s, /install.*Corroder/i),
    });
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      [`cards.${CORRODER}.zone`]: {
        from: "runner:stack",
        to: "runner:installed",
      },
    });
    expect(s.runner.installed).toContain(CORRODER);
    expect(s.runner.discardPile).toEqual([EUREKA]);
    expect(s.runner.credits).toBe(3);
  });
});
