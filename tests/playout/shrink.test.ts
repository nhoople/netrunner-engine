/**
 * The shrinker (tests/playout/shrink.ts, `npm run shrink-game`) and the
 * shrunk games it saved in tests/fixtures/shrunk-games/.
 */
import { describe, expect, it, vi } from "vitest";
import type { Action } from "../../src/index.js";
import { playout, readFullGameSeeds } from "./harness.js";
import {
  readShrunkGames,
  recordActions,
  replayGame,
  replayLenient,
  shrink,
  shrunkGameFile,
} from "./shrink.js";

const games = [...readShrunkGames()];

// Each test replays a game of up to a few hundred actions: about 2 s on an
// idle machine, so a loaded one passes vitest's 5 s default.
vi.setConfig({ testTimeout: 60_000 });

describe("the shrinker's replay", () => {
  it("replays a recorded game to the same result as the seed's own playout", () => {
    const { result, actions } = recordActions("startup", 1, 60);
    expect(result).toEqual(playout("startup", 1, 60));
    const replay = replayGame("startup", 1, actions);
    expect(replay.illegalAt).toBeNull();
    expect(replay.result.failures).toEqual(result.failures);
    expect(replay.positions).toHaveLength(actions.length);
  });

  it("replays from a saved position to the same result as from the deal", () => {
    const { actions } = recordActions("startup", 1, 60);
    const whole = replayGame("startup", 1, actions);
    const from = replayGame("startup", 1, actions, {
      from: { step: 30, state: whole.positions[30]! },
    });
    expect(from.result.steps).toBe(whole.result.steps);
    expect(from.result.failures).toEqual(whole.result.failures);
    expect(from.positions[45]).toEqual(whole.positions[45]);
  });

  it("stops at the first action that is not legal where it comes", () => {
    const { actions } = recordActions("startup", 1, 20);
    const swapped = [...actions];
    swapped[5] = { type: "no_such_action" } as unknown as (typeof actions)[0];
    const replay = replayGame("startup", 1, swapped);
    expect(replay.illegalAt).toBe(5);
    expect(replay.result.steps).toBe(5);
  });
});

describe("the shrinker's lenient replay", () => {
  it("plays the saved actions where each is legal, as the strict replay does", () => {
    const { actions } = recordActions("startup", 1, 40);
    const replay = replayLenient("startup", 1, actions);
    expect(replay.played).toEqual(actions);
  });

  it("plays a legal move in place of one that is not legal where it comes", () => {
    const { actions } = recordActions("startup", 1, 40);
    const broken = [...actions];
    broken[10] = { type: "rez_ice", cardId: "no-such-card" } as Action;
    expect(replayGame("startup", 1, broken).illegalAt).toBe(10);
    const replay = replayLenient("startup", 1, broken);
    expect(replay.played.length).toBeGreaterThan(10);
    replay.played.forEach((move, i) => {
      expect(
        replay.legal[i]!.map((m) => JSON.stringify(m)),
        `move ${i} was legal where it came`,
      ).toContain(JSON.stringify(move));
    });
    expect(replay.played.slice(0, 10)).toEqual(actions.slice(0, 10));
    expect(replay.played[10]).not.toEqual(broken[10]);
  });
});

describe("shrink", () => {
  it("refuses actions that do not break with the code", () => {
    const { actions } = recordActions("startup", 1, 20);
    expect(() => shrink("startup", 1, actions, "NO_ZONE")).toThrow(
      /do not break with NO_ZONE/,
    );
  });

  it("swapping choices cuts no less than deleting steps alone", () => {
    expect(games.length).toBeGreaterThan(0);
    const [, game] = games[0]!;
    // One shrink: until its first swap it is the shrink that only deletes
    // steps, whose result it reports as `cutOnly` (TL-test-speed-2; this
    // test ran both shrinks, 40 tries each, and took twice as long).
    const swapping = shrink(game.format, game.seed, game.actions, game.code, {
      maxTries: 40,
    });
    expect(swapping.actions.length).toBeLessThanOrEqual(
      swapping.cutOnly.length,
    );
    expect(
      replayGame(game.format, game.seed, swapping.actions).illegalAt,
    ).toBeNull();
  });

  it("returns a game that still breaks when replayed from the deal", () => {
    expect(games.length).toBeGreaterThan(0);
    const [, game] = games[0]!;
    // Enough tries for some replays from saved positions, short of a full cut.
    const cut = shrink(game.format, game.seed, game.actions, game.code, {
      maxTries: 12,
    });
    expect(cut.tries).toBe(12);
    expect(cut.actions.length).toBeLessThanOrEqual(game.actions.length);
    const replay = replayGame(game.format, game.seed, cut.actions);
    expect(replay.illegalAt).toBeNull();
    expect(replay.result.failures.find((f) => f.code === game.code)).toEqual(
      cut.failure,
    );
  });
});

describe.each(games)("shrunk game %s", (file, game) => {
  it("is named for its format, seed and code", () => {
    expect(file).toBe(shrunkGameFile(game));
  });

  it("still breaks with its code on its last action", () => {
    const replay = replayGame(game.format, game.seed, game.actions);
    expect(replay.illegalAt).toBeNull();
    const failure = replay.result.failures.find((f) => f.code === game.code);
    expect(failure?.step).toBe(game.actions.length - 1);
    expect(failure?.detail).toBe(game.detail);
  });

  it("matches a full-game known entry with the same area (delete it once that break is fixed)", () => {
    const entry = readFullGameSeeds().entries.find(
      (e) =>
        e.format === game.format &&
        e.deckSeed === game.seed &&
        e.code === game.code,
    );
    expect(entry, "no full-game known entry: the break is fixed").toBeDefined();
    expect(entry!.area).toBe(game.area);
  });
});
