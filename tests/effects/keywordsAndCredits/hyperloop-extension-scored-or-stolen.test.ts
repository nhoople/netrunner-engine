/**
 * Hyperloop Extension pays the Corp whoever gets it, written from the CR and
 * the printed text alone.
 *
 * - Hyperloop Extension (agenda, advancement requirement 3): "When Hyperloop
 *   Extension is scored or stolen, the Corp gains 3[credit]."
 * - CR 1.17.6, 1.17.7: the checkpoint after the score or steal sees the condition
 *   met, and the ability resolves before play goes on.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  runToAccess,
  score,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

const HYPERLOOP = "hyperloop-extension-1";
/** An identity with no abilities: the default one also acts on a score. */
const corpIdentity = "the-syndicate-profit-over-principle";

/** `agenda` is stolen from a remote; the state before the steal and at the Runner's next action. */
function steal(defId: string): { before: GameState; after: GameState } {
  const id = `${defId}-1`;
  let s = corpInstall(newGame({ hq: [defId], corpIdentity }), id, "new");
  s = runToAccess(endTurn(s), serverOf(s, id), id);
  const before = snapshot(s);
  const after = toRunnerAction(act(s, { type: "steal_agenda", cardId: id }));
  expect(after.runner.scoreArea).toContain(id);
  return { before, after };
}

describe("Hyperloop Extension: the Corp gains 3 credits when it is scored or stolen (card text; CR 1.17.6, 1.17.7)", () => {
  it("scored: the Corp gains 3", () => {
    let s = corpInstall(
      newGame({ hq: ["hyperloop-extension"], corpIdentity }),
      HYPERLOOP,
      "new",
    );
    s = advance(advance(s, HYPERLOOP), HYPERLOOP);
    s = advance(toCorpAction(endTurn(s)), HYPERLOOP);
    const before = snapshot(s);
    s = toCorpAction(score(s, HYPERLOOP));
    expect(s.corp.scoreArea).toContain(HYPERLOOP);
    expectStateDelta(before, s, { "corp.credits": 3 });
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("stolen: the Corp, not the Runner, gains 3", () => {
    const { before, after } = steal("hyperloop-extension");
    expectStateDelta(before, after, { "corp.credits": 3 });
    expect(after.runner.credits).toBe(before.runner.credits);
  });

  it("control: Priority Requisition, with nothing to do when stolen, gives the Corp no credits", () => {
    const { before, after } = steal("priority-requisition");
    expect(after.corp.credits).toBe(before.corp.credits);
    expect(after.runner.credits).toBe(before.runner.credits);
  });
});
