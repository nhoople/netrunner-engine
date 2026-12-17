/**
 * A pull request's mutation run (TL-test-speed-2): its split across runners,
 * the tests the nightly coverage map narrows it to, and when it may reuse its
 * last results (stryker/pr-plan.mjs, run by stryker/pr-run.mjs in CI).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  mergeCoverageMap,
  prShard,
  prTests,
  reportCoverage,
  reusable,
  runAgainInFull,
  type CoverageMap,
} from "../../stryker/pr-plan.mjs";

const ci = readFileSync(".github/workflows/ci.yml", "utf8");

describe("pull request mutation shards", () => {
  const minutes: Record<string, number> = {
    "src/a.ts:1-9": 9,
    "src/b.ts": 5,
    "src/c.ts:3-4": 4,
    "src/d.ts": 3,
    "src/e.ts": 1,
  };
  const price = (entry: string) => minutes[entry] ?? 0;
  const shards = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      prShard(Object.keys(minutes), i + 1, count, price),
    );

  it("puts every entry in exactly one shard, the costliest first to the lightest shard", () => {
    const four = shards(4);
    expect(four.flat().sort()).toEqual(Object.keys(minutes).sort());
    expect(four).toEqual([
      ["src/a.ts:1-9"],
      ["src/b.ts"],
      ["src/c.ts:3-4"],
      ["src/d.ts", "src/e.ts"],
    ]);
    expect(shards(2)).toEqual([
      ["src/a.ts:1-9", "src/d.ts"],
      ["src/b.ts", "src/c.ts:3-4", "src/e.ts"],
    ]);
  });

  it("gives a shard with nothing to do no entries, and refuses a shard out of range", () => {
    expect(prShard(["src/a.ts"], 3, 4, price)).toEqual([]);
    expect(() => prShard(["src/a.ts"], 5, 4, price)).toThrow(/not 1 to 4/);
    expect(() => prShard(["src/a.ts"], 0, 4, price)).toThrow(/not 1 to 4/);
  });

  it("runs 4 shards after the test shards, each through pr-run.mjs", () => {
    expect(ci).toMatch(/^ {2}mutation:\n(?: {4}.*\n)*? {4}needs: tests$/m);
    expect(ci).toContain("shard: [1, 2, 3, 4]");
    expect(ci).toContain("MUTATION_SHARD: ${{ matrix.shard }}/4");
    expect(ci).toContain("node stryker/pr-run.mjs");
  });

  it("keeps only results the run's own Stryker wrote, keyed by the head and base it mutated", () => {
    expect(ci).toContain(
      "if: ${{ !cancelled() && steps.run.outputs.fresh == 'true' }}",
    );
    expect(ci).toContain('echo "id=${head}_$(git rev-parse HEAD^1)"');
    expect(
      ci.match(
        /-\$\{\{ matrix\.shard \}\}-\$\{\{ steps\.commits\.outputs\.id \}\}/g,
      ),
    ).toHaveLength(2);
  });

  it("cancels a pull request's run a newer push replaces, and only a pull request's", () => {
    expect(ci).toContain(
      "group: ci-${{ github.event_name == 'pull_request' && format('pr-{0}', github.event.pull_request.number) || github.run_id }}",
    );
    expect(ci).toContain(
      "cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
    );
  });
});

describe("the coverage map", () => {
  const report = {
    testFiles: {
      "/home/runner/work/x/tests/one.test.ts": { tests: [{ id: "1" }] },
      "tests/two.test.ts": { tests: [{ id: "2" }, { id: "3" }] },
    },
    files: {
      "/home/runner/work/x/src/a.ts": {
        mutants: [{ coveredBy: ["1"] }, { coveredBy: ["3"] }],
      },
      "src/b.ts": {
        // A static mutant is run by every test, so it says nothing of which
        // tests cover the file.
        mutants: [{ static: true, coveredBy: ["1", "2"] }, { coveredBy: [] }],
      },
    },
  };

  it("lists each file's covering test files, leaving out static mutants", () => {
    expect(reportCoverage(report)).toEqual(
      new Map([
        ["src/a.ts", new Set(["tests/one.test.ts", "tests/two.test.ts"])],
        ["src/b.ts", new Set()],
      ]),
    );
  });

  it("learns nothing from a report without per-test coverage", () => {
    expect(reportCoverage({ files: report.files })).toEqual(new Map());
  });

  it("measures a night's files afresh and keeps every other file as it was", () => {
    const previous: CoverageMap = {
      files: {
        "src/a.ts": { commit: "old", tests: ["tests/gone.test.ts"] },
        "src/z.ts": { commit: "old", tests: ["tests/z.test.ts"] },
      },
    };
    expect(mergeCoverageMap(previous, [report], "new")).toEqual({
      files: {
        "src/a.ts": {
          commit: "new",
          tests: ["tests/one.test.ts", "tests/two.test.ts"],
        },
        "src/b.ts": { commit: "new", tests: [] },
        "src/z.ts": { commit: "old", tests: ["tests/z.test.ts"] },
      },
    });
  });
});

describe("the tests a shard runs", () => {
  const map: CoverageMap = {
    files: {
      "src/a.ts": {
        commit: "c1",
        tests: ["tests/a.test.ts", "tests/x.test.ts"],
      },
      "src/b.ts": {
        commit: "c2",
        tests: ["tests/b.test.ts", "tests/gone.test.ts"],
      },
      "src/empty.ts": { commit: "c1", tests: [] },
    },
  };
  const all = [
    "tests/a.test.ts",
    "tests/b.test.ts",
    "tests/new.test.ts",
    "tests/x.test.ts",
  ];
  const since = (commit: string) =>
    commit === "c2" ? ["tests/new.test.ts"] : [];

  it("runs the tests that covered its files and every test changed since, of those that still run", () => {
    expect(prTests(map, ["src/a.ts:1-4", "src/b.ts"], since, all)).toEqual([
      "tests/a.test.ts",
      "tests/b.test.ts",
      "tests/new.test.ts",
      "tests/x.test.ts",
    ]);
  });

  it("runs every test when the map lacks a file, has none, git cannot tell, or no test is left", () => {
    expect(prTests(map, ["src/a.ts", "src/c.ts"], since, all)).toBeNull();
    expect(prTests(undefined, ["src/a.ts"], since, all)).toBeNull();
    expect(prTests(map, ["src/a.ts"], () => null, all)).toBeNull();
    expect(prTests(map, ["src/empty.ts"], () => [], all)).toBeNull();
  });
});

describe("reusing the last results", () => {
  it("is allowed only when every changed file is a test file or Markdown", () => {
    expect(reusable([])).toBe(true);
    expect(reusable(["tests/a/b.test.ts", "docs/x.md"])).toBe(true);
    expect(reusable(["tests/a/b.test.ts", "src/a.ts"])).toBe(false);
    // A helper, fixture or setup file can change what a test does without
    // Stryker seeing that test change.
    expect(reusable(["tests/helpers/state.ts"])).toBe(false);
    expect(reusable(["tests/fixtures/x.json"])).toBe(false);
    expect(reusable(["stryker/pr.config.mjs"])).toBe(false);
    expect(reusable(["vendor/cards/x.json"])).toBe(false);
  });
});

describe("running a narrowed or reused shard again in full", () => {
  it("does so on a failure, no report, or any mutant not killed, a timeout included", () => {
    expect(runAgainInFull(0, { Killed: 9, Ignored: 2 })).toBe(false);
    expect(runAgainInFull(1, { Killed: 9 })).toBe(true);
    expect(runAgainInFull(0, null)).toBe(true);
    expect(runAgainInFull(0, { Killed: 9, Survived: 1 })).toBe(true);
    expect(runAgainInFull(0, { Killed: 9, NoCoverage: 1 })).toBe(true);
    // A narrowed run's shorter dry run gives it tighter time limits: mutants
    // that survive every test have timed out in one (CI run 49980263195).
    expect(runAgainInFull(0, { Killed: 9, Timeout: 1 })).toBe(true);
  });

  it("reports only its own shard: a run that reuses nothing starts without the last results", () => {
    const run = readFileSync("stryker/pr-run.mjs", "utf8");
    expect(run).toMatch(
      /if \(narrowed && reuse\) env\.MUTATION_REUSE = "1";\s*(\/\/.*\s*)*else rmSync\(incremental, \{ force: true \}\);/,
    );
  });

  it("is what pr-run.mjs asks", () => {
    const run = readFileSync("stryker/pr-run.mjs", "utf8");
    expect(run).toMatch(
      /\(tests \|\| reuse\) && runAgainInFull\(status, result\.by\)/,
    );
  });
});
