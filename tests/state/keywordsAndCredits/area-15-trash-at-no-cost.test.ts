/**
 * A card trashed "at no cost", as decided by Nathaniel on 2026-12-27. Written
 * from the rules, the printed cards and the decision alone.
 *
 * Credit Crash: "Trash the first non-agenda card you access during this run at
 * no cost. The Corp can spend credits equal to the rez or play cost of the
 * accessed card to prevent this trash."
 * Daniela Jorge Inácio: "As an additional cost to trash this upgrade, the
 * Runner must add 2 cards from the grip at random to the bottom of the stack."
 *
 * CR 1.16.5 says what "ignoring all costs" removes and does not say what "at
 * no cost" does. Decided: nothing is paid, her additional cost included. The
 * same goes for Edward Kim's "at no cost", which trashes operations only: no
 * operation has an additional cost to trash, so no position shows it.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

describe("Credit Crash trashes Daniela Jorge Inácio at no cost (CR 1.16.5, 1.16.10; decided 2026-12-27)", () => {
  const DANIELA = "daniela-jorge-inacio-1";

  /** Credit Crash's run accesses Daniela; the Corp is asked to pay 2 credits. */
  function crashDaniela(grip: number): GameState {
    let s = newGame({
      hq: ["daniela-jorge-inacio"],
      grip: ["credit-crash", ...Array<string>(grip).fill("easy-mark")],
    });
    setZone(s, "runner:grip", [
      "credit-crash-1",
      ...Array.from({ length: grip }, (_, i) => `easy-mark-${i + 1}`),
    ]);
    s = corpInstall(s, DANIELA, "new");
    // Her additional cost applies while she is active (CR 9.1.8).
    s = rez(s, DANIELA);
    const serverId = serverOf(s, DANIELA);
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "play_event", cardId: "credit-crash-1", serverId });
    s = passRun(s);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.runner.hand).toHaveLength(grip);
    return s;
  }

  for (const grip of [4, 1, 0]) {
    it(`with ${grip} cards in the grip, she is trashed and the Runner adds none to the stack`, () => {
      let s = crashDaniela(grip);
      const before = snapshot(s);
      const refuse = s.pendingChoice!.options.find(
        (o) => !/pay/i.test(o.label),
      )!;
      s = act(s, { type: "choose_option", optionId: refuse.id });
      // No additional cost is asked for on the way out of the run.
      expect(s.pendingChoice).toBeNull();
      expectStateDelta(before, s, {
        [`cards.${DANIELA}.zone`]: { to: "corp:archives" },
      });
      expect(s.runner.hand).toEqual(before.runner.hand);
      expect(s.runner.deck).toEqual(before.runner.deck);
      expect(s.runner.credits).toBe(before.runner.credits);
    });
  }
});
