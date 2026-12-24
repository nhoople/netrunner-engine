/**
 * Will-o'-the-Wisp: the Corp chooses which icebreaker goes to the bottom
 * of the stack (CR 1.15.2).
 *
 * Will-o'-the-Wisp: "Whenever the Runner makes a successful run on this
 * server, you may trash this upgrade. If you do, choose 1 installed
 * icebreaker that was used to break at least 1 subroutine during this run.
 * The Runner adds that icebreaker to the bottom of the stack."
 *
 * CR 1.15.2: "the player resolving that instruction must first choose the
 * targets required by that instruction." "You" is the Corp, so with two
 * icebreakers that each broke a subroutine this run, the Corp picks one,
 * and that one, not the other, goes to the bottom of the stack.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { getPublicView } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { walk, walkAndTake } from "../../helpers/walk.js";

/**
 * Will-o'-the-Wisp rezzed in a remote behind Ice Wall (inner) and Enigma
 * (outer); the Runner breaks an Enigma subroutine with Gordian Blade and
 * Ice Wall's with Corroder, and the run succeeds. Returns at the Corp's
 * choice of icebreaker, after the Corp has chosen to trash the upgrade.
 */
function wispChoosesBreaker(): GameState {
  let s = newGame({
    hq: ["will-o-the-wisp", "ice-wall", "enigma"],
    grip: ["corroder", "gordian-blade"],
  });
  // Enough credits to install and rez everything and to pay for the
  // breaks: how the players came by them is not what this test is about.
  s.corp.credits = 20;
  s.runner.credits = 20;
  s = corpInstall(s, "will-o-the-wisp-1", "new");
  const server = serverOf(s, "will-o-the-wisp-1");
  s = rez(s, "will-o-the-wisp-1");
  s = corpInstall(s, "ice-wall-1", { ice: server });
  s = corpInstall(s, "enigma-1", { ice: server });
  s = toRunnerAction(s);
  s = runnerInstall(s, "corroder-1");
  s = runnerInstall(s, "gordian-blade-1");
  s = startRun(s, server, "encounter_ice", 0, { rez: ["enigma-1"] });
  s = act(s, {
    type: "break_subroutine",
    breakerId: "gordian-blade-1",
    subIndex: 1,
  });
  s = act(s, {
    type: "break_subroutine",
    breakerId: "gordian-blade-1",
    subIndex: 0,
  });
  s = walkAndTake(
    s,
    (legal) =>
      legal.find(
        (a) => a.type === "break_subroutine" && a.breakerId === "corroder-1",
      ),
    { rez: ["ice-wall-1"] },
  );
  s = walk(
    s,
    (x) => x.pendingChoice?.sourceId === "will-o-the-wisp-1" || !x.run,
  );
  expect(s.pendingChoice?.sourceId).toBe("will-o-the-wisp-1");
  return act(s, { type: "choose_option", optionId: "trash" });
}

describe("Will-o'-the-Wisp: the Corp chooses which icebreaker is moved (CR 1.15.2)", () => {
  for (const [picked, other] of [
    ["corroder-1", "gordian-blade-1"],
    ["gordian-blade-1", "corroder-1"],
  ] as const) {
    it(`the Corp picks ${picked} and it, not ${other}, goes to the bottom of the stack (CR 1.15.2)`, () => {
      let s = wispChoosesBreaker();
      expect(getPublicView(s, "corp").pendingChoice?.chooser).toBe("corp");
      // One must be chosen: there is no option to decline (CR 1.15.2).
      expect(s.pendingChoice?.options).toHaveLength(2);
      const option = s.pendingChoice?.options.find((o) =>
        o.id.includes(picked),
      );
      expect(option, `an option naming ${picked}`).toBeDefined();
      s = act(s, { type: "choose_option", optionId: option!.id });
      expect(s.runner.deck.at(-1)).toBe(picked);
      expect(s.runner.installed).toContain(other);
      expect(s.runner.installed).not.toContain(picked);
    });
  }
});
