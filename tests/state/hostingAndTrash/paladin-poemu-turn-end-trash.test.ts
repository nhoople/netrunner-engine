/**
 * Paladin Poemu trashes 1 of the Runner's installed cards at the end of a
 * turn on which it hosts 3 or more credits, written from the CR and the
 * printed text alone.
 *
 * Paladin Poemu: "When your turn begins and whenever you steal an agenda,
 * place 1[credit] on this resource. ... When your turn ends, if there are 3
 * or more hosted credits, trash 1 of your installed cards."
 *
 * - CR 9.3.7c: a conditional ability with an "if" checks its condition as
 *   it would resolve; with fewer than 3 hosted credits it does nothing.
 * - CR 1.15.2b: "your installed cards" are the Runner's, and the Runner,
 *   whose ability it is, picks; a lone valid card is the only pick.
 * - CR 1.19.1: trashing moves a card to its owner's discard pile.
 *
 * Paladin Poemu is installed on the Runner's first turn; it gets its first
 * credit as their second turn begins, so it hosts 3 on their fourth turn.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { atCorpAction, drive, must } from "../../rulings/rulings-helpers.js";

/**
 * The Runner's `turn`th turn, at their first action, with Paladin Poemu
 * and `others` installed on their first turn.
 */
function runnerTurn(others: readonly string[], turn: number): GameState {
  let s = newGame({ grip: ["paladin-poemu", ...others] });
  s = endTurn(s);
  // Credits for the installs: how the Runner got them is not under test.
  s.runner.credits = 10;
  s = runnerInstall(s, "paladin-poemu-1");
  for (const c of others) s = runnerInstall(s, `${c}-1`);
  for (let t = 1; t < turn; t++) {
    s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
  }
  return s;
}

/**
 * Plays the Runner's turn to its end, stopping at the first choice or the
 * Corp's first action.
 */
function endRunnerTurn(s: GameState): GameState {
  // Spend the Runner's clicks on credits; the credits are not under test.
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return drive(s, atCorpAction);
}

const zoneOf = (s: GameState, id: string) => s.cards[id]!.zone;

describe("Paladin Poemu: when your turn ends, if 3 or more hosted credits, trash 1 of your installed cards (CR 9.3.7c, 1.15.2b)", () => {
  it("Paladin Poemu the only installed card, 3 hosted credits: it is trashed with no choice", () => {
    let s = runnerTurn([], 4);
    expect(s.cards["paladin-poemu-1"]!.hostedCredits).toBe(3);
    s = endRunnerTurn(s);
    expect(s.pendingChoice).toBeNull();
    expect(zoneOf(s, "paladin-poemu-1")).toBe("runner:heap");
    expect(s.runner.discardPile).toEqual(["paladin-poemu-1"]);
  });

  it.skip("Paladin Poemu and Akamatsu Mem Chip installed, 3 hosted credits: the Runner is offered both, picks Akamatsu, and Paladin Poemu stays (CR 1.15.2b; filed, area 11)", () => {
    let s = runnerTurn(["akamatsu-mem-chip"], 4);
    expect(s.cards["paladin-poemu-1"]!.hostedCredits).toBe(3);
    s = endRunnerTurn(s);
    expect(s.pendingChoice?.chooser).toBe("runner");
    const options = s.pendingChoice!.options;
    expect(options).toHaveLength(2);
    const named = ["paladin-poemu-1", "akamatsu-mem-chip-1"].filter((id) =>
      options.some((o) => o.id.includes(id)),
    );
    expect(anyOrder(named)).toEqual(
      anyOrder(["paladin-poemu-1", "akamatsu-mem-chip-1"]),
    );
    const akamatsu = options.find((o) => o.id.includes("akamatsu-mem-chip-1"))!;
    s = must(s, { type: "choose_option", optionId: akamatsu.id });
    expect(s.pendingChoice).toBeNull();
    expect(zoneOf(s, "akamatsu-mem-chip-1")).toBe("runner:heap");
    expect(zoneOf(s, "paladin-poemu-1")).toBe("runner:installed");
    expect(s.runner.discardPile).toEqual(["akamatsu-mem-chip-1"]);
  });

  it("control: with 2 hosted credits nothing is trashed at the end of the turn", () => {
    let s = runnerTurn(["akamatsu-mem-chip"], 3);
    expect(s.cards["paladin-poemu-1"]!.hostedCredits).toBe(2);
    s = endRunnerTurn(s);
    expect(s.pendingChoice).toBeNull();
    expect(zoneOf(s, "paladin-poemu-1")).toBe("runner:installed");
    expect(zoneOf(s, "akamatsu-mem-chip-1")).toBe("runner:installed");
    expect(s.runner.discardPile).toEqual([]);
  });
});
