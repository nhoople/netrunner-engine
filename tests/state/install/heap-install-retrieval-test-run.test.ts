/**
 * Installs from the heap and the stack by Retrieval Run and Test Run go
 * through the install procedure (CR 8.5.16): a program over the Runner's
 * free memory makes them trash installed programs first (CR 8.5.6c,
 * 3.9.3b), a program that installs only on rezzed ice goes onto rezzed ice
 * and is not installable without one (CR 1.13.6c), and a search followed by
 * an install finds only a card the Runner can install (CR 8.7.2b).
 *
 * Retrieval Run: "Run Archives. If successful, instead of breaching
 * Archives, you may install 1 program from your heap, ignoring all costs."
 * Test Run: "Search either your stack or your heap for 1 program. (Shuffle
 * your stack after searching it.) Install that program, ignoring all costs.
 * When your turn ends, if that program has not been uninstalled, add it to
 * the top of your stack."
 * Egret: "Install only on a rezzed piece of ice."
 * Cerberus "Rex" H2: "When you install this program, place 4 power counters
 * on it."
 *
 * The Runner's memory limit is 4. Two Magnum Opus (2 MU each) fill it; one
 * leaves room for a 1 MU program. A program reaches the heap by the discard
 * to hand size at the end of the Runner's turn (CR 5.5.4c): the game builder
 * discards the cards last added to the grip.
 *
 * Written from the rules and printed text alone (TL-backfill-3).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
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
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** The open choice's option ids. */
function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** Whether an option of the open choice names `cardId`. */
function offers(s: GameState, cardId: string): boolean {
  return optionIds(s).some(
    (o) => o === cardId || o.endsWith(`:${cardId}`) || o.endsWith(`-${cardId}`),
  );
}

/** Choose the option of the open choice that names `cardId`. */
function choose(s: GameState, cardId: string): GameState {
  const id = optionIds(s).find(
    (o) => o === cardId || o.endsWith(`:${cardId}`) || o.endsWith(`-${cardId}`),
  );
  if (!id) {
    throw new Error(
      `no option names ${cardId} at ${s.timingKey}: ${optionIds(s).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: id });
}

/** The installed programs the open choice offers to trash. */
function offeredToTrash(s: GameState): string[] {
  return s.runner.installed.filter((id) => offers(s, id));
}

/**
 * With room, the Runner may still trash any number of installed programs
 * (CR 8.5.6c) but need not: when a trash choice is open, it offers to stop.
 */
function expectTrashOptional(s: GameState): void {
  if (offeredToTrash(s).length === 0) return;
  expect(optionIds(s).some((o) => o.endsWith("done"))).toBe(true);
}

/** Stop choosing cards to trash, when the choice offers to stop. */
function trashNoMore(s: GameState): GameState {
  const done = optionIds(s).find((o) => o.endsWith("done"));
  return done ? act(s, { type: "choose_option", optionId: done }) : s;
}

/** The cards hosted on the ice protecting HQ, as the Runner's seat sees them. */
function hostedOnHqIce(s: GameState): string[] {
  const hq = engineIdView(s, "runner").servers.find((v) => v.id === "hq");
  return (hq?.ice ?? []).flatMap((ice) => ice.hostedCards.map((c) => c.id));
}

/**
 * The grip for a game whose Runner discards `heapProgram` (and a Sure
 * Gamble) at the end of turn 1, after installing `opus` Magnum Opus.
 */
function gripFor(opus: 0 | 1 | 2, event: string, heapProgram: string) {
  return [
    ...Array<string>(opus).fill("magnum-opus"),
    event,
    "sure-gamble",
    "sure-gamble",
    "sure-gamble",
    "sure-gamble",
    heapProgram,
  ];
}

/**
 * Turn 1: the Runner installs `opus` Magnum Opus and ends the turn,
 * discarding to hand size (Cerberus "Rex" H2 or Egret, last dealt, goes to
 * the heap). Returns the state at the Runner's turn 2 action.
 */
function toTurnTwoWithHeap(
  s: GameState,
  opus: 0 | 1 | 2,
  heapProgram: string,
): GameState {
  s = toRunnerAction(s);
  // Credits for the Magnum Opus; how they got there is not under test.
  s.runner.credits = 20;
  for (let i = 1; i <= opus; i++) s = runnerInstall(s, `magnum-opus-${i}`);
  s = endTurn(s);
  s = toRunnerAction(s);
  expect(s.runner.discardPile).toContain(heapProgram);
  return s;
}

function playRetrievalRun(s: GameState): GameState {
  s = act(s, {
    type: "play_event",
    cardId: "retrieval-run-1",
    serverId: "archives",
  });
  return passRun(s);
}

describe("Retrieval Run installs a heap program through the install procedure (CR 8.5.16, 8.5.6c, 3.9.3b)", () => {
  function run(opus: 1 | 2) {
    let s = newGame({
      grip: gripFor(opus, "retrieval-run", "cerberus-rex-h2"),
    });
    s = toTurnTwoWithHeap(s, opus, "cerberus-rex-h2-1");
    const before = snapshot(s);
    s = playRetrievalRun(s);
    expect(offers(s, "cerberus-rex-h2-1")).toBe(true);
    s = choose(s, "cerberus-rex-h2-1");
    return { before, s };
  }

  it("Retrieval Run installs Cerberus from the heap into a full rig once the Runner trashes a Magnum Opus they choose (CR 8.5.6c, 3.9.3b)", () => {
    const { before, s } = run(2);
    // Over the limit, the Runner must trash: only the installed programs are offered.
    expect(offeredToTrash(s).sort()).toEqual([
      "magnum-opus-1",
      "magnum-opus-2",
    ]);
    expect(optionIds(s)).toHaveLength(2);
    const after = trashNoMore(choose(s, "magnum-opus-1"));
    expect(after.runner.installed).toContain("cerberus-rex-h2-1");
    expect(after.runner.installed).toContain("magnum-opus-2");
    expect(after.runner.installed).not.toContain("magnum-opus-1");
    expect(after.runner.discardPile).toContain("magnum-opus-1");
    expect(after.runner.discardPile).not.toContain("cerberus-rex-h2-1");
    // "When you install this program, place 4 power counters on it." (CR 8.5.16f)
    expect(after.cards["cerberus-rex-h2-1"]?.powerCounters).toBe(4);
    // Retrieval Run costs 3; Cerberus is installed ignoring all costs.
    expectStateDelta(before, after, {
      "runner.credits": -3,
      "runner.clicks": -1,
    });
  });

  it("control: with room for Cerberus, Retrieval Run installs it from the heap and no Magnum Opus is trashed (CR 8.5.6c)", () => {
    let { s } = run(1);
    expectTrashOptional(s);
    s = trashNoMore(s);
    expect(s.runner.installed).toContain("cerberus-rex-h2-1");
    expect(s.runner.installed).toContain("magnum-opus-1");
    expect(s.cards["cerberus-rex-h2-1"]?.powerCounters).toBe(4);
  });

  it("the Runner may decline Retrieval Run's install: the program stays in the heap and nothing is installed (Retrieval Run: 'you may install')", () => {
    let s = newGame({
      grip: gripFor(0, "retrieval-run", "cerberus-rex-h2"),
    });
    s = toTurnTwoWithHeap(s, 0, "cerberus-rex-h2-1");
    s = playRetrievalRun(s);
    expect(offers(s, "cerberus-rex-h2-1")).toBe(true);
    const decline = optionIds(s).find((o) => !o.includes("cerberus"));
    expect(decline).toBeDefined();
    s = act(s, { type: "choose_option", optionId: decline! });
    s = toRunnerAction(s);
    expect(s.runner.discardPile).toContain("cerberus-rex-h2-1");
    expect(s.runner.installed).not.toContain("cerberus-rex-h2-1");
  });
});

describe("Retrieval Run installs Egret only onto a rezzed piece of ice (CR 1.13.6c)", () => {
  /**
   * The Corp installs Ice Wall protecting HQ. With `rezzed`, the Runner's
   * turn 1 run on HQ has the Corp rez it on approach (Ice Wall ends that
   * run). Egret and Corroder end turn 1 in the heap.
   */
  function toRetrievalRunSuccess(rezzed: boolean): GameState {
    let s = newGame({
      hq: ["ice-wall"],
      grip: [
        "retrieval-run",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "corroder",
        "egret",
      ],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    if (rezzed) {
      s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      s = passRun(s);
    }
    s = endTurn(s);
    s = toRunnerAction(s);
    expect(s.runner.discardPile).toContain("egret-1");
    expect(s.runner.discardPile).toContain("corroder-1");
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(rezzed);
    return playRetrievalRun(s);
  }

  it("with Ice Wall rezzed, Retrieval Run installs Egret from the heap hosted on Ice Wall (CR 1.13.6c, 8.5.16b)", () => {
    let s = toRetrievalRunSuccess(true);
    expect(offers(s, "egret-1")).toBe(true);
    s = choose(s, "egret-1");
    if (offers(s, "ice-wall-1")) s = choose(s, "ice-wall-1");
    s = toRunnerAction(s);
    expect(s.runner.installed).toContain("egret-1");
    expect(hostedOnHqIce(s)).toEqual(["egret-1"]);
  });

  it("with no rezzed ice, Retrieval Run does not offer Egret, which cannot be installed, but still offers Corroder (CR 1.13.6c)", () => {
    const s = toRetrievalRunSuccess(false);
    expect(offers(s, "corroder-1")).toBe(true);
    expect(offers(s, "egret-1")).toBe(false);
  });

  it("control: with Ice Wall rezzed, Retrieval Run offers both Egret and Corroder (CR 1.13.6c)", () => {
    const s = toRetrievalRunSuccess(true);
    expect(offers(s, "corroder-1")).toBe(true);
    expect(offers(s, "egret-1")).toBe(true);
  });
});

describe("Test Run installs a program through the install procedure (CR 8.5.16, 8.5.6c, 3.9.3b)", () => {
  /** From the stack: Cerberus is the second card of the stack. */
  function fromStack(opus: 1 | 2) {
    let s = newGame({
      grip: [...Array<string>(opus).fill("magnum-opus"), "test-run"],
      stack: ["sure-gamble", "cerberus-rex-h2", "sure-gamble"],
    });
    s = toRunnerAction(s);
    // Credits for the Magnum Opus; how they got there is not under test.
    s.runner.credits = 20;
    for (let i = 1; i <= opus; i++) s = runnerInstall(s, `magnum-opus-${i}`);
    const before = snapshot(s);
    s = play(s, "test-run-1");
    s = choose(s, "search-stack");
    s = choose(s, "cerberus-rex-h2-1");
    return { before, s };
  }

  /** From the heap: Cerberus was discarded at the end of turn 1. */
  function fromHeap(opus: 1 | 2) {
    let s = newGame({ grip: gripFor(opus, "test-run", "cerberus-rex-h2") });
    s = toTurnTwoWithHeap(s, opus, "cerberus-rex-h2-1");
    const before = snapshot(s);
    s = play(s, "test-run-1");
    s = choose(s, "search-heap");
    // Cerberus is the one program in the heap: the engine may take it at once.
    if (offers(s, "cerberus-rex-h2-1")) s = choose(s, "cerberus-rex-h2-1");
    return { before, s };
  }

  for (const [where, setup] of [
    ["stack", fromStack],
    ["heap", fromHeap],
  ] as const) {
    it(`Test Run installs Cerberus from the ${where} into a full rig once the Runner trashes a Magnum Opus they choose (CR 8.5.6c, 3.9.3b)`, () => {
      const { before, s } = setup(2);
      expect(offeredToTrash(s).sort()).toEqual([
        "magnum-opus-1",
        "magnum-opus-2",
      ]);
      expect(optionIds(s)).toHaveLength(2);
      const after = trashNoMore(choose(s, "magnum-opus-1"));
      expect(after.runner.installed).toContain("cerberus-rex-h2-1");
      expect(after.runner.installed).toContain("magnum-opus-2");
      expect(after.runner.discardPile).toContain("magnum-opus-1");
      expect(after.cards["cerberus-rex-h2-1"]?.powerCounters).toBe(4);
      // Test Run costs 3; Cerberus is installed ignoring all costs.
      expectStateDelta(before, after, {
        "runner.credits": -3,
        "runner.clicks": -1,
      });
    });

    it(`control: with room for Cerberus, Test Run installs it from the ${where} and no Magnum Opus is trashed (CR 8.5.6c)`, () => {
      let { s } = setup(1);
      expectTrashOptional(s);
      s = trashNoMore(s);
      expect(s.runner.installed).toContain("cerberus-rex-h2-1");
      expect(s.runner.installed).toContain("magnum-opus-1");
    });
  }

  it("when the Runner's turn ends, the program Test Run installed from the heap goes to the top of the stack (Test Run)", () => {
    let { s } = fromHeap(1);
    s = trashNoMore(s);
    expect(s.runner.installed).toContain("cerberus-rex-h2-1");
    s = endTurn(s);
    expect(s.runner.installed).not.toContain("cerberus-rex-h2-1");
    expect(s.runner.deck[0]).toBe("cerberus-rex-h2-1");
  });

  it("when the Runner's turn ends, the program Test Run installed from the stack goes to the top of the stack (Test Run)", () => {
    let { s } = fromStack(1);
    s = trashNoMore(s);
    expect(s.runner.installed).toContain("cerberus-rex-h2-1");
    s = endTurn(s);
    expect(s.runner.installed).not.toContain("cerberus-rex-h2-1");
    expect(s.runner.deck[0]).toBe("cerberus-rex-h2-1");
  });
});

describe("Test Run finds Egret only when it can be installed on rezzed ice (CR 8.7.2b, 1.13.6c)", () => {
  function toSearch(rezzed: boolean): GameState {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["test-run"],
      stack: ["egret", "corroder", "sure-gamble"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    if (rezzed) {
      s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      s = passRun(s);
    }
    s = toRunnerAction(s);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(rezzed);
    s = play(s, "test-run-1");
    return choose(s, "search-stack");
  }

  it("with no rezzed ice, Test Run's search of the stack does not find Egret, which cannot be installed (CR 8.7.2b, 1.13.6c)", () => {
    const s = toSearch(false);
    expect(offers(s, "corroder-1")).toBe(true);
    expect(offers(s, "egret-1")).toBe(false);
  });

  it("control: with Ice Wall rezzed, Test Run finds Egret and installs it hosted on Ice Wall (CR 8.7.2b, 1.13.6c)", () => {
    let s = toSearch(true);
    expect(offers(s, "egret-1")).toBe(true);
    s = choose(s, "egret-1");
    if (offers(s, "ice-wall-1")) s = choose(s, "ice-wall-1");
    s = toRunnerAction(s);
    expect(s.runner.installed).toContain("egret-1");
    expect(hostedOnHqIce(s)).toEqual(["egret-1"]);
  });
});
