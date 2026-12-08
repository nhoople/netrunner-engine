/**
 * The full-game run checks the state invariants (src/debug/invariants.ts)
 * after every step, and reports a break with its game, its step and its
 * code, as the known-failure lists do (TL-run-checks). Here a fixture game
 * is broken on purpose at one step: a Corp card is moved from HQ into the
 * Runner's heap, which no rule allows (CR 1.14.1, 1.19.1).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../src/index.js";
import { moveCard } from "../../src/state/zones.js";
import { fullGameReport } from "./full-games.js";
import { playout, type PlayoutResult } from "./harness.js";

/** Moves one Corp card from HQ to the Runner's heap, as a bug might. */
function putCorpCardInHeap(state: GameState): string {
  const id = state.corp.hand[0];
  if (id === undefined) throw new Error("HQ is empty at the step chosen");
  // The engine's one move procedure, which leaves the rules to its callers.
  moveCard(state, id, "runner:heap");
  return id;
}

/**
 * Plays `format` seed `seed` for `steps` steps and breaks the state right
 * after the action picked at `breakAt`. Returns the result and the card
 * moved.
 */
function playBrokenAt(
  format: "core" | "learn_to_play_starter",
  seed: number,
  steps: number,
  breakAt: number,
): { result: PlayoutResult; moved: string | undefined } {
  let step = -1;
  let moved: string | undefined;
  const result = playout(
    format,
    seed,
    steps,
    (_state, at) => {
      step = at;
    },
    (state) => {
      if (step === breakAt && moved === undefined)
        moved = putCorpCardInHeap(state);
    },
  );
  return { result, moved };
}

describe("a rule broken partway through a game", () => {
  it("a Corp card put in the Runner's heap at step 12 is reported as WRONG_SIDE at step 12", () => {
    const { result, moved } = playBrokenAt("learn_to_play_starter", 1, 30, 12);
    expect(moved).toBeDefined();
    expect(result.failures).toEqual([
      {
        code: "WRONG_SIDE",
        step: 12,
        detail: expect.stringMatching(
          new RegExp(`^${moved!} \\(.+\\) is a Corp card in runner:heap$`),
        ),
      },
    ]);
  });

  it("the same game played without the break reports nothing", () => {
    expect(playout("learn_to_play_starter", 1, 30).failures).toEqual([]);
  });

  it("the full-game report lists a break after step 200 as new, with its game, step and code", () => {
    const { result } = playBrokenAt("core", 1, 260, 250);
    expect(result.failures).toEqual([
      expect.objectContaining({ code: "WRONG_SIDE", step: 250 }),
    ]);
    const report = fullGameReport([result], 260, () => null);
    expect(report).toContain("#### New this week (1)");
    expect(report).toMatch(/core 1: WRONG_SIDE@250\b/);
  }, 30_000);
});
