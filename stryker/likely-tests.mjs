/**
 * Which test files a mutation run tries first, so that a mutant many tests
 * reach is caught by a failing test and not stopped by the clock
 * (stryker/caught.mjs).
 *
 * A mutant's tests stop at the first that fails. Left to itself, vitest runs
 * the largest test file first, and a mutant that thousands of tests reach
 * waits through hundreds of files for the one that fails on it. The nightly
 * reports name the test that caught each mutant, and a few test files catch
 * most of a src file's: in nightly run 51273871632 a file's top 10 caught
 * 88% of its mutants. stryker/likely-tests.json keeps those lists.
 *
 * Refresh it with the cost table, from the same chunk reports:
 *
 *   node stryker/likely-tests.mjs "<run ids>" <folder of baseline-*.json>...
 *
 * The order is a hint and changes no verdict: every covering test still runs
 * unless one fails. A stale or missing name costs only time.
 *
 * stryker/base.mjs asks for a run's list (likelyFirst), and
 * stryker/likely-first.mjs puts vitest's test files in that order.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { repoPath } from "./pr-plan.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TABLE = join(root, "stryker/likely-tests.json");

/** The test files kept for each src file. */
const PER_FILE = 10;

/** The keys of `scores`, highest first, ties by name. */
const ranked = (scores) =>
  [...scores]
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
    .map(([key]) => key);

/**
 * Several ranked lists as one: a test file scores 1 for a first place, 1/2
 * for a second, and so on, added up over the lists.
 */
function mergeRanked(lists) {
  const scores = new Map();
  for (const list of lists)
    list.forEach((t, i) => scores.set(t, (scores.get(t) ?? 0) + 1 / (i + 1)));
  return ranked(scores);
}

/**
 * The table: each src file's test files by how many of its mutants they were
 * the first to fail on, from Stryker's reports, as places in `tests`. A src
 * file the reports did not mutate keeps `previous`'s list. `tests` is in
 * order too, the likeliest over every file first.
 */
export function likelyTable(previous, reports, source) {
  const caught = new Map();
  for (const report of reports) {
    const testFile = new Map();
    for (const [file, { tests }] of Object.entries(report.testFiles ?? {}))
      for (const { id } of tests) testFile.set(id, repoPath(file, "tests"));
    for (const [file, { mutants }] of Object.entries(report.files)) {
      const src = repoPath(file, "src");
      for (const m of mutants) {
        const test = testFile.get(m.killedBy?.[0]);
        if (m.status !== "Killed" || !test) continue;
        const scores = caught.get(src) ?? new Map();
        caught.set(src, scores);
        scores.set(test, (scores.get(test) ?? 0) + 1);
      }
    }
  }
  const lists = new Map(
    Object.entries(previous?.files ?? {}).map(([src, places]) => [
      src,
      places.map((i) => previous.tests[i]),
    ]),
  );
  for (const [src, scores] of caught)
    lists.set(src, ranked(scores).slice(0, PER_FILE));
  const tests = mergeRanked(lists.values());
  const place = new Map(tests.map((t, i) => [t, i]));
  return {
    source,
    tests,
    files: Object.fromEntries(
      [...lists]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([src, list]) => [src, list.map((t) => place.get(t))]),
    ),
  };
}

/**
 * The test files that go first when a pull request's mutants in code that
 * runs at load run against every test (stryker/pr-run.mjs). The table has no
 * list for those: the nights leave them out. In CI runs 51672087473 and
 * 51705978587 these three made 38 of the 48 catches in breachSteps.ts, 23 of
 * them only after 3,600 to 7,000 other tests, 4 to 16 minutes each.
 */
export const AT_LOAD_FIRST = [
  "tests/timing/timing-chart.test.ts",
  "tests/cr/engine.test.ts",
  "tests/playout/timing-walk-startup-core.test.ts",
];

/**
 * The test files a run mutating `mutate` (`file` or `file:from-to`) tries
 * first: those `changed` (a pull request's own), then the ones likeliest to
 * catch a mutant of its files, then the rest of the table. A mutant's own
 * file is not known to the test runner, so a run's files share one order.
 */
export function likelyFirst(table, mutate, changed = []) {
  const files = new Set(mutate.map((entry) => entry.replace(/:\d+-\d+$/, "")));
  const lists = [...files]
    .map((src) => table.files[src]?.map((i) => table.tests[i]))
    .filter(Boolean);
  return [...new Set([...changed, ...mergeRanked(lists), ...table.tests])];
}

/**
 * `specs` in the order to run them: those that `failed` on an earlier mutant,
 * then the test files `likely` names, in its order, then the rest. The failed
 * ones and the rest keep the order they came in.
 */
export function rankFirst(specs, likely, failed = () => false) {
  const place = new Map(likely.map((t, i) => [t, i]));
  const of = (spec) =>
    failed(spec)
      ? -1
      : (place.get(repoPath(spec.moduleId, "tests")) ?? likely.length);
  return specs
    .map((spec) => [spec, of(spec)])
    .sort(([, x], [, y]) => x - y)
    .map(([spec]) => spec);
}

/** The committed table. */
export const likelyTests = () => JSON.parse(readFileSync(TABLE, "utf8"));

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const [runs, ...dirs] = process.argv.slice(2);
  if (!runs || dirs.length === 0) {
    console.error(
      "usage: node stryker/likely-tests.mjs <run ids> <folder of baseline-*.json>...",
    );
    process.exit(1);
  }
  const { format, resolveConfig } = await import("prettier");
  const { readReports } = await import("./baseline-costs.mjs");
  const before = existsSync(TABLE) ? likelyTests() : { tests: [], files: {} };
  before.files = Object.fromEntries(
    Object.entries(before.files).filter(([src]) => existsSync(join(root, src))),
  );
  const table = likelyTable(
    before,
    dirs.values().flatMap(readReports),
    `baseline run(s) ${runs}: the test files that were first to fail on each file's mutants, the most first`,
  );
  writeFileSync(
    TABLE,
    await format(JSON.stringify(table), {
      ...(await resolveConfig(TABLE)),
      filepath: TABLE,
    }),
  );
}
