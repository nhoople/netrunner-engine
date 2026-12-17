/**
 * Wake Up Call: the Corp chooses 1 installed piece of hardware or
 * non-virtual resource, and the Runner trashes it or suffers 4 meat damage.
 * Written from the CR and the printed text alone.
 *
 * Wake Up Call: "Play only if the Runner trashed a Corp card during their
 * last turn and the Runner has at least 1 installed piece of hardware or
 * non-virtual resource. Choose 1 installed piece of hardware or non-virtual
 * resource. The Runner must either trash that card or suffer 4 meat damage.
 * Remove this operation from the game."
 *
 * - CR 1.15.2, 1.15.2b: the Corp resolves its operation and chooses, and
 *   only valid targets: Akamatsu Mem Chip (hardware) and Daily Casts
 *   (non-virtual resource), not Fan Site (virtual).
 * - CR 1.19.1: a trashed card goes to its owner's heap.
 * - CR 8.6.6a: "If the played card is no longer in the play area when step
 *   8.6.7g is reached, it is not trashed." The operation removes itself
 *   from the game (CR 1.2.1).
 * - Meat damage trashes cards from the grip, 1 per point of damage.
 */
import { describe, expect, it } from "vitest";
import { legalActions, queryLegality } from "../../../src/index.js";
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
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";

const RIG = ["akamatsu-mem-chip-1", "daily-casts-1", "fan-site-1"];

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
 * Corp turn 1 installs PAD Campaign in a new remote. Runner turn 1 installs
 * the rig, runs the remote and pays to trash PAD Campaign on access; the
 * grip then holds 5 cards. Corp turn 2 plays Wake Up Call and picks Akamatsu
 * Mem Chip; returns at the Runner's choice. The Runner's credits are set:
 * what they paid with is not what these tests are about.
 */
function runnerToChoose(): GameState {
  let s = newGame({
    hq: ["pad-campaign", "wake-up-call"],
    grip: [
      ...RIG.map((id) => id.replace(/-1$/, "")),
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 10;
  for (const id of RIG) s = runnerInstall(s, id);
  s = act(s, { type: "basic_run", serverId: serverOf(s, "pad-campaign-1") });
  s = drive(s, (x) => legalActions(x).some((a) => a.type === "trash_accessed"));
  s = act(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
  s = toCorpAction(endTurn(s));
  expect(s.corp.discardPile).toContain("pad-campaign-1");
  expect(s.runner.hand).toHaveLength(5);

  s = play(s, "wake-up-call-1");
  expect(s.pendingChoice?.chooser).toBe("corp");
  expect(anyOrder(offered(s, "corp", RIG))).toEqual(
    anyOrder(["akamatsu-mem-chip-1", "daily-casts-1"]),
  );
  expect(s.pendingChoice?.options).toHaveLength(2);
  s = choose(s, "corp", "akamatsu-mem-chip-1");
  expect(s.pendingChoice?.chooser).toBe("runner");
  expect(s.pendingChoice?.options).toHaveLength(2);
  return s;
}

/** The Runner's option whose label says `what` ("trash" or "meat"). */
function runnerPicks(s: GameState, what: RegExp): GameState {
  const option = s.pendingChoice?.options.find((o) => what.test(o.label));
  if (!option) throw new Error(`no Runner option matching ${String(what)}`);
  return act(s, { type: "choose_option", optionId: option.id });
}

describe("Wake Up Call: the Corp chooses hardware or a non-virtual resource, the Runner trashes it or takes 4 meat damage (CR 1.15.2b)", () => {
  it.skip("the Corp is offered Akamatsu Mem Chip and Daily Casts, not Fan Site; the Runner trashes Akamatsu and keeps all 5 grip cards (CR 1.15.2b, 1.19.1, 4.1.1c; filed, area 11)", () => {
    const s = runnerPicks(runnerToChoose(), /trash/i);

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["akamatsu-mem-chip-1"]);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["daily-casts-1", "fan-site-1"]),
    );
    expect(s.runner.hand).toHaveLength(5);
  });

  it.skip("the Runner suffers 4 meat damage instead: Akamatsu Mem Chip stays and 1 card is left in the grip (CR 4.1.1c, 4.1.2b; filed, area 11)", () => {
    const s = runnerPicks(runnerToChoose(), /meat/i);

    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.runner.installed)).toEqual(anyOrder(RIG));
    expect(s.runner.hand).toHaveLength(1);
    expect(s.runner.discardPile).toHaveLength(4);
  });

  it.skip("once resolved, Wake Up Call is removed from the game, not trashed (CR 8.6.6a, 1.2.1; filed, area 11)", () => {
    const s = runnerPicks(runnerToChoose(), /trash/i);

    expect(s.cards["wake-up-call-1"]!.zone).toBe("removed-from-game");
    expect(s.corp.discardPile).not.toContain("wake-up-call-1");
  });
});
