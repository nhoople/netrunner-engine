import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { playAll, type PlayoutTask } from "../../scripts/playout-pool.js";
import { FORMATS, mergeResults, type Format } from "./harness.js";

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

  // The weekly workflow plays one format per job and merges their --json.
  it("merges per-format runs into what one run gives", async () => {
    const whole = await playAll(tasks, 2);
    const startup = whole.filter((r) => r.format === "startup");
    const core = whole.filter((r) => r.format === "core");
    expect(mergeResults([core, startup])).toEqual(whole);
    expect(() => mergeResults([whole, startup])).toThrow(
      "startup#1 is in more than one run",
    );
  }, 120_000);

  it("plays every format in the weekly workflow's matrix", () => {
    const yml = readFileSync(".github/workflows/playouts.yml", "utf8");
    const matrix = /format:\n((?:\s+- \S+\n)+)/.exec(yml)?.[1] ?? "";
    expect(
      matrix
        .split("\n")
        .filter(Boolean)
        .map((l) => l.trim().slice(2)),
    ).toEqual([...FORMATS]);
  });
});
