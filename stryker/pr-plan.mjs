/**
 * How a pull request's mutation run is split and narrowed (TL-test-speed-2),
 * as pure functions; stryker/pr-run.mjs runs them in CI.
 *
 * - The scope (scripts/mutation-scope.ts) is split across PR_SHARDS runners,
 *   packed by the cost table's minutes (prShard).
 * - Each shard runs only the test files that covered its files in the
 *   nightly baseline, plus every test file changed since (prTests). The
 *   coverage map comes from the nightly chunk reports (mergeCoverageMap),
 *   kept in the Actions cache. A mutant a test kills is killed by the whole
 *   suite too, so a narrowed run that kills every mutant is the full run's
 *   verdict; on anything else stryker/pr-run.mjs runs the shard again with
 *   every test, and that run's verdict stands.
 * - Stryker's incremental results from the pull request's last run are
 *   reused only when every file changed since is a test file or Markdown
 *   (reusable): the code under test and the test helpers are as they were.
 */
import { entryMinutes } from "./baseline.mjs";

/** The runners a pull request's mutation job is split across. */
export const PR_SHARDS = 4;

/**
 * The scope entries shard `shard` (1 to `count`) mutates: the costliest
 * entry first, each to the shard with the fewest minutes so far. The same
 * scope and costs give the same shards; each shard's entries are sorted.
 */
export function prShard(
  mutate,
  shard,
  count = PR_SHARDS,
  price = entryMinutes,
) {
  if (!Number.isInteger(shard) || shard < 1 || shard > count)
    throw new Error(`Shard ${shard} is not 1 to ${count}`);
  const priced = mutate
    .map((entry) => ({ entry, minutes: price(entry) }))
    .sort((a, b) => b.minutes - a.minutes || (a.entry < b.entry ? -1 : 1));
  const shards = Array.from({ length: count }, () => ({
    minutes: 0,
    entries: [],
  }));
  for (const { entry, minutes } of priced) {
    const least = shards.reduce((a, b) => (b.minutes < a.minutes ? b : a));
    least.minutes += minutes;
    least.entries.push(entry);
  }
  return shards[shard - 1].entries.sort();
}

/** `src/...` or `tests/...` from a path a report may give whole. */
const repoPath = (file, top) =>
  file
    .split("\\")
    .join("/")
    .replace(new RegExp(`^.*?(?=${top}/)`), "");

/**
 * Each mutated src file's test files that covered one of its mutants, from
 * one Stryker report. A static mutant is left out: every test runs it.
 */
export function reportCoverage(report) {
  // A report without per-test coverage says nothing about which tests run
  // a file: an empty list here would narrow a shard to no tests.
  if (!report.testFiles) return new Map();
  const testFile = new Map();
  for (const [file, { tests }] of Object.entries(report.testFiles ?? {}))
    for (const { id } of tests) testFile.set(id, repoPath(file, "tests"));
  const out = new Map();
  for (const [file, { mutants }] of Object.entries(report.files)) {
    const tests = new Set();
    for (const m of mutants) {
      if (m.static) continue;
      for (const id of m.coveredBy ?? []) {
        const t = testFile.get(id);
        if (t) tests.add(t);
      }
    }
    out.set(repoPath(file, "src"), tests);
  }
  return out;
}

/**
 * The coverage map: `previous` with every src file these reports mutated
 * replaced by what they measured at `commit`. A file the reports mutated in
 * more than one piece gets every piece's tests.
 */
export function mergeCoverageMap(previous, reports, commit) {
  const files = { ...(previous?.files ?? {}) };
  const measured = new Map();
  for (const report of reports)
    for (const [src, tests] of reportCoverage(report)) {
      const seen = measured.get(src) ?? new Set();
      for (const t of tests) seen.add(t);
      measured.set(src, seen);
    }
  for (const [src, tests] of measured)
    files[src] = { commit, tests: [...tests].sort() };
  return {
    files: Object.fromEntries(
      Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
  };
}

/**
 * The test files a shard runs: those the map says covered its files, and
 * every test file changed since the oldest commit the map measured them at
 * (`changedSince(commit)`, null when git cannot tell), kept to `allTests`.
 * Null, meaning every test, when the map lacks one of the files, git cannot
 * tell, or nothing is left.
 */
export function prTests(map, mutate, changedSince, allTests) {
  const files = [...new Set(mutate.map((entry) => entry.split(":")[0]))];
  const known = files.map((rel) => map?.files?.[rel]);
  if (known.length === 0 || known.some((f) => !f)) return null;
  const oldest = known.map((f) => f.commit);
  const changed = [];
  for (const commit of new Set(oldest)) {
    const since = changedSince(commit);
    if (!since) return null;
    changed.push(...since);
  }
  const all = new Set(allTests);
  const tests = new Set(
    [...known.flatMap((f) => f.tests), ...changed].filter((t) => all.has(t)),
  );
  return tests.size === 0 ? null : [...tests].sort();
}

/**
 * Whether the pull request's last mutation results may be reused, from the
 * files changed since that run: only test files and Markdown, so the code
 * under test, the test helpers, the data and the configs are as they were.
 */
export function reusable(changedFiles) {
  return changedFiles.every(
    (f) => /^tests\/.+\.test\.ts$/.test(f) || /\.md$/.test(f),
  );
}

/**
 * Whether a narrowed or reused shard run must run again with every test: on
 * any failure, a missing report, a mutant that survived or that no test
 * covered, and a mutant
 * that timed out. Stryker counts a timeout as caught, and a narrowed run's
 * time limits come from its own shorter dry run: on 2026-12-17 (CI run
 * 49980263195) 20 mutants that survived every test timed out in the narrowed
 * run, so only the full run may decide them.
 *
 * @param {number} status Stryker's exit status
 * @param {Record<string, number> | null} byStatus each mutant status's
 *   count, or null when Stryker wrote no report
 */
export function runAgainInFull(status, byStatus) {
  return (
    status !== 0 ||
    byStatus === null ||
    (byStatus.Survived ?? 0) +
      (byStatus.NoCoverage ?? 0) +
      (byStatus.Timeout ?? 0) >
      0
  );
}
