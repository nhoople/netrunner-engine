/**
 * TL-survivors-3a, pending choices: what each player may spend in a trace or
 * a Psi Game, and the interrupts that lower a trace's base strength.
 *
 * - CR 10.8.2: the Corp acts first, openly spending any number of credits;
 *   trace strength is the base plus the credits spent. 10.8.3: then the
 *   Runner may spend credits; link strength is link plus the credits spent.
 *   10.8.4: the trace succeeds only if trace strength exceeds link strength.
 * - CR 10.14.3: "A player cannot bid a number of credits they are unable to
 *   spend. Players can always bid 0[credit]." 10.14.6b: in a Psi Game each
 *   player can bid 0, 1 or 2.
 * - CR 9.2.9d, 9.9.4d: a player with priority in an interrupt window can use
 *   a paid ability interrupt relevant to the imminent instruction.
 *
 * Printed text: Hunter "[subroutine] Trace[3]. If successful, give the Runner
 * 1 tag."; SEA Source "Trace[3]. If successful, give the Runner 1 tag.";
 * Flip Switch "Use this hardware only during your turn." and, like Disrupter,
 * "[interrupt] → [trash]: Reduce the base trace strength of a trace to 0.";
 * The Future Perfect "If the bids differ, the Runner cannot steal this agenda
 * during this access."
 */
import { runnerLink } from "../../../src/state/keywordsAndCredits/link.js";
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { must } from "../../rulings/rulings-helpers.js";

const HUNTER = "hunter-1";
const SEA_SOURCE = "sea-source-1";
const FLIP_SWITCH = "flip-switch-1";
const DISRUPTER = "disrupter-1";
const TFP = "the-future-perfect-1";

const FLIP_SWITCH_TRACE: Action = {
  type: "use_paid_ability",
  cardId: FLIP_SWITCH,
  abilityId: "flip-switch-trace",
};
const DISRUPTER_TRACE: Action = {
  type: "use_paid_ability",
  cardId: DISRUPTER,
  abilityId: "disrupter-trace",
};

function listed(s: GameState, action: Action): boolean {
  return legalActions(s).some(
    (a) => JSON.stringify(a) === JSON.stringify(action),
  );
}

/** `action` is not offered, and trying it is refused with nothing changed. */
function expectRefused(s: GameState, action: Action): void {
  const before = snapshot(s);
  expect(listed(s, action), `${JSON.stringify(action)} is offered`).toBe(false);
  expect(applyAction(s, action).ok, JSON.stringify(action)).toBe(false);
  expect(s).toEqual(before);
}

/** The credits the Corp may spend on trace strength now, lowest first. */
function corpSpends(s: GameState): number[] {
  return legalActions(s)
    .flatMap((a) => (a.type === "boost_trace" ? [a.credits] : []))
    .sort((a, b) => a - b);
}

/** The credits the Runner may spend on link strength now, lowest first. */
function runnerSpends(s: GameState): number[] {
  return legalActions(s)
    .flatMap((a) => (a.type === "spend_link" ? [a.amount] : []))
    .sort((a, b) => a - b);
}

/** The trace's subroutine or operation is behind us. */
function traceOver(s: GameState): boolean {
  return s.run
    ? s.run.phase !== "encounter_ice"
    : s.timingKey.endsWith(".takeAction");
}

/** Pass each window until `stop` holds or the trace is over. */
function goOn(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 20 && !stop(s) && !traceOver(s); i++) {
    const next = legalActions(s).find(
      (a) => a.type === "pass_window" || a.type === "resolve_trace",
    );
    if (!next) break;
    s = must(s, next);
  }
  return s;
}

/** Finish a trace in which each player spends what is given, where asked. */
function finishTrace(s: GameState, corp = 0, runner = 0): GameState {
  for (let i = 0; i < 20 && !traceOver(s); i++) {
    if (corpSpends(s).length > 0) {
      s = must(s, { type: "boost_trace", credits: corp });
    } else if (runnerSpends(s).length > 0) {
      s = must(s, { type: "spend_link", amount: runner });
    } else {
      const next = legalActions(s).find(
        (a) =>
          a.type === "accept_tags" ||
          a.type === "pass_window" ||
          a.type === "resolve_trace",
      );
      if (!next) break;
      s = must(s, next);
    }
  }
  expect(traceOver(s), `the trace is over at ${s.timingKey}`).toBe(true);
  return s;
}

/** The Runner, with `rig` installed, encounters a rezzed Hunter on HQ. */
function atHunter(
  corpCredits: number,
  runnerCredits: number,
  rig: readonly string[] = [],
): GameState {
  let s = newGame({ hq: ["hunter"], grip: rig });
  s = corpInstall(s, HUNTER, { ice: "hq" });
  s = endTurn(s);
  for (const c of rig) s = runnerInstall(s, `${c}-1`);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [HUNTER] });
  // The pools the situation names; how they got there is not the point.
  s.corp.credits = corpCredits;
  s.runner.credits = runnerCredits;
  expect(runnerLink(s)).toBe(0);
  expect(s.runner.tags).toBe(0);
  return s;
}

/** The Corp's action, SEA Source in HQ, after the Runner's run on Archives. */
function beforeSeaSource(rig: readonly string[]): GameState {
  let s = newGame({ hq: ["sea-source"], grip: rig });
  s = endTurn(s);
  for (const c of rig) s = runnerInstall(s, `${c}-1`);
  s = passRun(
    act(toRunnerAction(s), { type: "basic_run", serverId: "archives" }),
  );
  s = endTurn(s);
  expect(runnerLink(s)).toBe(0);
  expect(s.runner.tags).toBe(0);
  return s;
}

describe("a trace with little money on both sides: Hunter's Trace[3]", () => {
  it.skip("the Corp with 2 credits may spend 0, 1 or 2 on trace strength, not 3 (filed, area 11, CR 10.8.2, 10.8.6c)", () => {
    const s = goOn(atHunter(2, 4), (x) => corpSpends(x).length > 0);
    expect(corpSpends(s)).toEqual([0, 1, 2]);
    expectRefused(s, { type: "boost_trace", credits: 3 });
  });

  it.skip("the Corp spends 2; the Runner with 4 credits may spend 0 to 4, not 5, and at 4 takes 1 tag (filed, area 11, CR 10.8.3, 10.8.4, 10.8.6d)", () => {
    let s = goOn(atHunter(2, 4), (x) => corpSpends(x).length > 0);
    const before = snapshot(s);
    expect(corpSpends(s)).toContain(2);
    s = must(s, { type: "boost_trace", credits: 2 });
    s = goOn(s, (x) => runnerSpends(x).length > 0);
    expect(runnerSpends(s)).toEqual([0, 1, 2, 3, 4]);
    expectRefused(s, { type: "spend_link", amount: 5 });
    s = finishTrace(s, 0, 4);
    expectStateDelta(before, s, {
      "corp.credits": -2,
      "runner.credits": -4,
      "runner.tags": 1,
    });
  });

  it.skip("the Corp spends 2; the Runner with 5 credits spends 5: link strength equals trace strength and there is no tag (filed, area 11, CR 10.8.4)", () => {
    let s = goOn(atHunter(2, 5), (x) => corpSpends(x).length > 0);
    const before = snapshot(s);
    expect(corpSpends(s)).toContain(2);
    s = finishTrace(s, 2, 5);
    expectStateDelta(before, s, { "corp.credits": -2, "runner.credits": -5 });
    expect(s.runner.tags).toBe(0);
  });

  it("control: the Corp has 0 credits and can spend none, the Runner has none either: strength 3 beats link 0, 1 tag and no credit moves (CR 10.8.2, 10.8.4)", () => {
    let s = atHunter(0, 0);
    const before = snapshot(s);
    s = goOn(s, (x) => corpSpends(x).length > 0);
    expect(corpSpends(s).filter((n) => n > 0)).toEqual([]);
    expectRefused(s, { type: "boost_trace", credits: 1 });
    s = finishTrace(s);
    expectStateDelta(before, s, { "runner.tags": 1 });
    expect(s.corp.credits).toBe(0);
    expect(s.runner.credits).toBe(0);
    // The run goes on: Hunter does not end it.
    expect(s.run).toBeTruthy();
  });
});

describe("Flip Switch and Disrupter on Hunter's trace in the Runner's turn", () => {
  const atTrace = (corpCredits: number, runnerCredits: number) =>
    goOn(
      atHunter(corpCredits, runnerCredits, ["flip-switch", "disrupter"]),
      (x) => listed(x, FLIP_SWITCH_TRACE),
    );

  it.skip("each may be used on the trace before the Corp spends (filed, area 11, CR 9.9.3b, 9.9.4d, 10.8.6)", () => {
    const s = atTrace(3, 3);
    expect(listed(s, FLIP_SWITCH_TRACE), "Flip Switch offered").toBe(true);
    expect(listed(s, DISRUPTER_TRACE), "Disrupter offered").toBe(true);
    expect(s.runner.tags).toBe(0);
  });

  for (const [spend, tags] of [
    [0, 0],
    [1, 1],
  ] as const) {
    it.skip(`Flip Switch is trashed and Disrupter stays; the Corp spends ${spend} and the Runner 0: ${tags} tag (filed, area 11, CR 10.8.2, 10.8.4, 10.8.6)`, () => {
      let s = atTrace(3, 3);
      expect(listed(s, FLIP_SWITCH_TRACE), "Flip Switch offered").toBe(true);
      s = must(s, FLIP_SWITCH_TRACE);
      expect(s.runner.discardPile).toEqual([FLIP_SWITCH]);
      expect(s.runner.installed).toEqual([DISRUPTER]);
      s = finishTrace(s, spend, 0);
      expect(s.runner.tags).toBe(tags);
      expect(s.corp.credits).toBe(3 - spend);
      expect(s.runner.credits).toBe(3);
      expect(s.runner.installed).toEqual([DISRUPTER]);
    });
  }
});

describe("Flip Switch and Disrupter on SEA Source's trace in the Corp's turn", () => {
  it.skip("Disrupter may be used and Flip Switch may not; with base strength 0 and nothing spent there is no tag (filed, area 11, CR 1.16.1c, 9.9.4d, 10.8.4; Flip Switch: only during your turn)", () => {
    let s = play(beforeSeaSource(["flip-switch", "disrupter"]), SEA_SOURCE);
    s = goOn(s, (x) => listed(x, DISRUPTER_TRACE));
    expect(listed(s, DISRUPTER_TRACE), "Disrupter offered").toBe(true);
    expectRefused(s, FLIP_SWITCH_TRACE);
    s = must(s, DISRUPTER_TRACE);
    expect(s.runner.discardPile).toEqual([DISRUPTER]);
    s = finishTrace(s);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.installed).toEqual([FLIP_SWITCH]);
  });

  it("control: with only Flip Switch, and neither side spending, the Runner gets 1 tag; none of its abilities can be used before, during or after (CR 1.16.1c, 10.8.4; Flip Switch: only during your turn)", () => {
    const abilities: Action[] = [
      FLIP_SWITCH_TRACE,
      { ...FLIP_SWITCH_TRACE, abilityId: "flip-switch-remove-tag" },
      { ...FLIP_SWITCH_TRACE, abilityId: "flip-switch-jack-out" },
    ];
    let s = beforeSeaSource(["flip-switch"]);
    const before = snapshot(s);
    for (const a of abilities) expectRefused(s, a);
    s = play(s, SEA_SOURCE);
    for (const a of abilities) expectRefused(s, a);
    s = finishTrace(s);
    for (const a of abilities) expectRefused(s, a);
    // SEA Source costs 2.
    expectStateDelta(before, s, { "runner.tags": 1, "corp.credits": -2 });
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.runner.installed).toEqual([FLIP_SWITCH]);
    expect(s.runner.discardPile).toEqual([]);
    // Play goes on: the Corp has 2 of their 3 clicks left.
    expect(s.timingKey).toBe("corp.takeAction");
    expect(s.corp.clicks).toBe(2);
  });
});

describe("bids a player cannot afford: The Future Perfect accessed in HQ", () => {
  function atPsi(runner: number, corp: number): GameState {
    let s = newGame({ hq: ["the-future-perfect"] });
    s = startRun(s, "hq", "breach", null);
    // The pools the situation names; how they got there is not the point.
    s.runner.credits = runner;
    s.corp.credits = corp;
    return accessFromHq(s, TFP);
  }

  const bidsOf = (s: GameState, type: "psi_runner_bid" | "psi_corp_bid") =>
    legalActions(s)
      .flatMap((a) => (a.type === type ? [a.amount] : []))
      .sort((a, b) => a - b);

  /** Both bids, checking what each player may bid whichever bids first. */
  function bid(
    s: GameState,
    want: { runner: number[]; corp: number[] },
    amounts: { runner: number; corp: number },
  ): GameState {
    const seen: string[] = [];
    for (let i = 0; i < 2; i++) {
      const type =
        bidsOf(s, "psi_runner_bid").length > 0
          ? "psi_runner_bid"
          : "psi_corp_bid";
      const side = type === "psi_runner_bid" ? "runner" : "corp";
      expect(bidsOf(s, type), `${side} bids`).toEqual(want[side]);
      for (const amount of [0, 1, 2, 3]) {
        if (!want[side].includes(amount)) expectRefused(s, { type, amount });
      }
      // Nothing else can be done instead: no stealing before the Psi Game.
      expect(new Set(legalActions(s).map((a) => a.type))).toEqual(
        new Set([type]),
      );
      seen.push(side);
      s = must(s, { type, amount: amounts[side] });
    }
    expect([...seen].sort()).toEqual(["corp", "runner"]);
    return s;
  }

  const canSteal = (s: GameState) =>
    legalActions(s).some((a) => a.type === "steal_agenda" && a.cardId === TFP);

  it("the Runner with 1 credit may bid 0 or 1, not 2, and the Corp with 5 may bid 0, 1 or 2; both bid 1, both pay 1, and the agenda can be stolen (CR 10.14.3, 10.14.4, 10.14.6b)", () => {
    let s = atPsi(1, 5);
    const before = snapshot(s);
    s = bid(s, { runner: [0, 1], corp: [0, 1, 2] }, { runner: 1, corp: 1 });
    expectStateDelta(before, s, { "runner.credits": -1, "corp.credits": -1 });
    expect(canSteal(s)).toBe(true);
    s = must(s, { type: "steal_agenda", cardId: TFP });
    expect(s.runner.scoreArea).toEqual([TFP]);
  });

  it("the Runner with 5 credits may bid 0, 1 or 2, and the Corp with 1 may bid 0 or 1, not 2; bids of 2 and 1 differ, both are paid, and the agenda cannot be stolen (CR 10.14.3, 10.14.4, 10.14.6d)", () => {
    let s = atPsi(5, 1);
    const before = snapshot(s);
    s = bid(s, { runner: [0, 1, 2], corp: [0, 1] }, { runner: 2, corp: 1 });
    expectStateDelta(before, s, { "runner.credits": -2, "corp.credits": -1 });
    expectRefused(s, { type: "steal_agenda", cardId: TFP });
    expect(s.corp.hand).toContain(TFP);
  });

  it("the Runner with 0 credits may bid only 0; the Corp bids 0 too and the agenda can be stolen for nothing (CR 10.14.3)", () => {
    let s = atPsi(0, 5);
    s = bid(s, { runner: [0], corp: [0, 1, 2] }, { runner: 0, corp: 0 });
    expect(s.runner.credits).toBe(0);
    expect(s.corp.credits).toBe(5);
    expect(canSteal(s)).toBe(true);
  });
});
