/**
 * Prevention that only covers the first damage of a kind each turn, Recon
 * Drone's X, and Fall Guy (TL-backfill-6). Written from the Comprehensive
 * Rules and the printed cards only. Card text wins on a direct
 * contradiction (CR 1.2.1).
 *
 * - Net Shield: "[interrupt] → The first time each turn you would suffer
 *   net damage, you may pay 1[credit] to prevent 1 net damage."
 * - Muresh Bodysuit: "[interrupt] → The first time each turn you would
 *   suffer meat damage, prevent 1 meat damage."
 * - No One Home: "[interrupt] → The first time each turn you would take
 *   tags or suffer net damage, you may trash this resource to have the Corp
 *   trace[0]. If unsuccessful, prevent all tags or all net damage."
 * - CR 9.9.5a: "These abilities look for the appropriate number of times
 *   that effect becomes imminent, not whether the effect actually
 *   resolves."
 * - Recon Drone: "[interrupt] → X[credit], [trash]: Prevent X damage from a
 *   card you are accessing."
 * - Fall Guy: "[interrupt] → [trash]: Prevent a player from trashing
 *   another installed resource." / "[trash]: Gain 2[credit]." Two separate
 *   abilities: the prevention gains nothing; the second gains 2.
 * - Neural EMP: "Play only if the Runner made a run during their last
 *   turn. Do 1 net damage." Traffic Accident: "Play only if the Runner has
 *   at least 2 tags. Do 2 meat damage." Snare!: "you may pay 4[credit]. If
 *   you do, give the Runner 1 tag and do 3 net damage."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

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

function offered(s: GameState, cardId: string, abilityId?: string): boolean {
  return legalActions(s).some(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === cardId &&
      (abilityId === undefined || a.abilityId === abilityId),
  );
}

/** The Runner passes the interrupt window and the damage resolves. */
function acceptDamage(s: GameState): GameState {
  return legalActions(s).some((a) => a.type === "accept_damage")
    ? step(s, { type: "accept_damage" })
    : s;
}

/**
 * The Corp's second turn, at its first action, with two Neural EMPs in HQ:
 * the Runner installed `rig` and ran Archives on their turn.
 */
function corpTurnWithTwoNeuralEmps(rig: readonly string[]): GameState {
  let s = newGame({
    hq: ["neural-emp", "neural-emp"],
    grip: [...rig, "sure-gamble", "sure-gamble"],
  });
  s = endTurn(s);
  for (const defId of rig) s = runnerInstall(s, `${defId}-1`);
  s = passRun(startRun(s, "archives", "initiation", null));
  s = endTurn(s);
  // Set directly: enough credits for the prevention costs; how the Runner
  // came by them is not what these tests are about.
  s.runner.credits = 10;
  return s;
}

describe("Net Shield prevents only the first net damage each turn (CR 9.9.5a)", () => {
  it("the first net damage of the turn offers Net Shield: it costs 1 credit and prevents Neural EMP's 1 net damage", () => {
    let s = corpTurnWithTwoNeuralEmps(["net-shield"]);
    s = play(s, "neural-emp-1");
    expect(offered(s, "net-shield-1")).toBe(true);
    const before = snapshot(s);
    s = step(s, {
      type: "use_paid_ability",
      cardId: "net-shield-1",
      abilityId: "net-shield-prevent",
    });
    s = acceptDamage(s);
    expectStateDelta(before, s, { "runner.credits": -1 });
    expect(s.runner.hand.length).toBe(before.runner.hand.length);
  });

  it("the second net damage of the turn gets no Net Shield offer, and the Runner suffers it", () => {
    let s = corpTurnWithTwoNeuralEmps(["net-shield", "feedback-filter"]);
    s = play(s, "neural-emp-1");
    s = step(s, {
      type: "use_paid_ability",
      cardId: "net-shield-1",
      abilityId: "net-shield-prevent",
    });
    s = acceptDamage(s);
    s = play(s, "neural-emp-2");
    // The second damage's interrupt window is open: Feedback Filter, which
    // has no "first time" condition, is offered in it.
    expect(offered(s, "feedback-filter-1"), "the window is open").toBe(true);
    expect(offered(s, "net-shield-1")).toBe(false);
    const before = snapshot(s);
    s = acceptDamage(s);
    expectStateDelta(before, s, {
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
    });
  });
});

describe("No One Home is offered only for the first tags or net damage each turn (CR 9.9.5a)", () => {
  it("control: the first net damage of the turn offers No One Home", () => {
    let s = corpTurnWithTwoNeuralEmps(["no-one-home"]);
    s = play(s, "neural-emp-1");
    expect(offered(s, "no-one-home-1")).toBe(true);
  });

  it("declined on the first net damage, No One Home is not offered for the second net damage that turn", () => {
    let s = corpTurnWithTwoNeuralEmps(["no-one-home", "feedback-filter"]);
    s = play(s, "neural-emp-1");
    expect(offered(s, "no-one-home-1")).toBe(true);
    s = acceptDamage(s);
    s = play(s, "neural-emp-2");
    expect(offered(s, "feedback-filter-1"), "the window is open").toBe(true);
    expect(offered(s, "no-one-home-1")).toBe(false);
  });
});

describe("Muresh Bodysuit prevents 1 of only the first meat damage each turn (CR 9.9.5a)", () => {
  it("the first Traffic Accident does 1 meat damage after Muresh Bodysuit prevents 1; the second does 2 and gets no offer", () => {
    let s = newGame({
      hq: ["traffic-accident", "traffic-accident"],
      grip: ["muresh-bodysuit", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "muresh-bodysuit-1");
    s = toCorpAction(endTurn(s));
    // Set directly: Traffic Accident needs 2 tags; how the Runner got them
    // is not what this test is about.
    s.runner.tags = 2;
    expect(s.runner.hand.length).toBeGreaterThanOrEqual(4);

    let before = snapshot(s);
    s = play(s, "traffic-accident-1");
    expect(offered(s, "muresh-bodysuit-1"), "the first meat damage").toBe(true);
    s = step(s, {
      type: "use_paid_ability",
      cardId: "muresh-bodysuit-1",
      abilityId: "muresh-bodysuit-prevent",
    });
    s = acceptDamage(s);
    expectStateDelta(before, s, {
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
    });

    s = toCorpAction(s);
    before = snapshot(s);
    s = play(s, "traffic-accident-2");
    expect(offered(s, "muresh-bodysuit-1"), "the second meat damage").toBe(
      false,
    );
    s = acceptDamage(s);
    expectStateDelta(before, s, {
      "runner.hand.length": -2,
      "runner.discardPile.length": 2,
    });
  });
});

describe("Recon Drone prevents X damage from the card being accessed, X paid in credits (CR 1.2.1)", () => {
  it("with X = 2 against Snare!'s 3 net damage, the Runner pays 2 credits, trashes Recon Drone and suffers 1 net damage", () => {
    // Snare! on top of R&D once the Corp's first draw takes Hedge Fund.
    let s = newGame({
      rd: ["hedge-fund", "snare"],
      grip: ["recon-drone", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "recon-drone-1");
    s = startRun(s, "rd", "breach", null);
    s = step(s, { type: "access_card", cardId: "snare-1" });
    s = step(s, { type: "choose_option", optionId: "pay" });
    expect(offered(s, "recon-drone-1")).toBe(true);

    const before = snapshot(s);
    s = step(s, {
      type: "use_paid_ability",
      cardId: "recon-drone-1",
      abilityId: "recon-drone-prevent",
    });
    // X is chosen as the cost is paid (CR 1.16.2c).
    const x2 = s.pendingChoice?.options.find((o) => /X = 2\b/.test(o.label));
    expect(x2, "X = 2 is offered").toBeDefined();
    expect(x2!.label).toBe("X = 2: pay 2[credit]");
    s = step(s, { type: "choose_option", optionId: x2!.id });
    s = acceptDamage(s);

    expectStateDelta(before, s, {
      "runner.credits": -2,
      "runner.hand.length": -1,
      "cards.recon-drone-1.zone": { to: "runner:heap" },
    });
    // Recon Drone and 1 card from the grip.
    expect(s.runner.discardPile.length - before.runner.discardPile.length).toBe(
      2,
    );
  });
});

/**
 * The Corp's second turn, at its first action, with Fall Guy and Armitage
 * Codebusting installed and the Runner tagged.
 */
function corpTurnWithFallGuy(): GameState {
  let s = newGame({
    grip: ["fall-guy", "armitage-codebusting", "sure-gamble"],
  });
  s = endTurn(s);
  s = runnerInstall(s, "fall-guy-1");
  s = runnerInstall(s, "armitage-codebusting-1");
  s = toCorpAction(endTurn(s));
  // Set directly: the Corp may trash a resource only while the Runner is
  // tagged (CR 5.6.1); how the tag came is not what these tests are about.
  s.runner.tags = 1;
  return s;
}

describe("Fall Guy prevents another installed resource from being trashed, and its second ability gains 2 credits (CR 1.2.1)", () => {
  it("when the Corp trashes Armitage Codebusting, Fall Guy's prevention keeps it installed and trashes Fall Guy, gaining no credits", () => {
    let s = corpTurnWithFallGuy();
    s = step(s, {
      type: "basic_trash_resource",
      cardId: "armitage-codebusting-1",
    });
    expect(offered(s, "fall-guy-1", "fall-guy-prevent")).toBe(true);
    const before = snapshot(s);
    s = step(s, {
      type: "use_paid_ability",
      cardId: "fall-guy-1",
      abilityId: "fall-guy-prevent",
    });
    s = toCorpAction(s);

    expectStateDelta(before, s, {
      "cards.fall-guy-1.zone": { to: "runner:heap" },
    });
    expect(s.cards["armitage-codebusting-1"]!.zone).toBe("runner:installed");
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("Fall Guy's '[trash]: Gain 2[credit]' trashes it and gains the Runner 2 credits", () => {
    let s = newGame({ grip: ["fall-guy", "sure-gamble"] });
    s = endTurn(s);
    s = runnerInstall(s, "fall-guy-1");
    const before = snapshot(s);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "fall-guy-1",
      abilityId: "fall-guy-credits",
    });
    expectStateDelta(before, s, {
      "runner.credits": 2,
      "cards.fall-guy-1.zone": { to: "runner:heap" },
    });
  });
});
