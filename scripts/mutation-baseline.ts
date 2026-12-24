/**
 * Merges the whole-engine mutation baseline's chunk reports
 * (stryker/baseline.mjs; the `report` job of
 * .github/workflows/mutation-baseline.yml) into one report by owning area:
 *
 *   npx tsx scripts/mutation-baseline.ts <folder of baseline-*.json> [--report FILE] [--survivors FILE] [--expect JSON]
 *
 * `--report` gets a table per owning area and file: mutants, killed,
 * survived, timed out, no coverage and the score (stryker/caught.mjs says
 * which count as killed). `--survivors` gets every mutant that survived,
 * timed out or that no test ran, by area and file, for the coordinator to file
 * under each area's "Found, not fixed". A file's area is the Phase 3 area
 * whose stryker/areas.mjs list names it, or else its folder under src/.
 * `--expect` takes the run's chunk numbers as a JSON array, and the report
 * names each one that sent no report. A file cut into pieces
 * (stryker/baseline-costs.json) comes from several chunks; its pieces are
 * added up, and the report counts the mutants that cross a cut, which no
 * piece mutates. To merge two runs (a run of chosen entries after one whose
 * chunks did not all report), put each run's reports in a folder of its
 * own under `<folder>`, the later run's named to sort last.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ownerOf } from "../stryker/areas.mjs";
import { baselineCosts, baselineNights } from "../stryker/baseline.mjs";
import { isCaught, verdict } from "../stryker/caught.mjs";
import { readReports, reportOrder } from "../stryker/baseline-costs.mjs";

export { ownerOf };

/** One mutant, as Stryker's JSON report (mutation-testing-report-schema) has it. */
interface Mutant {
  mutatorName: string;
  replacement?: string;
  status: string;
  statusReason?: string;
  static?: boolean;
  location: {
    start: { line: number; column: number };
    end?: { line: number; column: number };
  };
}

interface Report {
  files: Record<string, { mutants: Mutant[] }>;
}

export interface FileScore {
  file: string;
  area: string;
  mutants: number;
  killed: number;
  survived: number;
  /** Stopped by the clock, with no test failing: not proven either way. */
  timedOut: number;
  noCoverage: number;
  /** Survived, timed-out and no-coverage mutants. */
  open: Mutant[];
}

/** Killed ÷ (killed + survived + timed out + no coverage), as docs/mutation-scores.md counts it. */
export function score(
  s: Pick<FileScore, "killed" | "survived" | "timedOut" | "noCoverage">,
): number {
  const total = s.killed + s.survived + s.timedOut + s.noCoverage;
  return total === 0 ? 100 : (100 * s.killed) / total;
}

/**
 * Each file's counts, from the chunks' reports, by file: the pieces of a cut
 * file add up. A mutant two reports both have (a run of chosen entries that
 * overlap an earlier run's) counts once, as the later report has it.
 */
export function fileScores(reports: Iterable<Report>): FileScore[] {
  const byFile = new Map<string, Map<string, Mutant>>();
  for (const report of reports)
    for (const [rawFile, { mutants }] of Object.entries(report.files)) {
      const file = rawFile
        .split("\\")
        .join("/")
        .replace(/^.*?(?=src\/)/, "");
      const seen = byFile.get(file) ?? new Map<string, Mutant>();
      byFile.set(file, seen);
      for (const m of mutants) {
        const { mutatorName, replacement, location } = m;
        const { start, end } = location;
        const status = verdict(m);
        // Only the fields the scores use: a whole run's reports are gigabytes.
        seen.set(
          `${start.line}:${start.column}-${end?.line}:${end?.column} ${mutatorName} ${replacement ?? ""}`,
          { mutatorName, replacement, status, location },
        );
      }
    }
  const out = [...byFile].map(([file, seen]): FileScore => {
    const s: FileScore = {
      file,
      area: ownerOf(file),
      mutants: seen.size,
      killed: 0,
      survived: 0,
      timedOut: 0,
      noCoverage: 0,
      open: [],
    };
    for (const m of seen.values()) {
      if (isCaught(m.status)) s.killed++;
      else if (m.status === "Survived") s.survived++;
      else if (m.status === "Timeout") s.timedOut++;
      else if (m.status === "NoCoverage") s.noCoverage++;
      if (["Survived", "Timeout", "NoCoverage"].includes(m.status))
        s.open.push(m);
    }
    return s;
  });
  for (const s of out)
    s.open.sort(
      (a, b) =>
        a.location.start.line - b.location.start.line ||
        a.location.start.column - b.location.start.column,
    );
  return out.sort((a, b) =>
    a.area === b.area ? (a.file < b.file ? -1 : 1) : a.area < b.area ? -1 : 1,
  );
}

function byArea(scores: FileScore[]): Map<string, FileScore[]> {
  const out = new Map<string, FileScore[]>();
  for (const s of scores) out.set(s.area, [...(out.get(s.area) ?? []), s]);
  return out;
}

function sum(
  scores: FileScore[],
): Pick<
  FileScore,
  "mutants" | "killed" | "survived" | "timedOut" | "noCoverage"
> {
  return scores.reduce(
    (t, s) => ({
      mutants: t.mutants + s.mutants,
      killed: t.killed + s.killed,
      survived: t.survived + s.survived,
      timedOut: t.timedOut + s.timedOut,
      noCoverage: t.noCoverage + s.noCoverage,
    }),
    { mutants: 0, killed: 0, survived: 0, timedOut: 0, noCoverage: 0 },
  );
}

const row = (name: string, t: ReturnType<typeof sum>) =>
  `| ${name} | ${t.mutants} | ${t.killed} | ${t.survived} | ${t.timedOut} | ${t.noCoverage} | ${score(t).toFixed(1)}% |`;

/** The report: the whole engine, then each area and its files. */
export function baselineReport(
  scores: FileScore[],
  chunks: number,
  /** Chunks the run covered that sent no report: a job that failed or ran out of time. */
  missing: readonly number[] = [],
  /** Mutants that cross a cut between a file's pieces, so no chunk mutates them. */
  crossing = 0,
): string {
  const head =
    "| | Mutants | Killed | Survived | Timed out | No coverage | Score |\n|---|---|---|---|---|---|---|";
  const lines = [
    "## Whole-engine mutation baseline",
    "",
    `${chunks} chunk report(s), ${scores.length} file(s) with mutants. A score is killed ÷ (killed + survived + timed out + no coverage). Killed means a test failed, or the mutant ran in circles until Stryker's loop limit; one that ran out of time is not proven, and counts against the score (\`stryker/caught.mjs\`). Static mutants (code that runs once, when a module loads) that no test covers on its own are left out: Stryker's \`ignoreStatic\` marks them ignored, so they count in Mutants but not in the score. So do a plain log line's (\`stryker/log-lines.mjs\`).`,
    "",
    ...(crossing > 0
      ? [
          `${crossing} mutant(s) span a line where a heavy file is cut into pieces, so no chunk mutates them: the total in \`stryker/baseline-costs.json\` (\`crossing\`, by file) as it stands, across every chunk.`,
          "",
        ]
      : []),
    ...(missing.length > 0
      ? [
          `**No report from chunk(s) ${missing.join(", ")}: their files are left out. Each job's log says why.**`,
          "",
        ]
      : []),
    head,
    row("**Whole engine**", sum(scores)),
  ];
  const areaRows = [...byArea(scores)].map(([area, files]) => ({
    area,
    files,
    t: sum(files),
  }));
  for (const { area, t } of [...areaRows].sort(
    (a, b) => score(a.t) - score(b.t),
  ))
    lines.push(row(area, t));
  for (const { area, files } of areaRows) {
    lines.push("", `### ${area}`, "", head);
    for (const f of files) lines.push(row(`\`${f.file}\``, f));
  }
  return `${lines.join("\n")}\n`;
}

/** How the list words each open verdict. */
const OPEN_AS: Record<string, string> = {
  NoCoverage: "(no test runs it)",
  Survived: "survived",
  Timeout: "(timed out)",
};

/**
 * Every survived, timed-out and no-coverage mutant, by area and file, under `title`
 * (the pull request list, scripts/mutation-pr-list.ts, gives its own).
 */
export function survivorList(
  scores: FileScore[],
  title = "# Mutation baseline: survived, timed-out and no-coverage mutants",
): string {
  const lines = [title, ""];
  for (const [area, files] of byArea(scores)) {
    const open = files.filter((f) => f.open.length > 0);
    if (open.length === 0) continue;
    lines.push(`## ${area}`, "");
    for (const f of open) {
      lines.push(`### \`${f.file}\``, "");
      for (const m of f.open) {
        const replacement = (m.replacement ?? "")
          .replace(/\s+/g, " ")
          .slice(0, 80);
        lines.push(
          `- line ${m.location.start.line}: ${m.mutatorName} ${OPEN_AS[m.status] ?? m.status}${replacement ? `: \`${replacement.replace(/`/g, "'")}\`` : ""}`,
        );
      }
      lines.push("");
    }
  }
  return `${lines.join("\n")}\n`;
}

/** A run of the workflow, as `gh run list --json databaseId,createdAt,event,conclusion` gives it. */
export interface WorkflowRun {
  databaseId: number;
  createdAt: string;
  event: string;
  conclusion: string;
  /** For a cancelled run: whether a chunk of it finished (one hit the 6-hour limit, and the rest ran). */
  ranChunks?: boolean;
}

const DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** Where docs/mutation-scores.md keeps the nightly rotation's table. */
export const NIGHTS_START =
  "<!-- nights: npx tsx scripts/mutation-baseline.ts nights --write docs/mutation-scores.md -->";
export const NIGHTS_END = "<!-- /nights -->";

/** `doc` with `table` between the nights markers. */
export function withNights(doc: string, table: string): string {
  const from = doc.indexOf(NIGHTS_START);
  const to = doc.indexOf(NIGHTS_END);
  if (from < 0 || to < from)
    throw new Error(`the document has no ${NIGHTS_START} … ${NIGHTS_END}`);
  return `${doc.slice(0, from + NIGHTS_START.length)}\n\n${table}\n\n${doc.slice(to)}`;
}

/**
 * `table` with each night's last run as `doc` has it, for a rewrite that
 * does not ask GitHub (the push gate's).
 */
export function keepLastRuns(table: string, doc: string): string {
  const night = (line: string) => /^\| (\d) /.exec(line)?.[1];
  const lastRun = new Map(
    doc
      .slice(doc.indexOf(NIGHTS_START), doc.indexOf(NIGHTS_END))
      .split("\n")
      .filter((line) => night(line))
      .map((line) => [night(line), line.split(" | ")[3]]),
  );
  return table
    .split("\n")
    .map((line) => {
      const kept = lastRun.get(night(line));
      return night(line) && kept
        ? [...line.split(" | ").slice(0, 3), kept].join(" | ")
        : line;
    })
    .join("\n");
}

/**
 * The nightly rotation as a table for docs/mutation-scores.md: each night
 * (stryker/baseline.mjs baselineNights), its owners (an area, or a folder;
 * one whose files are spread over several nights names this night's), the
 * minutes the cost table gives them, and the night's last scheduled run in
 * `runs` (a run is the night of the UTC day it was queued). Only the first
 * scheduled run queued on a day that did the night counts (one cancelled
 * before any chunk finished did not): a later one that day is the backup
 * time, and the workflow runs nothing for it.
 */
export function nightsTable(
  nights: string[][],
  runs: WorkflowRun[],
  costs = baselineCosts(),
): string {
  const nightsOf = new Map<string, Set<number>>();
  nights.forEach((files, n) => {
    for (const rel of files) {
      const owner = ownerOf(rel);
      nightsOf.set(owner, (nightsOf.get(owner) ?? new Set()).add(n));
    }
  });
  const firstOfDay = new Map<string, WorkflowRun>();
  for (const r of runs) {
    // As the workflow counts them: a run cancelled before any chunk finished
    // leaves the day to the next.
    if (
      r.event !== "schedule" ||
      (r.conclusion === "cancelled" && !r.ranChunks)
    )
      continue;
    const day = r.createdAt.slice(0, 10);
    const first = firstOfDay.get(day);
    if (!first || r.createdAt < first.createdAt) firstOfDay.set(day, r);
  }
  const rows = nights.map((files, n) => {
    const owners = new Map<string, string[]>();
    for (const rel of files)
      owners.set(ownerOf(rel), [...(owners.get(ownerOf(rel)) ?? []), rel]);
    const names = [...owners]
      .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
      .map(([owner, rels]) =>
        nightsOf.get(owner)!.size > 1
          ? `${owner} (${rels.map((r) => (r.startsWith(owner) ? r.slice(owner.length) : r)).join(", ")})`
          : owner,
      );
    const minutes = files.reduce(
      (t, rel) => t + (costs.files[rel]?.minutes ?? 0),
      0,
    );
    const last = [...firstOfDay.values()]
      .filter((r) => new Date(r.createdAt).getUTCDay() === n)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
    const lastRun = last
      ? `${last.createdAt.slice(0, 10)}, [${last.conclusion || "running"}](https://github.com/nhoople/netrunner-engine/actions/runs/${last.databaseId})`
      : "not yet";
    return `| ${n} ${DAYS[n]} | ${names.join("; ")} | ${Math.round(minutes)} | ${lastRun} |`;
  });
  return [
    "| Night | Areas and folders | Minutes | Last run |",
    "|---|---|---|---|",
    ...rows,
  ].join("\n");
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

if (
  resolve(process.argv[1] ?? "") === resolve(import.meta.filename) &&
  process.argv[2] === "nights"
) {
  // The scheduled runs, for each night's last run.
  const runs = JSON.parse(
    execFileSync(
      "gh",
      [
        "run",
        "list",
        "--repo",
        "nhoople/netrunner-engine",
        "--workflow",
        "mutation-baseline.yml",
        "--event",
        "schedule",
        "--limit",
        "50",
        "--json",
        "databaseId,createdAt,event,conclusion",
      ],
      { encoding: "utf8" },
    ),
  ) as WorkflowRun[];
  for (const run of runs)
    if (run.conclusion === "cancelled")
      run.ranChunks =
        execFileSync(
          "gh",
          [
            "api",
            "--paginate",
            `repos/nhoople/netrunner-engine/actions/runs/${run.databaseId}/jobs?per_page=100`,
            "--jq",
            '.jobs[] | select((.name | startswith("chunk ")) and .conclusion == "success") | .id',
          ],
          { encoding: "utf8" },
        ).trim() !== "";
  const table = nightsTable(baselineNights(), runs);
  const out = arg("write");
  if (!out) console.log(table);
  else writeFileSync(out, withNights(readFileSync(out, "utf8"), table));
} else if (resolve(process.argv[1] ?? "") === resolve(import.meta.filename)) {
  const dir = process.argv[2];
  if (!dir || dir.startsWith("--")) {
    console.error(
      "usage: npx tsx scripts/mutation-baseline.ts <folder of baseline-*.json> [--report FILE] [--survivors FILE] [--expect JSON]\n       npx tsx scripts/mutation-baseline.ts nights [--write docs/mutation-scores.md]",
    );
    process.exit(1);
  }
  // Sorted, so a later run's folder (named to sort last) wins a mutant both
  // have; read one at a time, since a whole run's reports are gigabytes.
  const files = readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => /(^|\/)baseline-\d+\.json$/.test(f))
    .sort(reportOrder);
  const scores = fileScores(readReports(dir) as Iterable<Report>);
  const sent = new Set(
    files.map((f) => Number(/baseline-(\d+)\.json$/.exec(f)![1])),
  );
  // The workflow passes "" when its plan job failed.
  const expected = JSON.parse(arg("expect") || "[]") as number[];
  const report = baselineReport(
    scores,
    files.length,
    expected.filter((chunk) => !sent.has(chunk)),
    Object.values(baselineCosts().files).reduce(
      (t, f) => t + (f.crossing ?? 0),
      0,
    ),
  );
  const reportOut = arg("report");
  if (reportOut) writeFileSync(reportOut, report);
  else process.stdout.write(report);
  const survivorsOut = arg("survivors");
  if (survivorsOut) writeFileSync(survivorsOut, survivorList(scores));
}
