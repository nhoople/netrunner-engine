/**
 * A pull request's mutation run (TL-test-speed-2): its split across runners,
 * the tests the nightly coverage map narrows it to, and when it may reuse its
 * last results (stryker/pr-plan.mjs, run by stryker/pr-run.mjs in CI).
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MARKER, prList } from "../../scripts/mutation-pr-list.js";
import { mutantSpans } from "../../stryker/baseline-costs.mjs";
import { TIMEOUT_FACTOR, isCaught, verdict } from "../../stryker/caught.mjs";
import {
  MAX_PR_SHARDS,
  NARROW_BELOW,
  mergeCoverageMap,
  prShard,
  prTests,
  reportCoverage,
  reusable,
  runAgainInFull,
  untriedStatic,
  withMutants,
  type CoverageMap,
} from "../../stryker/pr-plan.mjs";

const ci = readFileSync(".github/workflows/ci.yml", "utf8");
/** One top-level job of ci.yml, from its name to the next job's. */
const job = (name: string) => {
  const at = ci.indexOf(`\n  ${name}:\n`);
  if (at < 0) throw new Error(`no job ${name}`);
  const rest = ci.slice(at + 1);
  const next = rest.slice(1).search(/\n {2}[\w-]+:\n/);
  return next < 0 ? rest : rest.slice(0, next + 2);
};
const jobs = [...ci.matchAll(/^ {2}([\w-]+):$/gm)]
  .map((m) => m[1]!)
  .filter((name) => ci.indexOf(`\n  ${name}:\n`) > ci.indexOf("\njobs:\n"));
const PR_GROUP =
  "group: ci-${{ github.event_name == 'pull_request' && format('pr-{0}', github.event.pull_request.number) || github.run_id }}";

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

  it("starts every runner a scope may use beside the test shards, not after them, each through pr-run.mjs", () => {
    expect(job("mutation")).toMatch(/^ {4}needs: mutation-plan$/m);
    expect(job("mutation")).not.toMatch(/needs:.*\btests\b/);
    const runners = Array.from({ length: MAX_PR_SHARDS }, (_, i) => i + 1);
    expect(job("mutation")).toContain(`shard: [${runners.join(", ")}]`);
    expect(ci).toContain(
      `MUTATION_SHARD: \${{ matrix.shard }}/${MAX_PR_SHARDS}`,
    );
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

  it("cancels the jobs of a pull request's run a newer push replaces, and only a pull request's", () => {
    expect(jobs).toEqual([
      "checks",
      "tests",
      "generated",
      "release-tags",
      "mutation-plan",
      "mutation",
      "mutation-list",
      "test",
      "jnet",
    ]);
    // Job by job, so the mutation jobs can be left to finish.
    expect(ci.slice(0, ci.indexOf("\njobs:\n"))).not.toMatch(/^concurrency:/m);
    for (const name of ["checks", "generated", "release-tags", "test", "jnet"])
      expect(job(name), name).toContain(
        `${PR_GROUP}-${name}\n      cancel-in-progress: \${{ github.event_name == 'pull_request' }}`,
      );
    expect(job("tests")).toContain(
      `${PR_GROUP}-tests-\${{ matrix.shard }}\n      cancel-in-progress: \${{ github.event_name == 'pull_request' }}`,
    );
    expect(job("mutation-plan")).not.toContain("concurrency:");
  });

  it("leaves the last push's mutation shards to finish when only tests or Markdown changed since", () => {
    expect(job("mutation")).toContain(
      `${PR_GROUP}-mutation-\${{ matrix.shard }}\n      cancel-in-progress: \${{ needs.mutation-plan.outputs.keep_last != 'true' }}`,
    );
    const plan = job("mutation-plan");
    expect(plan).toContain("BEFORE: ${{ github.event.before }}");
    expect(plan).toContain('git diff --name-only "$BEFORE" "$head"');
    expect(plan).toContain('import { reusable } from "./stryker/pr-plan.mjs";');
    expect(plan).toContain('echo "keep_last=$keep" >> "$GITHUB_OUTPUT"');
  });

  it("puts every shard's open mutants in one list, in the job summary and one pull request comment", () => {
    const list = job("mutation-list");
    expect(list).toMatch(/^ {4}needs: mutation$/m);
    expect(list).toContain("if: ${{ always() &&");
    expect(list).toContain(
      `${PR_GROUP}-mutation-list\n      cancel-in-progress: false`,
    );
    expect(list).toContain("pattern: mutation-report-*");
    expect(list).toContain("npx tsx scripts/mutation-pr-list.ts");
    expect(list).toContain('>> "$GITHUB_STEP_SUMMARY"');
    expect(list).toContain(`startswith("${MARKER}")`);
    expect(list).toContain("pull-requests: write");
    // Informational: the shards carry the verdict.
    expect(job("test")).not.toContain("mutation-list");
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
        // A shard runs a static mutant with the tests that cover it on their
        // own, so the map must hold them.
        mutants: [{ static: true, coveredBy: ["1", "2"] }, { coveredBy: [] }],
      },
    },
  };

  it("lists each file's covering test files, a static mutant's own covering tests included", () => {
    expect(reportCoverage(report)).toEqual(
      new Map([
        ["src/a.ts", new Set(["tests/one.test.ts", "tests/two.test.ts"])],
        ["src/b.ts", new Set(["tests/one.test.ts", "tests/two.test.ts"])],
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
        "src/b.ts": {
          commit: "new",
          tests: ["tests/one.test.ts", "tests/two.test.ts"],
        },
        "src/z.ts": { commit: "old", tests: ["tests/z.test.ts"] },
      },
    });
  });
});

describe("the scope a pull request's shards split", () => {
  it("leaves out a file with no mutants, which the coverage map can never hold", async () => {
    expect(
      await withMutants([
        "src/effects/ir/searchPrimitive.ts",
        "src/effects/ir/searchPrimitive.ts:1-40",
        "src/state/rez/rez.ts",
        "src/not/there.ts",
        "src/not/there.ts:1-2",
      ]),
    ).toEqual([
      "src/state/rez/rez.ts",
      "src/not/there.ts",
      "src/not/there.ts:1-2",
    ]);
  });

  /** The first line of `file` that `pattern` matches, and `lines` - 1 after it, as a scope entry. */
  const entryAt = (file: string, pattern: RegExp, lines = 1) => {
    const at = readFileSync(file, "utf8")
      .split("\n")
      .findIndex((l) => pattern.test(l));
    expect(at, `${file} has no line like ${pattern}`).toBeGreaterThanOrEqual(0);
    return `${file}:${at + 1}-${at + lines}`;
  };

  it("leaves out lines with no mutant to run: a comment, an import, a plain log line, one turned off by a comment", async () => {
    const setup = "src/state/setupAndEnd/setupGame.ts";
    const without = [
      entryAt("src/state/access/accessTrash.ts", /^ \* Threading's "if that/),
      entryAt(setup, /^import /),
      entryAt(setup, /^ *log\(state, .+\);$/),
      entryAt(
        "src/demo/verticalSlice.ts",
        /Stryker disable next-line StringLiteral: the Corp's credits/,
        2,
      ),
    ];
    const kept = entryAt(setup, /^ *if \(!drawStartingHand\(state, side\)\)/);
    expect(await withMutants([...without, kept])).toEqual([kept]);
  });

  it("keeps an entry only when a whole mutant lies inside it, as Stryker does", async () => {
    // A block's mutant needs its first and last line; the brace alone has none.
    const file = "src/state/setupAndEnd/setupGame.ts";
    const { span } = (await mutantSpans([file]))[file]!.find(({ key }) =>
      / BlockStatement /.test(key),
    )!;
    const [from, to] = span;
    expect(to).toBeGreaterThan(from);
    expect(
      await withMutants([`${file}:${to}-${to}`, `${file}:${from}-${to}`]),
    ).toEqual([`${file}:${from}-${to}`]);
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
  const others = (n: number) =>
    Array.from({ length: n }, (_, i) => `tests/z${i}.test.ts`);
  const all = [
    "tests/a.test.ts",
    "tests/b.test.ts",
    "tests/new.test.ts",
    "tests/x.test.ts",
    ...others(13),
  ];
  const since = (commit: string) =>
    commit === "c2" ? ["tests/new.test.ts"] : [];

  it("runs the tests that covered its files and every test changed since, of those that still run", () => {
    expect(prTests(map, ["src/a.ts:1-4", "src/b.ts"], since, all)).toEqual({
      tests: [
        "tests/a.test.ts",
        "tests/b.test.ts",
        "tests/new.test.ts",
        "tests/x.test.ts",
      ],
    });
  });

  it("runs every test at once, and says why, when the map would keep a quarter of them or more", () => {
    const mutate = ["src/a.ts:1-4", "src/b.ts"];
    // 4 of 17 are kept above. One test file fewer, and a quarter are.
    expect(prTests(map, mutate, since, all.slice(0, 16))).toEqual({
      tests: null,
      why: "the coverage map keeps 4 of 16 test files, too many for a narrowed run to save time",
    });
    // breachSteps.ts, CI run 51661843399: 530 of 1,113 files, and 3 of 4
    // shards ran again in full.
    expect(NARROW_BELOW).toBeLessThan(530 / 1113);
  });

  it("runs every test, and says why, when the map lacks a file, git cannot tell, or no test is left", () => {
    expect(
      prTests(map, ["src/a.ts", "src/d.ts:1-2", "src/c.ts"], since, all),
    ).toEqual({
      tests: null,
      why: "the coverage map lacks src/d.ts, src/c.ts",
    });
    expect(prTests(undefined, ["src/a.ts"], since, all)).toEqual({
      tests: null,
      why: "the coverage map lacks src/a.ts",
    });
    expect(
      prTests(
        map,
        ["src/a.ts", "src/b.ts"],
        (commit) => (commit === "c2" ? null : []),
        all,
      ),
    ).toEqual({
      tests: null,
      why: "git could not tell what changed since c2, where the coverage map measured src/b.ts",
    });
    expect(prTests(map, ["src/empty.ts"], () => [], all)).toEqual({
      tests: null,
      why: "the coverage map has no test for src/empty.ts",
    });
    expect(prTests(map, [], since, all).tests).toBeNull();
  });
});

describe("reusing the last results", () => {
  it("loads with no packages installed, as CI's mutation-plan job imports it", () => {
    expect(job("mutation-plan")).not.toContain("npm ci");
    const dir = mkdtempSync(join(tmpdir(), "pr-plan-"));
    cpSync("stryker", join(dir, "stryker"), { recursive: true });
    const run = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        'import { reusable } from "./stryker/pr-plan.mjs"; console.log(reusable(["a.md"]));',
      ],
      { cwd: dir, encoding: "utf8" },
    );
    expect(run.stderr).toBe("");
    expect(run.stdout.trim()).toBe("true");
  });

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

describe("which mutants are caught (stryker/caught.mjs)", () => {
  const loop = {
    status: "Timeout",
    statusReason: "Hit limit reached (501/500)",
  };

  it("a failed test and the loop limit catch one; a timeout by the clock does not", () => {
    expect(verdict({ status: "Killed" })).toBe("Killed");
    expect(verdict(loop)).toBe("LoopLimit");
    // Stryker gives a timeout by the clock no reason.
    expect(verdict({ status: "Timeout" })).toBe("Timeout");
    expect(verdict({ status: "Timeout", statusReason: "slow" })).toBe(
      "Timeout",
    );
    expect(
      ["Killed", "LoopLimit", "Timeout", "Survived", "NoCoverage"].filter(
        isCaught,
      ),
    ).toEqual(["Killed", "LoopLimit"]);
  });
});

describe("running a narrowed or reused shard again in full", () => {
  it("does so on a failure, no report, or any mutant not killed, a timeout included", () => {
    expect(runAgainInFull(0, { Killed: 9, Ignored: 2 })).toBe(false);
    expect(runAgainInFull(0, { Killed: 9, LoopLimit: 1 })).toBe(false);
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

describe("static mutants, which run when a module loads", () => {
  const config = (env: Record<string, string>) => {
    const run = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        'const c = (await import("./stryker/pr.config.mjs")).default; console.log(JSON.stringify(c));',
      ],
      { env: { ...process.env, ...env }, encoding: "utf8" },
    );
    expect(run.status, run.stderr).toBe(0);
    return JSON.parse(run.stdout) as {
      ignoreStatic: boolean;
      timeoutFactor: number;
      force: boolean;
    };
  };

  it("run only their covering tests, and against every test in the second run alone", () => {
    expect(config({ MUTATION_STATIC: "", MUTATION_REUSE: "" })).toMatchObject({
      ignoreStatic: true,
      timeoutFactor: TIMEOUT_FACTOR,
      force: true,
    });
    expect(config({ MUTATION_STATIC: "1", MUTATION_REUSE: "1" })).toMatchObject(
      {
        ignoreStatic: false,
        timeoutFactor: TIMEOUT_FACTOR,
        force: false,
      },
    );
  });

  it("are untried when Stryker ignored them, unlike a mutant turned off where it sits", () => {
    const ignored = { status: "Ignored", static: true };
    expect(
      untriedStatic({
        files: {
          "src/a.ts": {
            mutants: [
              ignored,
              { status: "Ignored", static: false },
              { status: "Ignored" },
              { status: "Killed", static: true },
            ],
          },
          "src/b.ts": { mutants: [ignored] },
        },
      }),
    ).toEqual([ignored, ignored]);
  });

  /**
   * Runs pr-run.mjs with a stand-in for Stryker, which writes each run's
   * mutants in turn (none: no report) and logs the settings it was given.
   */
  const shardRun = (
    runs: { status: number; mutants?: object[] }[],
    tests: Record<string, string> = {},
  ) => {
    const root = mkdtempSync(join(tmpdir(), "mutation-static-"));
    const reports = join(root, "reports/mutation");
    for (const d of [reports, join(root, "bin"), join(root, "src/effects")])
      mkdirSync(d, { recursive: true });
    // pr-run.mjs asks for the mutants of the repo's own file of that name.
    writeFileSync(join(root, "src/effects/eval.ts"), "");
    writeFileSync(
      join(reports, "pr-scope.json"),
      JSON.stringify({ mutate: ["src/effects/eval.ts"] }),
    );
    writeFileSync(join(root, "runs.json"), JSON.stringify(runs));
    const npx = join(root, "bin/npx");
    writeFileSync(
      npx,
      `#!${process.execPath}
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require("node:fs");
const log = existsSync("log") ? readFileSync("log", "utf8").split("\\n").length - 1 : 0;
const { MUTATION_STATIC, MUTATION_REUSE, MUTATION_TESTS } = process.env;
appendFileSync("log", JSON.stringify({ static: MUTATION_STATIC, reuse: MUTATION_REUSE, narrowed: Boolean(MUTATION_TESTS), kept: existsSync("reports/mutation/pr-incremental.json") }) + "\\n");
const run = JSON.parse(readFileSync("runs.json", "utf8"))[log];
if (run.mutants) {
  writeFileSync("reports/mutation/pr.json", JSON.stringify({ files: { "src/effects/eval.ts": { mutants: run.mutants } } }));
  writeFileSync("reports/mutation/pr-incremental.json", "{}");
}
process.exit(run.status);
`,
    );
    chmodSync(npx, 0o755);
    const run = spawnSync(process.execPath, [resolve("stryker/pr-run.mjs")], {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${join(root, "bin")}${delimiter}${process.env.PATH}`,
        MUTATION_SHARD: "1/1",
        GITHUB_STEP_SUMMARY: "",
        GITHUB_OUTPUT: "",
        COVERAGE_MAP: "",
        REUSE_FROM: "",
        ...tests,
      },
      encoding: "utf8",
    });
    const log = join(root, "log");
    expect(
      existsSync(join(reports, "pr-result.json")),
      run.stdout + run.stderr,
    ).toBe(true);
    return {
      status: run.status,
      out: run.stdout + run.stderr,
      runs: existsSync(log)
        ? readFileSync(log, "utf8")
            .trim()
            .split("\n")
            .map((line) => JSON.parse(line) as object)
        : [],
      result: JSON.parse(
        readFileSync(join(reports, "pr-result.json"), "utf8"),
      ) as { status: number; counts: object },
    };
  };
  const killed = { status: "Killed", static: true, coveredBy: ["1"] };
  const untried = { status: "Ignored", static: true, coveredBy: [] };
  const first = { narrowed: false, kept: false };
  const second = { static: "1", reuse: "1", narrowed: false, kept: true };

  it("run once when tests cover each of them", () => {
    const run = shardRun([{ status: 0, mutants: [killed] }]);
    expect(run.status, run.out).toBe(0);
    expect(run.runs).toEqual([first]);
  });

  it("run again against every test, keeping the first run's results, when no test covers one", () => {
    const run = shardRun([
      { status: 0, mutants: [killed, untried] },
      {
        status: 1,
        mutants: [killed, { ...untried, status: "Survived" }],
      },
    ]);
    expect(run.runs).toEqual([first, second]);
    expect(run.status, run.out).toBe(1);
    expect(run.result).toMatchObject({
      status: 1,
      counts: { Killed: 1, Survived: 1 },
    });
  });

  const timeout = { status: "Timeout", coveredBy: ["1"] };

  it("fail the shard when one timed out by the clock, though Stryker passes it", () => {
    const slow = shardRun([{ status: 0, mutants: [killed, timeout] }]);
    expect(slow.status, slow.out).toBe(1);
    expect(slow.result).toMatchObject({
      status: 1,
      counts: { Killed: 1, Timeout: 1 },
    });
    expect(slow.out).toContain("1 mutant(s) timed out");
  });

  it("pass the shard when one ran past the loop limit", () => {
    const loop = shardRun([
      {
        status: 0,
        mutants: [
          killed,
          { ...timeout, statusReason: "Hit limit reached (501/500)" },
        ],
      },
    ]);
    expect(loop.status, loop.out).toBe(0);
    expect(loop.result).toMatchObject({ counts: { Killed: 1, LoopLimit: 1 } });
  });

  it("fail the shard when one is still untried, whatever Stryker says", () => {
    const run = shardRun([
      { status: 0, mutants: [killed, untried] },
      { status: 0, mutants: [killed, untried] },
    ]);
    expect(run.runs).toEqual([first, second]);
    expect(run.status, run.out).toBe(1);
    expect(run.out).toContain("1 static mutant(s) are still untried.");
  });
});

describe("the list of every shard's open mutants", () => {
  const mutant = (
    status: string,
    line: number,
    mutatorName = "StringLiteral",
  ) => ({
    status,
    mutatorName,
    replacement: '""',
    location: { start: { line, column: 1 }, end: { line, column: 9 } },
  });
  const shardDir = (
    root: string,
    shard: number,
    result: object | null,
    files?: Record<string, { mutants: object[] }>,
  ) => {
    const dir = join(root, `mutation-report-${shard}`);
    mkdirSync(dir, { recursive: true });
    if (result)
      writeFileSync(
        join(dir, "pr-result.json"),
        JSON.stringify({
          shard,
          count: 4,
          entries: ["src/x.ts"],
          status: 0,
          counts: null,
          ...result,
        }),
      );
    if (files) writeFileSync(join(dir, "pr.json"), JSON.stringify({ files }));
  };

  it("merges the survivors of every shard, names a shard with no report, and links the run", () => {
    const root = mkdtempSync(join(tmpdir(), "mutation-list-"));
    shardDir(
      root,
      1,
      { status: 1, counts: { Killed: 3, Survived: 1, Timeout: 1 } },
      {
        "/home/runner/work/x/src/state/rez/rez.ts": {
          mutants: [
            mutant("Killed", 3),
            mutant("Survived", 12, "EqualityOperator"),
            mutant("Timeout", 20),
          ],
        },
      },
    );
    shardDir(root, 2, { entries: [] });
    shardDir(
      root,
      3,
      { status: 1, counts: { NoCoverage: 1 } },
      {
        "src/state/rez/derez.ts": { mutants: [mutant("NoCoverage", 40)] },
      },
    );
    const list = prList({
      dir: root,
      shards: 4,
      commit: "0123456789abcdef",
      run: "https://example.test/run/1",
    });
    expect(list.startsWith(`${MARKER}\n`)).toBe(true);
    expect(list).toContain(
      "For commit `0123456789ab`, [run](https://example.test/run/1).",
    );
    expect(list).toContain(
      "| 1 | 1 | **failed** (exit 1): Killed 3, Survived 1, Timeout 1 |",
    );
    expect(list).toContain("| 2 | 0 | no entries |");
    expect(list).toContain("| 3 | 1 | **failed** (exit 1): NoCoverage 1 |");
    expect(list).toMatch(/\| 4 \| \? \| \*\*no report\*\*/);
    expect(list).toContain(
      "**3 open mutant(s): 1 survived, 1 timed out, 1 no test runs.**",
    );
    expect(list).toContain(
      "Shard(s) 4 sent no report, so this list may be short.",
    );
    expect(list).toContain("### By area and file");
    expect(list).toContain("src/state/rez/rez.ts");
    expect(list).toContain("- line 12: EqualityOperator survived");
    expect(list).toContain("- line 20: StringLiteral (timed out)");
    expect(list).toContain("- line 40: StringLiteral (no test runs it)");
    expect(list).not.toContain("/home/runner");
  });

  it("names a static mutant the shard stopped before trying", () => {
    const root = mkdtempSync(join(tmpdir(), "mutation-list-"));
    shardDir(root, 1, null, {
      "src/a.ts": {
        mutants: [
          { ...mutant("Ignored", 7), static: true },
          mutant("Ignored", 8),
        ],
      },
    });
    const list = prList({ dir: root, shards: 1 });
    expect(list).toContain(
      "**1 open mutant(s): 0 survived, 0 timed out, 1 no test runs.**",
    );
    expect(list).toContain("- line 7: StringLiteral (no test runs it)");
    expect(list).not.toContain("line 8");
  });

  it("says when nothing is open, and when no shard reported at all", () => {
    const root = mkdtempSync(join(tmpdir(), "mutation-list-"));
    for (let shard = 1; shard <= MAX_PR_SHARDS; shard++)
      shardDir(
        root,
        shard,
        { counts: { Killed: 2 } },
        {
          "src/a.ts": { mutants: [mutant("Killed", shard)] },
        },
      );
    expect(prList({ dir: root })).toContain(
      "No mutant survived or timed out, and every mutant has a test that runs it.",
    );
    expect(
      prList({ dir: mkdtempSync(join(tmpdir(), "mutation-list-")) }),
    ).toContain("No shard sent a report");
  });

  it("gives no all-clear when a shard with entries failed before Stryker wrote a report", () => {
    const root = mkdtempSync(join(tmpdir(), "mutation-list-"));
    for (const shard of [1, 3, 4])
      shardDir(
        root,
        shard,
        { counts: { Killed: 2 } },
        { "src/a.ts": { mutants: [mutant("Killed", shard)] } },
      );
    // Shard 2's dry run failed: it wrote its result, with no counts and no pr.json.
    shardDir(root, 2, { status: 1 });
    const list = prList({ dir: root, shards: 4 });
    expect(list).toContain("| 2 | 1 | **failed** (exit 1): no report |");
    expect(list).not.toContain("No mutant survived");
    expect(list).toContain(
      "No open mutant in the shards that reported. Shard(s) 2 sent no report, so this list may be short.",
    );
  });

  it("gets from pr-run.mjs the outcome of a shard with nothing to do", () => {
    const root = mkdtempSync(join(tmpdir(), "mutation-run-"));
    mkdirSync(join(root, "reports/mutation"), { recursive: true });
    writeFileSync(
      join(root, "reports/mutation/pr-scope.json"),
      JSON.stringify({ mutate: ["src/index.ts"] }),
    );
    const run = spawnSync(process.execPath, [resolve("stryker/pr-run.mjs")], {
      cwd: root,
      env: { ...process.env, MUTATION_SHARD: "7/8", GITHUB_STEP_SUMMARY: "" },
      encoding: "utf8",
    });
    expect(run.status, run.stderr).toBe(0);
    expect(
      JSON.parse(
        readFileSync(join(root, "reports/mutation/pr-result.json"), "utf8"),
      ),
    ).toEqual({
      shard: 7,
      count: 8,
      entries: [],
      status: 0,
      counts: null,
    });
  });
});
