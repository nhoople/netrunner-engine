import { describe, expect, it } from "vitest";
import { playAll, type PlayoutTask } from "../../scripts/playout-pool.js";
import type { Format } from "./harness.js";

// scripts/playouts.ts spreads playouts across worker threads; the results
// must not depend on how many.
describe("parallel playouts", () => {
  const tasks: PlayoutTask[] = (["startup", "core"] as Format[]).flatMap(
    (format) => [1, 2, 3].map((seed) => ({ format, seed, steps: 25 })),
  );

  it("gives the same results with 1 job and with 3", async () => {
    const one = await playAll(tasks, 1);
    const three = await playAll([...tasks].reverse(), 3);
    expect(three).toEqual(one);
    expect(one.map((r) => `${r.format}#${r.seed}`)).toEqual(
      tasks.map((t) => `${t.format}#${t.seed}`),
    );
  }, 120_000);
});
