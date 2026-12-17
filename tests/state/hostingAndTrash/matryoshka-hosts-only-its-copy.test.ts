/**
 * Matryoshka's click ability hosts only a copy of Matryoshka from the
 * grip. Written from the printed text and the Comprehensive Rules alone.
 *
 * - Matryoshka (program, install 3): "[click]: Host a copy of Matryoshka
 *   from your grip faceup on this program. (It is not installed.)"
 * - CR 1.16.1: "If a player cannot pay the full cost of an action or
 *   ability all at once with cards and counters they control, they cannot
 *   use the effect associated with that cost." The cost is [click] alone.
 * - CR 1.2.4: "as much of that instruction as possible is carried out. Any
 *   parts of the instruction that are not possible to carry out are
 *   ignored."
 * - CR 1.13.2a: a card hosted without reference to installing it does not
 *   become installed.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";

const HOST: Action = {
  type: "use_paid_ability",
  cardId: "matryoshka-1",
  abilityId: "matryoshka-host",
};

/** Matryoshka installed from a grip of `grip`, at the Runner's next action. */
function board(grip: readonly string[]): GameState {
  let s = newGame({ grip: ["matryoshka", ...grip] });
  s = toRunnerAction(s);
  s = runnerInstall(s, "matryoshka-1");
  return toRunnerAction(s);
}

/** The ids of the cards hosted on the installed Matryoshka. */
function hosted(s: GameState): string[] {
  return Object.values(s.cards)
    .filter((c) => c.hostId === "matryoshka-1")
    .map((c) => c.id);
}

describe("Matryoshka hosts only a copy of itself (card text; CR 1.16.1, 1.2.4, 1.13.2a)", () => {
  it("with only Sure Gamble in the grip, the ability costs a click and hosts nothing; Sure Gamble stays in the grip", () => {
    let s = board(["sure-gamble"]);
    expect(s.runner.clicks).toBe(3);
    expect(legalActions(s)).toContainEqual(HOST);
    s = act(s, HOST);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.clicks).toBe(2);
    expect(hosted(s)).toEqual([]);
    expect(s.runner.hand).toContain("sure-gamble-1");
    expect(s.cards["sure-gamble-1"]!.zone).toBe("runner:grip");
  });

  it("with a second Matryoshka in the grip, that copy is hosted faceup and not installed; Sure Gamble stays in the grip", () => {
    let s = board(["sure-gamble", "matryoshka"]);
    s = act(s, HOST);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.clicks).toBe(2);
    expect(hosted(s)).toEqual(["matryoshka-2"]);
    const copy = s.cards["matryoshka-2"]!;
    expect(copy.faceup).toBe(true);
    expect(s.runner.installed).not.toContain("matryoshka-2");
    expect(s.runner.hand).not.toContain("matryoshka-2");
    expect(s.runner.hand).toContain("sure-gamble-1");
  });
});
