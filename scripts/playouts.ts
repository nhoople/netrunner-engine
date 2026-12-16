/**
 * Seeded random playouts at nightly scale (CR audit tool 1.3c).
 *
 *   npm run playouts -- [--seeds N] [--from S] [--steps 200] [--formats a,b] [--jobs J] [--write | --write-weekly | --no-check] [--json FILE]
 *   npm run playouts -- --merge a.json,b.json [--steps 200] [--write | --write-weekly [--summary FILE]]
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
 * Without a write flag, it checks the run against the known lists
 * (`weeklyCheck`, TL-playout-list) and exits 1 only on what needs a person:
 * a failure kind (code) that neither that file, the weekly list
 * `tests/fixtures/playout-seeds-weekly.json`, nor the full-game known list
 * holds, or a known kind found in clearly more games than listed
 * (`RISE_FLOOR`, `RISE_SHARE`). A game that moved from one known kind to
 * another, and a weekly entry whose seed no longer fails, are listed for
 * the refresh and pass. The weekly workflow (.github/workflows/playouts.yml)
 * runs `npm run playouts:nightly -- --formats <one>` per format,
 * `--merge` once on their `--json` files, and `--merge ... --write-weekly`
 * to open the refresh pull request (scripts/open-refresh-pr.sh).
 * `--write-weekly` rewrites the weekly list from the seeds it played that CI
 * does not play; CI never reads it. It reads the list just before writing
 * it, so run one writer at a time, or check each format's entries after
 * parallel runs. `--summary FILE` writes what it changed, as Markdown.
 *
 * Both writers keep each entry's `recorded` date and its `area` (the CR audit
 * area that clears it). `--write-weekly` tags a new entry with
 * `playoutTagger` (tests/known-failures/known-failures.ts): the area of its
 * shape, or else the area its kind carries. An entry of a new kind, and any
 * failure `--write` adds, has no area: tag it by hand, or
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
  knownListChange,
  mergeResults,
  playoutSeedList,
  readFullGameSeeds,
  readSeeds,
  readWeeklySeeds,
  weeklyCheck,
  type Format,
  type PlayoutResult,
  type SeedEntry,
} from "../tests/playout/harness.js";
import { playoutTagger } from "../tests/known-failures/known-failures.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const seeds = Number(arg("seeds") ?? 50);
const from = Number(arg("from") ?? 1);
const steps = Number(arg("steps") ?? PLAYOUT_STEPS);
const formats = (arg("formats")?.split(",") ?? [...FORMATS]) as Format[];
for (const format of formats) {
  if (!(FORMATS as readonly Format[]).includes(format))
    throw new Error(`unknown format ${format}; one of ${FORMATS.join(", ")}`);
}
const write = process.argv.includes("--write");
const writeWeekly = process.argv.includes("--write-weekly");
if (write && writeWeekly)
  throw new Error("--write and --write-weekly write different files; pick one");
if (writeWeekly && steps !== PLAYOUT_STEPS)
  throw new Error(`--write-weekly records ${PLAYOUT_STEPS}-step playouts only`);
const jsonOut = arg("json");
const summaryOut = arg("summary");
if (
  process.argv.includes("--summary") &&
  (summaryOut === undefined || !writeWeekly)
)
  throw new Error(
    "--summary FILE describes what --write-weekly changed: give both",
  );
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
  const { newKinds, rising, unlisted, gone } = weeklyCheck(
    results,
    readSeeds().entries,
    readWeeklySeeds().entries,
    steps,
    readFullGameSeeds().entries,
  );
  const sections = [
    [
      newKinds,
      true,
      "failure(s) of a kind no known-failure list holds (tests/fixtures/playout-seeds.json, playout-seeds-weekly.json, playout-seeds-full-games.json): file each in the CR audit's findings, then tag its entry in the refresh pull request",
    ],
    [
      rising,
      true,
      "known kind(s) found in clearly more games than the lists hold: look for what broke",
    ],
    [
      unlisted,
      false,
      "failure(s) of a known kind on a seed the lists do not hold it for (a game that moved between known bugs). They pass; the refresh pull request adds them",
    ],
    [
      gone,
      false,
      "weekly entr(ies) that no longer happen. They pass; the refresh pull request removes them",
    ],
  ] as const;
  for (const [list, fails, what] of sections) {
    if (list.length === 0) continue;
    console.log(`\n${list.length} ${what}:`);
    for (const line of list) console.log(`- ${line}`);
    if (fails) process.exitCode = 1;
  }
  if (!process.exitCode)
    console.log(
      "\nNo new failure kind, and no known kind clearly rising: the check passes.",
    );
}

if (writeWeekly) {
  const file = readWeeklySeeds();
  const ci = readSeeds();
  const ciSeeds = new Map<Format, Set<number>>(
    FORMATS.map((f) => [f, new Set(playoutSeedList(f, ci))] as const),
  );
  const played = new Set(results.map((r) => `${r.format}#${r.seed}`));
  const earlier = new Map(
    file.entries.map((e) => [`${e.format}#${e.deckSeed}#${e.code}`, e]),
  );
  const today = new Date().toISOString().slice(0, 10);
  const tag = playoutTagger();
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
      const area = before?.area ?? tag(f.code, f.detail) ?? undefined;
      fresh.push({
        format: r.format,
        deckSeed: r.seed,
        step: f.step,
        code: f.code,
        recorded: before?.recorded ?? today,
        detail: f.detail,
        ...(area === undefined ? {} : { area }),
      });
    }
  }
  const order = (e: SeedEntry) =>
    (FORMATS as readonly Format[]).indexOf(e.format);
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
  if (summaryOut !== undefined)
    writeFileSync(summaryOut, knownListChange(file.entries, entries));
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
  const order = (e: SeedEntry) =>
    (FORMATS as readonly Format[]).indexOf(e.format);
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
