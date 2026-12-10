/**
 * Net Shield: "[interrupt] → The first time each turn you would suffer net
 * damage, you may pay 1[credit] to prevent 1 net damage."
 *
 * When net damage becomes imminent an interrupt window opens (CR 9.9.4) in
 * which the Runner may use a relevant paid ability interrupt (CR 9.9.4d).
 * "The first time ... would" counts the times net damage becomes imminent,
 * not whether it resolves: the first one uses up the trigger even when it is
 * declined or prevented by another card (CR 9.9.5a).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  endTurn,
  newGame,
  play,
  runnerInstall,
  startRun,
  passRun,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const NET_SHIELD: Action = {
  type: "use_paid_ability",
  cardId: "net-shield-1",
  abilityId: "net-shield-prevent",
};

/** The same fields with the same values, in any key order. */
const key = (a: Action) =>
  JSON.stringify(Object.entries(a).sort(([x], [y]) => x.localeCompare(y)));

/** Take `action`, which must be one `legalActions` lists now. */
function step(s: GameState, action: Action): GameState {
  const listed = legalActions(s).some((a) => key(a) === key(action));
  expect(listed, `${JSON.stringify(action)} is listed at ${s.timingKey}`).toBe(
    true,
  );
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

function netShieldOffered(s: GameState): boolean {
  return legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.cardId === "net-shield-1",
  );
}

function feedbackFilterOffered(s: GameState): boolean {
  return legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.cardId === "feedback-filter-1",
  );
}

/**
 * The Corp's second turn, at its first action, with two Neural EMPs in HQ
 * ("Play only if the Runner made a run during their last turn. Do 1 net
 * damage."): the Runner installed Net Shield (and Feedback Filter) and ran
 * Archives on their turn.
 */
function corpTurnWithTwoNeuralEmps(): GameState {
  let s = newGame({
    hq: ["neural-emp", "neural-emp"],
    grip: ["net-shield", "feedback-filter", "sure-gamble", "sure-gamble"],
  });
  s = endTurn(s);
  s = runnerInstall(s, "net-shield-1");
  s = runnerInstall(s, "feedback-filter-1");
  s = passRun(startRun(s, "archives", "initiation", null));
  s = endTurn(s);
  // Set directly: enough credits for Feedback Filter (3) and Net Shield (1);
  // how the Runner came by them is not what these tests are about.
  s.runner.credits = 10;
  return s;
}

describe("Net Shield prevents 1 of the first net damage each turn (CR 9.9.4b-d, 9.9.5a)", () => {
  it("is offered when the first net damage of the turn is imminent, and using it pays 1 credit and prevents 1 of Snare!'s 3 net damage (CR 9.9.4d)", () => {
    // Snare! on top of R&D once the Corp's first draw takes Hedge Fund.
    let s = newGame({
      rd: ["hedge-fund", "snare"],
      grip: ["net-shield", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "net-shield-1");
    s = startRun(s, "rd", "breach", null);
    s = step(s, { type: "access_card", cardId: "snare-1" });
    s = step(s, { type: "choose_option", optionId: "pay" });

    expect(netShieldOffered(s)).toBe(true);
    const before = snapshot(s);
    s = step(s, NET_SHIELD);
    s = step(s, { type: "accept_damage" });
    // 3 net damage, 1 prevented: 2 cards from the grip to the heap.
    expectStateDelta(before, s, {
      "runner.credits": -1,
      "runner.hand.length": -2,
      "runner.discardPile.length": 2,
    });
  });

  it("control: the first Neural EMP of the Corp's turn offers Net Shield (CR 9.9.4d)", () => {
    let s = corpTurnWithTwoNeuralEmps();
    s = play(s, "neural-emp-1");
    expect(netShieldOffered(s)).toBe(true);
  });

  it("is not offered for the second net damage of the turn after it was used on the first (CR 9.9.5a)", () => {
    let s = corpTurnWithTwoNeuralEmps();
    s = play(s, "neural-emp-1");
    s = step(s, NET_SHIELD);
    s = step(s, { type: "accept_damage" });
    s = play(s, "neural-emp-2");
    // The second net damage's interrupt window is open: Feedback Filter,
    // which has no "first time" condition, is offered in it.
    expect(feedbackFilterOffered(s)).toBe(true);
    expect(netShieldOffered(s)).toBe(false);
  });

  it("is not offered for the second net damage of the turn when the Runner declined it on the first (CR 9.9.5a)", () => {
    let s = corpTurnWithTwoNeuralEmps();
    s = play(s, "neural-emp-1");
    s = step(s, { type: "accept_damage" });
    s = play(s, "neural-emp-2");
    // The second net damage's interrupt window is open: Feedback Filter,
    // which has no "first time" condition, is offered in it.
    expect(feedbackFilterOffered(s)).toBe(true);
    expect(netShieldOffered(s)).toBe(false);
  });

  it("is not offered for the second net damage of the turn when Feedback Filter prevented all of the first (CR 9.9.5a)", () => {
    let s = corpTurnWithTwoNeuralEmps();
    s = play(s, "neural-emp-1");
    const before = snapshot(s);
    const feedbackFilter = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "feedback-filter-1",
    );
    expect(feedbackFilter, "Feedback Filter is offered").toBeDefined();
    s = step(s, feedbackFilter!);
    // Feedback Filter paid 3 and prevented the only net damage.
    expectStateDelta(before, s, { "runner.credits": -3 });
    if (legalActions(s).some((a) => a.type === "accept_damage")) {
      s = step(s, { type: "accept_damage" });
    }
    expect(s.runner.hand.length).toBe(before.runner.hand.length);
    s = play(s, "neural-emp-2");
    // The second net damage's interrupt window is open: Feedback Filter,
    // which has no "first time" condition, is offered in it.
    expect(feedbackFilterOffered(s)).toBe(true);
    expect(netShieldOffered(s)).toBe(false);
  });
});
