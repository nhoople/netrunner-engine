/**
 * Embezzle: instead of breaching HQ, name a type, reveal 2 cards from HQ at
 * random, trash each revealed card of that type and gain 4 for each.
 * Written from the CR and the printed text alone.
 *
 * Embezzle (play cost 1): "Run HQ. If successful, instead of breaching HQ,
 * name asset, ice, operation or upgrade, then reveal 2 cards from HQ at
 * random. Trash each revealed card that has the named type, then gain
 * 4[credit] for each card trashed this way."
 *
 * HQ holds exactly 2 cards, both ice, so the 2 revealed at random are those
 * 2 whatever the random pick.
 *
 * - CR 1.21.6: a revealed card "remains visible to the relevant player(s)
 *   until the entire ability is finished resolving or the card moves to a
 *   different location."
 * - CR 1.14.5: the Runner controls Embezzle and names the type.
 * - CR 1.19.1: trashed cards go to Archives.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import { act, corpInstall, endTurn, newGame } from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/**
 * Corp turn 1 draws PAD Campaign and installs it, leaving Ice Wall and
 * Enigma in HQ. Runner turn 1, at its first action.
 */
function runnerTurn1(): GameState {
  let s = newGame({
    hq: ["ice-wall", "enigma"],
    rd: ["pad-campaign"],
    grip: ["embezzle"],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = endTurn(s);
  expect(anyOrder(s.corp.hand)).toEqual(anyOrder(["ice-wall-1", "enigma-1"]));
  return s;
}

/** Play Embezzle and run HQ to its choice of a type. */
function toNaming(s: GameState): GameState {
  s = act(s, { type: "play_event", cardId: "embezzle-1", serverId: "hq" });
  s = drive(s, () => false);
  return s;
}

function name(s: GameState, type: string): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => o.id.endsWith(type) || o.label.toLowerCase() === type,
  );
  expect(option, `an option naming ${type}`).toBeDefined();
  s = act(s, { type: "choose_option", optionId: option!.id });
  return s.run ? drive(s, () => false) : s;
}

describe("Embezzle: trash each revealed HQ card of the named type and gain 4 for each (CR 1.21.6)", () => {
  it("the Runner names one of asset, ice, operation or upgrade (CR 1.14.5)", () => {
    const s = toNaming(runnerTurn1());
    expect(s.pendingChoice?.chooser).toBe("runner");
    const options = s.pendingChoice!.options;
    expect(options).toHaveLength(4);
    for (const type of ["asset", "ice", "operation", "upgrade"]) {
      expect(
        options.filter(
          (o) => o.id.endsWith(type) || o.label.toLowerCase() === type,
        ),
      ).toHaveLength(1);
    }
  });

  it("naming ice: both revealed ice are trashed and the Runner gains 8 (CR 1.21.6, 1.19.1)", () => {
    const ready = runnerTurn1();
    const before = snapshot(ready);
    const s = name(toNaming(ready), "ice");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toEqual([]);
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(["ice-wall-1", "enigma-1"]),
    );
    expect(s.runner.discardPile).toEqual(["embezzle-1"]);
    // Play cost 1, then 4 for each of the 2 ice trashed.
    expectStateDelta(before, s, { "runner.credits": 7, "runner.clicks": -1 });
  });

  it("control: naming asset, neither revealed ice is trashed and the Runner gains nothing", () => {
    const ready = runnerTurn1();
    const before = snapshot(ready);
    const s = name(toNaming(ready), "asset");
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.corp.hand)).toEqual(anyOrder(["ice-wall-1", "enigma-1"]));
    expect(s.corp.discardPile).toEqual([]);
    expectStateDelta(before, s, { "runner.credits": -1, "runner.clicks": -1 });
  });
});
