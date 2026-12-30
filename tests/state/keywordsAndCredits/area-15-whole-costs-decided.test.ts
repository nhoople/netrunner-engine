/**
 * Two readings decided for this project where a card's words could be read
 * as a cost in full. Both were already right in the engine when written, so
 * these tests keep them.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  payWith,
  rez,
  runnerInstall,
  runToAccess,
  serverOf,
  takeOffer,
  toRunnerAction,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

describe("Sundew's 'pay 2 credits' is an instruction, not a cost (CR 1.2.4)", () => {
  /**
   * One Runner action with two runs: Archives, then Sundew's server through
   * Doppelgänger. Sundew gains 2 as the click is spent and the Corp rezzes
   * PAD Campaign (2) during the first run, so it has `credits` again when the
   * second run begins. Returns the state before and after that.
   */
  function runOnSundew(credits: number): {
    before: GameState;
    after: GameState;
  } {
    let s = newGame({
      hq: ["sundew", "pad-campaign"],
      grip: ["doppelganger"],
    });
    s = corpInstall(s, "sundew-1", "new");
    s = corpInstall(s, "pad-campaign-1", "new");
    s = rez(s, "sundew-1");
    const sundew = serverOf(s, "sundew-1");
    s = runnerInstall(toRunnerAction(s), "doppelganger-1");
    s = toRunnerAction(endTurn(s));
    // How the Corp came to have this many credits does not matter here.
    s.corp.credits = credits;
    s = act(s, { type: "basic_run", serverId: "archives" });
    // Archives is empty: the one answer before the run ends is to breach it.
    const again = `run:${sundew}`;
    s = walk(s, (x) => !!x.pendingChoice?.options.some((o) => o.id === again), {
      rez: ["pad-campaign-1"],
      answer: (x) => x.pendingChoice!.options[0]!.id,
    });
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits);
    const before = snapshot(s);
    return { before, after: takeOffer(s, again) };
  }

  it("with 1 credit when the run on its server begins, the Corp pays that 1 and the run goes on (CR 1.2.4)", () => {
    const { before, after } = runOnSundew(1);
    expectStateDelta(before, after, { "corp.credits": { from: 1, to: 0 } });
    expect(after.run).not.toBeNull();
  });

  it("control: with 3 credits, the Corp pays 2 (CR 1.2.4)", () => {
    const { before, after } = runOnSundew(3);
    expectStateDelta(before, after, { "corp.credits": { from: 3, to: 1 } });
  });
});

describe("Mirror replaces one spent recurring credit for each successful run on R&D (CR 1.10)", () => {
  /** Whizzard trashes Launch Campaign (2), paying `spent` of it with recurring credits. */
  function spendRecurring(spent: number): GameState {
    let s = newGame({
      hq: ["launch-campaign"],
      rd: Array<string>(10).fill("ice-wall"),
      grip: ["mirror"],
      runnerIdentity: "whizzard-master-gamer",
    });
    s = corpInstall(s, "launch-campaign-1", "new");
    const remote = serverOf(s, "launch-campaign-1");
    s = runnerInstall(toRunnerAction(s), "mirror-1");
    s = toRunnerAction(endTurn(s));
    s = runToAccess(s, remote, "launch-campaign-1");
    s = act(s, { type: "trash_accessed", cardId: "launch-campaign-1" });
    s = toRunnerAction(payWith(s, spent));
    expect(s.cards["launch-campaign-1"]!.zone).toBe("corp:archives");
    return s;
  }
  /** The recurring credits the Runner sees on Whizzard. */
  const onWhizzard = (s: GameState): number | null | undefined =>
    getPublicView(s, "runner").self.creditsOnCards[0]?.recurringCredits;

  /** A successful run on R&D, replacing a credit on Whizzard if Mirror offers it. */
  function runRd(s: GameState): GameState {
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = walk(s, (x) => !x.run, {
      answer: (x) => {
        const options = x.pendingChoice!.options;
        return (options.find((o) => o.id.includes("mirror")) ?? options[0]!).id;
      },
    });
    return toRunnerAction(s);
  }

  it("when 2 credits from one card were spent, a second successful run that turn replaces the second of them (CR 1.10)", () => {
    let s = spendRecurring(2);
    expect(onWhizzard(s)).toBe(1);
    s = runRd(s);
    expect(onWhizzard(s)).toBe(2);
    s = runRd(s);
    expect(onWhizzard(s)).toBe(3);
  });

  it("control: when 1 credit was spent, the second run has none left to replace (CR 1.10)", () => {
    let s = spendRecurring(1);
    expect(onWhizzard(s)).toBe(2);
    s = runRd(s);
    expect(onWhizzard(s)).toBe(3);
    s = runRd(s);
    expect(onWhizzard(s)).toBe(3);
  });
});
