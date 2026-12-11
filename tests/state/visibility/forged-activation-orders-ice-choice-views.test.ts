/**
 * Forged Activation Orders: "Choose 1 unrezzed piece of ice. The Corp may
 * rez that ice. If they do not, they trash it."
 *
 * The Runner chooses among unrezzed ice, which are facedown and hidden
 * from the Runner (CR 1.21.1, 10.2.2a); playing the event lets the Runner
 * learn nothing about them (CR 10.2.2b). So the Runner's choice, and what a
 * spectator sees of it (CR 10.2.3a), are the same whatever those ice are.
 * The Corp may see its own facedown cards (CR 1.21.2a), so its view of the
 * rez-or-trash choice that follows may name the chosen ice.
 *
 * Each test plays two games that differ only in which ice are installed
 * (Ice Wall and Enigma, or Tollbooth and Data Raven), under the same ids.
 */
import { describe, expect, it } from "vitest";
import { applyAction, getPublicView } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

const GAME_A = { outer: "ice-wall", other: "enigma" } as const;
const GAME_B = { outer: "tollbooth", other: "data-raven" } as const;
const TITLES = ["Ice Wall", "Enigma", "Tollbooth", "Data Raven"];

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return result.state;
}

/**
 * `ice-hq` protects HQ and `ice-rd` protects R&D, both installed unrezzed
 * by the Corp's install action; the Runner plays Forged Activation Orders.
 * Returns the state with the Runner's choice of ice open.
 */
function playForgedActivationOrders(ice: {
  outer: string;
  other: string;
}): GameState {
  let s = newGame({ grip: ["forged-activation-orders"] });
  putCard(s, ice.outer, "corp:hq", { id: "ice-hq" });
  putCard(s, ice.other, "corp:hq", { id: "ice-rd" });
  s = corpInstall(s, "ice-hq", { ice: "hq" });
  s = corpInstall(s, "ice-rd", { ice: "rd" });
  s = toRunnerAction(endTurn(s));
  return step(s, {
    type: "play_event",
    cardId: "forged-activation-orders-1",
  });
}

/** The Runner picks the ice protecting HQ, by the option its own view offers for it. */
function chooseHqIce(s: GameState): GameState {
  const option = engineIdView(s, "runner").pendingChoice?.options.find((o) =>
    JSON.stringify(o.effect).includes('"ice-hq"'),
  );
  if (!option) throw new Error("no option chooses the ice protecting HQ");
  return step(s, { type: "choose_option", optionId: option.id });
}

describe("Forged Activation Orders: the Runner's choice of unrezzed ice names none (CR 10.2.2a, 10.2.2b)", () => {
  it("the Runner is offered one option per unrezzed ice, and no label names an ice (CR 10.2.2a)", () => {
    for (const ice of [GAME_A, GAME_B]) {
      const s = playForgedActivationOrders(ice);
      const choice = getPublicView(s, "runner").pendingChoice;
      expect(choice?.chooser).toBe("runner");
      expect(choice?.options).toHaveLength(2);
      const text = JSON.stringify(choice);
      for (const title of TITLES) expect(text).not.toContain(title);
    }
  });

  it("the Runner's view of the choice is the same whatever the unrezzed ice are (CR 10.2.2a, 10.2.2b)", () => {
    const a = playForgedActivationOrders(GAME_A);
    const b = playForgedActivationOrders(GAME_B);
    expect(getPublicView(a, "runner").pendingChoice?.chooser).toBe("runner");
    expect(getPublicView(a, "runner").pendingChoice).toEqual(
      getPublicView(b, "runner").pendingChoice,
    );
  });

  it("a spectator's view of the choice is the same whatever the unrezzed ice are (CR 10.2.3a)", () => {
    const a = playForgedActivationOrders(GAME_A);
    const b = playForgedActivationOrders(GAME_B);
    expect(getPublicView(a, "spectator").pendingChoice?.chooser).toBe("runner");
    expect(getPublicView(a, "spectator").pendingChoice).toEqual(
      getPublicView(b, "spectator").pendingChoice,
    );
  });

  it("while the Corp decides to rez or trash the chosen ice, the Runner's and a spectator's views are the same whatever it is (CR 10.2.2a)", () => {
    const a = chooseHqIce(playForgedActivationOrders(GAME_A));
    const b = chooseHqIce(playForgedActivationOrders(GAME_B));
    for (const viewer of ["runner", "spectator"] as const) {
      expect(getPublicView(a, viewer).pendingChoice?.chooser).toBe("corp");
      expect(getPublicView(a, viewer).pendingChoice).toEqual(
        getPublicView(b, viewer).pendingChoice,
      );
    }
  });

  it("control: the Corp's view of the rez-or-trash choice differs with the chosen ice (CR 1.21.2a)", () => {
    const a = chooseHqIce(playForgedActivationOrders(GAME_A));
    const b = chooseHqIce(playForgedActivationOrders(GAME_B));
    const corpA = getPublicView(a, "corp").pendingChoice;
    expect(corpA?.chooser).toBe("corp");
    expect(getPublicView(b, "corp").pendingChoice?.chooser).toBe("corp");
    expect(corpA).not.toEqual(getPublicView(b, "corp").pendingChoice);
  });
});
