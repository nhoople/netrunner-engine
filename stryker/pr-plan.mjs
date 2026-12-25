/**
 * How a pull request's mutation run is split and narrowed (TL-test-speed-2),
 * as pure functions; stryker/pr-run.mjs runs them in CI.
 *
 * - The scope (scripts/mutation-scope.ts) is split across 4 to 8 runners
 *   (prShards), packed by the cost table's minutes (prShard). An entry over a runner's
 *   share is cut into parts first (prParts), each mutant in one part.
 * - Each shard runs only the test files that covered its files in the
 *   nightly baseline, plus every test file changed since (prTests), when
 *   that leaves out more than three quarters of them (NARROW_BELOW). The
 *   coverage map comes from the nightly chunk reports (mergeCoverageMap),
 *   kept in the Actions cache. A mutant a test kills is killed by the whole
 *   suite too, so a narrowed run that kills every mutant is the full run's
 *   verdict; on anything else stryker/pr-run.mjs runs the shard again with
 *   every test, and that run's verdict stands.
 * - Stryker's incremental results from the pull request's last run are
 *   reused only when every file changed since is a test file or Markdown
 *   (reusable): the code under test and the test helpers are as they were.
 */
import { existsSync, readFileSync } from "node:fs";
import { baselineCosts, entryMinutes } from "./baseline.mjs";

/**
 * The runners a pull request's mutation run is split across: PR_SHARDS, or
 * more for a scope that is long by the cost table, up to MAX_PR_SHARDS
 * (prShards). CI's `mutation` job starts MAX_PR_SHARDS runners each time, and
 * those not needed stop before Stryker.
 */
export const PR_SHARDS = 4;
export const MAX_PR_SHARDS = 8;

/**
 * The minutes of mutants a runner is given before the scope gets another one.
 * A runner may also start Stryker twice, at 17 to 26 minutes each, so 45 is
 * about 95 minutes in all, half the job's 180-minute limit: the cost table
 * can be out by a factor of two. On 4 runners breachSteps.ts, 357 minutes by
 * the table, had two stopped at 180 minutes (CI run 51705978587).
 */
const SHARD_MINUTES = 45;

/**
 * A shard is narrowed only when the coverage map keeps less than this share
 * of the test files. A mutant runs only the tests that cover it either way,
 * so narrowing shortens Stryker's first pass over the tests (14 to 25
 * minutes) and nothing else. A narrowed run that leaves a mutant open is
 * thrown away and costs all of its minutes. Measured in CI:
 *
 * - Runs 51537415577, 51569604410 and 51595108986: the map kept 78% to 99% of
 *   the files, the largest cut saved about 4 minutes, and 11 of 12 shards ran
 *   again in full, with the same results, after 25 to 56 minutes.
 * - Run 51661843399: the map kept 48%, which saved 5 to 8 minutes, and 3 of 4
 *   shards ran again in full, with the same results, after 52 to 77 minutes.
 *
 * No run had a map that kept less, so the quarter is a judgement: there the
 * first pass is at least 10 minutes shorter.
 */
export const NARROW_BELOW = 0.25;

/** The file of a scope entry, `file` or `file:from-to`. */
const entryFile = (entry) => entry.replace(/:\d+-\d+$/, "");

/** The first and last line of a scope entry. */
const entryLines = (entry) => {
  const range = /:(\d+)-(\d+)$/.exec(entry);
  return range ? [+range[1], +range[2]] : [1, Infinity];
};

/**
 * The scope entries with a mutant to run: one that lies wholly inside the
 * entry's lines, as Stryker asks, and that nothing turns off (a
 * `// Stryker disable` comment, or stryker/log-lines.mjs). Left in, an entry
 * with none (a comment, an import, a type, a plain log line) would make its
 * shard run its tests once and then mutate nothing. A file with none is also
 * left out of Stryker's reports, so the coverage map can never hold it, and
 * its shard would run every test.
 */
export async function withMutants(mutate) {
  const files = [...new Set(mutate.map(entryFile))].filter((f) =>
    existsSync(f),
  );
  // Imported here, not above: CI's `mutation-plan` job imports this module
  // with no packages installed, and that one needs Stryker's instrumenter.
  const { mutantSpans } = await import("./baseline-costs.mjs");
  const spans = await mutantSpans(files);
  return mutate.filter((entry) => {
    const inFile = spans[entryFile(entry)];
    // Not a file here: kept, for Stryker to say so.
    if (!inFile) return true;
    const [from, to] = entryLines(entry);
    return inFile.some(({ span }) => span[0] >= from && span[1] <= to);
  });
}

/**
 * The least minutes a part of an entry is worth a runner of its own: every
 * runner spends 15 to 25 minutes on its first pass over the tests.
 */
const MIN_PART = 10;

/**
 * A runner's minutes for one mutant in code that runs when a module loads (a
 * table, a text), on top of the cost table's. Most have no test that covers
 * them on their own, so the nights leave them out and the table has them at
 * nothing, but a pull request runs them against every test. In CI run
 * 51672087473 they took 3 to 5 minutes each, and the runner that had 49 of
 * breachSteps.ts's 78 was stopped at 180 minutes. One that survives takes 5
 * to 12 minutes, and one a test catches takes seconds (AT_LOAD_FIRST in
 * stryker/likely-tests.mjs). Nothing tells them apart before the run, so this
 * is their average, and DEAL_MINUTES spreads them.
 */
const AT_LOAD_MINUTES = 3;

/**
 * The minutes of an entry's neighbouring lines that stay together when it is
 * cut. The pieces are dealt out in turn, because mutants no test catches come
 * in clusters: as one block of lines per runner, one had 13 load-time mutants
 * in a row that all ran against every test, and was stopped at 180 minutes
 * while others took 50 (CI run 51733686392). Smaller pieces would cut through
 * more mutants, which two runners then both test (stryker/part-lines.mjs).
 */
const DEAL_MINUTES = 6;

/**
 * The units `count` shards share, and each one's minutes. A unit is a scope
 * entry, or, for an entry that would take more than a shard's even share, a
 * part of one: `<entry>@<from>-<to>,<from>-<to>...`, its mutants that start
 * on those lines. The pieces of an entry follow one another and each goes to
 * one part, so each of its mutants is in exactly one, also a mutant that
 * crosses a cut (stryker/part-lines.mjs). The cuts are cutFile's, as the
 * nightly pieces', by the cost table's minutes and AT_LOAD_MINUTES.
 */
export async function prParts(
  mutate,
  count = PR_SHARDS,
  price = entryMinutes,
  atLoadMinutes = AT_LOAD_MINUTES,
) {
  // One shard takes everything: nothing to balance, so nothing to read.
  if (count < 2) return new Map(mutate.map((entry) => [entry, price(entry)]));
  // As in withMutants: that module needs installed packages.
  const { cutFile, mutantSpans } = await import("./baseline-costs.mjs");
  const spans = await mutantSpans(
    [...new Set(mutate.map(entryFile))].filter((f) => existsSync(f)),
  );
  const costs = baselineCosts();
  /** An entry's mutants, as cutFile takes them. */
  const inEntry = (entry) => {
    const file = entryFile(entry);
    const [from, to] = entryLines(entry);
    return mutantCosts(
      spans[file] ?? [],
      costs.files[file]?.pieces,
      atLoadMinutes,
    ).filter(([first, last]) => first >= from && last <= to);
  };
  const minutes = new Map(
    mutate.map((entry) => [
      entry,
      price(entry) +
        inEntry(entry).filter(([, , , atLoad]) => atLoad).length *
          atLoadMinutes,
    ]),
  );
  const total = [...minutes.values()].reduce((t, m) => t + m, 0);
  const share = Math.max(total / count, MIN_PART);
  const large = mutate.filter(
    (entry) => minutes.get(entry) > share && existsSync(entryFile(entry)),
  );
  if (large.length === 0) return minutes;
  const units = new Map();
  for (const [entry, m] of minutes) {
    if (!large.includes(entry)) {
      units.set(entry, m);
      continue;
    }
    // A part for each shard, so two large entries fill the shards evenly.
    const parts = Array.from(
      { length: Math.min(count, Math.ceil(m / MIN_PART)) },
      () => ({ minutes: 0, lines: [] }),
    );
    const { pieces } = cutFile(inEntry(entry), m, DEAL_MINUTES);
    pieces.forEach(([first, piece], i) => {
      const least = parts.reduce((a, b) => (b.minutes < a.minutes ? b : a));
      least.minutes += piece;
      least.lines.push(`${first}-${(pieces[i + 1]?.[0] ?? Infinity) - 1}`);
    });
    const used = parts.filter(({ lines }) => lines.length > 0);
    if (used.length < 2) units.set(entry, m);
    else
      for (const part of used)
        units.set(`${entry}@${part.lines.join(",")}`, part.minutes);
  }
  return units;
}

/**
 * How many of the `most` runners a scope uses: one for each SHARD_MINUTES of
 * its mutants, and no fewer than PR_SHARDS.
 */
export async function prShards(
  mutate,
  most = MAX_PR_SHARDS,
  price = entryMinutes,
  atLoadMinutes = AT_LOAD_MINUTES,
) {
  // No choice to make, so nothing to read.
  if (most <= PR_SHARDS) return most;
  const units = await prParts(mutate, PR_SHARDS, price, atLoadMinutes);
  const minutes = [...units.values()].reduce((t, m) => t + m, 0);
  return Math.min(
    most,
    Math.max(PR_SHARDS, Math.ceil(minutes / SHARD_MINUTES)),
  );
}

/**
 * A file's mutants as cutFile takes them, and whether each one's code runs at
 * load. Each costs its even share of the minutes of the cost table's piece it
 * starts in; one that runs at load, `atLoadMinutes` more.
 */
function mutantCosts(spans, pieces = [[1, spans.length]], atLoadMinutes) {
  const pieceOf = (line) => pieces.findLastIndex(([from]) => from <= line);
  const inPiece = pieces.map(() => 0);
  for (const { span } of spans) inPiece[pieceOf(span[0])]++;
  return spans.map(({ span, atLoad }) => {
    const at = pieceOf(span[0]);
    const extra = atLoad ? atLoadMinutes : 0;
    return [...span, pieces[at][1] / inPiece[at] + extra, atLoad];
  });
}

/** The lines of a part, after its entry. */
const PART = /@(\d+-(?:\d+|Infinity)(?:,\d+-(?:\d+|Infinity))*)$/;

/** The scope entry a unit of prParts is, or is a part of. */
export const partEntry = (unit) => unit.replace(PART, "");

/** The first and last lines between which a unit's mutants start. */
function unitLines(unit) {
  const [from, to] = entryLines(partEntry(unit));
  const part = PART.exec(unit);
  if (!part) return [[from, to]];
  return part[1].split(",").map((lines) => {
    const [first, last] = lines.split("-").map(Number);
    return [Math.max(from, first), Math.min(to, last)];
  });
}

/** Whether lines `first` to `last` (1-based) of `file` hold one of these units' lines. */
export function touchesOwn(units, file, first, last) {
  return units.some((unit) => {
    if (entryFile(partEntry(unit)) !== file) return false;
    return unitLines(unit).some(([from, to]) => first <= to && last >= from);
  });
}

/** Whether a mutant of `file` that starts on `line` (1-based) is one of these units'. */
export const ownsMutant = (units, file, line) =>
  touchesOwn(units, file, line, line);

/**
 * The lines of the `// Stryker disable` and `// Stryker restore` comments in
 * a file's text that hold from there on (not `next-line`), each with the code
 * after it. Stryker reads such a comment only when that code is in the lines
 * it is given, so a shard without it would test mutants that are turned off.
 * It also reads one only when that code is a statement, a `case` or the like
 * of its own (tests/repo/stryker-comments.test.ts).
 */
export function switchLines(text) {
  const lines = text.split("\n");
  return lines.flatMap((line, i) => {
    if (!/^\s*\/\/ ?Stryker (disable|restore) (?!next-line)/.test(line))
      return [];
    const code = lines.findIndex((l, j) => j > i && !/^\s*(\/\/|$)/.test(l));
    return code < 0 ? [] : [[i + 1, code + 1]];
  });
}

/**
 * What Stryker is given to mutate for a unit: a whole entry as it is; for a
 * part, each of its pieces from its first line to the last line of a mutant
 * that starts in it, so that one that ends after the piece is inside
 * (stryker/part-lines.mjs), then the comments that turn mutants off or on in
 * the file (switchLines).
 */
export async function partRanges(unit) {
  const entry = partEntry(unit);
  if (entry === unit) return [entry];
  const file = entryFile(entry);
  // As in withMutants: that module needs installed packages.
  const { mutantSpans } = await import("./baseline-costs.mjs");
  const spans = (await mutantSpans([file]))[file];
  const end = entryLines(entry)[1];
  const pieces = unitLines(unit).flatMap(([from, to]) => {
    const ends = spans
      .filter(({ span }) => span[0] >= from && span[0] <= to && span[1] <= end)
      .map(({ span }) => span[1]);
    return ends.length > 0 ? [[from, Math.max(...ends)]] : [];
  });
  return [...pieces, ...switchLines(readFileSync(file, "utf8"))].map(
    ([from, to]) => `${file}:${from}-${to}`,
  );
}

/** A shard's Stryker report with only the mutants of its own units. */
export function keepOwn(report, units) {
  return {
    ...report,
    files: Object.fromEntries(
      Object.entries(report.files).map(([file, result]) => [
        file,
        {
          ...result,
          mutants: result.mutants.filter((m) =>
            ownsMutant(units, repoPath(file, "src"), m.location.start.line),
          ),
        },
      ]),
    ),
  };
}

/**
 * The scope entries shard `shard` (1 to `count`) mutates: the costliest
 * entry first, each to the shard with the fewest minutes so far. Two parts
 * of one entry (prParts, which makes at most `count`) go to different
 * shards, so that no shard has more than its share of one file. The same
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
    parts: new Set(),
  }));
  for (const { entry, minutes } of priced) {
    const whole = partEntry(entry);
    const least = shards
      .filter((s) => entry === whole || !s.parts.has(whole))
      .reduce((a, b) => (b.minutes < a.minutes ? b : a));
    least.parts.add(whole);
    least.minutes += minutes;
    least.entries.push(entry);
  }
  return shards[shard - 1].entries.sort();
}

/** `src/...` or `tests/...` from a path a report may give whole. */
export const repoPath = (file, top) =>
  file
    .split("\\")
    .join("/")
    .replace(new RegExp(`^.*?(?=${top}/)`), "");

/**
 * Each mutated src file's test files that covered one of its mutants, from
 * one Stryker report. A static mutant's `coveredBy` counts too: it names the
 * tests that cover it on their own, which are the ones a shard runs it with.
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
 * `tests` is null, meaning every test, when the map lacks one of the files,
 * git cannot tell, nothing is left, or too much is (NARROW_BELOW); `why` then
 * says which, and names the files or the commit.
 */
export function prTests(map, mutate, changedSince, allTests) {
  const files = [...new Set(mutate.map(entryFile))];
  const every = (why) => ({ tests: null, why });
  if (files.length === 0) return every("the shard has no files");
  const missing = files.filter((rel) => !map?.files?.[rel]);
  if (missing.length > 0)
    return every(`the coverage map lacks ${missing.join(", ")}`);
  const known = files.map((rel) => map.files[rel]);
  const changed = [];
  for (const commit of new Set(known.map((f) => f.commit))) {
    const since = changedSince(commit);
    if (!since)
      return every(
        `git could not tell what changed since ${commit}, where the coverage map measured ${files.filter((rel) => map.files[rel].commit === commit).join(", ")}`,
      );
    changed.push(...since);
  }
  const all = new Set(allTests);
  const tests = new Set(
    [...known.flatMap((f) => f.tests), ...changed].filter((t) => all.has(t)),
  );
  if (tests.size === 0)
    return every(`the coverage map has no test for ${files.join(", ")}`);
  if (tests.size >= all.size * NARROW_BELOW)
    return every(
      `the coverage map keeps ${tests.size} of ${all.size} test files, too many for a narrowed run to save time`,
    );
  return { tests: [...tests].sort() };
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
 * covered, and a mutant that timed out by the clock (stryker/caught.mjs). A
 * narrowed run's time limits come from its own shorter dry run: on
 * 2026-12-17 (CI run 49980263195) 20 mutants that survived every test timed out in the narrowed
 * run, so only the full run may decide them.
 *
 * @param {number} status Stryker's exit status
 * @param {Record<string, number> | null} byStatus each verdict's count, or null when Stryker wrote no report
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

/**
 * The mutants of one Stryker report that no test has been tried on: static
 * ones (code that runs when a module loads) that no test covers on its own,
 * which `ignoreStatic` marks Ignored. One turned off where it sits with
 * `// Stryker disable`, or in a plain log line (stryker/log-lines.mjs), is
 * Ignored too, but never static: Stryker does not put it in the code it runs.
 */
export function untriedStatic(report) {
  return Object.values(report.files).flatMap(({ mutants }) =>
    mutants.filter((m) => m.status === "Ignored" && m.static),
  );
}
