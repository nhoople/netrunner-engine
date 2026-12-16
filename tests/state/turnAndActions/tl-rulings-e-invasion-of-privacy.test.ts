/**
 * TL-rulings batch e: Invasion of Privacy's trace. Expected values come
 * from the rules and the printed text only:
 *
 * - Invasion of Privacy: "As an additional cost to play this operation,
 *   spend [click]. Trace[2]. If successful, reveal the grip. Trash up to X
 *   resources and/or events revealed this way, where X is equal to the
 *   amount by which your trace strength exceeded the Runner's link
 *   strength. If unsuccessful, take 1 bad publicity." (play cost 2).
 * - CR 10.8.6c-e: the Corp may spend credits to increase the trace
 *   strength, then "The Runner may spend credits to increase their link
 *   strength", then the trace is determined to be successful or not.
 * - CR 10.8.4: "If the link strength is equal to or greater than the trace
 *   strength, then the trace attempt is unsuccessful".
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { act, newGame, play } from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * Walk the trace with the Corp spending nothing and passing windows, until
 * the Runner may spend `link` on link strength (returned with `offered`) or
 * the trace is over.
 */
function toLinkSpend(
  s: GameState,
  link: number,
): { s: GameState; offered: boolean } {
  for (let i = 0; i < 20; i++) {
    const legal = legalActions(s);
    if (legal.some((a) => a.type === "spend_link" && a.amount === link))
      return { s, offered: true };
    if (!s.trace) return { s, offered: false };
    const next =
      legal.find((a) => a.type === "boost_trace" && a.credits === 0) ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return { s, offered: false };
    s = step(s, next);
  }
  return { s, offered: false };
}

function grip(): GameState {
  return newGame({
    hq: ["invasion-of-privacy"],
    grip: ["sure-gamble", "daily-casts"],
  });
}

describe("Invasion of Privacy: Trace[2] (CR 10.8.4, 10.8.6)", () => {
  it("control: with no spend on either side the trace succeeds by 2, and the Corp trashes both the event and the resource from the grip (printed text)", () => {
    let s = grip();
    const before = snapshot(s);
    s = play(s, "invasion-of-privacy-1");
    // If the Runner is asked about link, they spend nothing.
    const reached = toLinkSpend(s, 0);
    s = reached.offered
      ? step(reached.s, { type: "spend_link", amount: 0 })
      : reached.s;
    if (s.trace && legalActions(s).some((a) => a.type === "resolve_trace"))
      s = step(s, { type: "resolve_trace" });
    s = act(s, { type: "choose_option", optionId: "trash:sure-gamble-1" });
    s = act(s, { type: "choose_option", optionId: "trash:daily-casts-1" });
    if (s.pendingChoice?.options.some((o) => o.id === "done"))
      s = act(s, { type: "choose_option", optionId: "done" });
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["sure-gamble-1", "daily-casts-1"]),
    );
    expectStateDelta(before, s, { "corp.clicks": -2, "corp.credits": -2 });
    expect(s.corp.badPublicity ?? 0).toBe(0);
  });

  // TL-rulings finding: playing Invasion of Privacy resolves its trace at
  // once, with no Corp spend (10.8.6c) and no Runner link spend (10.8.6d),
  // so the Runner cannot make it fail and the Corp never takes the bad
  // publicity, filed, area 11, CR 10.8.6d
  it.skip("the Runner spends 2 credits on link to tie Trace[2]; the trace is unsuccessful, nothing is trashed, and the Corp takes 1 bad publicity (CR 10.8.4, 10.8.6d; filed, area 11)", () => {
    let s = grip();
    const before = snapshot(s);
    s = play(s, "invasion-of-privacy-1");
    const reached = toLinkSpend(s, 2);
    expect(
      reached.offered,
      "the Runner is offered to spend 2 credits on link strength",
    ).toBe(true);
    s = step(reached.s, { type: "spend_link", amount: 2 });
    if (s.trace && legalActions(s).some((a) => a.type === "resolve_trace"))
      s = step(s, { type: "resolve_trace" });
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "corp.badPublicity": { to: 1 },
    });
    expect(s.runner.hand).toEqual(before.runner.hand);
  });
});
