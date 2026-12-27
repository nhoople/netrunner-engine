/**
 * Aggressive Secretary: when the Runner accesses it and the Corp pays
 * 2[credit], the Corp trashes 1 program for each advancement token on it.
 * Written from the CR and the printed text alone.
 *
 * Aggressive Secretary: "Aggressive Secretary can be advanced. If you pay
 * 2[credit] when the Runner accesses Aggressive Secretary, trash 1 program
 * for each advancement token on Aggressive Secretary."
 *
 * - CR 1.15.2: the Corp resolves its card's ability and chooses.
 * - CR 1.15.2e: "each object ... can only be chosen as a target once for
 *   each announcement. If there are not enough valid targets available,
 *   then that player chooses as many distinct targets as possible". Its
 *   example: Aggressive Secretary with three advancement counters and two
 *   installed programs trashes both.
 * - CR 1.16.11a: "If you pay": the Corp may decline, and then nothing is
 *   trashed.
 * - CR 1.19.1: a trashed card goes to its owner's heap.
 */
import { describe, expect, it } from "vitest";
import { queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Side } from "../../../src/state/types/shared.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const RIG = ["corroder-1", "datasucker-1", "gordian-blade-1"];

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
 * Corp turn 1 installs Aggressive Secretary in a new remote and advances it
 * twice; the Runner installs `rig` on turn 1 and runs the remote. Returns
 * at the Corp's offer to pay. The Runner's credits are set: what they paid
 * with is not what these tests are about.
 */
function accessed(
  rig: readonly string[],
  { tokens = 2, credits = 5 } = {},
): GameState {
  let s = newGame({
    hq: ["aggressive-secretary"],
    grip: rig.map((id) => id.replace(/-1$/, "")),
  });
  s = corpInstall(s, "aggressive-secretary-1", "new");
  for (let i = 0; i < tokens; i++) s = advance(s, "aggressive-secretary-1");
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 10;
  s.corp.credits = credits;
  for (const id of rig) s = runnerInstall(s, id);
  s = act(s, {
    type: "basic_run",
    serverId: serverOf(s, "aggressive-secretary-1"),
  });
  s = passRun(s);
  expect(s.cards["aggressive-secretary-1"]!.advancementCounters ?? 0).toBe(
    tokens,
  );
  expect(s.pendingChoice?.chooser).toBe("corp");
  return s;
}

/** The Corp's option to pay, or to decline, on access. */
function corpAnswers(s: GameState, pay: boolean): GameState {
  const options = s.pendingChoice?.options ?? [];
  expect(options).toHaveLength(2);
  const option = options.find((o) =>
    pay ? /pay/i.test(o.label) : !/pay/i.test(o.label),
  );
  if (!option) throw new Error("no such option");
  return act(s, { type: "choose_option", optionId: option.id });
}

describe("Aggressive Secretary trashes 1 program per advancement token when the Corp pays 2 (CR 1.15.2e)", () => {
  it("with 2 tokens and 3 programs the Corp picks two programs one after the other: both are trashed, one stays, and the Corp pays 2 (CR 1.15.2e, 1.19.1)", () => {
    const ready = accessed(RIG);
    const before = snapshot(ready);
    let s = corpAnswers(ready, true);
    expect(anyOrder(offered(s, "corp", RIG))).toEqual(anyOrder(RIG));
    expect(offered(s, "runner", RIG)).toEqual([]);
    s = choose(s, "corp", "gordian-blade-1");
    expect(anyOrder(offered(s, "corp", RIG))).toEqual(
      anyOrder(["corroder-1", "datasucker-1"]),
    );
    s = choose(s, "corp", "datasucker-1");
    expect(offered(s, "corp", RIG)).toEqual([]);
    s = drive(s, (x) => !x.run);

    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["gordian-blade-1", "datasucker-1"]),
    );
    expect(s.runner.installed).toEqual(["corroder-1"]);
    expectStateDelta(before, s, { "corp.credits": -2 });
  });

  it("with only Corroder installed, Corroder is trashed and no second pick is offered (CR 1.15.2e)", () => {
    let s = corpAnswers(accessed(["corroder-1"]), true);
    if (offered(s, "corp", ["corroder-1"]).length > 0) {
      s = choose(s, "corp", "corroder-1");
    }
    expect(offered(s, "corp", ["corroder-1"])).toEqual([]);
    s = drive(s, (x) => !x.run);

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
  });

  it("control: the Corp declines to pay, so nothing is trashed and the Corp's credits are unchanged (CR 1.16.11a)", () => {
    const ready = accessed(RIG);
    const credits = ready.corp.credits;
    let s = corpAnswers(ready, false);
    s = drive(s, (x) => !x.run);

    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.runner.installed)).toEqual(anyOrder(RIG));
    expect(s.runner.discardPile).toEqual([]);
    expect(s.corp.credits).toBe(credits);
  });

  it("the Corp is offered to pay with exactly 2 credits, not with 1 (CR 1.16.1)", () => {
    const labels = (credits: number) =>
      accessed(["corroder-1"], { credits }).pendingChoice!.options.map(
        (o) => o.label,
      );
    expect(labels(2)).toEqual(["Pay 2¢: trash 2 program(s)", "Decline"]);
    expect(labels(1)).toEqual(["Decline"]);
  });

  it("with no tokens the Corp may still pay, and trashes nothing (CR 1.16.1, 9.12.2b)", () => {
    const s = corpAnswers(accessed(["corroder-1"], { tokens: 0 }), true);
    expect(s.corp.credits).toBe(3);
    expect(s.runner.installed).toEqual(["corroder-1"]);
  });
});
