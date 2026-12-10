/**
 * The shrinker (tests/playout/shrink.ts, `npm run shrink-game`) and the
 * shrunk games it saved in tests/fixtures/shrunk-games/.
 */
import { describe, expect, it, vi } from "vitest";
import { playout, readFullGameSeeds } from "./harness.js";
import {
  readShrunkGames,
  recordActions,
  replayGame,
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

describe("shrink", () => {
  it("refuses actions that do not break with the code", () => {
    const { actions } = recordActions("startup", 1, 20);
    expect(() => shrink("startup", 1, actions, "NO_ZONE")).toThrow(
      /do not break with NO_ZONE/,
    );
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
