/**
 * Under the Bus and Contract Killer: only an installed connection resource
 * may be chosen, written from the CR and the printed text alone.
 *
 * Under the Bus: "Play only if the Runner accessed a card during their last
 * turn. Trash 1 installed connection resource and take 1 bad publicity."
 * Contract Killer: "If there are at least 2 advancement tokens on Contract
 * Killer, it gains: "[click], [trash]: Trash a connection or do 2 meat
 * damage.""
 *
 * - CR 1.15.2: the player resolving the instruction (the Corp: both are
 *   Corp cards) chooses its targets.
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction": Kati Jones and John
 *   Masanori are connections, Daily Casts is not.
 * - CR 1.15.2e: with one valid target, that one is chosen.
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
  play,
  rez,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const RIG = ["kati-jones-1", "john-masanori-1", "daily-casts-1"];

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
 * The Runner installs `rig` on turn 1 and runs R&D, accessing its top card;
 * returns at the Corp's second turn. The Runner's credits are set: what
 * they paid with is not what these tests are about.
 */
function accessedLastTurn(rig: readonly string[]): GameState {
  let s = newGame({
    hq: ["under-the-bus"],
    grip: rig.map((id) => id.replace(/-1$/, "")),
  });
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 10;
  for (const id of rig) s = runnerInstall(s, id);
  s = act(s, { type: "basic_run", serverId: "rd" });
  s = passRun(s);
  return toCorpAction(endTurn(s));
}

/**
 * Contract Killer installed, advanced twice and rezzed on Corp turn 1; the
 * Runner installs `rig` on turn 1; returns at the Corp's second turn.
 */
function contractKiller(rig: readonly string[]): GameState {
  let s = newGame({
    hq: ["contract-killer"],
    grip: rig.map((id) => id.replace(/-1$/, "")),
  });
  s = corpInstall(s, "contract-killer-1", "new");
  s = advance(s, "contract-killer-1");
  s = advance(s, "contract-killer-1");
  s = rez(s, "contract-killer-1");
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 10;
  for (const id of rig) s = runnerInstall(s, id);
  return toCorpAction(endTurn(s));
}

describe("Under the Bus trashes 1 installed connection and gives the Corp 1 bad publicity (CR 1.15.2b)", () => {
  it("the Corp is offered Kati Jones and John Masanori, not Daily Casts; John is trashed and the Corp takes 1 bad publicity (CR 1.15.2b, 1.19.1)", () => {
    const ready = accessedLastTurn(RIG);
    const before = snapshot(ready);
    let s = play(ready, "under-the-bus-1");
    expect(anyOrder(offered(s, "corp", RIG))).toEqual(
      anyOrder(["kati-jones-1", "john-masanori-1"]),
    );
    expect(offered(s, "runner", RIG)).toEqual([]);
    s = choose(s, "corp", "john-masanori-1");

    expect(s.pendingChoice).toBeNull();
    expect(offered(s, "corp", RIG)).toEqual([]);
    expect(s.runner.discardPile).toEqual(["john-masanori-1"]);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["kati-jones-1", "daily-casts-1"]),
    );
    expect(s.corp.discardPile).toContain("under-the-bus-1");
    expectStateDelta(before, s, {
      "corp.badPublicity": { to: 1 },
      "corp.credits": -1,
      "corp.clicks": -1,
    });
  });

  it("with Kati Jones the only connection, Kati is trashed with no choice (CR 1.15.2e)", () => {
    const ready = accessedLastTurn(["kati-jones-1", "daily-casts-1"]);
    const before = snapshot(ready);
    const s = play(ready, "under-the-bus-1");

    expect(s.pendingChoice).toBeNull();
    expect(offered(s, "corp", RIG)).toEqual([]);
    expect(s.runner.discardPile).toEqual(["kati-jones-1"]);
    expect(s.runner.installed).toEqual(["daily-casts-1"]);
    expectStateDelta(before, s, { "corp.badPublicity": { to: 1 } });
  });
});

describe("Contract Killer trashes a connection, never another resource (CR 1.15.2b)", () => {
  it("choosing to trash a connection offers Kati Jones and John Masanori, not Daily Casts; the one picked is trashed (CR 1.15.2b, 1.19.1)", () => {
    let s = contractKiller(RIG);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "contract-killer-1",
      abilityId: "contract-killer-fire",
    });
    const mode = s.pendingChoice?.options.find((o) =>
      /connection/i.test(o.label),
    );
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options).toHaveLength(2);
    s = act(s, { type: "choose_option", optionId: mode!.id });
    expect(anyOrder(offered(s, "corp", RIG))).toEqual(
      anyOrder(["kati-jones-1", "john-masanori-1"]),
    );
    s = choose(s, "corp", "kati-jones-1");

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["kati-jones-1"]);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["john-masanori-1", "daily-casts-1"]),
    );
    expect(s.corp.discardPile).toContain("contract-killer-1");
  });
});
