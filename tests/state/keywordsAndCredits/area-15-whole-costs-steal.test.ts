/**
 * Two additional costs to steal one agenda are paid together or not at all
 * (CR 1.16.10, 1.16.10b).
 *
 * Daniela Jorge Inácio: "As an additional cost to steal an agenda from this
 * server or its root, the Runner must add 2 cards from the grip at random to
 * the bottom of the stack." Obokata Protocol: "As an additional cost to steal
 * Obokata Protocol, the Runner must suffer 4 net damage." Together they take
 * 6 cards from the grip.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const OBOKATA = "obokata-protocol-1";
const DANIELA = "daniela-jorge-inacio-1";
const STEAL: Action = { type: "steal_agenda", cardId: OBOKATA };

/** The Runner accesses Obokata Protocol beside a rezzed Daniela, with `grip` cards in the grip. */
function accessingObokata(grip: number): GameState {
  let s = newGame({
    hq: ["obokata-protocol", "daniela-jorge-inacio"],
    grip: Array<string>(grip).fill("easy-mark"),
  });
  setZone(
    s,
    "runner:grip",
    Array.from({ length: grip }, (_, i) => `easy-mark-${i + 1}`),
  );
  s = corpInstall(s, OBOKATA, "new");
  const remote = serverOf(s, OBOKATA);
  s = corpInstall(s, DANIELA, { root: remote });
  s = rez(s, DANIELA);
  s = startRun(toRunnerAction(s), remote, "breach", null);
  s = act(s, { type: "access_card", cardId: OBOKATA });
  expect(s.runner.hand).toHaveLength(grip);
  return s;
}

describe("Stealing Obokata Protocol beside Daniela Jorge Inácio takes 6 grip cards at once (CR 1.16.10, 1.16.10b)", () => {
  it.each([5, 4])(
    "with %i cards in the grip the steal is not offered, and an attempt is refused with nothing paid (CR 1.16.10b)",
    (grip) => {
      const s = accessingObokata(grip);
      const before = snapshot(s);
      expect(legalActions(s)).not.toContainEqual(STEAL);
      expect(applyAction(s, STEAL).ok).toBe(false);
      expect(s.runner.hand).toEqual(before.runner.hand);
      expect(s.runner.deck).toEqual(before.runner.deck);
      expect(s.runner.discardPile).toEqual(before.runner.discardPile);
      expect(s.runner.scoreArea).toEqual([]);
    },
  );

  it("control: with 6 cards in the grip the steal puts 2 on the bottom of the stack and 4 in the heap, and the agenda is stolen (CR 1.16.10b)", () => {
    let s = accessingObokata(6);
    const before = snapshot(s);
    expect(legalActions(s)).toContainEqual(STEAL);
    s = toRunnerAction(act(s, STEAL));
    expectStateDelta(before, s, {
      "runner.hand.length": -6,
      "runner.deck.length": 2,
      "runner.discardPile.length": 4,
      "runner.scoreArea": { from: [], to: [OBOKATA] },
    });
    // The 2 cards are under the cards the stack already held.
    expect(s.runner.deck.slice(0, -2)).toEqual(before.runner.deck);
    for (const id of s.runner.deck.slice(-2)) {
      expect(before.runner.hand).toContain(id);
    }
  });
});
