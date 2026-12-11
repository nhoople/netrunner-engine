/**
 * Hivemind installed on Scheherazade: two of the Runner's conditional
 * abilities meet their conditions on one install, and the Runner orders
 * them (CR 9.2.8d, 9.6.2). Expected values come from the rules and the
 * printed text only:
 *
 * - Hivemind: "Place 1 virus counter on Hivemind when it is installed."
 *   Install cost 3[credit].
 * - Scheherazade: "Whenever you install a program on Scheherazade, gain
 *   1[credit]."
 * - CR 9.6.2: each ability that met its condition is created pending in the
 *   next reaction window.
 * - CR 9.2.8d: "The player with priority during a reaction window may
 *   trigger their pending abilities in any order".
 */
import { describe, expect, it } from "vitest";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** The Runner's action with Scheherazade installed. */
function withScheherazade(): GameState {
  let s = newGame({ grip: ["scheherazade", "hivemind"] });
  s = toRunnerAction(s);
  // Credits for the installs: not what the test is about.
  s.runner.credits = 10;
  return toRunnerAction(runnerInstall(s, "scheherazade-1"));
}

function hivemindOnScheherazade(s: GameState): GameState {
  return act(s, {
    type: "basic_install",
    cardId: "hivemind-1",
    destination: { kind: "host_card", hostId: "scheherazade-1" },
  } as Action);
}

/** Choose the option labelled `title`, then any order choice left. */
function triggerFirst(s: GameState, title: string): GameState {
  const first = s.pendingChoice?.options.find((o) => o.label === title);
  expect(first, `${title} is offered to trigger`).toBeTruthy();
  s = act(s, { type: "choose_option", optionId: first!.id });
  for (let i = 0; i < 3 && s.pendingChoice; i++) {
    const rest = s.pendingChoice.options[0]!;
    s = act(s, { type: "choose_option", optionId: rest.id });
  }
  return s;
}

describe("Hivemind installed on Scheherazade (CR 9.2.8d, 9.6.2)", () => {
  it("the Runner is offered the order of Scheherazade's and Hivemind's abilities (CR 9.2.8d)", () => {
    const s = hivemindOnScheherazade(withScheherazade());
    expect(s.pendingChoice, "an order choice is open").toBeTruthy();
    expect(s.pendingChoice!.chooser).toBe("runner");
    expect(anyOrder(s.pendingChoice!.options.map((o) => o.label))).toEqual(
      anyOrder(["Hivemind", "Scheherazade"]),
    );
  });

  it("Hivemind first: the virus counter and the credit both land (CR 9.6.2)", () => {
    const start = withScheherazade();
    const before = snapshot(start);
    const s = triggerFirst(hivemindOnScheherazade(start), "Hivemind");
    // Hivemind costs 3[credit]; Scheherazade gives 1[credit] back.
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "cards.hivemind-1.hostId": { to: "scheherazade-1" },
    });
    expect(s.cards["hivemind-1"]?.virusCounters).toBe(1);
  });

  it("Scheherazade first: the credit and the virus counter both land (CR 9.6.2)", () => {
    const start = withScheherazade();
    const before = snapshot(start);
    const s = triggerFirst(hivemindOnScheherazade(start), "Scheherazade");
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "cards.hivemind-1.hostId": { to: "scheherazade-1" },
    });
    expect(s.cards["hivemind-1"]?.virusCounters).toBe(1);
  });

  it("control: Hivemind installed in the rig meets only its own condition, so there is no order to choose and no credit", () => {
    const start = withScheherazade();
    const before = snapshot(start);
    const s = runnerInstall(start, "hivemind-1");
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, { "runner.credits": -3 });
    expect(s.cards["hivemind-1"]?.virusCounters).toBe(1);
  });
});
