/**
 * Corporate Town: the Corp chooses which installed resource it trashes
 * (CR 1.15.2).
 *
 * Corporate Town: "When your turn begins, you may trash 1 installed
 * resource. Trashing a resource this way cannot be prevented."
 *
 * CR 1.15.2: "the player resolving that instruction must first choose the
 * targets required by that instruction." The Corp resolves Corporate
 * Town's ability, so with two resources installed the Corp picks the one
 * trashed, and that one, not the other, goes to the heap.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { getPublicView } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { atCorpAction, drive } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

/**
 * Corporate Town rezzed (forfeiting a scored Hostile Takeover) and the
 * Runner's Armitage Codebusting and Kati Jones installed, at Corporate
 * Town's offer when the Corp's next turn begins.
 */
function corporateTownOffer(): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "corporate-town"],
    grip: ["armitage-codebusting", "kati-jones"],
  });
  s = installAndScore(s, "hostile-takeover-1");
  // The Corp identity's own "when you score" offer: not what this test is about.
  if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
    s = act(s, { type: "choose_option", optionId: "decline" });
  }
  s = toRunnerAction(s);
  s = runnerInstall(s, "armitage-codebusting-1");
  s = runnerInstall(s, "kati-jones-1");
  s = toCorpAction(s);
  s = corpInstall(s, "corporate-town-1", "new");
  // Its additional rez cost forfeits the one scored agenda.
  s = act(s, { type: "rez_asset", cardId: "corporate-town-1" });
  expect(s.cards["corporate-town-1"]?.rezzed).toBe(true);
  s = endTurn(s);
  // The Runner's turn: each click takes a credit, then play on to the
  // Corp's turn, where Corporate Town's offer opens.
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atCorpAction);
  expect(s.pendingChoice?.sourceId).toBe("corporate-town-1");
  return act(s, { type: "choose_option", optionId: "trash" });
}

describe("Corporate Town: the Corp chooses which resource is trashed (CR 1.15.2)", () => {
  for (const [picked, other] of [
    ["kati-jones-1", "armitage-codebusting-1"],
    ["armitage-codebusting-1", "kati-jones-1"],
  ] as const) {
    it(`the Corp picks ${picked} and that resource, not ${other}, is trashed (CR 1.15.2)`, () => {
      let s = corporateTownOffer();
      expect(getPublicView(s, "corp").pendingTrashProgram?.chooser).toBe(
        "corp",
      );
      const before = snapshot(s);
      s = act(s, { type: "choose_trash_program", cardId: picked });
      expectStateDelta(before, s, { "runner.discardPile.length": 1 });
      expect(s.runner.discardPile).toContain(picked);
      expect(s.runner.installed).toContain(other);
      expect(s.runner.installed).not.toContain(picked);
    });
  }
});
