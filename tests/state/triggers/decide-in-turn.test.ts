/**
 * Two players with a decision in the same window decide in turn.
 *
 * - Traces: the Corp spends first, then the Runner, then the strengths are
 *   compared (CR 10.8.2, 10.8.3, 10.8.4, 10.8.6). Surveillance Sweep turns the
 *   two spends around during a run.
 * - Interrupt windows: the active player has priority first, a pass gives it
 *   to the other player, and the window closes when a player who received
 *   priority from their opponent passes without acting (CR 9.2.9c).
 *
 * Who may move is read from the public legality query, which names the player
 * of each legal move. Credits are set during setup: how each player came by
 * them is not what these tests are about.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  explainAction,
  getPublicView,
  queryLegality,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  newGame,
  play,
  rez,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";
import { dealDamage } from "../../../src/state/damageAndPrevention/damage.js";
import {
  damageInterruptRefusal,
  pendingMandatoryDamageInterrupts,
} from "../../../src/state/damageAndPrevention/prevent.js";
import { CR } from "../../../src/timing/labels.js";

type Player = "corp" | "runner";

/** Everyone the legality query lists a move for. */
const movers = (s: GameState): string[] =>
  anyOrder([...new Set(queryLegality(s).legal.map((l) => l.actor))]);

const listed = (s: GameState, type: Action["type"]): Action[] =>
  queryLegality(s)
    .legal.map((l) => l.action)
    .filter((a) => a.type === type);

const refused = (s: GameState, action: Action): boolean =>
  !applyAction(snapshot(s), action).ok;

// ---------------------------------------------------------------- traces

const spend = (who: Player, n: number): Action =>
  who === "corp"
    ? { type: "boost_trace", credits: n }
    : { type: "spend_link", amount: n };

/** The amounts `who` may spend on the trace now. */
const amounts = (s: GameState, who: Player): number[] =>
  queryLegality(s)
    .legal.flatMap(({ action: a }) =>
      who === "corp" && a.type === "boost_trace"
        ? [a.credits]
        : who === "runner" && a.type === "spend_link"
          ? [a.amount]
          : [],
    )
    .sort((a, b) => a - b);

const upTo = (n: number) => Array.from({ length: n + 1 }, (_, i) => i);

const traceOpen = (s: GameState) => getPublicView(s, "corp").trace !== null;

/** Only `who` may move, and the trace cannot be resolved yet (CR 10.8.6c-e). */
function expectTraceTurn(s: GameState, who: Player): void {
  const other = who === "corp" ? "runner" : "corp";
  expect(traceOpen(s), "the trace is open").toBe(true);
  expect(movers(s), `only the ${who} may move`).toEqual([who]);
  expect(amounts(s, other), `the ${other} cannot spend now`).toEqual([]);
  for (const n of [0, 1]) {
    expect(refused(s, spend(other, n)), `${other} spends ${n}`).toBe(true);
  }
  expect(refused(s, { type: "resolve_trace" }), "resolving is refused").toBe(
    true,
  );
}

/** Compare the strengths, if the engine lists that as a step of its own. */
function compare(s: GameState): GameState {
  return traceOpen(s) ? step(s, { type: "resolve_trace" }) : s;
}

const NEXUS = "security-nexus-1";

/**
 * The Runner (link 1, from Security Nexus) encounters Hunter protecting HQ
 * and has the Corp trace[5] with Security Nexus, each player with 8 credits.
 */
function nexusTrace(sweep = false): GameState {
  let s = newGame({
    hq: ["hunter", "surveillance-sweep"],
    grip: ["security-nexus"],
    runnerIdentity: "noise-hacker-extraordinaire", // no link of its own
  });
  s = corpInstall(s, "hunter-1", { ice: "hq" });
  if (sweep) s = play(s, "surveillance-sweep-1");
  s = toRunnerAction(s);
  s.runner.credits = 8;
  s = runnerInstall(s, NEXUS);
  s.corp.credits = 9; // 1 to rez Hunter
  s.runner.credits = 8;
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = walk(s, traceOpen, { rez: ["hunter-1"], answer: () => "nexus-trace" });
  expect([s.corp.credits, s.runner.credits]).toEqual([8, 8]);
  return s;
}

/** The ice was bypassed: the run goes on to the breach with no tag (CR 6.5.8). */
function expectBypassed(s: GameState): void {
  expect(s.runner.tags).toBe(0);
  const inside = walk(s, (x) => !x.run || Boolean(x.run.breaching));
  expect(inside.run?.breaching, "the Runner breaches HQ").toBeTruthy();
}

describe("a trace: the Corp spends, then the Runner, then the strengths are compared (CR 10.8.2, 10.8.3, 10.8.4)", () => {
  it("only the Corp has moves when Security Nexus's trace starts (CR 10.8.2, 10.8.6c)", () => {
    expectTraceTurn(nexusTrace(), "corp");
  });

  it("only the Runner has moves once the Corp has spent 0 (CR 10.8.3, 10.8.6d)", () => {
    expectTraceTurn(step(nexusTrace(), spend("corp", 0)), "runner");
  });

  it("Corp 0 and Runner 0: each is asked once, then trace 5 beats link 1, for 1 tag and the end of the run (CR 10.8.4, 10.8.6e)", () => {
    let s = nexusTrace();
    const before = snapshot(s);
    expectTraceTurn(s, "corp");
    s = step(s, spend("corp", 0));
    expectTraceTurn(s, "runner");
    s = compare(step(s, spend("runner", 0)));
    expectStateDelta(before, s, { "runner.tags": 1, run: { to: null } });
    expect([s.corp.credits, s.runner.credits]).toEqual([8, 8]);
  });

  for (const [n, how] of [
    [6, "ties"],
    [7, "beats"],
  ] as const) {
    it(`Corp 2 and Runner ${n}: link ${n + 1} ${how} trace 7, so the ice is bypassed (CR 10.8.4)`, () => {
      let s = nexusTrace();
      const before = snapshot(s);
      expectTraceTurn(s, "corp");
      s = step(s, spend("corp", 2));
      expectTraceTurn(s, "runner");
      s = compare(step(s, spend("runner", n)));
      expectStateDelta(before, s, { "corp.credits": -2, "runner.credits": -n });
      expectBypassed(s);
    });
  }

  it("control: Corp 2 and Runner 5: trace 7 beats link 6, for 1 tag and the end of the run (CR 10.8.4)", () => {
    let s = nexusTrace();
    const before = snapshot(s);
    s = step(s, spend("corp", 2));
    s = compare(step(s, spend("runner", 5)));
    expectStateDelta(before, s, {
      "corp.credits": -2,
      "runner.credits": -5,
      "runner.tags": 1,
      run: { to: null },
    });
  });

  it("a Corp with 8 credits may spend any number of them, 7 included (CR 10.8.2)", () => {
    const s = nexusTrace();
    expect(amounts(s, "corp")).toEqual(upTo(8));
    expectStateDelta(s, step(s, spend("corp", 7)), { "corp.credits": -7 });
  });

  it("a Runner with 8 credits may spend any number of them, 7 included (CR 10.8.3)", () => {
    const s = step(nexusTrace(), spend("corp", 0));
    expect(amounts(s, "runner")).toEqual(upTo(8));
    expectStateDelta(s, step(s, spend("runner", 7)), { "runner.credits": -7 });
  });

  it("the Corp cannot spend a second time in the same trace (CR 10.8.2, 10.8.6c)", () => {
    const s = step(nexusTrace(), spend("corp", 1));
    expect(refused(s, spend("corp", 1)), "a second Corp spend").toBe(true);
    expect(amounts(s, "corp")).toEqual([]);
  });

  it("the Runner cannot spend a second time in the same trace, nor the Corp after them (CR 10.8.3, 10.8.6d, 10.8.6e)", () => {
    const s = step(step(nexusTrace(), spend("corp", 1)), spend("runner", 1));
    expect(refused(s, spend("runner", 1)), "a second Runner spend").toBe(true);
    expect(refused(s, spend("corp", 1)), "a second Corp spend").toBe(true);
    expect([...amounts(s, "corp"), ...amounts(s, "runner")]).toEqual([]);
  });
});

describe('Surveillance Sweep, "The Runner must spend credits first for each trace attempt during a run": the Runner spends, then the Corp (CR 1.2.1, 10.8.6)', () => {
  it("only the Runner has moves when the trace starts, with any number of their 8 credits (CR 1.2.1, 10.8.3)", () => {
    const s = nexusTrace(true);
    expectTraceTurn(s, "runner");
    expect(amounts(s, "runner")).toEqual(upTo(8));
  });

  it("the Runner spends 6, then only the Corp has moves; with 2 the traces tie and the ice is bypassed (CR 1.2.1, 10.8.4)", () => {
    let s = nexusTrace(true);
    const before = snapshot(s);
    s = step(s, spend("runner", 6));
    expectTraceTurn(s, "corp");
    s = compare(step(s, spend("corp", 2)));
    expectStateDelta(before, s, { "corp.credits": -2, "runner.credits": -6 });
    expectBypassed(s);
  });

  it("the Runner spends 1, then only the Corp has moves; with 0 the trace succeeds (CR 1.2.1, 10.8.4)", () => {
    let s = nexusTrace(true);
    const before = snapshot(s);
    s = step(s, spend("runner", 1));
    expectTraceTurn(s, "corp");
    s = compare(step(s, spend("corp", 0)));
    expectStateDelta(before, s, {
      "runner.credits": -1,
      "runner.tags": 1,
      run: { to: null },
    });
  });

  it("neither player spends twice (CR 10.8.6c, 10.8.6d)", () => {
    let s = step(nexusTrace(true), spend("runner", 1));
    expect(refused(s, spend("runner", 1)), "a second Runner spend").toBe(true);
    s = step(s, spend("corp", 1));
    expect(refused(s, spend("corp", 1)), "a second Corp spend").toBe(true);
    expect(refused(s, spend("runner", 1)), "a second Runner spend").toBe(true);
  });
});

// ------------------------------------------------- interrupt windows

const GAMBLES = Array.from({ length: 5 }, () => "sure-gamble");
const TORI = "tori-hanzo-1";
const PRANA = "prana-condenser-1";
const FILTER = "feedback-filter-1";
const AIRBLADE = "airbladex-jsrf-ed-1";

const TORI_CORE: Action = {
  type: "use_paid_ability",
  cardId: TORI,
  abilityId: "tori-first-net",
};
const PRANA_NET: Action = {
  type: "use_paid_ability",
  cardId: PRANA,
  abilityId: "prana-prevent-net",
};
const FILTER_NET: Action = {
  type: "use_paid_ability",
  cardId: FILTER,
  abilityId: "ff-net",
};
const FILTER_CORE: Action = {
  type: "use_paid_ability",
  cardId: FILTER,
  abilityId: "ff-core",
};
const AIRBLADE_NET: Action = {
  type: "use_paid_ability",
  cardId: AIRBLADE,
  abilityId: "airblade-prevent-damage",
};

interface Board {
  /** The Corp's rezzed card: Tori Hanzō in the root of HQ, or Prāna Condenser in a remote. */
  corp?: "tori-hanzo" | "prana-condenser";
  /** The Runner's installed hardware. */
  runner?: "feedback-filter" | "airbladex-jsrf-ed";
  /** Whose turn the run is on: the Corp's is made by An Offer You Can't Refuse. */
  turn: Player;
}

/** A run on HQ: Neural Katana's "Do 3 net damage" is imminent, before anyone has acted. */
function netDamage({ corp, runner, turn }: Board): GameState {
  let s = newGame({
    hq: [
      "neural-katana",
      "an-offer-you-cant-refuse",
      "hedge-fund",
      ...(corp ? [corp] : []),
    ],
    grip: [...GAMBLES, ...(runner ? [runner] : [])],
  });
  s = corpInstall(s, "neural-katana-1", { ice: "hq" });
  if (corp) {
    s = corpInstall(
      s,
      `${corp}-1`,
      corp === "tori-hanzo" ? { root: "hq" } : "new",
    );
    s = rez(s, `${corp}-1`);
  }
  s = toRunnerAction(s);
  if (runner) s = runnerInstall(s, `${runner}-1`);
  if (turn === "corp") s = toCorpAction(s);
  s.corp.credits = 20;
  s.runner.credits = 20;
  s =
    turn === "corp"
      ? play(s, "an-offer-you-cant-refuse-1")
      : act(s, { type: "basic_run", serverId: "hq" });
  s = walk(s, (x) => getPublicView(x, "corp").pendingDamage !== null, {
    rez: ["neural-katana-1"],
    answer: offerHq,
  });
  expect(s.activeSide).toBe(turn);
  return s;
}

/** An Offer You Can't Refuse: HQ, and the Runner runs it. */
const offerHq = (s: GameState): string | undefined =>
  (
    s.pendingChoice!.options.find((o) => /hq/i.test(o.id)) ??
    s.pendingChoice!.options.find((o) => o.id === "offer-run")
  )?.id;

/** Only `who` has moves, one of them the pass; the other player's interrupt is refused. */
function expectPriority(
  s: GameState,
  who: Player,
  others: readonly Action[] = [],
): void {
  expect(movers(s), `only the ${who} may move`).toEqual([who]);
  expect(listed(s, "accept_damage"), `the ${who} may pass`).toHaveLength(1);
  for (const a of others) {
    expect(refused(s, a), `${JSON.stringify(a)} is refused`).toBe(true);
  }
}

const pass = (s: GameState): GameState => step(s, { type: "accept_damage" });

const grip = (s: GameState) => s.runner.hand.length;

/** The window is closed: no damage is waiting and someone has a move. */
function expectWindowClosed(s: GameState): void {
  expect(getPublicView(s, "corp").pendingDamage, "no damage waits").toBeNull();
  expect(queryLegality(s).legal.length, "the match goes on").toBeGreaterThan(0);
}

/**
 * The player who just acted still has priority (CR 9.2.9e). With nothing left
 * to use, their pass is their only option: take it if the engine asks for it.
 */
function passIfAsked(s: GameState, who: Player): GameState {
  return movers(s).join() === who ? pass(s) : s;
}

/** With no damage left to prevent, only passes remain: take any the engine asks for. */
function closeWindow(s: GameState): GameState {
  for (let i = 0; i < 2 && listed(s, "accept_damage").length > 0; i++) {
    s = pass(s);
  }
  expectWindowClosed(s);
  return s;
}

describe("an interrupt window on the Runner's turn: the Runner has priority first, then the Corp (CR 9.2.9c)", () => {
  const board: Board = {
    corp: "tori-hanzo",
    runner: "feedback-filter",
    turn: "runner",
  };

  it("the Runner is asked first, and the Corp cannot use Tori Hanzō yet (CR 9.2.9c, 9.2.9d)", () => {
    const s = netDamage(board);
    expectPriority(s, "runner", [TORI_CORE]);
    expect(refused(s, FILTER_NET), "Feedback Filter may be used").toBe(false);
  });

  it("the Runner's pass gives the Corp priority and does no damage yet (CR 9.2.9c)", () => {
    const start = netDamage(board);
    const s = pass(start);
    expect(grip(s), "no damage yet").toBe(grip(start));
    expectPriority(s, "corp", [FILTER_NET]);
    expect(refused(s, TORI_CORE), "Tori Hanzō may be used").toBe(false);
  });

  it("both pass: the window closes and 3 net damage is done (CR 9.2.9c)", () => {
    let s = netDamage(board);
    const before = snapshot(s);
    expectPriority(s, "runner");
    s = pass(s);
    expectPriority(s, "corp");
    s = pass(s);
    expectStateDelta(before, s, { "runner.hand.length": -3 });
    expect(s.runner.coreDamage).toBe(0);
    expectWindowClosed(s);
  });

  it("the Runner passes and the Corp uses Tori Hanzō: the Runner has priority again and prevents the core damage with Feedback Filter (CR 9.2.9c, 9.2.9f, 9.9.10)", () => {
    let s = netDamage(board);
    const before = snapshot(s);
    s = pass(s);
    expectPriority(s, "corp");
    s = passIfAsked(step(s, TORI_CORE), "corp");
    expectPriority(s, "runner", [FILTER_NET]);
    s = closeWindow(step(s, FILTER_CORE));
    expectStateDelta(before, s, {
      "corp.credits": -2,
      [`cards.${FILTER}.zone`]: { to: "runner:heap" },
    });
    expect(grip(s)).toBe(grip(before));
    expect(s.runner.coreDamage).toBe(0);
  });

  it("the Runner passes, the Corp uses Tori Hanzō, and the Runner passes again: 1 core damage (CR 9.2.9c, 9.9.10)", () => {
    let s = netDamage(board);
    const before = snapshot(s);
    s = pass(s);
    expectPriority(s, "corp");
    s = passIfAsked(step(s, TORI_CORE), "corp");
    expectPriority(s, "runner");
    s = pass(s);
    expectStateDelta(before, s, {
      "corp.credits": -2,
      "runner.coreDamage": 1,
      "runner.hand.length": -1,
    });
    expectWindowClosed(s);
  });
});

describe("the Runner prevents first on their own turn, and passes: the Corp is asked next (CR 9.2.9c, 9.2.9e)", () => {
  it("Feedback Filter, then Prāna Condenser, then Feedback Filter again: no damage is left (CR 9.2.9c, 9.2.9e, 9.2.9f)", () => {
    let s = netDamage({
      corp: "prana-condenser",
      runner: "feedback-filter",
      turn: "runner",
    });
    const before = snapshot(s);
    s = step(s, FILTER_NET);
    expectPriority(s, "runner", [PRANA_NET]);
    s = pass(s);
    expect(grip(s), "no damage yet").toBe(grip(before));
    expectPriority(s, "corp", [FILTER_NET]);
    s = passIfAsked(step(s, PRANA_NET), "corp");
    expectPriority(s, "runner");
    s = closeWindow(step(s, FILTER_NET));
    expectStateDelta(before, s, { "corp.credits": 3, "runner.credits": -6 });
    expect(grip(s)).toBe(grip(before));
  });

  it("AirbladeX and Prāna Condenser: only the Runner may act until they pass, then only the Corp (CR 9.2.9c)", () => {
    let s = netDamage({
      corp: "prana-condenser",
      runner: "airbladex-jsrf-ed",
      turn: "runner",
    });
    const before = snapshot(s);
    expectPriority(s, "runner", [PRANA_NET]);
    s = step(s, AIRBLADE_NET);
    expectPriority(s, "runner", [PRANA_NET]);
    s = pass(s);
    expect(grip(s), "no damage yet").toBe(grip(before));
    expectPriority(s, "corp", [AIRBLADE_NET]);
    s = pass(s);
    expectStateDelta(before, s, { "runner.hand.length": -2 });
    expect(s.corp.credits).toBe(before.corp.credits);
    expectWindowClosed(s);
  });
});

describe("an interrupt window on the Corp's turn, in a run made by An Offer You Can't Refuse: the Corp has priority first (CR 9.2.9c)", () => {
  const board: Board = {
    corp: "tori-hanzo",
    runner: "feedback-filter",
    turn: "corp",
  };

  it("the Corp is asked first, then the Runner; both pass: 3 net damage (CR 9.2.9c)", () => {
    let s = netDamage(board);
    const before = snapshot(s);
    expectPriority(s, "corp", [FILTER_NET]);
    s = pass(s);
    expect(grip(s), "no damage yet").toBe(grip(before));
    expectPriority(s, "runner", [TORI_CORE]);
    s = pass(s);
    expectStateDelta(before, s, { "runner.hand.length": -3 });
    expectWindowClosed(s);
  });

  it("the Corp uses Tori Hanzō before the Runner may prevent: the Runner is asked about 1 core damage (CR 9.2.9c, 9.9.10)", () => {
    let s = netDamage(board);
    const before = snapshot(s);
    expectPriority(s, "corp", [FILTER_NET]);
    s = passIfAsked(step(s, TORI_CORE), "corp");
    expect(s.pendingDamage!.expectedEffects?.damage).toEqual({
      type: "core",
      amount: 1,
    });
    expectPriority(s, "runner", [FILTER_NET]);
    s = pass(s);
    expectStateDelta(before, s, {
      "runner.coreDamage": 1,
      "runner.hand.length": -1,
    });
    expectWindowClosed(s);
  });

  it("the Corp passes, the Runner prevents 1 with no ability of a card and passes: the Corp has priority again (CR 9.2.9c)", () => {
    let s = netDamage({
      corp: "prana-condenser",
      runner: "feedback-filter",
      turn: "corp",
    });
    // No printed card offers this prevention; a custom effect can.
    s.pendingDamage!.interruptPawOnly = false;
    s = step(pass(s), { type: "prevent_damage", amount: 1 });
    s = pass(s);
    expect(getPublicView(s, "corp").pendingDamage?.remaining).toBe(2);
    expectPriority(s, "corp", []);
  });

  it("the Corp passes, the Runner prevents 1 and passes: the Corp has priority again and may use Prāna Condenser (CR 9.2.9c, 9.2.9f)", () => {
    let s = netDamage({ ...board, corp: "prana-condenser" });
    const before = snapshot(s);
    expectPriority(s, "corp", [FILTER_NET]);
    s = pass(s);
    expectPriority(s, "runner", [PRANA_NET]);
    s = step(s, FILTER_NET);
    expectPriority(s, "runner", [PRANA_NET]);
    s = pass(s);
    expectPriority(s, "corp", [FILTER_NET]);
    s = step(s, PRANA_NET);
    expectStateDelta(before, s, { "corp.credits": 3, "runner.credits": -3 });
  });
});

describe("damage prevented down to 0 is still imminent, so a player with an interrupt on it is still asked (CR 9.9.7a)", () => {
  it("Feedback Filter twice, then Prāna Condenser for the last 1: the Runner receives priority again at 0, and may pass (CR 9.2.9c, 9.9.7a)", () => {
    let s = netDamage({
      corp: "prana-condenser",
      runner: "feedback-filter",
      turn: "runner",
    });
    const before = snapshot(s);
    s = pass(step(step(s, FILTER_NET), FILTER_NET));
    expectPriority(s, "corp", [FILTER_NET]);
    s = passIfAsked(step(s, PRANA_NET), "corp");
    expect(getPublicView(s, "corp").pendingDamage?.remaining).toBe(0);
    expectPriority(s, "runner", [PRANA_NET]);
    s = pass(s);
    expectStateDelta(before, s, { "corp.credits": 3, "runner.credits": -6 });
    expectWindowClosed(s);
  });

  it("Feedback Filter three times: Tori Hanzō has no net damage left to replace, so the Corp is not asked (CR 9.9.4c)", () => {
    let s = netDamage({
      corp: "tori-hanzo",
      runner: "feedback-filter",
      turn: "runner",
    });
    const before = snapshot(s);
    for (let i = 0; i < 3; i++) s = step(s, FILTER_NET);
    expect(refused(s, TORI_CORE), "Tori Hanzō is refused").toBe(true);
    s = pass(s);
    expectStateDelta(before, s, { "runner.credits": -9 });
    expectWindowClosed(s);
  });
});

describe("control: only one player has an interrupt, so their one pass is enough (CR 9.2.9c)", () => {
  for (const [name, board] of [
    [
      "Feedback Filter, on the Runner's turn",
      { runner: "feedback-filter", turn: "runner" },
    ],
    [
      "Feedback Filter, on the Corp's turn",
      { runner: "feedback-filter", turn: "corp" },
    ],
    [
      "Tori Hanzō, on the Runner's turn",
      { corp: "tori-hanzo", turn: "runner" },
    ],
    ["Tori Hanzō, on the Corp's turn", { corp: "tori-hanzo", turn: "corp" }],
  ] as [string, Board][]) {
    it(`${name}: one pass does the 3 net damage and the match goes on (CR 9.2.9c)`, () => {
      const before = netDamage(board);
      const s = pass(before);
      expectStateDelta(before, s, { "runner.hand.length": -3 });
      expectWindowClosed(s);
    });
  }
});

describe("a move out of turn is refused with its reason and rule", () => {
  /** What a player who tries `action` is told, and the rules cited. */
  const refusal = (s: GameState, action: Action) => {
    const result = applyAction(snapshot(s), action);
    return result.ok ? null : { error: result.error, cites: result.cites };
  };
  const outOfTurn = {
    error: "The other player has priority in this interrupt window.",
    cites: [CR.interruptWindowPriority],
  };
  const traceRefusal = (error: string) => ({
    error,
    cites: [CR.trace],
  });
  const why = (s: GameState, action: Action) => {
    const verdict = explainAction(s, action);
    return verdict.legal
      ? null
      : { error: verdict.reason, cites: verdict.cites };
  };

  it("in a trace: whose spend comes first, then that both have spent (CR 10.8.6c, 10.8.6d)", () => {
    const corpFirst = traceRefusal("The Corp spends for this trace first.");
    let s = nexusTrace();
    expect(why(s, spend("runner", 1))).toEqual(corpFirst);
    expect(why(s, { type: "resolve_trace" })).toEqual(corpFirst);
    s = step(s, spend("corp", 0));
    const runnerFirst = traceRefusal("The Runner spends for this trace first.");
    expect(why(s, spend("corp", 1))).toEqual(runnerFirst);
    expect(why(s, { type: "resolve_trace" })).toEqual(runnerFirst);
    s = step(s, spend("runner", 0));
    const spent = traceRefusal("Both players have spent for this trace.");
    expect(why(s, spend("corp", 1))).toEqual(spent);
    expect(why(s, spend("runner", 1))).toEqual(spent);
  });

  it("the comparison is the move of the player who spent last: the Runner, or the Corp under Surveillance Sweep (CR 10.8.6e, 1.2.1)", () => {
    const first = step(
      step(nexusTrace(), spend("corp", 0)),
      spend("runner", 0),
    );
    expect(movers(first)).toEqual(["runner"]);
    expect(listed(first, "resolve_trace")).toHaveLength(1);
    const swept = step(
      step(nexusTrace(true), spend("runner", 0)),
      spend("corp", 0),
    );
    expect(movers(swept)).toEqual(["corp"]);
    expect(listed(swept, "resolve_trace")).toHaveLength(1);
  });

  it("in a damage window: the other player has priority (CR 9.2.9c)", () => {
    const s = netDamage({
      corp: "tori-hanzo",
      runner: "feedback-filter",
      turn: "runner",
    });
    expect(refusal(s, TORI_CORE)).toEqual(outOfTurn);
    expect(refusal(pass(s), FILTER_NET)).toEqual(outOfTurn);
  });

  it("Tori Hanzō with no net damage left: there is nothing to replace (CR 9.9.4c)", () => {
    let s = netDamage({
      corp: "tori-hanzo",
      runner: "feedback-filter",
      turn: "runner",
    });
    for (let i = 0; i < 3; i++) s = step(s, FILTER_NET);
    const tori = s.cards[TORI]!.paidAbilities!.find(
      (ab) => ab.id === "tori-first-net",
    )!;
    expect(damageInterruptRefusal(s, s.pendingDamage!, TORI, tori)).toEqual({
      reason: "No net damage is left to replace.",
      cites: [CR.conditionalInterruptStillRelevant],
    });
  });

  it("Feedback Filter: the ability for the other type of damage is not relevant, and neither is usable with no damage imminent (CR 9.9.3, 9.9.4d)", () => {
    const s = netDamage({ runner: "feedback-filter", turn: "runner" });
    expect(refusal(s, FILTER_CORE)).toEqual({
      error: "That ability does not prevent net damage.",
      cites: [CR.preventRelevant],
    });
    expect(refusal(pass(s), FILTER_NET)).toEqual({
      error: "No damage is imminent.",
      cites: [CR.preventDamage],
    });
  });
});

describe("a mandatory interrupt holds up only its own player, and only while it is relevant (CR 9.2.9f, 9.6.9b)", () => {
  const withBodysuit = (s: GameState): GameState => {
    putCard(s, "muresh-bodysuit", "runner:installed", { id: "suit" });
    return s;
  };

  it("Muresh Bodysuit is about meat damage, so the Runner may pass on net damage", () => {
    const s = withBodysuit(
      netDamage({ runner: "feedback-filter", turn: "runner" }),
    );
    expect(pendingMandatoryDamageInterrupts(s)).toEqual([]);
    expectPriority(s, "runner");
  });

  it("the Corp may pass while the Runner's Muresh Bodysuit is still pending", () => {
    const s = withBodysuit(toRunnerAction(newGame({ grip: ["sure-gamble"] })));
    expect(dealDamage(s, "meat", 1, s.corp.identityId)).toBe("pending");
    expect(pendingMandatoryDamageInterrupts(s)).toHaveLength(1);
    s.pendingDamage!.priorityHolder = "corp";
    expect(pendingMandatoryDamageInterrupts(s)).toEqual([]);
    expect(listed(s, "accept_damage")).toHaveLength(1);
  });
});

describe("damage an effect itself lets the Runner prevent (CR 9.9.5)", () => {
  it("the Runner is offered each amount up to the damage, and the Corp none (CR 9.2.9c)", () => {
    const s = netDamage({ runner: "feedback-filter", turn: "runner" });
    // No printed card offers this prevention; a custom effect can.
    s.pendingDamage!.interruptPawOnly = false;
    expect(listed(s, "prevent_damage")).toEqual(
      [1, 2, 3].map((amount) => ({ type: "prevent_damage", amount })),
    );
    s.pendingDamage!.priorityHolder = "corp";
    expect(listed(s, "prevent_damage")).toEqual([]);
  });

  it("losing all clicks to prevent it is offered to the Runner only (CR 9.2.9c)", () => {
    const s = netDamage({ runner: "feedback-filter", turn: "runner" });
    s.pendingDamage!.preventByLoseAllClicks = true;
    expect(listed(s, "prevent_damage_lose_all_clicks")).toHaveLength(1);
    s.pendingDamage!.priorityHolder = "corp";
    expect(listed(s, "prevent_damage_lose_all_clicks")).toEqual([]);
  });
});
