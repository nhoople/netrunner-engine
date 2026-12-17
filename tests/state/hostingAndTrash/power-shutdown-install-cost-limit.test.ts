/**
 * Power Shutdown: the Runner trashes an installed program or piece of
 * hardware with an install cost no more than the number of cards the Corp
 * trashed from R&D, written from the CR and the printed text alone.
 *
 * Power Shutdown: "Play only if the Runner made a run during their last
 * turn. Trash any number of cards from the top of R&D. The Runner trashes
 * an installed program or piece of hardware with an install cost equal to
 * or less than the number of cards you trashed this way."
 * Install costs: Corroder 2, Gordian Blade 4, Akamatsu Mem Chip 1; Daily
 * Casts is a resource.
 *
 * - CR 1.15.2b: the Runner, who trashes, picks among the valid cards only;
 *   CR 1.15.2e: with no valid card there is nothing to trash.
 * - CR 1.19.1: trashing moves a card to its owner's discard pile.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

const RIG = [
  "corroder-1",
  "gordian-blade-1",
  "akamatsu-mem-chip-1",
  "daily-casts-1",
];

/**
 * Runner turn 1 installs `rig`; Runner turn 2 runs Archives; Corp turn 3
 * plays Power Shutdown and trashes `trash` cards from R&D (six Hedge Funds
 * on top). Returns after that choice.
 */
function shutdown(rig: readonly string[], trash: number): GameState {
  let s = newGame({
    hq: ["power-shutdown"],
    grip: rig.map((id) => id.replace(/-1$/, "")),
    rd: Array<string>(6).fill("hedge-fund"),
  });
  s = endTurn(s);
  // Credits for the installs: how the Runner got them is not under test.
  s.runner.credits = 20;
  for (const id of rig) s = runnerInstall(s, id);
  s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
  s = act(s, { type: "basic_run", serverId: "archives" });
  s = passRun(s);
  s = toCorpAction(endTurn(toRunnerAction(s)));
  s = act(s, { type: "play_operation", cardId: "power-shutdown-1" });
  expect(s.pendingChoice?.chooser).toBe("corp");
  return act(s, { type: "choose_option", optionId: `trash-${trash}` });
}

const named = (s: GameState, ids: readonly string[]) =>
  ids.filter((id) => s.pendingChoice?.options.some((o) => o.id.includes(id)));

const zoneOf = (s: GameState, id: string) => s.cards[id]!.zone;

describe("Power Shutdown: the Runner trashes a program or hardware costing no more than the cards trashed from R&D (CR 1.15.2b)", () => {
  it("2 cards trashed from R&D: the Runner is offered exactly Corroder and Akamatsu Mem Chip, picks Corroder, and only Corroder is trashed", () => {
    let s = shutdown(RIG, 2);
    expect(
      s.corp.discardPile.filter((id) => id.startsWith("hedge-fund")),
    ).toHaveLength(2);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice!.options).toHaveLength(2);
    expect(anyOrder(named(s, RIG))).toEqual(
      anyOrder(["corroder-1", "akamatsu-mem-chip-1"]),
    );
    const corroder = s.pendingChoice!.options.find((o) =>
      o.id.includes("corroder-1"),
    )!;
    s = act(s, { type: "choose_option", optionId: corroder.id });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
    for (const id of [
      "gordian-blade-1",
      "akamatsu-mem-chip-1",
      "daily-casts-1",
    ]) {
      expect(zoneOf(s, id)).toBe("runner:installed");
    }
  });

  it("0 cards trashed from R&D: no installed card costs 0 or less, so nothing is trashed", () => {
    const s = shutdown(RIG, 0);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual([]);
    for (const id of RIG) expect(zoneOf(s, id)).toBe("runner:installed");
  });

  it("4 cards trashed from R&D, only Gordian Blade installed: Gordian Blade (cost 4) is trashed", () => {
    let s = shutdown(["gordian-blade-1"], 4);
    if (s.pendingChoice) {
      expect(s.pendingChoice.chooser).toBe("runner");
      expect(named(s, RIG)).toEqual(["gordian-blade-1"]);
      s = act(s, {
        type: "choose_option",
        optionId: s.pendingChoice.options[0]!.id,
      });
    }
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["gordian-blade-1"]);
  });
});
