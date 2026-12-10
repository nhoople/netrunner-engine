/**
 * No One Home: "[interrupt] → The first time each turn you would take tags
 * or suffer net damage, you may trash this resource to have the Corp
 * trace[0]. If unsuccessful, prevent all tags or all net damage."
 *
 * It is used in the interrupt window of the imminent tags or net damage
 * (CR 9.9.4) and resolves fully, trace included, before the instruction it
 * interrupts (CR 9.2.9e). A trace[0] the Corp spends nothing on has strength
 * 0, which does not exceed the Runner's link of 0, so it is unsuccessful
 * (CR 10.8.2, 10.8.4). "The first time ... would" counts the first time
 * becoming imminent, used or not (CR 9.9.5a).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";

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

function noOneHomeOffered(s: GameState): boolean {
  return legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.cardId === "no-one-home-1",
  );
}

function useNoOneHome(s: GameState, on: "tags" | "net"): GameState {
  const use = legalActions(s).find(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === "no-one-home-1" &&
      a.abilityId.includes(on),
  );
  expect(use, `No One Home is offered for ${on}`).toBeDefined();
  return step(s, use!);
}

/**
 * Play on through No One Home's trace and the interrupted instruction: take
 * the one option of an open choice, spend nothing on the trace (Corp and
 * Runner), and accept the damage or tags once nothing else is listed. Stops
 * when none of these is listed.
 */
function resolveTraceAndInstruction(s: GameState): GameState {
  for (let i = 0; i < 20; i++) {
    const legal = legalActions(s);
    const choices = legal.filter((a) => a.type === "choose_option");
    const next =
      (choices.length === 1 ? choices[0] : undefined) ??
      legal.find((a) => a.type === "boost_trace" && a.credits === 0) ??
      legal.find((a) => a.type === "spend_link" && a.amount === 0) ??
      legal.find((a) => a.type === "resolve_trace") ??
      legal.find((a) => a.type === "accept_tags") ??
      legal.find((a) => a.type === "accept_damage");
    if (!next) return s;
    s = step(s, next);
  }
  throw new Error("the trace and the instruction did not resolve");
}

/**
 * The Corp's second turn, at its first action, with two Neural EMPs in HQ
 * ("Play only if the Runner made a run during their last turn. Do 1 net
 * damage."): the Runner installed No One Home and Feedback Filter and ran
 * Archives on their turn.
 */
function corpTurnWithTwoNeuralEmps(): GameState {
  let s = newGame({
    hq: ["neural-emp", "neural-emp"],
    grip: ["no-one-home", "feedback-filter", "sure-gamble", "sure-gamble"],
  });
  s = endTurn(s);
  s = runnerInstall(s, "no-one-home-1");
  s = runnerInstall(s, "feedback-filter-1");
  s = passRun(startRun(s, "archives", "initiation", null));
  s = endTurn(s);
  // Set directly: enough credits for Feedback Filter's 3[credit] ability, so
  // its offer shows the second net damage's interrupt window is open; how the
  // Runner came by them is not what these tests are about.
  s.runner.credits = 10;
  return s;
}

describe("No One Home prevents all of the first tags or net damage each turn on an unsuccessful trace (CR 9.9.4d, 9.9.5a, 10.8.4)", () => {
  it.skip("on Neural Katana's 3 net damage, the first of the turn, trashing No One Home and winning the trace[0] prevents all of it (CR 9.2.9e) (filed, area 11: from the findings area 9 Muresh Bodysuit and No One Home row; the trace waits behind the pending damage)", () => {
    let s = newGame({
      hq: ["neural-katana"],
      grip: ["no-one-home", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "neural-katana-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "no-one-home-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["neural-katana-1"] });
    const handBefore = s.runner.hand.length;
    // No subroutine is broken: the Runner passes until the subroutine's net
    // damage is imminent and No One Home is offered.
    for (let i = 0; i < 5 && !noOneHomeOffered(s); i++) {
      s = step(s, { type: "pass_window" });
    }
    s = useNoOneHome(s, "net");
    s = resolveTraceAndInstruction(s);
    expect(s.runner.discardPile).toContain("no-one-home-1");
    // All 3 net damage prevented: no card leaves the grip.
    expect(s.runner.hand.length).toBe(handBefore);
  });

  it("on Snare!'s tag, the first of the turn, trashing No One Home and winning the trace[0] prevents it (CR 9.2.9e)", () => {
    let s = newGame({
      // Snare! is on top of R&D once the Corp's first draw takes Hedge Fund.
      rd: ["hedge-fund", "snare"],
      grip: ["no-one-home", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "no-one-home-1");
    s = startRun(s, "rd", "breach", null);
    s = step(s, { type: "access_card", cardId: "snare-1" });
    s = step(s, { type: "choose_option", optionId: "pay" });
    s = useNoOneHome(s, "tags");
    s = resolveTraceAndInstruction(s);
    expect(s.runner.discardPile).toContain("no-one-home-1");
    expect(s.runner.tags).toBe(0);
  });

  it("control: the first Neural EMP of the Corp's turn offers No One Home (CR 9.9.4d)", () => {
    let s = corpTurnWithTwoNeuralEmps();
    s = play(s, "neural-emp-1");
    expect(noOneHomeOffered(s)).toBe(true);
  });

  it("is not offered for the second net damage of the turn when the Runner declined it on the first (CR 9.9.5a)", () => {
    let s = corpTurnWithTwoNeuralEmps();
    s = play(s, "neural-emp-1");
    s = step(s, { type: "accept_damage" });
    s = play(s, "neural-emp-2");
    // The second net damage's interrupt window is open: Feedback Filter,
    // which has no "first time" condition, is offered in it.
    expect(
      legalActions(s).some(
        (a) =>
          a.type === "use_paid_ability" && a.cardId === "feedback-filter-1",
      ),
    ).toBe(true);
    expect(noOneHomeOffered(s)).toBe(false);
  });
});
