/**
 * Macrophage's second subroutine trashes 1 installed virus program of the
 * Corp's choice. Written from the CR and the printed text alone.
 *
 * Macrophage: "[subroutine] Trace[4]. If successful, purge virus counters.
 * [subroutine] Trace[3]. If successful, trash 1 virus. [subroutine]
 * Trace[2]. If successful, remove a virus in the heap from the game.
 * [subroutine] Trace[1]. If successful, end the run."
 *
 * - CR 1.15.2: the Corp resolves its ice's subroutine and chooses.
 * - CR 1.15.2b: only valid targets: installed viruses (Datasucker, Imp),
 *   not Corroder or Gordian Blade.
 * - CR 1.15.2c: with no zone named, only installed cards are valid.
 * - CR 1.15.2e: with one valid target, that one; with none, nothing.
 * - CR 1.19.1: a trashed card goes to its owner's heap.
 *
 * The Runner has 0 link, so each trace succeeds when nobody boosts. The
 * Runner breaks the third subroutine with Gordian Blade, so the trashed
 * virus stays in the heap to be seen there.
 */
import { runnerLink } from "../../../src/state/keywordsAndCredits/link.js";
import { describe, expect, it } from "vitest";
import { queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Side } from "../../../src/state/types/shared.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";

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
 * Macrophage protects HQ; the Runner installs `rig` and Gordian Blade on
 * turn 1, runs HQ on turn 2, the Corp rezzes Macrophage, and the Runner
 * pumps Gordian Blade to 7 strength and breaks only the third subroutine.
 * Returns after the Runner passes, with the subroutines resolving. Both
 * players' credits are set: what they paid with is not what these tests
 * are about.
 */
function subroutinesFire(rig: readonly string[]): GameState {
  let s = newGame({
    hq: ["macrophage"],
    grip: [...rig.map((id) => id.replace(/-1$/, "")), "gordian-blade"],
  });
  s.corp.credits = 10;
  s = corpInstall(s, "macrophage-1", { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 20;
  for (const id of [...rig, "gordian-blade-1"]) s = runnerInstall(s, id);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["macrophage-1"] });
  expect(runnerLink(s)).toBe(0);
  for (let i = 0; i < 5; i++) {
    s = act(s, {
      type: "use_paid_ability",
      cardId: "gordian-blade-1",
      abilityId: "gordian-pump",
    });
  }
  s = act(s, {
    type: "break_subroutine",
    breakerId: "gordian-blade-1",
    subIndex: 2,
  });
  return act(s, { type: "pass_window" });
}

describe("Macrophage trashes 1 installed virus of the Corp's choice (CR 1.15.2b)", () => {
  const RIG = ["datasucker-1", "imp-1", "corroder-1"];

  it("the Corp is offered Datasucker and Imp only, picks Imp, and Imp is trashed (CR 1.15.2b, 1.19.1)", () => {
    let s = subroutinesFire(RIG);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(offered(s, "corp", [...RIG, "gordian-blade-1"]))).toEqual(
      anyOrder(["datasucker-1", "imp-1"]),
    );
    expect(s.pendingChoice?.options).toHaveLength(2);
    s = choose(s, "corp", "imp-1");
    s = drive(s, (x) => !x.run);

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["imp-1"]);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["datasucker-1", "corroder-1", "gordian-blade-1"]),
    );
  });

  it("with Datasucker the only virus, it is trashed with no choice (CR 1.15.2e)", () => {
    const s = drive(subroutinesFire(["datasucker-1"]), (x) => !x.run);

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["datasucker-1"]);
    expect(s.runner.installed).toEqual(["gordian-blade-1"]);
  });

  it("with no virus installed, nothing is trashed (CR 1.15.2e)", () => {
    const s = drive(subroutinesFire(["corroder-1"]), (x) => !x.run);

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual([]);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["corroder-1", "gordian-blade-1"]),
    );
  });
});
