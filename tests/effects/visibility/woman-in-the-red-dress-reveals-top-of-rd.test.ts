/**
 * Woman in the Red Dress: when the Runner's turn begins, the top card of
 * R&D is revealed and the Corp may draw it (written from the rules and the
 * printed text alone).
 *
 * Woman in the Red Dress (install cost 3): "When your turn begins, reveal
 * the top card of R&D. The Corp may draw that card."
 *
 * CR 1.21.3: "To reveal a card is to show its front face to all players,
 * then return it to its previous state." CR 10.2.2a: R&D is hidden
 * information until revealed. CR 1.2.4: what cannot be carried out is
 * ignored.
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
import { atRunnerAction, drive } from "../../rulings/rulings-helpers.js";

/**
 * Turn 1: the Runner installs Woman in the Red Dress. Turn 2: the Corp
 * draws Ice Wall at its turn's start, then draws `extraDraws` cards with
 * clicks and takes a credit with each click left. Returns the state as the
 * Runner's turn 2 begins, at the first choice or the Runner's action.
 * R&D after turn 1 is Ice Wall, then `rest`.
 */
function runnerTurnTwo(rest: readonly string[], extraDraws: number): GameState {
  let s = newGame({
    grip: ["woman-in-the-red-dress"],
    rd: ["pad-campaign", "ice-wall", "hedge-fund", "enigma"],
  });
  // The grip and R&D are exactly the cards the case needs.
  setZone(s, "runner:grip", ["woman-in-the-red-dress-1"]);
  setZone(s, "corp:rd", ["ice-wall-1", ...rest]);
  s = toRunnerAction(endTurn(s));
  s = runnerInstall(s, "woman-in-the-red-dress-1");
  s = endTurn(s);
  expect(s.corp.hand).toContain("ice-wall-1");
  for (let i = 0; i < extraDraws; i++) s = act(s, { type: "basic_draw" });
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return drive(s, atRunnerAction);
}

function redDressReveals(s: GameState, seat: "corp" | "runner") {
  return getPublicView(s, seat)
    .reveals.filter((r) => r.sourceTitle === "Woman in the Red Dress")
    .map((r) => r.cards.map((c) => c.title));
}

function optionLabelled(s: GameState, pattern: RegExp): string {
  const option = s.pendingChoice?.options.find((o) => pattern.test(o.label));
  if (!option) throw new Error(`no option ${pattern}`);
  return option.id;
}

describe("Woman in the Red Dress reveals the top card of R&D and the Corp may draw it (Woman in the Red Dress, CR 1.21.3, 10.2.2a)", () => {
  it("Hedge Fund on top: shown to both seats; the Corp is asked to draw it or leave it; leaving it keeps it on top and HQ unchanged", () => {
    let s = runnerTurnTwo(["hedge-fund-1", "enigma-1"], 0);
    expect(redDressReveals(s, "corp")).toEqual([["Hedge Fund"]]);
    expect(redDressReveals(s, "runner")).toEqual([["Hedge Fund"]]);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const labels = s.pendingChoice?.options.map((o) => o.label) ?? [];
    expect(labels).toHaveLength(2);
    expect(labels.filter((l) => /^draw/i.test(l))).toHaveLength(1);
    expect(labels.find((l) => /^draw/i.test(l))).toContain("Hedge Fund");
    expect(labels.filter((l) => /^leave/i.test(l))).toHaveLength(1);

    const hq = [...s.corp.hand];
    s = act(s, {
      type: "choose_option",
      optionId: optionLabelled(s, /^leave/i),
    });
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.deck).toEqual(["hedge-fund-1", "enigma-1"]);
    expect(s.corp.hand).toEqual(hq);
  });

  it("control: the Corp draws: Hedge Fund is in HQ", () => {
    let s = runnerTurnTwo(["hedge-fund-1", "enigma-1"], 0);
    const hq = [...s.corp.hand];
    s = act(s, {
      type: "choose_option",
      optionId: optionLabelled(s, /^draw/i),
    });
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toEqual([...hq, "hedge-fund-1"]);
    expect(s.corp.deck).toEqual(["enigma-1"]);
  });

  it("an empty R&D: nothing is revealed and no choice opens (CR 1.2.4)", () => {
    // The Corp draws Hedge Fund with a click, emptying R&D.
    const s = runnerTurnTwo(["hedge-fund-1"], 1);
    expect(s.corp.deck).toEqual([]);
    expect(s.pendingChoice).toBeNull();
    expect(s.timingKey).toBe("runner.takeAction");
    expect(redDressReveals(s, "corp")).toEqual([]);
    expect(redDressReveals(s, "runner")).toEqual([]);
  });
});
