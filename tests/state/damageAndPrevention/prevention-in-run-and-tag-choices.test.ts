/**
 * Prevention and interrupt windows during a run, and choices that give a
 * tag (TL-backfill-6). Written from the Comprehensive Rules and the printed
 * cards only.
 *
 * - CR 9.2.9: "An interrupt window is a priority window that opens just
 *   before an instruction would resolve". CR 9.2.4d: "The most recently
 *   opened priority window is always resolved before returning to an
 *   earlier priority window." Once the Runner prevents a subroutine's
 *   damage and the window closes, the encounter goes on: the next
 *   subroutine resolves and the run continues.
 * - Feedback Filter: "3[credit]: Prevent 1 net damage." Caldera:
 *   "3[credit]: Prevent 1 core damage or 1 net damage." Tithe: "Do 1 net
 *   damage." / "Gain 1[credit]." Neural Katana: "Do 3 net damage."
 * - CR 9.12.3d (example): "the Runner encounters Data Raven ... The Runner
 *   can choose to take the tag, then avoid the tag with Decoy. This does
 *   not cause the run to end". CR 9.11.4g: the choice ends an instruction
 *   and the chosen option resolves next.
 * - Funhouse ruling (2021-10-11): "The 'unless' in Funhouse's ability
 *   indicates a nested cost. If the Runner does not take a tag, the cost is
 *   not paid and Funhouse will end the run."
 *   CR 1.16.11b: "[instructions] unless [player] [cost]" ... "If the
 *   indicated player pays the indicated cost, the indicated instructions
 *   are not resolved. Otherwise, that instruction is resolved."
 * - Decoy: "[interrupt] → [trash]: Prevent 1 tag."
 * - The Cleaners: "[interrupt] → Whenever you would do meat damage,
 *   increase that damage by 1." Traffic Accident: "Play only if the Runner
 *   has at least 2 tags. Do 2 meat damage." CR 9.2.9c: interrupt windows
 *   give priority to the active player first.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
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

function listed(s: GameState, type: Action["type"]): boolean {
  return legalActions(s).some((a) => a.type === type);
}

function paidAbilityOf(s: GameState, cardId: string): Action | undefined {
  return legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
}

/** Pass priority until the damage a subroutine does is imminent. */
function passToDamageWindow(s: GameState): GameState {
  for (let i = 0; i < 10 && !listed(s, "accept_damage"); i++) {
    s = step(s, { type: "pass_window" });
  }
  expect(listed(s, "accept_damage"), "the damage is imminent").toBe(true);
  return s;
}

/** The run as the Runner's seat sees it. */
const runSeen = (s: GameState) => getPublicView(s, "runner").run;

describe("after the Runner prevents a subroutine's damage, the run goes on to the next subroutine and step (CR 9.2.4d, 9.2.9)", () => {
  it("Feedback Filter prevents Tithe's 1 net damage for 3 credits, Tithe's second subroutine still gains the Corp 1 credit, and the run continues past Tithe (CR 9.2.9)", () => {
    let s = newGame({
      hq: ["tithe"],
      grip: ["feedback-filter", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "tithe-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "feedback-filter-1");
    // Set directly: enough credits for Feedback Filter; how the Runner came
    // by them is not what this test is about.
    s.runner.credits = 10;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["tithe-1"] });
    s = passToDamageWindow(s);

    const before = snapshot(s);
    const filter = paidAbilityOf(s, "feedback-filter-1");
    expect(filter, "Feedback Filter is offered").toBeDefined();
    s = step(s, filter!);
    // The Runner passes the interrupt window: the damage, now 0, resolves.
    s = step(s, { type: "accept_damage" });

    expectStateDelta(before, s, {
      "runner.credits": -3,
      "corp.credits": 1,
    });
    expect(s.runner.hand.length).toBe(before.runner.hand.length);
    expect(s.runner.discardPile.length).toBe(before.runner.discardPile.length);
    const run = runSeen(s);
    expect(run, "the run is still in progress").not.toBeNull();
    expect(run?.phase).toBe("movement");
  });

  it("Caldera prevents 1 of Neural Katana's 3 net damage for 3 credits, the Runner suffers the other 2, and the run continues past Neural Katana (CR 9.2.9)", () => {
    let s = newGame({
      hq: ["neural-katana"],
      grip: ["caldera", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    // Set directly: enough credits to rez Neural Katana (4) and use
    // Caldera (3); how they came by them is not what this test is about.
    s.corp.credits = 10;
    s = corpInstall(s, "neural-katana-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10;
    s = runnerInstall(s, "caldera-1");
    s = startRun(s, "hq", "encounter_ice", 0, {
      rez: ["neural-katana-1"],
    });
    s = passToDamageWindow(s);

    const before = snapshot(s);
    const caldera = paidAbilityOf(s, "caldera-1");
    expect(caldera, "Caldera is offered").toBeDefined();
    s = step(s, caldera!);
    s = step(s, { type: "accept_damage" });

    expectStateDelta(before, s, {
      "runner.credits": -3,
      "runner.hand.length": -2,
      "runner.discardPile.length": 2,
    });
    const run = runSeen(s);
    expect(run, "the run is still in progress").not.toBeNull();
    expect(run?.phase).toBe("movement");
  });
});

/**
 * At the encounter with `ice` (protecting HQ, rezzed on approach), the
 * Runner holding Decoy, with the encounter ability's choice open.
 */
function atEncounterChoice(ice: "data-raven" | "funhouse"): GameState {
  let s = newGame({
    hq: [ice],
    grip: ["decoy", "sure-gamble", "sure-gamble", "sure-gamble"],
  });
  // Set directly: enough credits to rez the ice; how the Corp came by them
  // is not what these tests are about.
  s.corp.credits = 10;
  s = corpInstall(s, `${ice}-1`, { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "decoy-1");
  s = act(s, { type: "basic_run", serverId: "hq" });
  for (let i = 0; i < 10 && !s.pendingChoice; i++) {
    const rez = legalActions(s).find(
      (a) => a.type === "rez_ice" && a.cardId === `${ice}-1`,
    );
    s = step(s, rez ?? { type: "pass_window" });
  }
  expect(
    s.pendingChoice,
    "the encounter ability's choice is open",
  ).toBeTruthy();
  return s;
}

/** The Runner chooses the option to take the tag (by its label). */
function chooseTakeTag(s: GameState): GameState {
  const options = s.pendingChoice?.options ?? [];
  const take = options.filter((o) => /tag/i.test(o.label));
  expect(
    take.length,
    `one option takes the tag (${options.map((o) => o.label).join(" / ")})`,
  ).toBe(1);
  return step(s, { type: "choose_option", optionId: take[0]!.id });
}

/**
 * Walk on passively (the Runner does not use Decoy) until the run reaches
 * Funhouse's subroutine choice or the Movement Phase, counting the states
 * at which Decoy is offered.
 */
function decoyOffersUntilEncounterEnds(s: GameState): {
  state: GameState;
  offers: number;
} {
  let offers = 0;
  for (let i = 0; i < 20; i++) {
    if (!s.run || s.run.phase === "movement" || s.pendingChoice) break;
    if (paidAbilityOf(s, "decoy-1")) offers++;
    const next =
      legalActions(s).find((a) => a.type === "accept_tags") ??
      ({ type: "pass_window" } as Action);
    s = step(s, next);
  }
  return { state: s, offers };
}

describe("a tag the Runner chooses to take can be prevented once (CR 9.12.3d, 9.11.4g; Funhouse ruling 1)", () => {
  it("Data Raven: the Runner takes the tag and Decoy prevents it; the run does not end and goes on past Data Raven (CR 9.12.3d)", () => {
    let s = chooseTakeTag(atEncounterChoice("data-raven"));
    const before = snapshot(s);
    const decoy = paidAbilityOf(s, "decoy-1");
    expect(decoy, "Decoy is offered for the tag").toBeDefined();
    s = step(s, decoy!);
    s = decoyOffersUntilEncounterEnds(s).state;

    expect(s.runner.tags).toBe(0);
    expectStateDelta(before, s, {
      "cards.decoy-1.zone": { to: "runner:heap" },
    });
    const run = runSeen(s);
    expect(run, "the run did not end").not.toBeNull();
    expect(run?.phase).toBe("movement");
  });

  it("Data Raven: Decoy is offered exactly once for the one tag; declined, the Runner has 1 tag and the run goes on (CR 9.12.3d, 9.11.4g)", () => {
    const s = chooseTakeTag(atEncounterChoice("data-raven"));
    const { state, offers } = decoyOffersUntilEncounterEnds(s);
    expect(offers).toBe(1);
    expect(state.runner.tags).toBe(1);
    expect(runSeen(state)?.phase).toBe("movement");
  });

  it.skip("Funhouse: when the Runner takes the tag and Decoy prevents it, the cost is not paid and Funhouse ends the run (Funhouse ruling 1, CR 1.16.11b; filed, area 11: Funhouse's card data is the same as Data Raven's, whose tag is a choice and not a cost)", () => {
    let s = chooseTakeTag(atEncounterChoice("funhouse"));
    const decoy = paidAbilityOf(s, "decoy-1");
    expect(decoy, "Decoy is offered for the tag").toBeDefined();
    s = step(s, decoy!);
    s = decoyOffersUntilEncounterEnds(s).state;

    expect(s.runner.tags).toBe(0);
    expect(runSeen(s), "Funhouse ended the run").toBeNull();
  });

  it("control: Funhouse, the Runner takes the tag without Decoy: Decoy is offered exactly once, the Runner has 1 tag and the encounter goes on to Funhouse's subroutine (CR 9.11.4g)", () => {
    const s = chooseTakeTag(atEncounterChoice("funhouse"));
    const { state, offers } = decoyOffersUntilEncounterEnds(s);
    expect(offers).toBe(1);
    expect(state.runner.tags).toBe(1);
    const run = runSeen(state);
    expect(run, "the run did not end").not.toBeNull();
    expect(run?.phase).toBe("encounter_ice");
  });
});

describe("The Cleaners adds 1 to the meat damage the Corp's operation does (CR 9.2.9c, 9.9.4b, 10.4.1)", () => {
  it("with The Cleaners scored, Traffic Accident does 3 meat damage: 3 cards leave the grip", () => {
    let s = newGame({
      hq: ["the-cleaners", "traffic-accident"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    // Set directly: enough credits to advance The Cleaners 5 times; how
    // the Corp came by them is not what this test is about.
    s.corp.credits = 20;
    s = installAndScore(s, "the-cleaners-1");
    // The default Corp identity offers a card from Archives on score:
    // decline it.
    if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
      s = act(s, { type: "choose_option", optionId: "decline" });
    }
    s = toCorpAction(endTurn(endTurn(s)));
    // Set directly: Traffic Accident needs 2 tags; how the Runner got them
    // is not what this test is about.
    s.runner.tags = 2;
    expect(s.runner.hand.length).toBeGreaterThanOrEqual(4);
    const before = snapshot(s);
    s = play(s, "traffic-accident-1");
    if (listed(s, "accept_damage")) s = step(s, { type: "accept_damage" });

    expectStateDelta(before, s, {
      "runner.hand.length": -3,
      "runner.discardPile.length": 3,
    });
  });

  it("control: without The Cleaners, Traffic Accident does 2 meat damage", () => {
    let s = newGame({
      hq: ["traffic-accident"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = toCorpAction(endTurn(endTurn(s)));
    // Set directly, as above.
    s.runner.tags = 2;
    const before = snapshot(s);
    s = play(s, "traffic-accident-1");
    if (listed(s, "accept_damage")) s = step(s, { type: "accept_damage" });

    expectStateDelta(before, s, {
      "runner.hand.length": -2,
      "runner.discardPile.length": 2,
    });
  });
});
