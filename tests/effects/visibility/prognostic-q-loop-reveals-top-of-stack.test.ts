/**
 * Prognostic Q-Loop: for 1 credit the Runner reveals the top card of the
 * stack and may install it when it is a program or a piece of hardware
 * (written from the rules and the printed text alone).
 *
 * Prognostic Q-Loop (install cost 1): "Once per turn → 1[credit]: Reveal
 * the top card of your stack. If that card is a program or piece of
 * hardware, you may install it."
 *
 * CR 1.21.3: "To reveal a card is to show its front face to all players,
 * then return it to its previous state." CR 10.2.2a: the stack is hidden
 * information until revealed. CR 1.2.4: what cannot be carried out is
 * ignored.
 *
 * Corroder is a program (install cost 2), Akamatsu Mem Chip a piece of
 * hardware, Sure Gamble an event.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/**
 * The Runner's turn 1 with `stack` (top first): install Prognostic Q-Loop.
 * Returns the state there and the state after paying 1 for its ability.
 */
function payQLoop(stack: readonly string[]): {
  before: GameState;
  s: GameState;
} {
  let s = newGame({
    grip: ["prognostic-q-loop"],
    stack: ["corroder", "akamatsu-mem-chip", "sure-gamble", "easy-mark"],
  });
  // The grip and stack are exactly the cards the case needs.
  setZone(s, "runner:grip", ["prognostic-q-loop-1"]);
  setZone(s, "runner:stack", stack);
  s = toRunnerAction(endTurn(s));
  s = runnerInstall(s, "prognostic-q-loop-1");
  const before = snapshot(s);
  s = act(s, {
    type: "use_paid_ability",
    cardId: "prognostic-q-loop-1",
    abilityId: "prognostic-q-loop-reveal-install",
  });
  return { before, s };
}

function qLoopReveals(s: GameState, seat: "corp" | "runner") {
  return getPublicView(s, seat)
    .reveals.filter((r) => r.sourceTitle === "Prognostic Q-Loop")
    .map((r) => r.cards.map((c) => c.title));
}

/** The Runner is asked to leave `title` on top or install it, and nothing else. */
function expectInstallOffer(s: GameState, title: string) {
  expect(s.pendingChoice?.chooser).toBe("runner");
  const labels = s.pendingChoice?.options.map((o) => o.label) ?? [];
  expect(labels).toHaveLength(2);
  expect(labels.every((l) => l.includes(title))).toBe(true);
  expect(labels.filter((l) => /^install/i.test(l))).toHaveLength(1);
  expect(labels.filter((l) => /^leave/i.test(l))).toHaveLength(1);
}

describe("Prognostic Q-Loop reveals the top card of the stack and offers to install a program or hardware (Prognostic Q-Loop, CR 1.21.3, 10.2.2a)", () => {
  it("Corroder on top: shown to both seats; the Runner is asked to leave it or install it; installing pays its install cost", () => {
    const paid = payQLoop(["corroder-1", "easy-mark-1"]);
    let s = paid.s;
    expect(qLoopReveals(s, "corp")).toEqual([["Corroder"]]);
    expect(qLoopReveals(s, "runner")).toEqual([["Corroder"]]);
    expectInstallOffer(s, "Corroder");

    const install = s.pendingChoice!.options.find((o) =>
      /^install/i.test(o.label),
    )!;
    s = act(s, { type: "choose_option", optionId: install.id });
    expect(s.pendingChoice).toBeNull();
    // 1 for the ability, 2 to install Corroder.
    expectStateDelta(paid.before, s, {
      "runner.credits": -3,
      "cards.corroder-1.zone": { from: "runner:stack", to: "runner:installed" },
    });
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.deck).toEqual(["easy-mark-1"]);
  });

  it("Akamatsu Mem Chip (hardware) on top: shown to both seats and the same offer", () => {
    const { s } = payQLoop(["akamatsu-mem-chip-1", "easy-mark-1"]);
    expect(qLoopReveals(s, "corp")).toEqual([["Akamatsu Mem Chip"]]);
    expect(qLoopReveals(s, "runner")).toEqual([["Akamatsu Mem Chip"]]);
    expectInstallOffer(s, "Akamatsu Mem Chip");
  });

  it("Sure Gamble (an event) on top: shown to both seats, no choice, it stays on top", () => {
    const { before, s } = payQLoop(["sure-gamble-1", "easy-mark-1"]);
    expect(qLoopReveals(s, "corp")).toEqual([["Sure Gamble"]]);
    expect(qLoopReveals(s, "runner")).toEqual([["Sure Gamble"]]);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.deck).toEqual(["sure-gamble-1", "easy-mark-1"]);
    expectStateDelta(before, s, { "runner.credits": -1 });
  });

  it("an empty stack: paying reveals nothing and opens no choice (CR 1.2.4)", () => {
    const { s } = payQLoop([]);
    expect(qLoopReveals(s, "corp")).toEqual([]);
    expect(qLoopReveals(s, "runner")).toEqual([]);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.deck).toEqual([]);
  });
});
