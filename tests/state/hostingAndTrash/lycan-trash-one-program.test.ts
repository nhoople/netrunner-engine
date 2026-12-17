/**
 * Lycan's subroutine trashes 1 installed program of the Corp's choice.
 * Written from the CR and the printed text alone.
 *
 * Lycan: "[subroutine] Trash 1 program."
 *
 * - CR 1.15.2: the Corp resolves its ice's subroutine and chooses.
 * - CR 1.15.2b, 1.15.2c: only installed programs are valid targets ("only
 *   counters in the play area and installed cards are valid targets").
 * - CR 1.15.2e: with one valid target, that one; with none, nothing, and
 *   the subroutine still resolves.
 * - CR 1.19.1: a trashed card goes to its owner's heap.
 */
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
 * Lycan protects HQ; the Runner installs `rig` and runs HQ, the Corp rezzes
 * Lycan and the Runner lets its subroutine resolve. Returns after the
 * Runner passes. The Corp's credits are set: what it paid with is not what
 * these tests are about.
 */
function lycanFires(rig: readonly string[]): GameState {
  let s = newGame({
    hq: ["lycan"],
    grip: rig.map((id) => id.replace(/-1$/, "")),
  });
  s.corp.credits = 10;
  s = corpInstall(s, "lycan-1", { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  for (const id of rig) s = runnerInstall(s, id);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["lycan-1"] });
  return act(s, { type: "pass_window" });
}

describe("Lycan trashes 1 installed program of the Corp's choice (CR 1.15.2b)", () => {
  it("with Corroder and Datasucker installed, the Corp picks Datasucker: it is trashed and Corroder stays (CR 1.15.2b, 1.19.1)", () => {
    let s = lycanFires(["corroder-1", "datasucker-1"]);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(
      anyOrder(offered(s, "corp", ["corroder-1", "datasucker-1"])),
    ).toEqual(anyOrder(["corroder-1", "datasucker-1"]));
    expect(s.pendingChoice?.options).toHaveLength(2);
    s = choose(s, "corp", "datasucker-1");
    s = drive(s, (x) => !x.run);

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["datasucker-1"]);
    expect(s.runner.installed).toEqual(["corroder-1"]);
  });

  it("with only Corroder installed, Corroder is trashed with no choice (CR 1.15.2e)", () => {
    const s = drive(lycanFires(["corroder-1"]), (x) => !x.run);

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
  });

  it("with no program installed, the subroutine resolves and nothing is trashed (CR 1.15.2e)", () => {
    const s = drive(lycanFires(["daily-casts-1"]), (x) => !x.run);

    expect(s.run).toBeNull();
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual(["daily-casts-1"]);
    expect(s.runner.discardPile).toEqual([]);
  });
});
