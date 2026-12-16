/**
 * Playouts played to the end, weekly (TL-full-games; tests/playout/full-games.ts).
 *
 *   npm run playouts:full -- [--seeds N] [--from S] [--steps 2000] [--formats a,b] [--jobs J] [--coverage] [--json FILE] [--report FILE] [--coverage-lists FILE] [--write-known [--summary FILE]]
 *   npm run playouts:full -- --merge a.json,b.json [--steps 2000] [--report FILE] [--coverage-lists FILE] [--write-known [--summary FILE]]
 *
 * Plays seeds S .. S+N-1 (default 1 .. 200, the seeds the weekly 200-step run plays) in every format until each game
 * ends or reaches the safety cap (default `FULL_GAME_STEPS`), on worker
 * threads as scripts/playouts.ts does, and prints the report: finish rate
 * per format, how the finished games were won (CR 1.7), and the rule
 * breaks after step 200 by area, split against the full-game known list
 * (tests/fixtures/playout-seeds-full-games.json): new this week, already
 * known, and known but no longer happening. `--report` also writes it to a
 * file.
 * `--merge` plays nothing and reports on earlier runs' `--json` files (the
 * workflow plays one format per job).
 *
 * `--coverage` also records each game's card coverage
 * (tests/playout/card-coverage.ts): when every game has it, the report adds
 * a table, by area, of the cards dealt but never installed or rezzed and
 * the abilities that never fired, and `--coverage-lists` writes every one
 * of them to a file.
 *
 * It reports and never fails on what the games find. `--write-known` is the
 * known list's only writer (TL-full-games-known): for each seed played, it
 * replaces that seed's entries with the breaks found after step 200, keeping
 * each entry's date and area and tagging a new one with `playoutTagger`
 * (`writeKnownList`; tests/known-failures/known-failures.ts): the area of
 * its shape, or else the area its kind carries in the playout lists. An
 * entry of a new kind has no area: tag it by hand. `--summary FILE` writes
 * what it changed, as Markdown. The weekly workflow
 * (.github/workflows/full-games.yml) opens a pull request with it
 * (scripts/open-refresh-pr.sh, TL-playout-list). It writes no other fixture: the 200-step runs
 * (scripts/playouts.ts, `--write` and `--write-weekly`) own
 * tests/fixtures/playout-seeds.json and playout-seeds-weekly.json. The CR
 * audit files what is new in that pull request.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { defaultJobs, playAll, type PlayoutTask } from "./playout-pool.js";
import {
  FULL_GAME_FORMATS,
  FULL_GAME_SEEDS_PATH,
  knownListChange,
  mergeResults,
  readFullGameSeeds,
  type Format,
  type PlayoutResult,
} from "../tests/playout/harness.js";
import {
  coverageLists,
  coverageSummary,
  coverageTable,
} from "../tests/playout/card-coverage.js";
import {
  FULL_GAME_STEPS,
  fullGameReport,
  writeKnownList,
} from "../tests/playout/full-games.js";
import { playoutTagger } from "../tests/known-failures/known-failures.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const seeds = Number(arg("seeds") ?? 200);
const from = Number(arg("from") ?? 1);
const steps = Number(arg("steps") ?? FULL_GAME_STEPS);
for (const [name, n] of [
  ["seeds", seeds],
  ["from", from],
  ["steps", steps],
] as const)
  if (!Number.isInteger(n) || n < 1)
    throw new Error(`--${name} takes a whole number from 1; got ${n}`);
const formats = (arg("formats")?.split(",") ?? [
  ...FULL_GAME_FORMATS,
]) as Format[];
for (const format of formats) {
  if (!FULL_GAME_FORMATS.includes(format))
    throw new Error(
      `unknown format ${format}; one of ${FULL_GAME_FORMATS.join(", ")}`,
    );
}
for (const flag of ["--write", "--write-weekly"])
  if (process.argv.includes(flag))
    throw new Error(
      `${flag} is for the 200-step runs (npm run playouts); full games write only their own known list, with --write-known`,
    );
const writeKnown = process.argv.includes("--write-known");
const summaryOut = arg("summary");
if (
  process.argv.includes("--summary") &&
  (summaryOut === undefined || !writeKnown)
)
  throw new Error(
    "--summary FILE describes what --write-known changed: give both",
  );
// Checked before playing: a run at another cap would play for hours, then refuse.
if (writeKnown && steps !== readFullGameSeeds().steps)
  throw new Error(
    `--write-known records ${readFullGameSeeds().steps}-step full games only (the list's cap); got --steps ${steps}`,
  );

const coverage = process.argv.includes("--coverage");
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
      coverage,
    })),
  );
  const jobsArg = arg("jobs") ?? process.env.PLAYOUT_JOBS;
  const jobs =
    jobsArg === undefined ? defaultJobs(tasks.length) : Number(jobsArg);
  if (!Number.isInteger(jobs) || jobs < 1)
    throw new Error(`--jobs takes a whole number from 1; got ${jobsArg}`);
  // The game's rule breaks, as the report lists them: code and step.
  const breaks = (r: PlayoutResult) =>
    r.failures.length === 0
      ? ""
      : `; ${r.failures.length} break(s): ${r.failures.map((f) => `${f.code}@${f.step}`).join(", ")}`;
  let done = 0;
  results = await playAll(tasks, jobs, (r) => {
    done++;
    console.error(
      `game ${done} of ${tasks.length}: ${r.format} seed ${r.seed}, ${r.finished ? `${r.winReason} at` : "stopped at"} step ${r.steps}, ${((Date.now() - started) / 1000).toFixed(0)} s since start${breaks(r)}`,
    );
  });
  console.error(
    `${Math.min(jobs, tasks.length)} job(s), ${((Date.now() - started) / 1000).toFixed(1)} s`,
  );
}

let report = fullGameReport(results, steps);
const covered = results.filter((r) => r.coverage).length;
const listsOut = arg("coverage-lists");
if (covered > 0 || listsOut) {
  // coverageSummary throws when only some games have coverage.
  const summary = coverageSummary(results);
  report += `\n${coverageTable(summary)}`;
  if (listsOut) writeFileSync(listsOut, coverageLists(summary));
}
console.log(report);
const jsonOut = arg("json");
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(results, null, 2));
const reportOut = arg("report");
if (reportOut) writeFileSync(reportOut, report);
if (writeKnown) {
  const before = readFullGameSeeds();
  const list = writeKnownList(
    results,
    before,
    steps,
    new Date().toISOString().slice(0, 10),
    playoutTagger(),
  );
  writeFileSync(FULL_GAME_SEEDS_PATH, `${JSON.stringify(list, null, 2)}\n`);
  const untagged = list.entries.filter((e) => e.area === undefined).length;
  console.error(
    `wrote ${list.entries.length} entries to tests/fixtures/playout-seeds-full-games.json` +
      (untagged > 0
        ? `; ${untagged} have no area: tag each by hand (tests/known-failures/areas.ts)`
        : ""),
  );
  if (summaryOut !== undefined)
    writeFileSync(summaryOut, knownListChange(before.entries, list.entries));
}
