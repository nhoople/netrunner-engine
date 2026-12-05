/**
 * The run procedure (`src/state/run/run.ts`, CR audit area 14): every run
 * starts through `initiateRun`, the run's phase is one of the six phases of
 * CR 6.9, and each step of a run is returned as an event beside the state
 * (the CR audit program's recipe step 9).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import { initiateRun } from "../../../src/state/run/run.js";
import {
  RUN_HOOKS,
  noteRunHooks,
  type RunHookTiming,
} from "../../../src/state/run/runHooks.js";
import { loadIndexNumbers } from "../../cr-citations/cr-citations.js";
import { runnerCanMoveToPosition } from "../../../src/state/uninstallAndPosition/runPosition.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";
import { answerBreachOnly } from "../../../src/demo/passIdle.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

/** Runner cards start unrezzed in a fresh state; HQ gets two unrezzed Ice Walls. */
function twoIceBoard(): GameState {
  const s = createInitialState();
  for (const card of Object.values(s.cards)) {
    if (card.side === "runner") card.rezzed = false;
  }
  putCard(s, "ice-wall", "server:hq:ice", { id: "outer" });
  putCard(s, "ice-wall", "server:hq:ice", { id: "inner" });
  return playToRunnerAction(s);
}

/** Apply `action`, keeping the events the step returned. */
function step(s: GameState, action: Action, events: GameEvent[]): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${s.timingKey}: ${r.error}`);
  events.push(...r.events);
  return r.state;
}

/**
 * Play the run passively until it ends, taking `choose` when it is legal,
 * else continuing, passing, or accessing the first candidate.
 */
function playRunOut(
  s: GameState,
  events: GameEvent[],
  choose?: (legal: Action[]) => Action | undefined,
): GameState {
  for (let i = 0; i < 80 && s.run; i++) {
    s = answerBreachOnly(s, (r) => events.push(...r.events));
    const legal = legalActions(s);
    const next =
      choose?.(legal) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = step(s, next, events);
  }
  if (s.run) throw new Error(`the run did not end (${s.timingKey})`);
  return s;
}

const runSteps = (events: GameEvent[]) =>
  events.filter((e) =>
    [
      "run_server",
      "set_run_phase",
      "move_runner",
      "approach_ice",
      "encounter_ice",
      "pass_ice",
      "bypass_ice",
      "jack_out",
      "approach_server",
      "declare_run_successful",
      "declare_run_unsuccessful",
      "breach_server",
      "end_run",
    ].includes(e.kind),
  );

describe("the run procedure (CR 6.9)", () => {
  it("the basic run action initiates the run, then sets the Runner's position to the outermost ice as a move (CR 6.9.1a, 6.9.1d)", () => {
    const s = twoIceBoard();
    const before = snapshot(s);
    const events: GameEvent[] = [];
    const after = step(s, { type: "basic_run", serverId: "hq" }, events);
    expectStateDelta(before, after, {
      "run.attackedServerId": { to: "hq" },
      "run.position": { to: 0 },
      "run.phase": { to: "initiation" },
    });
    // The walk stops at the Initiation Phase's paid ability window (6.9.1e).
    expect(after.timingKey).toBe("run.initiatePaw");
    expect(runSteps(events)).toEqual([
      { kind: "run_server", server: "hq", source: null },
      { kind: "set_run_phase", phase: "initiation" },
      { kind: "move_runner", server: "hq", position: 0, ice: "outer" },
    ]);
  });

  it("a run past unrezzed ice records each step in order: approach, pass, approach the server, success, breach, and its end declared successful (CR 6.9.2a, 6.9.4a, 6.9.4g, 6.9.5a, 6.9.5b, 6.9.6d)", () => {
    const events: GameEvent[] = [];
    let s = step(twoIceBoard(), { type: "basic_run", serverId: "hq" }, events);
    s = playRunOut(s, events);
    expect(runSteps(events)).toEqual([
      { kind: "run_server", server: "hq", source: null },
      { kind: "set_run_phase", phase: "initiation" },
      { kind: "move_runner", server: "hq", position: 0, ice: "outer" },
      { kind: "set_run_phase", phase: "approach_ice" },
      { kind: "approach_ice", ice: "outer" },
      { kind: "set_run_phase", phase: "movement" },
      { kind: "pass_ice", ice: "outer" },
      { kind: "move_runner", server: "hq", position: 1, ice: "inner" },
      { kind: "set_run_phase", phase: "approach_ice" },
      { kind: "approach_ice", ice: "inner" },
      { kind: "set_run_phase", phase: "movement" },
      { kind: "pass_ice", ice: "inner" },
      { kind: "move_runner", server: "hq", position: null, ice: null },
      { kind: "approach_server", server: "hq" },
      { kind: "set_run_phase", phase: "success" },
      { kind: "declare_run_successful", server: "hq" },
      { kind: "breach_server", server: "hq" },
      { kind: "set_run_phase", phase: "run_ends" },
      { kind: "end_run", server: "hq", outcome: "successful" },
    ]);
    expect(s.turn.successfulRunThisTurn).toBe(true);
  });

  it("jacking out after passing ice ends the run, which is declared unsuccessful (CR 6.9.4c, 6.9.6c, 6.9.6d)", () => {
    const events: GameEvent[] = [];
    let s = startRunAt(twoIceBoard(), "hq", "movement", 0, {
      step: "run.jackOutWindow",
    });
    const before = snapshot(s);
    s = step(s, { type: "jack_out" }, events);
    expectStateDelta(before, s, {
      run: { to: null },
      "turn.unsuccessfulRunThisTurn": { to: true },
    });
    expect(runSteps(events)).toEqual([
      { kind: "jack_out", server: "hq" },
      { kind: "set_run_phase", phase: "run_ends" },
      { kind: "declare_run_unsuccessful", server: "hq" },
      { kind: "end_run", server: "hq", outcome: "unsuccessful" },
    ]);
  });

  it("approaching the server is a step of the Movement Phase, so an ability may still move the Runner there (CR 6.9.4g, 6.2.8c)", () => {
    const s = startRunAt(twoIceBoard(), "hq", "movement", null, {
      step: "run.approachServerPaw",
    });
    expect(s.run?.phase).toBe("movement");
    expect(runnerCanMoveToPosition(s)).toBe(true);
  });

  it("the breach is a step of the Success Phase, during which no ability may move the Runner (CR 6.9.5b, 6.2.8c)", () => {
    const s = startRunAt(twoIceBoard(), "hq", "breach", null);
    expect(s.run?.phase).toBe("success");
    expect(s.run?.breaching).toBe(true);
    expect(runnerCanMoveToPosition(s)).toBe(false);
  });
});

describe("forced encounters (CR 6.5.9a)", () => {
  it("an encounter Ganked! forces during the breach returns to the Success Phase, with no approach recorded (CR 6.5.9a, 6.9.5b)", () => {
    const s0 = createInitialState();
    for (const card of Object.values(s0.cards)) {
      if (card.side === "runner") card.rezzed = false;
    }
    putCard(s0, "karuna", "server:hq:ice", { id: "kar" });
    putCard(s0, "ganked", "server:hq:root", { id: "gk" });
    // Enough cards in the grip to survive Karunā's net damage.
    for (let i = 0; i < 5; i++) putCard(s0, "sure-gamble", "runner:grip");
    const events: GameEvent[] = [];
    let s = step(
      playToRunnerAction(s0),
      { type: "basic_run", serverId: "hq" },
      events,
    );
    const canAccessGanked = (x: GameState) =>
      legalActions(x).some(
        (a) => a.type === "access_card" && a.cardId === "gk",
      );
    for (let i = 0; i < 40 && !canAccessGanked(s); i++) {
      s = answerBreachOnly(s, (r) => events.push(...r.events));
      if (canAccessGanked(s)) break;
      const legal = legalActions(s);
      s = step(
        s,
        (legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window"))!,
        events,
      );
    }
    // Rezzed after the Runner passed it, so Ganked! can choose it.
    s.cards["kar"]!.rezzed = true;
    s.cards["kar"]!.faceup = true;
    s = step(s, { type: "access_card", cardId: "gk" }, events);
    const before = events.length;
    const trash = s.pendingChoice?.options.find((o) => /encounter/.test(o.id));
    expect(trash).toBeDefined();
    s = step(s, { type: "choose_option", optionId: trash!.id }, events);
    // Through the encounter, declining Karunā's jack out, back to access.
    const encounterOver = () =>
      events.slice(before).some((e) => e.kind === "encounter_ice") &&
      !s.run?.encounter;
    for (let i = 0; i < 40 && s.run && !encounterOver(); i++) {
      s = answerBreachOnly(s, (r) => events.push(...r.events));
      const legal = legalActions(s);
      const decline = s.pendingChoice?.options.find((o) =>
        /decline|no|continue/i.test(o.id),
      );
      const next: Action | undefined = decline
        ? { type: "choose_option", optionId: decline.id }
        : (legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window") ??
          legal.find((a) => a.type === "choose_option"));
      if (!next) break;
      s = step(s, next, events);
    }
    const forced = events.slice(before);
    expect(forced).toContainEqual({ kind: "encounter_ice", ice: "kar" });
    // A forced encounter is not an approach (CR 6.5.9a).
    expect(forced.filter((e) => e.kind === "approach_ice")).toEqual([]);
    expect(s.run?.phase).toBe("success");
    expect(s.run?.forcedEncounterReturnPhase).toBeUndefined();
  });
});

describe("every run starts through initiateRun (CR 6.3.2a)", () => {
  it("a run on a server the Runner cannot run on is refused, whatever starts it (Off the Grid, CR 6.3.2a)", () => {
    const s = twoIceBoard();
    const otg = putCard(s, "off-the-grid", "server:hq:root");
    otg.rezzed = true;
    const r = initiateRun(s, "hq", { runSourceId: s.runner.identityId });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.cites.map((c) => c.number)).toContain("6.3.2a");
    expect(s.run).toBeNull();
  });

  it("an ability that offers a run offers only servers the Runner can run on (Off the Grid on HQ, CR 6.3.2a)", () => {
    const s = twoIceBoard();
    const otg = putCard(s, "off-the-grid", "server:hq:root");
    otg.rezzed = true;
    const r = evalEffect(
      { state: s, sourceId: s.runner.identityId },
      { op: "do", action: { kind: "may_start_run", servers: "central" } },
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "run:rd",
      "run:archives",
      "decline",
    ]);
  });

  it("Tracker's run waits for the run procedure instead of building a run, and prevents its first subroutine when it starts (CR 6.3.2a, 6.9.1)", () => {
    const s = twoIceBoard();
    const tracker = putCard(s, "tracker", "runner:installed", { id: "tr-1" });
    tracker.chosenServerId = "rd";
    const before = snapshot(s);
    const r = evalEffect(
      { state: s, sourceId: "tr-1" },
      { op: "do", action: { kind: "prevent_tracker_run_chosen_first_sub" } },
    );
    expect(r.ok).toBe(true);
    expectStateDelta(before, s, {
      pendingStartRun: {
        to: { sourceId: "tr-1", serverId: "rd", preventFirstSubroutine: true },
      },
    });
    expect(s.run).toBeNull();
    const started = initiateRun(s, "rd", {
      runSourceId: "tr-1",
      preventFirstSubroutine: true,
    });
    expect(started.ok).toBe(true);
    expect(s.run?.quTrackerPreventFirstSubroutine).toBe(true);
  });

  it("Tracker's paid ability runs the chosen server through the run procedure, with its first subroutine prevented (CR 6.9.1, 6.3.2a)", () => {
    const s = twoIceBoard();
    const tracker = putCard(s, "tracker", "runner:installed", { id: "tr-1" });
    tracker.chosenServerId = "hq";
    s.runner.credits = 5;
    const events: GameEvent[] = [];
    const ability = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "tr-1",
    );
    expect(ability).toBeDefined();
    const after = step(s, ability!, events);
    expect(after.pendingStartRun).toBeNull();
    expect(after.run?.attackedServerId).toBe("hq");
    expect(after.run?.quTrackerPreventFirstSubroutine).toBe(true);
    expect(events).toContainEqual({
      kind: "run_server",
      server: "hq",
      source: "tr-1",
    });
  });

  it("a breach is recorded once when it begins, however often its candidates are rebuilt (CR 6.9.5b, 7.3.1)", () => {
    const s = startRunAt(twoIceBoard(), "hq", "breach", null);
    const events: GameEvent[] = [];
    playRunOut(s, events);
    expect(events.filter((e) => e.kind === "breach_server")).toEqual([]);
  });
});

describe("the run hook table (CR 6.9, 10.3.1a)", () => {
  const timings: RunHookTiming[] = [
    "run_begins",
    "approach_ice",
    "encounter_ice",
    "encounter_ice_not_bypassed",
    "bypass_ice",
    "encounter_ends",
    "pass_ice",
    "pass_all_ice",
    "approach_server",
    "successful_run",
    "unsuccessful_run",
    "run_ends",
  ];

  it("every point of a run notes its hooks from one table, each row citing a rule of the run's timing structure at the pin (CR 6.9.1c, 6.9.2a, 6.9.3a, 6.9.3e, 6.9.4a, 6.9.4g, 6.9.5a, 6.9.6c, 6.9.6d, 6.5.8a)", () => {
    const numbers = loadIndexNumbers();
    expect(new Set(RUN_HOOKS.map((h) => h.timing))).toEqual(new Set(timings));
    for (const hook of RUN_HOOKS) {
      expect(numbers[hook.cr], `${hook.name} cites ${hook.cr}`).toBeDefined();
      expect(hook.cr).toMatch(/^6\.(9\.|5\.8)/);
    }
  });

  it("noting the run's beginning on R&D records the turn's first R&D run and nothing a later point of the run notes (CR 6.9.1c)", () => {
    const s = twoIceBoard();
    const started = initiateRun(s, "rd", { runSourceId: s.runner.identityId });
    expect(started.ok).toBe(true);
    const before = snapshot(s);
    noteRunHooks(s, "run_begins");
    expectStateDelta(before, s, {
      "turn.rdRunBegunThisTurn": { to: true },
    });
  });
});
