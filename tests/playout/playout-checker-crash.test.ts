/**
 * A playout records an exception in the invariant checker
 * (src/debug/invariants.ts) as a CRASH that ends that game, as it does one
 * from queryLegality or applyAction, instead of throwing: one game must not
 * stop a whole run. Eternal seed 199 (step 410, run.approachPaw) stopped
 * the first weekly full-game run's eternal job this way.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

// The checker throws on its third call in the test: after the deal and two
// actions. `playout` pauses the global invariant hook, so only it calls.
let calls = 0;
vi.mock("../../src/index.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/index.js")>();
  return {
    ...real,
    checkInvariants: (...args: Parameters<typeof real.checkInvariants>) => {
      if (++calls === 3) throw new Error("checker broke");
      return real.checkInvariants(...args);
    },
  };
});

const { playout } = await import("./harness.js");

describe("a crash in the invariant checker", () => {
  beforeEach(() => {
    calls = 0;
  });

  it("ends that playout with a CRASH instead of stopping the run", () => {
    const result = playout("learn_to_play_starter", 1, 50);
    expect(result.finished).toBe(false);
    expect(result.steps).toBe(2);
    expect(result.failures).toEqual([
      expect.objectContaining({ code: "CRASH", step: 1 }),
    ]);
    expect(result.failures[0]!.detail).toMatch(
      /^checkInvariants at \S+: checker broke$/,
    );
  });
});
