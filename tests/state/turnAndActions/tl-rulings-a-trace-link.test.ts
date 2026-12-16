/**
 * TL-rulings batch a, item 1: a card's trace gives the Runner the chance to
 * spend credits on link strength before it is decided.
 *
 * CR 10.8.3: "After the Corp spends their credits, the Runner has the
 * opportunity to spend credits to establish their link strength."
 * CR 10.8.6c-e: the Corp may spend credits, then "The Runner may spend
 * credits to increase their link strength", then "The trace is determined
 * to be successful or unsuccessful."
 * CR 10.8.4: "If the link strength is equal to or greater than the trace
 * strength, then the trace attempt is unsuccessful".
 *
 * Punitive Counterstrike: "Trace[5]. If successful, do X meat damage. X is
 * equal to the sum of the printed agenda points on all agendas the Runner
 * stole during their last turn."
 * Archangel: "[subroutine] Trace[6]. If successful, add 1 installed Runner
 * card to the grip."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * From a trace's start, let the Corp spend nothing on trace strength
 * (CR 10.8.6c) and pass the windows on the way, until the Runner is offered
 * to spend credits on link strength or the trace is over. Returns the state
 * and whether the Runner was offered `spend_link` with `amount`.
 */
function toRunnerLinkSpend(
  s: GameState,
  amount: number,
): { s: GameState; offered: boolean } {
  for (let i = 0; i < 20; i++) {
    const legal = legalActions(s);
    if (legal.some((a) => a.type === "spend_link" && a.amount === amount)) {
      return { s, offered: true };
    }
    // The trace is over once it is gone and nothing is waiting on it.
    if (!s.trace) return { s, offered: false };
    const next =
      legal.find((a) => a.type === "boost_trace" && a.credits === 0) ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return { s, offered: false };
    s = step(s, next);
  }
  return { s, offered: false };
}

describe("a card's trace waits for the Runner's link spend (CR 10.8.3, 10.8.6d)", () => {
  // TL-rulings finding: playing Punitive Counterstrike resolves its trace at once, skipping the Corp's (10.8.6c) and the Runner's (10.8.6d) spend; the Runner takes the meat damage with credits to tie, CR 10.8.6d
  it.skip("Punitive Counterstrike: the Runner may spend 5 credits on link to tie Trace[5], and then takes no meat damage (CR 10.8.3, 10.8.4, 10.8.6d; filed, area 11)", () => {
    let s = newGame({
      hq: ["hostile-takeover", "punitive-counterstrike"],
      grip: ["sure-gamble"],
    });
    // Turn 1: the Corp installs an agenda; the Runner steals it (1 point).
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = toRunnerAction(s);
    s = startRun(s, "remote-1", "breach", null);
    s = passRun(s);
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
    // Credits for the link spend; how the Runner got them is not the point.
    s.runner.credits = 8;
    s = toCorpAction(s);

    const before = snapshot(s);
    s = step(s, {
      type: "play_operation",
      cardId: "punitive-counterstrike-1",
    });
    const reached = toRunnerLinkSpend(s, 5);
    expect(
      reached.offered,
      "the Runner is offered to spend 5 credits on link strength",
    ).toBe(true);
    s = step(reached.s, { type: "spend_link", amount: 5 });
    // Link 0 + 5 ties trace strength 5 + 0: the trace is unsuccessful.
    expectStateDelta(before, s, { "runner.credits": -5 });
    expect(s.runner.hand).toEqual(before.runner.hand);
  });

  // TL-rulings finding: Archangel's subroutine trace resolves at once as successful; the Runner is never offered to spend credits on link, CR 10.8.6d
  it.skip("Archangel's subroutine: the Runner may spend 6 credits on link to tie Trace[6], and then keeps their installed card (CR 10.8.3, 10.8.4, 10.8.6d; filed, area 11)", () => {
    let s = newGame({ hq: ["archangel"] });
    s = corpInstall(s, "archangel-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "runner-program-1");
    // Credits for the link spend; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = startRun(s, "hq", "approach_ice", 0);
    s = step(s, { type: "pass_window" }); // the Runner passes
    s = step(s, { type: "rez_ice", cardId: "archangel-1" });
    // Pass the approach and encounter windows; no subroutine is broken.
    const before = snapshot(s);
    let offered = false;
    for (let i = 0; i < 20 && !offered; i++) {
      const legal = legalActions(s);
      if (legal.some((a) => a.type === "spend_link" && a.amount === 6)) {
        offered = true;
        break;
      }
      if (s.pendingChoice) break; // the trace was decided: the Corp picks a card
      const next =
        legal.find((a) => a.type === "boost_trace" && a.credits === 0) ??
        legal.find((a) => a.type === "pass_window");
      if (!next) break;
      s = step(s, next);
    }
    expect(
      offered,
      "the Runner is offered to spend 6 credits on link strength",
    ).toBe(true);
    s = step(s, { type: "spend_link", amount: 6 });
    expectStateDelta(before, s, { "runner.credits": -6 });
    expect(s.runner.installed).toContain("runner-program-1");
  });
});
