/**
 * Scheherazade as an install destination (CR 1.13.6a, 8.5.16b). Expected
 * values come from the rules and the printed text only:
 *
 * - Scheherazade: "Scheherazade can host any number of programs. Whenever
 *   you install a program on Scheherazade, gain 1[credit]."
 * - CR 1.13.6a: a card that describes the types of cards it can host, with
 *   no ability that hosts cards onto itself, "is permitted as an eligible
 *   installation destination for the types of cards listed"; the host is
 *   chosen in step 8.5.16b.
 * - Corroder's install cost is 2[credit]; Akamatsu Mem Chip is hardware.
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
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const ON_SCHEHERAZADE = { kind: "host_card", hostId: "scheherazade-1" };

const destinationsOf = (s: GameState, cardId: string) =>
  legalActions(s)
    .filter(
      (a): a is Extract<Action, { type: "basic_install" }> =>
        a.type === "basic_install" && a.cardId === cardId,
    )
    .map((a) => a.destination);

/** The Runner's action with Scheherazade installed. */
function withScheherazade(): GameState {
  let s = newGame({
    grip: ["scheherazade", "corroder", "akamatsu-mem-chip"],
  });
  s = toRunnerAction(s);
  // Credits for the installs: not what the test is about.
  s.runner.credits = 10;
  return toRunnerAction(runnerInstall(s, "scheherazade-1"));
}

describe("Scheherazade can host programs (CR 1.13.6a)", () => {
  it("the basic install action offers Scheherazade as a destination for a program, beside the rig (CR 1.13.6a, 8.5.16b)", () => {
    const destinations = destinationsOf(withScheherazade(), "corroder-1");
    expect(destinations).toContainEqual(ON_SCHEHERAZADE);
    expect(destinations).toContainEqual({ kind: "installed" });
  });

  it("control: Scheherazade is not offered for hardware, a type it does not list (CR 1.13.6a)", () => {
    const destinations = destinationsOf(
      withScheherazade(),
      "akamatsu-mem-chip-1",
    );
    expect(destinations).toContainEqual({ kind: "installed" });
    expect(destinations).not.toContainEqual(ON_SCHEHERAZADE);
  });

  it("installing a program on Scheherazade hosts it there and gains the Runner 1[credit]", () => {
    let s = withScheherazade();
    const before = snapshot(s);
    s = act(s, {
      type: "basic_install",
      cardId: "corroder-1",
      destination: ON_SCHEHERAZADE,
    } as Action);
    // Corroder costs 2[credit]; Scheherazade gives 1[credit] back.
    expectStateDelta(before, s, {
      "runner.credits": -1,
      "cards.corroder-1.hostId": { to: "scheherazade-1" },
    });
  });

  it("control: installing the same program in the rig gains no credit", () => {
    let s = withScheherazade();
    const before = snapshot(s);
    s = runnerInstall(s, "corroder-1");
    expectStateDelta(before, s, { "runner.credits": -2 });
    expect(s.cards["corroder-1"]?.hostId).toBeUndefined();
  });
});
