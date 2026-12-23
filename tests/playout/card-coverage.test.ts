import { describe, expect, it } from "vitest";
import { playAll } from "../../scripts/playout-pool.js";
import { supportedAbilities } from "../ability-fire/abilities.js";
import {
  coverageLists,
  coverageSummary,
  coverageTable,
  recordGame,
  type GameCoverage,
} from "./card-coverage.js";
import { playout, type PlayoutResult } from "./harness.js";

// The full-game run's card coverage (`npm run playouts:full -- --coverage`).
describe("card coverage of the full-game run", () => {
  const game = (seed: number, coverage?: GameCoverage): PlayoutResult => ({
    format: "startup",
    seed,
    steps: 10,
    finished: false,
    winReason: null,
    failures: [],
    coverage,
  });

  it("lists what no game installed, rezzed or fired, split by whether a deck holds the card", () => {
    // Two abilities on two different cards: one dealt, one in no deck.
    const abilities = supportedAbilities();
    const dealtAbility = abilities[0]!;
    const noDeckAbility = abilities.find(
      (a) => a.cardId !== dealtAbility.cardId,
    )!;
    const summary = coverageSummary([
      game(1, {
        dealt: [dealtAbility.cardId],
        installed: [],
        rezzed: [],
        fired: [],
      }),
      game(2, { dealt: [], installed: [], rezzed: [], fired: [] }),
    ]);
    expect(summary.games).toBe(2);
    expect(summary.dealtCards).toBe(1);
    expect(summary.firedAbilities).toBe(0);
    expect(summary.neverFiredDealt.map((g) => g.id)).toContain(
      dealtAbility.key,
    );
    expect(summary.neverFiredDealt.map((g) => g.id)).not.toContain(
      noDeckAbility.key,
    );
    expect(summary.neverFiredNoDeck.map((g) => g.id)).toContain(
      noDeckAbility.key,
    );

    // Firing it in either game moves it off the lists.
    const fired = coverageSummary([
      game(1, {
        dealt: [dealtAbility.cardId],
        installed: [],
        rezzed: [],
        fired: [],
      }),
      game(2, {
        dealt: [],
        installed: [],
        rezzed: [],
        fired: [dealtAbility.key],
      }),
    ]);
    expect(fired.firedAbilities).toBe(1);
    expect(fired.neverFiredDealt.map((g) => g.id)).not.toContain(
      dealtAbility.key,
    );
  });

  it("lists a dealt card never installed, and an installed one never rezzed", () => {
    // Hedge Fund (operation) cannot be installed; Ice Wall can, and rezzes.
    const iceWall = "ice-wall";
    const hedgeFund = "hedge-fund";
    const notInstalled = coverageSummary([
      game(1, {
        dealt: [iceWall, hedgeFund],
        installed: [],
        rezzed: [],
        fired: [],
      }),
    ]);
    expect(notInstalled.neverInstalled).toEqual([
      { area: "area 5", id: iceWall, title: "Ice Wall" },
    ]);
    expect(notInstalled.neverRezzed).toEqual([]);
    const notRezzed = coverageSummary([
      game(1, {
        dealt: [iceWall],
        installed: [iceWall],
        rezzed: [],
        fired: [],
      }),
    ]);
    expect(notRezzed.neverInstalled).toEqual([]);
    expect(notRezzed.neverRezzed).toEqual([
      { area: "area 7", id: iceWall, title: "Ice Wall" },
    ]);
    expect(coverageTable(notRezzed)).toContain("| area 7 | 0 | 1 |");
    expect(coverageLists(notRezzed)).toContain("Ice Wall (`ice-wall`)");
  });

  it("refuses to merge games played without --coverage", () => {
    expect(() =>
      coverageSummary([
        game(1, { dealt: [], installed: [], rezzed: [], fired: [] }),
        game(2),
      ]),
    ).toThrow("1 game(s) have no coverage (first: startup seed 2)");
  });

  // About a second on GitHub; past vitest's 5 s limit on a busy computer.
  it("records a game without changing how it plays", () => {
    const record = recordGame();
    const recorded = playout("startup", 3, 60, undefined, record.applied, {
      end: record.end,
    });
    const coverage = record.done();
    expect(recorded).toEqual(playout("startup", 3, 60));
    expect(coverage.dealt.length).toBeGreaterThan(40);
    expect(coverage.installed.length).toBeGreaterThan(0);
    for (const id of coverage.installed) expect(coverage.dealt).toContain(id);
    for (const id of coverage.rezzed) expect(coverage.installed).toContain(id);
  }, 20_000);

  // The workers load the engine through tsx, with its own ability fire
  // recorder (src/debug/abilityFire.ts): what they record matches what
  // vitest records for the same game.
  it("records the same coverage on a --coverage worker as under vitest", async () => {
    // Under Stryker the workers would load the engine Stryker has not mutated.
    if (process.env.STRYKER_AREA) return;
    const record = recordGame();
    playout("startup", 3, 60, undefined, record.applied, { end: record.end });
    const here = record.done();
    expect(here.fired.length).toBeGreaterThan(0);
    // Two tasks on two jobs, so each plays on a worker thread.
    const task = {
      format: "startup" as const,
      seed: 3,
      steps: 60,
      coverage: true,
    };
    const [onWorker] = await playAll([task, task], 2);
    expect(onWorker!.coverage).toEqual(here);
  }, 120_000);
});
