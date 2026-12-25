/**
 * The order a mutation run's test files go in: the ones a mutant's failing
 * test is likeliest to be in first (stryker/likely-tests.mjs,
 * stryker/likely-first.mjs), so a mutant many tests reach is caught before
 * its time runs out.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { strykerConfig } from "../../stryker/base.mjs";
import {
  AT_LOAD_FIRST,
  likelyFirst,
  likelyTable,
  rankFirst,
  type LikelyTable,
} from "../../stryker/likely-tests.mjs";

const report = (
  src: string,
  /** The test file each killed mutant failed in; null for one that survived. */
  killers: (string | null)[],
) => ({
  files: {
    [`/home/runner/work/x/${src}`]: {
      mutants: killers.map((t) =>
        t
          ? { status: "Killed", killedBy: [`${t}#1`] }
          : { status: "Survived", killedBy: [] },
      ),
    },
  },
  testFiles: Object.fromEntries(
    killers
      .filter((t) => t !== null)
      .map((t) => [t, { tests: [{ id: `${t}#1` }] }]),
  ),
});
/** Writes a vitest reporter that adds each test file to ORDER_FILE as it starts. */
function orderReporter(dir: string): string {
  const reporter = join(dir, "reporter.mjs");
  writeFileSync(
    reporter,
    `import { appendFileSync } from "node:fs";
export default class {
  onTestModuleStart(m) {
    appendFileSync(process.env.ORDER_FILE, m.moduleId + "\\n");
  }
}
`,
  );
  return reporter;
}
/** The test files ORDER_FILE names, from `tests/` on. */
const started = (file: string) =>
  readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((t) => t.replace(/^.*?(?=tests\/)/, ""));

const [a, b, c, d] = ["a", "b", "c", "d"].map((n) => `tests/${n}.test.ts`) as [
  string,
  string,
  string,
  string,
];

describe("the likely-tests table", () => {
  it("lists each src file's test files by how many of its mutants they caught", () => {
    const table = likelyTable(
      undefined,
      [
        report("src/x.ts", [b, a, a, null]),
        report("src/x.ts", [b, b]),
        report("src/y.ts", [c]),
      ],
      "run 1",
    );
    expect(table.source).toBe("run 1");
    expect(table.tests).toEqual([b, c, a]);
    expect(table.files).toEqual({ "src/x.ts": [0, 2], "src/y.ts": [1] });
  });

  it("keeps an earlier table's list for a file the reports did not mutate, and drops one that is gone", () => {
    const before = likelyTable(
      undefined,
      [report("src/x.ts", [a]), report("src/y.ts", [c])],
      "run 1",
    );
    const table = likelyTable(before, [report("src/x.ts", [d])], "run 2");
    const named = (src: string) =>
      table.files[src]!.map((i) => table.tests[i]!);
    expect(named("src/x.ts")).toEqual([d]);
    expect(named("src/y.ts")).toEqual([c]);
    expect(table.tests).not.toContain(a);
  });

  it("as committed, names test files and src files that exist", () => {
    const table = JSON.parse(
      readFileSync("stryker/likely-tests.json", "utf8"),
    ) as LikelyTable;
    expect(Object.keys(table.files).length).toBeGreaterThan(150);
    const there = (files: string[]) =>
      files.filter((f) => existsSync(f)).length / files.length;
    // Files move; a table that has mostly gone stale needs a refresh.
    expect(there(table.tests)).toBeGreaterThan(0.8);
    expect(there(Object.keys(table.files))).toBeGreaterThan(0.8);
  });
});

describe("the order a run's test files go in", () => {
  const table: LikelyTable = {
    source: "",
    tests: [a, b, c, d],
    files: { "src/x.ts": [0, 1], "src/y.ts": [2, 0] },
  };

  it("puts changed test files first, then each mutated file's likeliest in turn, then the rest of the table", () => {
    expect(likelyFirst(table, ["src/x.ts:1-9"], [])).toEqual([a, b, c, d]);
    expect(
      likelyFirst(table, ["src/y.ts", "src/x.ts"], ["tests/new.test.ts"]),
    ).toEqual(["tests/new.test.ts", a, c, b, d]);
    // A file the table lacks gets the ones that catch the most anywhere.
    expect(likelyFirst(table, ["src/z.ts"], [])).toEqual([a, b, c, d]);
  });

  it("keeps every test file, the unlisted ones after the listed in the order they had", () => {
    const specs = ["z", "b", "y", "a"].map((n) => ({
      moduleId: `/sandbox/tests/${n}.test.ts`,
    }));
    expect(
      rankFirst(specs, [a, b]).map((s) => s.moduleId.slice("/sandbox/".length)),
    ).toEqual([a, b, "tests/z.test.ts", "tests/y.test.ts"]);
  });

  it("puts the files that catch code run at load first, in the run that tests it, after the pull request's own", () => {
    for (const file of AT_LOAD_FIRST) expect(existsSync(file), file).toBe(true);
    const dir = mkdtempSync(join(tmpdir(), "at-load-"));
    const scope = join(dir, "scope.json");
    writeFileSync(
      scope,
      JSON.stringify({ mutate: ["src/x.ts"], changedTests: [a] }),
    );
    const order = (everyStatic: string) => {
      const run = spawnSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          'await import("./stryker/pr.config.mjs"); console.log(process.env.MUTATION_LIKELY)',
        ],
        {
          env: {
            ...process.env,
            MUTATION_SCOPE_FILE: relative(process.cwd(), scope),
            MUTATION_STATIC: everyStatic,
          },
          encoding: "utf8",
        },
      );
      expect(run.status, run.stderr).toBe(0);
      return JSON.parse(run.stdout) as string[];
    };
    expect(order("1").slice(0, 4)).toEqual([a, ...AT_LOAD_FIRST]);
    expect(order("").slice(0, 4)).not.toEqual([a, ...AT_LOAD_FIRST]);
  });

  it("is the order vitest runs them in under stryker/vitest.config.mjs", () => {
    const files = [
      "tests/repo/mutation-areas.test.ts",
      "tests/repo/mutation-likely-tests.test.ts",
      "tests/repo/mutation-scope.test.ts",
    ];
    const dir = mkdtempSync(join(tmpdir(), "likely-"));
    const list = join(dir, "tests.json");
    writeFileSync(list, JSON.stringify(files));
    // The config itself, with an empty cache: this checkout's may hold a
    // failure of one of these files, which would go first.
    const config = join(dir, "vitest.config.mjs");
    writeFileSync(
      config,
      `import config from ${JSON.stringify(resolve("stryker/vitest.config.mjs"))};
export default {
  ...config,
  root: ${JSON.stringify(resolve("."))},
  cacheDir: ${JSON.stringify(join(dir, "cache"))},
};
`,
    );
    const reporter = orderReporter(dir);
    const order = (likely: string[]) => {
      const out = join(dir, `${likely.length}-${likely[0]!.length}.txt`);
      // `-t` with no match loads each file in turn and runs no test.
      const run = spawnSync(
        "npx",
        [
          "vitest",
          "run",
          "--config",
          config,
          "--maxWorkers=1",
          `--reporter=${reporter}`,
          "-t",
          "no test has this name",
        ],
        {
          env: {
            ...process.env,
            STRYKER_AREA: "pr",
            MUTATION_TESTS: list,
            MUTATION_LIKELY: JSON.stringify(likely),
            ORDER_FILE: out,
          },
          encoding: "utf8",
        },
      );
      expect(existsSync(out), run.stdout + run.stderr).toBe(true);
      return started(out);
    };
    expect(order([files[2]!, files[0]!])).toEqual([
      files[2],
      files[0],
      files[1],
    ]);
    expect(order([files[1]!, files[2]!])).toEqual([
      files[1],
      files[2],
      files[0],
    ]);
  }, 60_000);

  it("puts a file that failed on an earlier mutant before the listed ones, until it passes", () => {
    // A small project of its own: each file fails when FAIL names it.
    const dir = mkdtempSync(join(tmpdir(), "likely-failed-"));
    mkdirSync(join(dir, "tests"));
    for (const n of ["a", "b", "c"])
      writeFileSync(
        join(dir, `tests/${n}.test.ts`),
        `test("x", () => expect(process.env.FAIL).not.toBe("${n}"));\n`,
      );
    const config = join(dir, "vitest.config.mjs");
    writeFileSync(
      config,
      `import LikelyFirst from ${JSON.stringify(resolve("stryker/likely-first.mjs"))};
export default {
  root: ${JSON.stringify(dir)},
  cacheDir: ${JSON.stringify(join(dir, "cache"))},
  test: { globals: true, sequence: { sequencer: LikelyFirst } },
};
`,
    );
    const reporter = orderReporter(dir);
    let runs = 0;
    const order = (fail: string) => {
      const out = join(dir, `${++runs}.txt`);
      const run = spawnSync(
        "npx",
        [
          "vitest",
          "run",
          "--config",
          config,
          "--maxWorkers=1",
          `--reporter=${reporter}`,
        ],
        {
          env: {
            ...process.env,
            FAIL: fail,
            MUTATION_LIKELY: JSON.stringify([b, a]),
            ORDER_FILE: out,
          },
          encoding: "utf8",
        },
      );
      expect(existsSync(out), run.stdout + run.stderr).toBe(true);
      return started(out);
    };
    expect(order("c")).toEqual([b, a, c]);
    expect(order("")).toEqual([c, b, a]);
    expect(order("")).toEqual([b, a, c]);
  }, 60_000);

  it("reaches the test workers from every Stryker config", () => {
    const { MUTATION_LIKELY, STRYKER_AREA } = process.env;
    try {
      strykerConfig("pr", ["src/state/rez/rez.ts"], [d]);
      const likely = JSON.parse(process.env.MUTATION_LIKELY!) as string[];
      expect(likely[0]).toBe(d);
      expect(likely.length).toBeGreaterThan(5);
    } finally {
      for (const [name, was] of Object.entries({
        MUTATION_LIKELY,
        STRYKER_AREA,
      }))
        if (was === undefined) delete process.env[name];
        else process.env[name] = was;
    }
  });
});
