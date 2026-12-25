/**
 * One list of every mutant a pull request's mutation run left open, all its
 * shards merged (TL-ci-rounds), so one round of tests can answer them all:
 *
 *   npx tsx scripts/mutation-pr-list.ts <folder> [--shards 8] [--commit SHA] [--run URL]
 *
 * `<folder>` holds the shards' `mutation-report-<N>/` artifacts as CI's
 * `mutation-list` job downloads them: each has the shard's Stryker report
 * (pr.json) and its outcome (pr-result.json, written by stryker/pr-run.mjs).
 * The list gives each shard's outcome, then every mutant that survived, timed
 * out (stryker/caught.mjs) or that no test ran, by owning area and file, with its line and mutation
 * (survivorList in scripts/mutation-baseline.ts). A shard with no report
 * (cancelled, timed out, or failed before Stryker wrote one) is named, so a
 * short list is never mistaken for a whole one. A static mutant the shard
 * stopped before trying (untriedStatic in stryker/pr-plan.mjs) is listed as
 * one no test runs. It prints Markdown; CI puts
 * it in the job summary and in one pull request comment it keeps updated.
 *
 * Test: tests/repo/mutation-pr.test.ts.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { MAX_PR_SHARDS, untriedStatic } from "../stryker/pr-plan.mjs";
import { fileScores, survivorList } from "./mutation-baseline.js";

/** The first line of the pull request comment, which the job finds it by. */
export const MARKER = "<!-- mutation-list -->";

/** Stryker's JSON report, as fileScores reads it. */
type Report =
  Parameters<typeof fileScores>[0] extends Iterable<infer R> ? R : never;

interface ShardResult {
  shard: number;
  count: number;
  entries: string[];
  status: number;
  counts: Record<string, number> | null;
}

const readJson = (file: string): unknown =>
  existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;

function outcome(result: ShardResult | null, hasReport: boolean): string {
  if (!result)
    return hasReport
      ? "report, but no outcome"
      : "**no report**: cancelled, timed out, or failed before Stryker wrote one";
  if (result.entries.length === 0) return "no entries";
  const counts = result.counts
    ? Object.entries(result.counts)
        .sort()
        .map(([s, n]) => `${s} ${n}`)
        .join(", ")
    : "no report";
  return `${result.status === 0 ? "passed" : `**failed** (exit ${result.status})`}: ${counts}`;
}

export function prList({
  dir,
  shards = MAX_PR_SHARDS,
  commit,
  run,
}: {
  dir: string;
  shards?: number;
  commit?: string;
  run?: string;
}): string {
  const reports: Report[] = [];
  const rows: string[] = [];
  const missing: number[] = [];
  for (let shard = 1; shard <= shards; shard++) {
    const folder = join(dir, `mutation-report-${shard}`);
    const report = readJson(join(folder, "pr.json")) as Report | null;
    const result = readJson(
      join(folder, "pr-result.json"),
    ) as ShardResult | null;
    if (report) {
      for (const m of untriedStatic(report)) m.status = "NoCoverage";
      reports.push(report);
    }
    // A shard with entries to mutate but no Stryker report (its dry run
    // failed, or it was cancelled) leaves the list short.
    if (!report && (!result || result.entries.length > 0)) missing.push(shard);
    rows.push(
      `| ${shard} | ${result ? result.entries.length : "?"} | ${outcome(result, Boolean(report))} |`,
    );
  }
  const scores = fileScores(reports);
  const survived = scores.reduce((t, s) => t + s.survived, 0);
  const timedOut = scores.reduce((t, s) => t + s.timedOut, 0);
  const untested = scores.reduce((t, s) => t + s.noCoverage, 0);
  const where = [
    commit && `commit \`${commit.slice(0, 12)}\``,
    run && `[run](${run})`,
  ]
    .filter(Boolean)
    .join(", ");
  const lines = [
    MARKER,
    "## Mutation: every open mutant, all shards",
    "",
    ...(where ? [`For ${where}.`, ""] : []),
    "| Shard | Entries | Outcome |",
    "| --- | --- | --- |",
    ...rows,
    "",
  ];
  if (missing.length === shards)
    lines.push(
      "No shard sent a report: the pull request changed no src/ line to mutate, or every shard stopped before Stryker ran (the run says which).",
    );
  else if (survived + timedOut + untested === 0)
    lines.push(
      missing.length
        ? `No open mutant in the shards that reported. Shard(s) ${missing.join(", ")} sent no report, so this list may be short.`
        : "No mutant survived or timed out, and every mutant has a test that runs it.",
    );
  else {
    lines.push(
      `**${survived + timedOut + untested} open mutant(s): ${survived} survived, ${timedOut} timed out, ${untested} no test runs.** Add a test that fails on each: the test files a pull request changes run first, so one that timed out is then caught in time. If one cannot change behaviour, turn it off where it sits, with the reason: \`// Stryker disable next-line <mutator>: <why>\`.${missing.length ? ` Shard(s) ${missing.join(", ")} sent no report, so this list may be short.` : ""}`,
      "",
      survivorList(scores, "### By area and file").trimEnd(),
    );
  }
  return `${lines.join("\n")}\n`;
}

if (resolve(process.argv[1] ?? "") === resolve(import.meta.filename)) {
  const args = process.argv.slice(2);
  const arg = (name: string) => {
    const at = args.indexOf(`--${name}`);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const dir = args[0];
  if (!dir || dir.startsWith("--")) {
    console.error(
      "usage: npx tsx scripts/mutation-pr-list.ts <folder> [--shards 8] [--commit SHA] [--run URL]",
    );
    process.exit(1);
  }
  process.stdout.write(
    prList({
      dir,
      shards: Number(arg("shards") ?? MAX_PR_SHARDS),
      commit: arg("commit"),
      run: arg("run"),
    }),
  );
}
