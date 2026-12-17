/**
 * "Knickknack" O'Brian: the first time each turn a run begins, the Runner
 * may trash 1 of their other installed cards, gaining its printed install
 * cost and drawing 1 card; Knickknack itself is not offered, and a second
 * run that turn offers nothing. Expected values come from the printed text
 * and the Comprehensive Rules (v26.03) alone.
 *
 * - "Knickknack" O'Brian: "The first time each turn a run begins, you may
 *   trash 1 of your other installed cards. If you do, gain credits equal to
 *   its printed install cost and draw 1 card."
 * - Daily Casts: install cost 3. Corroder: install cost 2.
 * - CR 2.3.4: "Hardware, programs, and resources have an install cost."
 * - CR 1.19.1: "Trashing is the act of moving an object to its owner's
 *   discard pile."
 *
 * Set up by legal actions: the Runner installs Knickknack O'Brian, Daily
 * Casts and Corroder on their first turn and runs Archives on their second.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

const KNICKKNACK = "knickknack-obrian-1";
const DAILY_CASTS = "daily-casts-1";
const CORRODER = "corroder-1";

/** The Runner's first action of their second turn, at 0 credits. */
function board(): GameState {
  let s = newGame({ grip: ["knickknack-obrian", "daily-casts", "corroder"] });
  s = endTurn(s);
  // Enough credits for the three installs: set, not earned.
  s.runner.credits = 7;
  s = runnerInstall(s, KNICKKNACK);
  s = runnerInstall(s, DAILY_CASTS);
  s = runnerInstall(s, CORRODER);
  s = toRunnerAction(toCorpAction(s));
  expect(s.runner.clicks).toBe(4);
  // Knickknack's gain is counted from 0: set, not spent.
  s.runner.credits = 0;
  return s;
}

describe('"Knickknack" O\'Brian: the first run of the turn may trash another installed card for its printed install cost and a draw (card text, CR 2.3.4)', () => {
  it("the first run's beginning offers exactly Daily Casts, Corroder and declining; trashing Daily Casts gains 3 and draws 1; a second run that turn offers nothing", () => {
    let s = board();
    const before = snapshot(s);
    s = act(s, { type: "basic_run", serverId: "archives" });
    expect(s.pendingChoice?.chooser).toBe("runner");
    const options = s.pendingChoice!.options;
    expect(anyOrder(options.map((o) => o.id))).toEqual(
      anyOrder([`trash:${DAILY_CASTS}`, `trash:${CORRODER}`, "decline"]),
    );
    expect(options.map((o) => o.id).join(" ")).not.toContain(KNICKKNACK);
    s = act(s, { type: "choose_option", optionId: `trash:${DAILY_CASTS}` });
    expectStateDelta(before, s, {
      "runner.credits": 3,
      "runner.hand.length": 1,
      "runner.deck.length": -1,
      [`cards.${DAILY_CASTS}.zone`]: {
        from: "runner:installed",
        to: "runner:heap",
      },
    });
    expect(s.cards[CORRODER]!.zone).toBe("runner:installed");
    expect(s.cards[KNICKKNACK]!.zone).toBe("runner:installed");

    s = passRun(s);
    expect(s.run).toBeNull();
    s = toRunnerAction(s);
    const second = snapshot(s);
    s = act(s, { type: "basic_run", serverId: "archives" });
    expect(s.pendingChoice).toBeNull();
    s = passRun(s);
    expect(s.runner.credits).toBe(second.runner.credits);
    expect(s.runner.hand).toEqual(second.runner.hand);
    expect(s.cards[CORRODER]!.zone).toBe("runner:installed");
  });

  it("control: declining trashes nothing, gains nothing and draws nothing", () => {
    let s = board();
    const hand = s.runner.hand.length;
    const deck = s.runner.deck.length;
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = act(s, { type: "choose_option", optionId: "decline" });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.credits).toBe(0);
    expect(s.runner.hand).toHaveLength(hand);
    expect(s.runner.deck).toHaveLength(deck);
    expect(s.runner.discardPile).toEqual([]);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder([KNICKKNACK, DAILY_CASTS, CORRODER]),
    );
  });
});
