/**
 * Full Immersion RecStudio's trash cost as the Runner pays it.
 *
 * Printed: trash cost 3, and "The trash cost of Full Immersion RecStudio
 * is increased by 3 for each card hosted on it." The Runner accessing it
 * may pay its trash cost to trash it (CR 7.1.5), and cannot pay a cost
 * they cannot afford, so the basic trash ability is not offered then
 * (CR 7.1.5a, 1.16). So with n cards hosted the cost is 3 + 3n.
 *
 * Setup by legal moves: RecStudio installed and rezzed on turn 1, cards
 * installed onto it with the Corp's install action, the Runner takes
 * credits with clicks and runs the server on turn 1.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const STUDIO = "full-immersion-recstudio-1";

/**
 * Turn 1: RecStudio installed and rezzed with `hosted` installed onto it;
 * the Runner takes `gains` credits with clicks, runs its server and
 * accesses RecStudio.
 */
function accessingStudio(hosted: string[], gains: number): GameState {
  let s = newGame({ hq: ["full-immersion-recstudio", ...hosted] });
  s = corpInstall(s, STUDIO, "new");
  const server = serverOf(s, STUDIO);
  s = rez(s, STUDIO);
  for (const defId of hosted) {
    s = act(s, {
      type: "basic_install",
      cardId: `${defId}-1`,
      destination: { kind: "host_card", hostId: STUDIO },
    });
  }
  s = toRunnerAction(s);
  for (let i = 0; i < gains; i++) s = act(s, { type: "basic_gain_credit" });
  s = startRun(s, server, "breach", null);
  const result = applyAction(s, { type: "access_card", cardId: STUDIO });
  if (!result.ok) throw new Error(`access RecStudio: ${result.error}`);
  return result.state;
}

const trashOffered = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "trash_accessed" && a.cardId === STUDIO,
  );

function payToTrash(s: GameState): GameState {
  const result = applyAction(s, { type: "trash_accessed", cardId: STUDIO });
  if (!result.ok) throw new Error(`trash RecStudio: ${result.error}`);
  return result.state;
}

describe("Full Immersion RecStudio's trash cost is 3 plus 3 per hosted card (CR 7.1.5, printed text)", () => {
  it("control: with nothing hosted, the Runner with 5 credits may trash it, paying 3", () => {
    const s = accessingStudio([], 0);
    expect(s.runner.credits).toBe(5);
    expect(trashOffered(s)).toBe(true);
    const before = snapshot(s);
    expectStateDelta(before, payToTrash(s), { "runner.credits": -3 });
  });

  it("with 1 card hosted, the Runner with 5 credits cannot pay its trash cost of 6 (CR 7.1.5a)", () => {
    const s = accessingStudio(["pad-campaign"], 0);
    expect(s.runner.credits).toBe(5);
    expect(trashOffered(s)).toBe(false);
  });

  it("with 1 card hosted, trashing it costs the Runner 6", () => {
    const s = accessingStudio(["pad-campaign"], 2);
    expect(s.runner.credits).toBe(7);
    expect(trashOffered(s)).toBe(true);
    const before = snapshot(s);
    expectStateDelta(before, payToTrash(s), { "runner.credits": -6 });
  });

  it("with 2 cards hosted, the Runner with 8 credits cannot pay its trash cost of 9", () => {
    const s = accessingStudio(["pad-campaign", "adonis-campaign"], 3);
    expect(s.runner.credits).toBe(8);
    expect(trashOffered(s)).toBe(false);
  });
});
