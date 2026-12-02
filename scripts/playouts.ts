/**
 * Seeded random playouts at nightly scale (CR audit tool 1.3c).
 *
 *   npm run playouts -- [--seeds N] [--from S] [--steps 200] [--formats a,b] [--jobs J] [--write | --write-weekly | --no-check] [--json FILE]
 *   npm run playouts -- --merge a.json,b.json [--steps 200] [--write | --write-weekly]
 *
 * `--merge` plays nothing: it reads the `--json` files of earlier runs
 * (one per format in the weekly workflow) and reports, checks, or writes
 * them as if one run had played them all. `--no-check` skips the check
 * below, for the per-format jobs that leave it to the merge.
 *
 * Plays seeds S .. S+N-1 (default 1 .. 50) in every format and prints the
 * failures by format and problem code. `--write` records them in
 * `tests/fixtures/playout-seeds.json`: for each (format, seed) it played, it
 * replaces that seed's entries with what it found, keeping the date an entry
 * was first recorded. Entries for seeds it did not play are left alone.
 * `npm test` replays every entry (tests/playout/playouts-*.test.ts).
 *
 * The playouts run on J worker threads (scripts/playout-pool.ts): by default
 * one less than the machine's cores, at least 1; `--jobs` or the
 * PLAYOUT_JOBS environment variable sets it, and `--jobs 1` plays them all
 * in this process. Seeds are deterministic, and the results are sorted by
 * format then seed, so the output is the same for any J. Only this process
 * writes files.
 *
 * Without a write flag, it exits 1 when a playout hits a (format, seed, code)
 * that neither that file nor `tests/fixtures/playout-seeds-weekly.json`
 * lists, or when a weekly entry's seed played all 200 steps without its code
 * (that list only shrinks). The weekly workflow (.github/workflows/playouts.yml)
 * runs `npm run playouts:nightly -- --formats <one>` per format and
 * `--merge` once on their `--json` files. `--write-weekly` rewrites the weekly list
 * from the seeds it played that CI does not play; CI never reads it. It
 * reads the list just before writing it, so run one writer at a time, or
 * check each format's entries after parallel runs.
 *
 * Both writers keep each entry's `recorded` date and its `area` (the CR audit
 * area that clears it). A failure they add has no area: tag it by hand, or
 * tests/known-failures/known-failures.test.ts fails.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { defaultJobs, playAll, type PlayoutTask } from "./playout-pool.js";
import {
  FORMATS,
  PLAYOUT_STEPS,
  SEEDS_PATH,
  WEEKLY_SEEDS_PATH,
  failureKey,
  mergeResults,
  playoutSeedList,
  readSeeds,
  readWeeklySeeds,
  weeklyCheck,
  type Format,
  type PlayoutResult,
  type SeedEntry,
} from "../tests/playout/harness.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const seeds = Number(arg("seeds") ?? 50);
const from = Number(arg("from") ?? 1);
const steps = Number(arg("steps") ?? PLAYOUT_STEPS);
const formats = (arg("formats")?.split(",") ?? [...FORMATS]) as Format[];
for (const format of formats) {
  if (!FORMATS.includes(format))
    throw new Error(`unknown format ${format}; one of ${FORMATS.join(", ")}`);
}
const write = process.argv.includes("--write");
const writeWeekly = process.argv.includes("--write-weekly");
if (write && writeWeekly)
  throw new Error("--write and --write-weekly write different files; pick one");
if (writeWeekly && steps !== PLAYOUT_STEPS)
  throw new Error(`--write-weekly records ${PLAYOUT_STEPS}-step playouts only`);
const jsonOut = arg("json");
// Only plays and saves: the weekly workflow checks once, after merging.
const noCheck = process.argv.includes("--no-check");
if (write && steps !== PLAYOUT_STEPS)
  throw new Error(`--write records ${PLAYOUT_STEPS}-step playouts only`);

const mergeArg = arg("merge");
const started = Date.now();
let results: PlayoutResult[];
if (mergeArg !== undefined) {
  results = mergeResults(
    mergeArg
      .split(",")
      .map((file) => JSON.parse(readFileSync(file, "utf8")) as PlayoutResult[]),
  );
  console.error(`merged ${results.length} playouts from ${mergeArg}`);
} else {
  const tasks: PlayoutTask[] = formats.flatMap((format) =>
    Array.from({ length: seeds }, (_, i) => ({
      format,
      seed: from + i,
      steps,
    })),
  );
  const jobsArg = arg("jobs") ?? process.env.PLAYOUT_JOBS;
  const jobs =
    jobsArg === undefined ? defaultJobs(tasks.length) : Number(jobsArg);
  if (!Number.isInteger(jobs) || jobs < 1)
    throw new Error(`--jobs takes a whole number from 1; got ${jobsArg}`);
  const remaining = new Map(formats.map((f) => [f, seeds]));
  const finishedBy = new Map(formats.map((f) => [f, 0]));
  results = await playAll(tasks, jobs, (result) => {
    if (result.finished)
      finishedBy.set(result.format, finishedBy.get(result.format)! + 1);
    const left = remaining.get(result.format)! - 1;
    remaining.set(result.format, left);
    if (left === 0)
      console.error(
        `${result.format}: ${seeds} playouts, ${finishedBy.get(result.format)} finished, ${Date.now() - started} ms since start`,
      );
  });
  console.error(`${Math.min(jobs, tasks.length)} job(s)`);
}
// What was played: with --merge, the formats and seed counts in the files.
const played = FORMATS.filter((f) => results.some((r) => r.format === f));
const playedCount = (f: Format) => results.filter((r) => r.format === f).length;

// Summary: format × code → seeds that hit it.
const table = new Map<string, Map<string, number[]>>();
for (const result of results) {
  for (const failure of result.failures) {
    const byCode = table.get(result.format) ?? new Map<string, number[]>();
    table.set(result.format, byCode);
    const list = byCode.get(failure.code) ?? [];
    byCode.set(failure.code, list);
    list.push(result.seed);
  }
}
console.log(
  `\n${results.length} playouts × ${steps} steps${mergeArg === undefined ? ` in ${((Date.now() - started) / 1000).toFixed(1)} s` : " (merged)"}`,
);
console.log("| Format | Code | Seeds failing | Example seeds |");
console.log("|---|---|---|---|");
for (const format of mergeArg === undefined ? formats : played) {
  const byCode = table.get(format);
  if (!byCode) {
    console.log(`| ${format} | (none) | 0 / ${playedCount(format)} | |`);
    continue;
  }
  for (const [code, list] of [...byCode].sort()) {
    console.log(
      `| ${format} | ${code} | ${list.length} / ${playedCount(format)} | ${list.slice(0, 5).join(", ")} |`,
    );
  }
}

if (jsonOut) writeFileSync(jsonOut, JSON.stringify(results, null, 2));

if (!write && !writeWeekly && !noCheck) {
  const { unlisted, gone } = weeklyCheck(
    results,
    readSeeds().entries,
    readWeeklySeeds().entries,
    steps,
  );
  for (const [list, what] of [
    [
      unlisted,
      "not in tests/fixtures/playout-seeds.json or playout-seeds-weekly.json",
    ],
    [
      gone,
      "in playout-seeds-weekly.json but no longer happen: remove them (npm run playouts:nightly -- --write-weekly)",
    ],
  ] as const) {
    if (list.length === 0) continue;
    console.log(`\n${list.length} failure(s) ${what}:`);
    for (const line of list) console.log(`- ${line}`);
    process.exitCode = 1;
  }
  if (!process.exitCode) console.log("\nEvery failure is a known one.");
}

if (writeWeekly) {
  const file = readWeeklySeeds();
  const ci = readSeeds();
  const ciSeeds = new Map(
    FORMATS.map((f) => [f, new Set(playoutSeedList(f, ci))] as const),
  );
  const played = new Set(results.map((r) => `${r.format}#${r.seed}`));
  const earlier = new Map(
    file.entries.map((e) => [`${e.format}#${e.deckSeed}#${e.code}`, e]),
  );
  const today = new Date().toISOString().slice(0, 10);
  // A seed CI plays (pinned in playout-seeds.json since) leaves this list.
  const kept = file.entries.filter(
    (e) =>
      !played.has(`${e.format}#${e.deckSeed}`) &&
      !ciSeeds.get(e.format)!.has(e.deckSeed),
  );
  const fresh: SeedEntry[] = [];
  for (const r of results) {
    if (ciSeeds.get(r.format)!.has(r.seed)) continue;
    const seen = new Set<string>();
    for (const f of r.failures) {
      if (seen.has(f.code)) continue;
      seen.add(f.code);
      const before = earlier.get(`${r.format}#${r.seed}#${f.code}`);
      fresh.push({
        format: r.format,
        deckSeed: r.seed,
        step: f.step,
        code: f.code,
        recorded: before?.recorded ?? today,
        detail: f.detail,
        ...(before?.area === undefined ? {} : { area: before.area }),
      });
    }
  }
  const order = (e: SeedEntry) => FORMATS.indexOf(e.format);
  const entries = [...kept, ...fresh].sort(
    (a, b) =>
      order(a) - order(b) ||
      a.deckSeed - b.deckSeed ||
      a.code.localeCompare(b.code),
  );
  writeFileSync(
    WEEKLY_SEEDS_PATH,
    `${JSON.stringify({ steps: PLAYOUT_STEPS, entries }, null, 2)}\n`,
  );
  console.error(
    `wrote ${entries.length} entries to tests/fixtures/playout-seeds-weekly.json`,
  );
}

if (write) {
  const file = readSeeds();
  const played = new Set(results.map((r) => `${r.format}#${r.seed}`));
  const earlier = new Map(
    file.entries.map((e) => [`${e.format}#${e.deckSeed}#${failureKey(e)}`, e]),
  );
  // An entry whose step moved keeps its area by format, seed and code.
  const areaByCode = new Map(
    file.entries.map((e) => [`${e.format}#${e.deckSeed}#${e.code}`, e.area]),
  );
  const today = new Date().toISOString().slice(0, 10);
  const kept = file.entries.filter(
    (e) => !played.has(`${e.format}#${e.deckSeed}`),
  );
  const fresh: SeedEntry[] = results.flatMap((r) =>
    r.failures.map((f) => {
      const before = earlier.get(`${r.format}#${r.seed}#${failureKey(f)}`);
      const area =
        before?.area ?? areaByCode.get(`${r.format}#${r.seed}#${f.code}`);
      return {
        format: r.format,
        deckSeed: r.seed,
        step: f.step,
        code: f.code,
        recorded: before?.recorded ?? today,
        detail: f.detail,
        ...(area === undefined ? {} : { area }),
      };
    }),
  );
  const order = (e: SeedEntry) => FORMATS.indexOf(e.format);
  const entries = [...kept, ...fresh].sort(
    (a, b) =>
      order(a) - order(b) ||
      a.deckSeed - b.deckSeed ||
      a.step - b.step ||
      a.code.localeCompare(b.code),
  );
  writeFileSync(
    SEEDS_PATH,
    `${JSON.stringify({ steps: PLAYOUT_STEPS, entries }, null, 2)}\n`,
  );
  console.error(
    `wrote ${entries.length} entries to tests/fixtures/playout-seeds.json`,
  );
}
