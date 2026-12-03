/**
 * Playouts played to the end, weekly (TL-full-games; tests/playout/full-games.ts).
 *
 *   npm run playouts:full -- [--seeds N] [--from S] [--steps 2000] [--formats a,b] [--jobs J] [--json FILE] [--report FILE]
 *   npm run playouts:full -- --merge a.json,b.json [--steps 2000] [--report FILE]
 *
 * Plays seeds S .. S+N-1 (default 1 .. 200, the seeds the weekly 200-step run plays) in every format until each game
 * ends or reaches the safety cap (default `FULL_GAME_STEPS`), on worker
 * threads as scripts/playouts.ts does, and prints the report: finish rate
 * per format, how the finished games were won (CR 1.7), and the rule
 * breaks after step 200 by area. `--report` also writes it to a file.
 * `--merge` plays nothing and reports on earlier runs' `--json` files (the
 * workflow plays one format per job).
 *
 * It reports and never fails on what the games find, and writes no fixture:
 * the 200-step runs (scripts/playouts.ts) own tests/fixtures/playout-seeds.json
 * and playout-seeds-weekly.json, and the CR audit files what this finds.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { defaultJobs, playAll, type PlayoutTask } from "./playout-pool.js";
import {
  FORMATS,
  mergeResults,
  type Format,
  type PlayoutResult,
} from "../tests/playout/harness.js";
import {
  FULL_GAME_STEPS,
  fullGameReport,
} from "../tests/playout/full-games.js";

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
const formats = (arg("formats")?.split(",") ?? [...FORMATS]) as Format[];
for (const format of formats) {
  if (!FORMATS.includes(format))
    throw new Error(`unknown format ${format}; one of ${FORMATS.join(", ")}`);
}
for (const flag of ["--write", "--write-weekly"])
  if (process.argv.includes(flag))
    throw new Error(
      `${flag} is for the 200-step runs (npm run playouts); full games write no fixture`,
    );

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
  let done = 0;
  results = await playAll(tasks, jobs, (r) => {
    done++;
    console.error(
      `${done}/${tasks.length} ${r.format} seed ${r.seed}: ${r.finished ? `${r.winReason} at` : "stopped at"} step ${r.steps}, ${((Date.now() - started) / 1000).toFixed(0)} s since start`,
    );
  });
  console.error(
    `${Math.min(jobs, tasks.length)} job(s), ${((Date.now() - started) / 1000).toFixed(1)} s`,
  );
}

const report = fullGameReport(results, steps);
console.log(report);
const jsonOut = arg("json");
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(results, null, 2));
const reportOut = arg("report");
if (reportOut) writeFileSync(reportOut, report);
