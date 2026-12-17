/**
 * Retribution and Hammer: only an installed card of the printed types may be
 * chosen. Written from the CR and the printed text alone.
 *
 * Retribution: "Play only if the Runner is tagged. Trash 1 installed
 * program or piece of hardware."
 * Hammer: "[subroutine] Give the Runner 1 tag. [subroutine] Trash 1
 * installed resource or piece of hardware. [subroutine] Trash 1 installed
 * program that is not a decoder, fracter, or killer."
 *
 * - CR 1.15.2: the Corp resolves its own card's instruction and chooses.
 * - CR 1.15.2b: only valid targets: for Retribution Corroder (program) and
 *   Akamatsu Mem Chip (hardware), not Daily Casts (resource); for Hammer's
 *   second subroutine Daily Casts and Akamatsu Mem Chip, not Corroder.
 *   Corroder is a fracter, so Hammer's third subroutine cannot trash it.
 * - CR 1.15.2e: with one valid target, that one; with none, nothing.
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
  play,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";

const RIG = ["corroder-1", "akamatsu-mem-chip-1", "daily-casts-1"];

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
 * The Runner installs `rig` on turn 1; at the Corp's second turn the Runner
 * has 1 tag. The tag and the Runner's credits are set: how they got there
 * is not what these tests are about.
 */
function taggedRig(rig: readonly string[]): GameState {
  let s = newGame({
    hq: ["retribution"],
    grip: rig.map((id) => id.replace(/-1$/, "")),
  });
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 10;
  for (const id of rig) s = runnerInstall(s, id);
  s = toCorpAction(endTurn(s));
  s.runner.tags = 1;
  return s;
}

/**
 * Hammer protects HQ; the Runner installs `rig` and runs HQ, the Corp rezzes
 * Hammer and the Runner lets its subroutines resolve. Returns at the first
 * choice or the run's end. Both players' credits are set: what they paid
 * with is not what these tests are about.
 */
function hammerFires(rig: readonly string[]): GameState {
  let s = newGame({
    hq: ["hammer"],
    grip: rig.map((id) => id.replace(/-1$/, "")),
  });
  s.corp.credits = 10;
  s = corpInstall(s, "hammer-1", { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 10;
  for (const id of rig) s = runnerInstall(s, id);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["hammer-1"] });
  s = act(s, { type: "pass_window" });
  return drive(
    s,
    (x) =>
      !x.run ||
      queryLegality(x).legal.some((e) => e.action.type !== "pass_window"),
  );
}

describe("Retribution trashes 1 installed program or piece of hardware (CR 1.15.2b)", () => {
  it("the Corp is offered Corroder and Akamatsu Mem Chip, not Daily Casts, and the one picked is trashed (CR 1.15.2b, 1.19.1)", () => {
    let s = play(taggedRig(RIG), "retribution-1");
    expect(anyOrder(offered(s, "corp", RIG))).toEqual(
      anyOrder(["corroder-1", "akamatsu-mem-chip-1"]),
    );
    expect(offered(s, "runner", RIG)).toEqual([]);
    s = choose(s, "corp", "akamatsu-mem-chip-1");

    expect(offered(s, "corp", RIG)).toEqual([]);
    expect(s.runner.discardPile).toEqual(["akamatsu-mem-chip-1"]);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["corroder-1", "daily-casts-1"]),
    );
  });

  it("with only Daily Casts installed, nothing is trashed (CR 1.15.2e)", () => {
    const s = play(taggedRig(["daily-casts-1"]), "retribution-1");

    expect(s.pendingChoice).toBeNull();
    expect(offered(s, "corp", ["daily-casts-1"])).toEqual([]);
    expect(s.runner.installed).toEqual(["daily-casts-1"]);
    expect(s.runner.discardPile).toEqual([]);
    expect(s.corp.discardPile).toContain("retribution-1");
  });
});

describe("Hammer's second subroutine trashes 1 installed resource or piece of hardware (CR 1.15.2b)", () => {
  it("the Corp is offered Daily Casts and Akamatsu Mem Chip, not Corroder; Daily Casts is trashed and Corroder, a fracter, survives the third subroutine (CR 1.15.2b, 1.19.1)", () => {
    let s = hammerFires(RIG);
    expect(anyOrder(offered(s, "corp", RIG))).toEqual(
      anyOrder(["daily-casts-1", "akamatsu-mem-chip-1"]),
    );
    expect(offered(s, "runner", RIG)).toEqual([]);
    s = choose(s, "corp", "daily-casts-1");
    s = drive(s, (x) => !x.run);

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["daily-casts-1"]);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["corroder-1", "akamatsu-mem-chip-1"]),
    );
  });

  it("with only Akamatsu Mem Chip installed, it is trashed with no choice (CR 1.15.2e)", () => {
    const s = drive(hammerFires(["akamatsu-mem-chip-1"]), (x) => !x.run);

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.discardPile).toEqual(["akamatsu-mem-chip-1"]);
  });
});
