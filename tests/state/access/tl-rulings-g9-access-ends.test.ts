/**
 * TL-rulings batch g9, items G9-1 and G9-2: a reaction of the Runner's at
 * the start of an access moves the accessed card, so the access ends and the
 * Corp's ability pending in the same window is lost.
 *
 * CR 9.2.8b: "Reaction windows give both players priority, starting with the
 * active player."
 * CR 9.2.8e: "The player with priority cannot pass if they control any
 * pending mandatory abilities."
 * CR 7.1.7: "If a card moves to another location while it is being accessed,
 * the access ends immediately."
 * CR 9.2.8f: "If a reaction window opens due to a timing structure
 * beginning, and during that reaction window the timing structure ends ...
 * then the reaction window immediately closes. All remaining abilities
 * associated with the window lose their pending status without being
 * triggered, even if they are mandatory abilities."
 * CR 1.16.5c: "If a player is directed to ignore "all costs", all elements of
 * the relevant cost are removed, including additional costs, so that the
 * total cost becomes 0."
 *
 * These tests read the access as the timing structure 9.2.8f names (the
 * reading the gap-finder notes state; no ruling settles it).
 *
 * By Any Means: "Play only as your first [click]. For the remainder of the
 * turn, whenever you access a card not in Archives, trash it and suffer 1
 * meat damage."
 * Snare!: "When the Runner accesses this asset anywhere except in Archives,
 * you may pay 4[credit]. If you do, give the Runner 1 tag and do 3 net
 * damage."
 * Ganked!: "When the Runner accesses this upgrade, you may trash it to choose
 * a rezzed piece of ice protecting this server. The Runner encounters that
 * ice."
 * Pop-up Window: "When the Runner encounters this ice, gain 1[credit].
 * [subroutine] End the run unless the Runner pays 1[credit]."
 * Whistleblower: "Whenever you make a successful run, you may trash this
 * resource to choose a card name. The next time this run you access an
 * agenda with the chosen name, steal it, ignoring all costs. (You are no
 * longer accessing it.)"
 * Fetal AI: "When the Runner accesses this agenda anywhere except in
 * Archives, do 2 net damage. As an additional cost to steal this agenda, the
 * Runner must pay 2[credit]."
 * Red Herrings: "Persistent → As an additional cost to steal an agenda from
 * this server or its root, the Runner must pay 5[credit]."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/**
 * Play on until the run is over and no choice is open: the run goes on
 * passively (`passRun`) and each choice that opens is answered with the
 * option `answer` names.
 */
function playOut(s: GameState, answer: (s: GameState) => string): GameState {
  for (let i = 0; i < 30; i++) {
    if (s.pendingChoice) {
      s = act(s, { type: "choose_option", optionId: answer(s) });
    } else if (s.run) {
      s = passRun(s);
    } else {
      return s;
    }
  }
  throw new Error("playOut: the run did not end");
}

/**
 * The Corp takes every offer its cards make (pay for Snare!, trash Ganked!),
 * the Runner pays to keep the run going through Pop-up Window, and any other
 * choice takes By Any Means' option if it has one, else the first.
 */
function eager(s: GameState): string {
  const ids = s.pendingChoice!.options.map((o) => o.id);
  return (
    ids.find((id) => id === "pay") ??
    ids.find((id) => id === "trash-encounter") ??
    ids.find((id) => id === "unless-pay") ??
    ids.find((id) => id.includes("by-any-means")) ??
    ids[0]!
  );
}

describe("By Any Means trashes the accessed card first, ending the access before the Corp's access ability (CR 9.2.8b, 9.2.8e, 7.1.7, 9.2.8f)", () => {
  // TL-rulings finding (cut C, CR 9.2.8f, 7.1.7): By Any Means moves the accessed Snare! to Archives, which ends the access, yet the engine still opens Snare!'s pay-4 choice for the Corp (1 tag, 3 net damage).
  it.skip("G9-1 Snare!: By Any Means trashes it and does 1 meat damage; Snare! never fires, so the Corp keeps its 4 credits and gives no tag or net damage (filed, cut C)", () => {
    let s = newGame({
      hq: ["snare"],
      grip: ["by-any-means", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "snare-1", "new");
    s = toRunnerAction(s);
    s = play(s, "by-any-means-1");
    s = startRun(s, "remote-1", "breach", null);
    const before = snapshot(s);
    expect(
      before.corp.credits,
      "the Corp could pay Snare!'s 4",
    ).toBeGreaterThanOrEqual(4);
    s = act(s, { type: "access_card", cardId: "snare-1" });
    s = playOut(s, eager);
    expectStateDelta(before, s, {
      "cards.snare-1.zone": { to: "corp:archives" },
      // 1 meat damage from By Any Means, and no net damage from Snare!.
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
    });
    expect(s.corp.credits, "the Corp never paid Snare!'s 4").toBe(
      before.corp.credits,
    );
    expect(s.runner.tags, "Snare! gave no tag").toBe(0);
  });

  it("G9-1 control: without By Any Means, Snare! fires: the Corp pays 4, gives 1 tag and does 3 net damage (Snare! printed text)", () => {
    let s = newGame({
      hq: ["snare"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "snare-1", "new");
    s = startRun(s, "remote-1", "breach", null);
    const before = snapshot(s);
    s = act(s, { type: "access_card", cardId: "snare-1" });
    s = playOut(s, eager);
    expectStateDelta(before, s, {
      "corp.credits": -4,
      "runner.tags": 1,
      "runner.hand.length": -3,
    });
  });

  // TL-rulings finding (cut C, CR 9.2.8f, 7.1.7): By Any Means moves the accessed Ganked! to Archives, which ends the access, yet the engine still lets Ganked! fire, and the Runner encounters Pop-up Window again.
  it.skip("G9-1 Ganked!: By Any Means trashes it; Ganked! never fires, so the Runner does not encounter Pop-up Window again (filed, cut C)", () => {
    let s = newGame({
      hq: ["ganked", "pop-up-window"],
      grip: ["by-any-means", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "ganked-1", "new");
    s = corpInstall(s, "pop-up-window-1", { ice: "remote-1" });
    s = toRunnerAction(s);
    s = play(s, "by-any-means-1");
    const before = snapshot(s);
    // The Corp rezzes Pop-up Window as the Runner approaches it (CR 6.9.2b).
    s = startRun(s, "remote-1", "encounter_ice", 0, {
      rez: ["pop-up-window-1"],
    });
    s = playOut(s, eager);
    expectStateDelta(before, s, {
      "cards.ganked-1.zone": { to: "corp:archives" },
      // One encounter with Pop-up Window, on the way in: the Corp gains 1
      // and the Runner pays 1 to go on. A forced encounter would repeat both.
      "corp.credits": 1,
      "runner.credits": -1,
      // 1 meat damage from By Any Means.
      "runner.hand.length": -1,
    });
  });
});

describe("Whistleblower steals the named agenda ignoring all costs, ending the access before Fetal AI's damage (CR 1.16.5c, 7.1.7, 9.2.8f)", () => {
  /**
   * Fetal AI and rezzed Red Herrings in one remote; the Runner, with
   * Whistleblower installed or not, runs it with 0 credits and reaches the
   * breach (naming Fetal AI with Whistleblower when it is installed).
   */
  function toBreach(withWhistleblower: boolean): GameState {
    let s = newGame({
      hq: ["fetal-ai", "red-herrings"],
      grip: ["whistleblower", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "fetal-ai-1", "new");
    s = corpInstall(s, "red-herrings-1", { root: "remote-1" });
    s = rez(s, "red-herrings-1");
    s = toRunnerAction(s);
    if (withWhistleblower) s = runnerInstall(s, "whistleblower-1");
    s = toRunnerAction(s);
    // The Runner has no credits; how they spent them is not the point.
    s.runner.credits = 0;
    s = act(s, { type: "basic_run", serverId: "remote-1" });
    for (let i = 0; i < 30 && !s.run?.breaching; i++) {
      if (s.pendingChoice) {
        const ids = s.pendingChoice.options.map((o) => o.id);
        const named = ids.find((id) => id === "wb-name:Fetal AI");
        s = act(s, {
          type: "choose_option",
          optionId: named ?? ids.find((id) => id === "breach") ?? ids[0]!,
        });
      } else {
        // Pass each window, going on past the ice-free approach (CR 6.9.4c).
        const go = legalActions(s).some((a) => a.type === "continue_run");
        s = act(s, { type: go ? "continue_run" : "pass_window" });
      }
    }
    expect(s.run?.breaching, "the Runner breaches the remote").toBeTruthy();
    return s;
  }

  // TL-rulings finding (cut C, CR 9.2.8f, 1.16.5c, 7.1.7): Whistleblower steals the named Fetal AI ignoring all costs, ending the access, but the engine still does Fetal AI's 2 net damage and offers only finish_access, so the agenda stays in the server.
  it.skip("G9-2: the Runner with 0 credits steals Fetal AI, paying neither Red Herrings' 5 nor Fetal AI's 2, and takes no net damage (filed, cut C)", () => {
    let s = toBreach(true);
    expect(s.cards["whistleblower-1"]!.zone).toBe("runner:heap");
    const before = snapshot(s);
    s = act(s, { type: "access_card", cardId: "fetal-ai-1" });
    s = playOut(s, (x) => x.pendingChoice!.options[0]!.id);
    expectStateDelta(before, s, {
      "cards.fetal-ai-1.zone": { to: "runner:score" },
    });
    expect(s.runner.credits, "no cost was paid").toBe(0);
    expect(s.runner.hand.length, "Fetal AI's 2 net damage was lost").toBe(
      before.runner.hand.length,
    );
  });

  it("G9-2 control: without Whistleblower, the Runner with 0 credits cannot steal Fetal AI (CR 1.16.10b)", () => {
    let s = toBreach(false);
    s = act(s, { type: "access_card", cardId: "fetal-ai-1" });
    const steal = { type: "steal_agenda" as const, cardId: "fetal-ai-1" };
    expect(legalActions(s)).not.toContainEqual(steal);
    expect(applyAction(s, steal).ok).toBe(false);
    s = playOut(s, (x) => x.pendingChoice!.options[0]!.id);
    expect(s.cards["fetal-ai-1"]!.zone).toBe("server:remote-1:root");
    expect(s.runner.scoreArea).toEqual([]);
  });
});
