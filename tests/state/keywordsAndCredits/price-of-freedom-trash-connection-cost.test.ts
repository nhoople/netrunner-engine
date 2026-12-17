/**
 * The Price of Freedom: its additional cost trashes 1 installed connection
 * of the Runner's choice. Written from the CR and the printed text alone.
 *
 * The Price of Freedom: "As an additional cost to play this event, trash 1
 * installed connection resource. The Corp cannot advance cards during their
 * next turn. Remove this event from the game."
 *
 * - CR 1.16.10: "A player must pay all additional costs along with any
 *   regular costs in order to initiate an effect." CR 1.16.1: "If a player
 *   cannot pay the full cost of an action or ability all at once with cards
 *   and counters they control, they cannot use the effect associated with
 *   that cost." With no connection installed the event cannot be played.
 * - CR 8.6.6a: "If the played card is no longer in the play area when step
 *   8.6.7g is reached, it is not trashed." The event removes itself from
 *   the game, so it ends there, not in the heap (CR 1.2.1).
 * - CR 1.15.2b: only a connection resource (Kati Jones, The Source) may be
 *   chosen, not Daily Casts. The Runner pays their own cost and chooses.
 * - CR 1.19.1: a trashed card goes to its owner's heap.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  legalActions,
  queryLegality,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Side } from "../../../src/state/types/shared.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

const RIG = ["kati-jones-1", "the-source-1", "daily-casts-1"];

/** The cards among `ids` that `side` may choose now. */
function offered(s: GameState, side: Side, ids: readonly string[]): string[] {
  const legal = queryLegality(s).legal.filter((e) => e.actor === side);
  return ids.filter((id) =>
    legal.some(
      ({ action: a }) =>
        (a.type === "choose_option" && a.optionId.includes(id)) ||
        (a.type === "choose_trash_program" && a.cardId === id),
    ),
  );
}

/** `side` chooses `id` among the offered cards. */
function choose(s: GameState, side: Side, id: string): GameState {
  const entry = queryLegality(s).legal.find(
    ({ actor, action: a }) =>
      actor === side &&
      ((a.type === "choose_option" && a.optionId.includes(id)) ||
        (a.type === "choose_trash_program" && a.cardId === id)),
  );
  if (!entry) throw new Error(`${side} is not offered ${id}`);
  return act(s, entry.action);
}

/**
 * Corp turn 1 installs Hostile Takeover in a new remote; the Runner installs
 * `rig` on turn 1 and returns at their next action, The Price of Freedom in
 * the grip. The Runner's credits are set: what they paid with is not what
 * these tests are about.
 */
function rigged(rig: readonly string[]): GameState {
  let s = newGame({
    hq: ["hostile-takeover"],
    grip: [...rig.map((id) => id.replace(/-1$/, "")), "the-price-of-freedom"],
  });
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 10;
  for (const id of rig) s = runnerInstall(s, id);
  return toRunnerAction(s);
}

const playable = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "play_event" && a.cardId === "the-price-of-freedom-1",
  );

const advanceListed = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "advance" && a.cardId === "hostile-takeover-1",
  );

describe("The Price of Freedom's additional cost trashes 1 installed connection (CR 1.16.10)", () => {
  it("the Runner is offered Kati Jones and The Source, not Daily Casts; The Source is trashed and the Corp cannot advance on its next turn (CR 1.16.10, 1.15.2b)", () => {
    let s = play(rigged(RIG), "the-price-of-freedom-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(offered(s, "runner", RIG))).toEqual(
      anyOrder(["kati-jones-1", "the-source-1"]),
    );
    expect(s.pendingChoice?.options).toHaveLength(2);
    s = choose(s, "runner", "the-source-1");

    expect(s.pendingChoice).toBeNull();
    expect(s.cards["the-source-1"]!.zone).toBe("runner:heap");
    expect(s.runner.discardPile).not.toContain("kati-jones-1");
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["kati-jones-1", "daily-casts-1"]),
    );

    s = toCorpAction(endTurn(s));
    expect(advanceListed(s)).toBe(false);
    expect(
      applyAction(s, { type: "advance", cardId: "hostile-takeover-1" }).ok,
    ).toBe(false);
  });

  it("control: without The Price of Freedom the Corp may advance Hostile Takeover on that turn (CR 1.16.10)", () => {
    const s = toCorpAction(endTurn(rigged(RIG)));
    expect(advanceListed(s)).toBe(true);
  });

  it("with Kati Jones the only connection, Kati is trashed with no choice (CR 1.15.2b)", () => {
    const s = play(
      rigged(["kati-jones-1", "daily-casts-1"]),
      "the-price-of-freedom-1",
    );

    expect(s.pendingChoice).toBeNull();
    expect(s.cards["kati-jones-1"]!.zone).toBe("runner:heap");
    expect(s.runner.installed).toEqual(["daily-casts-1"]);
  });

  it.skip("once resolved, The Price of Freedom is removed from the game, not trashed (CR 8.6.6a, 1.2.1; filed, area 11)", () => {
    let s = play(rigged(RIG), "the-price-of-freedom-1");
    s = choose(s, "runner", "kati-jones-1");

    expect(s.pendingChoice).toBeNull();
    expect(s.cards["the-price-of-freedom-1"]!.zone).toBe("removed-from-game");
    expect(s.runner.discardPile).toEqual(["kati-jones-1"]);
  });

  it.skip("with only Daily Casts installed, The Price of Freedom cannot be played (CR 1.16.1, 1.16.10; filed, area 11)", () => {
    const s = rigged(["daily-casts-1"]);
    expect(s.runner.clicks).toBeGreaterThan(0);
    expect(playable(s)).toBe(false);
    expect(
      applyAction(s, { type: "play_event", cardId: "the-price-of-freedom-1" })
        .ok,
    ).toBe(false);
  });

  it("control: with Kati Jones installed, The Price of Freedom can be played (CR 1.16.10)", () => {
    expect(playable(rigged(["kati-jones-1", "daily-casts-1"]))).toBe(true);
  });
});
