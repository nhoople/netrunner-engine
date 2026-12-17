/**
 * Freelancer: the Corp trashes up to 2 of the Runner's installed resources,
 * written from the CR and the printed text alone.
 *
 * Freelancer: "Play only if the Runner is tagged. Trash up to 2 resources."
 *
 * - CR 1.15.2: the player resolving an instruction chooses its targets.
 *   Freelancer is the Corp's operation, so the Corp chooses.
 * - CR 1.15.2b: only valid targets may be chosen: installed resources.
 * - CR 1.15.2e: "each object ... can only be chosen as a target once for
 *   each announcement. If there are not enough valid targets available,
 *   then that player chooses as many distinct targets as possible".
 * - "up to 2": the Corp may stop after fewer than 2.
 * - CR 1.19.1: "Trashing is the act of moving an object to its owner's
 *   discard pile."
 */
import { describe, expect, it } from "vitest";
import { queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Side } from "../../../src/state/types/shared.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  endTurn,
  newGame,
  play,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const RESOURCES = ["daily-casts-1", "fan-site-1", "kati-jones-1"];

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

/** The choice `side` has open that names no card in `ids` (a way to stop). */
function stopOptions(s: GameState, side: Side, ids: readonly string[]) {
  return queryLegality(s)
    .legal.filter((e) => e.actor === side)
    .map((e) => e.action)
    .filter(
      (a) =>
        a.type === "choose_option" &&
        !ids.some((id) => a.optionId.includes(id)),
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
 * The Runner installs `resources` on their first turn; at the Corp's
 * second turn the Runner has 1 tag. The tag is set directly: how the
 * Runner was tagged is not what these tests are about.
 */
function tagged(resources: readonly string[]): GameState {
  let s = newGame({
    hq: ["freelancer"],
    grip: resources.map((id) => id.replace(/-1$/, "")),
  });
  s = toRunnerAction(endTurn(s));
  for (const id of resources) s = runnerInstall(s, id);
  s = toCorpAction(endTurn(s));
  s.runner.tags = 1;
  return s;
}

describe("Freelancer trashes up to 2 installed resources of the Corp's choice (CR 1.15.2e)", () => {
  it("the Corp trashes Daily Casts, then Fan Site: both go to the heap, Kati Jones stays and no third pick is offered (CR 1.15.2e, 1.19.1)", () => {
    const ready = tagged(RESOURCES);
    const before = snapshot(ready);
    let s = play(ready, "freelancer-1");
    expect(anyOrder(offered(s, "corp", RESOURCES))).toEqual(
      anyOrder(RESOURCES),
    );
    expect(offered(s, "runner", RESOURCES)).toEqual([]);
    s = choose(s, "corp", "daily-casts-1");
    expect(anyOrder(offered(s, "corp", RESOURCES))).toEqual(
      anyOrder(["fan-site-1", "kati-jones-1"]),
    );
    s = choose(s, "corp", "fan-site-1");

    expect(s.pendingChoice).toBeNull();
    expect(offered(s, "corp", RESOURCES)).toEqual([]);
    expect(s.runner.installed).toEqual(["kati-jones-1"]);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["daily-casts-1", "fan-site-1"]),
    );
    expect(s.cards["kati-jones-1"]!.zone).toBe("runner:installed");
    expect(s.corp.discardPile).toContain("freelancer-1");
    expectStateDelta(before, s, { "corp.clicks": -1 });
  });

  it("the Corp trashes Daily Casts and then stops: only Daily Casts goes to the heap (CR 1.15.2e)", () => {
    let s = play(tagged(RESOURCES), "freelancer-1");
    s = choose(s, "corp", "daily-casts-1");
    const stop = stopOptions(s, "corp", RESOURCES);
    expect(stop).toHaveLength(1);
    s = act(s, stop[0]!);

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["daily-casts-1"]);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["fan-site-1", "kati-jones-1"]),
    );
  });

  it("with 1 installed resource the Corp picks it and is done: it is trashed and no second pick is offered (CR 1.15.2e)", () => {
    let s = play(tagged(["daily-casts-1"]), "freelancer-1");
    expect(offered(s, "corp", ["daily-casts-1"])).toEqual(["daily-casts-1"]);
    s = choose(s, "corp", "daily-casts-1");

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.discardPile).toEqual(["daily-casts-1"]);
  });
});
