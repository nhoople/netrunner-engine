/**
 * The whole-engine mutation baseline (TL-test-speed): its chunks
 * (stryker/baseline.mjs), its workflow (.github/workflows/mutation-baseline.yml)
 * and the merge of its chunk reports (scripts/mutation-baseline.ts).
 */
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BASELINE_BUDGET_MINUTES,
  baselineBudget,
  baselineChunks,
  baselineCosts,
  baselineFiles,
  BASELINE_NIGHTS,
  baselineNights,
  entryMinutes,
  baselineTargets,
  type BaselineCosts,
} from "../../stryker/baseline.mjs";
import {
  cutFile,
  measuredMinutes,
  priceOverran,
  readReports,
  reportOrder,
  mutantKey,
} from "../../stryker/baseline-costs.mjs";
import {
  baselineReport,
  fileScores,
  keepLastRuns,
  NIGHTS_END,
  NIGHTS_START,
  nightsTable,
  ownerOf,
  survivorList,
  withNights,
} from "../../scripts/mutation-baseline.js";

const workflow = readFileSync(
  ".github/workflows/mutation-baseline.yml",
  "utf8",
);

/** A chunk entry's file and line range: a whole file runs from 1 to Infinity. */
function entry(mutate: string): { file: string; from: number; to: number } {
  const m = /^(.*):(\d+)-(\d+)$/.exec(mutate);
  return m
    ? { file: m[1]!, from: Number(m[2]), to: Number(m[3]) }
    : { file: mutate, from: 1, to: Infinity };
}

describe("mutation baseline chunks", () => {
  const chunks = baselineChunks();

  it("mutates every line of every src/ file in exactly one chunk", () => {
    const ranges = new Map<string, { from: number; to: number }[]>();
    for (const e of chunks.flat().map(entry))
      ranges.set(e.file, [...(ranges.get(e.file) ?? []), e]);
    expect([...ranges.keys()].sort()).toEqual(baselineFiles());
    for (const [file, pieces] of ranges) {
      pieces.sort((a, b) => a.from - b.from);
      expect(pieces[0]!.from, file).toBe(1);
      expect(pieces.at(-1)!.to >= 99999, file).toBe(true);
      for (let i = 1; i < pieces.length; i++)
        expect(pieces[i]!.from, file).toBe(pieces[i - 1]!.to + 1);
    }
  });

  it("fills its chunks: a night takes few more than its minutes need", () => {
    // Pieces of one file share a chunk. When each needed its own, a night
    // with one heavy file took 71 chunks where 45 would do.
    const costs = baselineCosts();
    for (const files of baselineNights()) {
      const minutes = files.reduce(
        (t, rel) => t + (costs.files[rel]?.minutes ?? 0),
        0,
      );
      expect(baselineChunks(files, costs).length).toBeLessThanOrEqual(
        Math.ceil((minutes / BASELINE_BUDGET_MINUTES) * 1.15) + 1,
      );
    }
  });

  it("gives the same chunks each time", () => {
    expect(baselineChunks()).toEqual(chunks);
  });

  it("keeps a chunk with its setup well inside GitHub's 6-hour job limit", () => {
    // About 20 minutes a job go to installing, fetching data and Stryker's
    // first run of every test before any mutant.
    expect(BASELINE_BUDGET_MINUTES + 20).toBeLessThanOrEqual(180);
    const costs = baselineCosts();
    for (const [file, cost] of Object.entries(costs.files))
      for (const [, minutes] of cost.pieces ?? [[1, cost.minutes]])
        expect(minutes, file).toBeLessThanOrEqual(BASELINE_BUDGET_MINUTES);
  });

  it("packs by cost: cut files go in as pieces, new files at the mean rate", () => {
    const files = [
      "src/index.ts",
      "src/state/rez/rez.ts",
      "src/state/zones.ts",
    ];
    const costs: BaselineCosts = {
      source: "test",
      pieceMinutes: 60,
      files: {
        "src/index.ts": { minutes: 10 },
        "src/state/rez/rez.ts": {
          minutes: 150,
          pieces: [
            [1, 50],
            [40, 50],
            [90, 50],
          ],
          crossing: 2,
        },
      },
    };
    const packed = baselineChunks(files, costs, 100);
    expect(packed.flat().sort()).toEqual([
      "src/index.ts",
      "src/state/rez/rez.ts:1-39",
      "src/state/rez/rez.ts:40-89",
      "src/state/rez/rez.ts:90-99999",
      "src/state/zones.ts",
    ]);
    // Two pieces of one file fill a chunk; the third shares the next with
    // the light files.
    expect(packed).toHaveLength(2);
    expect(packed[0]).toEqual([
      "src/state/rez/rez.ts:1-39",
      "src/state/rez/rez.ts:40-89",
    ]);
  });

  it("takes chosen files and ranges, and refuses what is not in src/", () => {
    expect(baselineTargets("")).toEqual(baselineFiles());
    expect(baselineTargets("src/index.ts, src/state/rez/rez.ts:40-89")).toEqual(
      ["src/index.ts", "src/state/rez/rez.ts:40-89"],
    );
    expect(() => baselineTargets("src/nope.ts")).toThrow(/not a file in src/);
    expect(() => baselineTargets("src/index.ts:9-3")).toThrow(/not a file/);
    expect(() =>
      baselineTargets("src/index.ts:1-20 src/index.ts:15-30"),
    ).toThrow(/overlaps/);
    expect(() => baselineTargets("src/index.ts src/index.ts")).toThrow(
      /overlaps/,
    );
    expect(baselineBudget("")).toBe(BASELINE_BUDGET_MINUTES);
    expect(baselineBudget("45")).toBe(45);
    expect(() => baselineBudget("0")).toThrow(/budget must be/);
  });

  it("prices a chosen range by the table and cuts it only over the budget", () => {
    const lines = readFileSync("src/state/rez/rez.ts", "utf8").split(
      "\n",
    ).length;
    expect(lines).toBeGreaterThan(90);
    const costs: BaselineCosts = {
      source: "test",
      pieceMinutes: 60,
      files: {
        "src/state/rez/rez.ts": {
          minutes: 150,
          pieces: [
            [1, 50],
            [41, 50],
            [81, 50],
          ],
        },
      },
    };
    // Lines 21-60: half of each of the first two pieces, 50 minutes in all.
    expect(baselineChunks(["src/state/rez/rez.ts:21-60"], costs, 60)).toEqual([
      ["src/state/rez/rez.ts:21-60"],
    ]);
    // Over a 40-minute budget it is cut where the table cuts the file.
    expect(
      baselineChunks(["src/state/rez/rez.ts:21-60"], costs, 40).flat().sort(),
    ).toEqual(["src/state/rez/rez.ts:21-40", "src/state/rez/rez.ts:41-60"]);
  });
});

describe("mutation baseline nights", () => {
  const nights = baselineNights();
  const costs = baselineCosts();
  // A file the table has not timed yet counts at the planner's estimate.
  const untimed = new Map(
    baselineFiles()
      .filter((rel) => !costs.files[rel])
      .map((rel) => [rel, entryMinutes(rel, costs)]),
  );
  const minutes = (files: string[]) =>
    files.reduce(
      (t, rel) => t + (costs.files[rel]?.minutes ?? untimed.get(rel)!),
      0,
    );

  it("puts every src/ file on exactly one of seven nights", () => {
    expect(nights).toHaveLength(BASELINE_NIGHTS);
    expect(BASELINE_NIGHTS).toBe(7);
    expect(nights.flat().sort()).toEqual(baselineFiles());
  });

  it("gives the nights about the same minutes", () => {
    const each = nights.map(minutes);
    expect(Math.max(...each) / Math.min(...each)).toBeLessThan(1.05);
  });

  it("keeps an owner's files on one night unless they come to more than a night's share", () => {
    const share = minutes(baselineFiles()) / BASELINE_NIGHTS;
    const owners = new Map<string, { nights: Set<number>; files: string[] }>();
    nights.forEach((files, n) => {
      for (const rel of files) {
        const o = owners.get(ownerOf(rel)) ?? { nights: new Set(), files: [] };
        o.nights.add(n);
        o.files.push(rel);
        owners.set(ownerOf(rel), o);
      }
    });
    for (const [owner, o] of owners)
      if (o.nights.size > 1)
        expect(minutes(o.files), owner).toBeGreaterThan(share);
    // Every numbered area fits in a night.
    for (const [owner, o] of owners)
      if (/^\d+\. /.test(owner)) expect(o.nights.size, owner).toBe(1);
  });

  it("splits only an owner over a night's share, by file, heaviest first", () => {
    const fake: BaselineCosts = {
      source: "test",
      pieceMinutes: 60,
      files: {
        "src/big/a.ts": { minutes: 50 },
        "src/big/b.ts": { minutes: 40 },
        "src/big/c.ts": { minutes: 30 },
        "src/one/x.ts": { minutes: 20 },
        "src/one/y.ts": { minutes: 10 },
        "src/two/z.ts": { minutes: 30 },
      },
    };
    // 180 minutes over three nights: a share of 60. src/big/ (120) goes file
    // by file; src/one/ (30) stays whole. Each goes to the emptiest night:
    // a 50, b 40, c 30, then src/one/ to c's night and src/two/ to b's.
    expect(baselineNights(Object.keys(fake.files), fake, 3)).toEqual([
      ["src/big/a.ts"],
      ["src/big/b.ts", "src/two/z.ts"],
      ["src/big/c.ts", "src/one/x.ts", "src/one/y.ts"],
    ]);
  });

  it("gives a run one night's files, or every file, or the chosen ones", () => {
    expect(baselineTargets("", "3")).toEqual(nights[3]);
    expect(baselineTargets("", "all")).toEqual(baselineFiles());
    expect(baselineTargets("", "")).toEqual(baselineFiles());
    expect(baselineTargets("src/state/rez/rez.ts", "3")).toEqual([
      "src/state/rez/rez.ts",
    ]);
    expect(() => baselineTargets("", "7")).toThrow(/night must be/);
    expect(() => baselineTargets("", "Monday")).toThrow(/night must be/);
  });

  it("lists the nights in docs/mutation-scores.md as the planner makes them", () => {
    // The push gate rewrites a stale table, with the last runs it has.
    if (process.env.UPDATE_MUTATION_NIGHTS) {
      const old = readFileSync("docs/mutation-scores.md", "utf8");
      const table = keepLastRuns(nightsTable(nights, [], costs), old);
      writeFileSync("docs/mutation-scores.md", withNights(old, table));
    }
    const doc = readFileSync("docs/mutation-scores.md", "utf8");
    const from = doc.indexOf(NIGHTS_START);
    const to = doc.indexOf(NIGHTS_END);
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    // Everything but the last runs, which come from GitHub.
    const rows = (table: string) =>
      table
        .split("\n")
        .filter((l) => l.startsWith("| "))
        .map((l) => l.split(" | ").slice(0, 3).join(" | "));
    expect(rows(doc.slice(from, to))).toEqual(
      rows(nightsTable(nights, [], costs)),
    );
  });

  it("rewrites the nights with each night's last run as it was, and nothing around the table", () => {
    const table = (minutes: number, last: string) =>
      [
        "| Night | Areas and folders | Minutes | Last run |",
        "|---|---|---|---|",
        `| 0 Sunday | src/a/ | ${minutes} | ${last} |`,
        `| 1 Monday | src/b/ | ${minutes} | not yet |`,
      ].join("\n");
    const ran = "2026-12-20, [success](https://example.invalid/1)";
    const doc = (t: string) =>
      `before\n${NIGHTS_START}\n\n${t}\n\n${NIGHTS_END}\nafter\n`;
    const old = doc(table(1, ran));
    expect(withNights(old, keepLastRuns(table(2, "not yet"), old))).toBe(
      doc(table(2, ran)),
    );
    expect(() => withNights("no markers", "")).toThrow(/has no/);
  });

  it("names the files of an owner spread over several nights", () => {
    const table = nightsTable(
      [
        ["src/actions/rez.ts", "src/effects/ir/fx.ts"],
        ["src/effects/ir/eval.ts", "src/state/rez/rez.ts"],
      ],
      [],
      costs,
    );
    // A folder by the rest of the path; an area, whose title is no path, by the whole path.
    expect(table).toContain(
      "| 0 Sunday | 7. Rez and derez (src/actions/rez.ts); src/effects/ir/ (fx.ts) |",
    );
    expect(table).toContain(
      "| 1 Monday | 7. Rez and derez (src/state/rez/rez.ts); src/effects/ir/ (eval.ts) |",
    );
  });

  it("dates each night's last scheduled run by the UTC day it was queued", () => {
    const table = nightsTable(
      nights,
      [
        // A Tuesday, then a later Tuesday; a dispatch on a Wednesday.
        {
          databaseId: 1,
          createdAt: "2026-12-15T01:20:00Z",
          event: "schedule",
          conclusion: "success",
        },
        {
          databaseId: 2,
          createdAt: "2026-12-22T14:00:00Z",
          event: "schedule",
          conclusion: "",
        },
        {
          databaseId: 3,
          createdAt: "2026-12-16T01:20:00Z",
          event: "workflow_dispatch",
          conclusion: "success",
        },
      ],
      costs,
    );
    const row = (n: number) => table.split("\n")[2 + n]!;
    expect(row(2)).toMatch(
      /\| 2026-12-22, \[running\]\(https:\/\/github\.com\/nhoople\/netrunner-engine\/actions\/runs\/2\) \|$/,
    );
    expect(row(3)).toMatch(/\| not yet \|$/);
  });

  it("names a run GitHub calls cancelled when its chunks ran and one hit the 6-hour limit", () => {
    const run = (databaseId: number, createdAt: string, ranChunks = false) => ({
      databaseId,
      createdAt,
      event: "schedule",
      conclusion: databaseId === 5 ? "success" : "cancelled",
      ranChunks,
    });
    const table = nightsTable(
      nights,
      [
        // Tuesday: a run replaced while it waited, the night's run, and the
        // backup time's.
        run(3, "2026-12-15T01:20:00Z"),
        run(4, "2026-12-15T02:00:00Z", true),
        run(5, "2026-12-15T13:50:00Z"),
      ],
      costs,
    );
    expect(table.split("\n")[4]).toMatch(
      /\| 2026-12-15, \[cancelled\]\(.+\/runs\/4\) \|$/,
    );
  });

  it("names the day's first scheduled run not cancelled, not the backup time's run after it", () => {
    const table = nightsTable(
      nights,
      [
        // Tuesday: a cancelled run, the first time, then the backup time.
        {
          databaseId: 4,
          createdAt: "2026-12-15T02:00:00Z",
          event: "schedule",
          conclusion: "cancelled",
        },
        {
          databaseId: 1,
          createdAt: "2026-12-15T13:50:00Z",
          event: "schedule",
          conclusion: "",
        },
        {
          databaseId: 2,
          createdAt: "2026-12-15T23:10:00Z",
          event: "schedule",
          conclusion: "success",
        },
      ],
      costs,
    );
    expect(table.split("\n")[4]).toMatch(
      /\| 2026-12-15, \[running\]\(https:\/\/github\.com\/nhoople\/netrunner-engine\/actions\/runs\/1\) \|$/,
    );
  });
});

describe("cutting a heavy file", () => {
  it("cuts where the fewest mutants cross, and counts those it leaves out", () => {
    // One mutant spans lines 1-20 (a whole function); the rest are one line.
    const spans: [number, number][] = [
      [1, 20],
      ...Array.from({ length: 19 }, (_, i): [number, number] => [i + 2, i + 2]),
      ...Array.from({ length: 20 }, (_, i): [number, number] => [
        i + 30,
        i + 30,
      ]),
    ];
    const { pieces, crossing } = cutFile(spans, 100, 60);
    expect(pieces.map(([from]) => from)).toEqual([1, 30]);
    expect(crossing).toBe(0);
    expect(pieces.reduce((t, [, m]) => t + m, 0)).toBeCloseTo(100, 0);
  });

  it("cuts by cost, so a cluster of slow mutants gets its own piece", () => {
    // 30 fast mutants on lines 1-30, then 10 timeouts on lines 31-40 that
    // cost as much as all the rest.
    const spans: [number, number, number][] = [
      ...Array.from({ length: 30 }, (_, i): [number, number, number] => [
        i + 1,
        i + 1,
        1,
      ]),
      ...Array.from({ length: 10 }, (_, i): [number, number, number] => [
        i + 31,
        i + 31,
        3,
      ]),
    ];
    const { pieces } = cutFile(spans, 120, 60);
    expect(pieces).toEqual([
      [1, 60],
      [31, 60],
    ]);
  });

  it("still cuts when one mutant outweighs a piece's slack", () => {
    const spans: [number, number, number][] = [
      [1, 1, 1],
      [2, 2, 100],
      [3, 3, 1],
    ];
    // Line 2 alone would be the whole aim's slack and more; the cut still
    // falls next to it, at the nearest line.
    expect(cutFile(spans, 102, 60).pieces).toHaveLength(2);
  });

  it("leaves a light file whole", () => {
    expect(cutFile([[1, 2]], 30, 60)).toEqual({
      pieces: [[1, 30]],
      crossing: 0,
    });
  });
});

describe("mutation baseline costs", () => {
  const mutant = (status: string, line: number, duration?: number) => ({
    mutatorName: "StringLiteral",
    replacement: '""',
    status,
    location: { start: { line, column: 1 }, end: { line, column: 9 } },
    ...(duration === undefined ? {} : { duration }),
  });

  it("reads a run's reports one at a time, so its gigabytes need not fit in memory together", () => {
    const dir = mkdtempSync(join(tmpdir(), "baseline-reports-"));
    try {
      for (const [folder, n] of [
        ["a", 2],
        ["a", 10],
        ["b", 1],
      ] as const) {
        mkdirSync(join(dir, folder), { recursive: true });
        writeFileSync(
          join(dir, folder, `baseline-${n}.json`),
          JSON.stringify({
            files: { [`src/${folder}${n}.ts`]: { mutants: [] } },
          }),
        );
      }
      const reports = readReports(dir);
      expect(Object.keys(reports.next().value!.files)).toEqual(["src/a2.ts"]);
      // A report not read yet is not parsed yet: breaking it now does no harm.
      writeFileSync(join(dir, "b", "baseline-1.json"), "{ not json");
      expect(Object.keys(reports.next().value!.files)).toEqual(["src/a10.ts"]);
      expect(() => reports.next()).toThrow(SyntaxError);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("prices each mutant by its test time, a timeout by the time Stryker waited, the later report's first", () => {
    const minutes = measuredMinutes([
      {
        files: {
          "/home/runner/work/x/src/a.ts": {
            mutants: [
              mutant("Timeout", 1, 790_000),
              mutant("Killed", 2, 60_000),
            ],
          },
        },
      },
      {
        files: {
          "src/a.ts": {
            mutants: [mutant("Killed", 2, 240_000), mutant("NoCoverage", 3)],
          },
        },
      },
    ]);
    const a = minutes["src/a.ts"]!;
    // ms ÷ 60000 ÷ 4 workers × 1.08.
    expect(a.get(mutantKey(mutant("Timeout", 1)))).toBeCloseTo(3.555, 3);
    expect(a.get(mutantKey(mutant("Killed", 2)))).toBeCloseTo(1.08, 3);
    expect(a.get(mutantKey(mutant("NoCoverage", 3)))).toBe(0);
  });

  it("prices a static mutant at nothing only when no test covers it, since the nightly run mutates the others", () => {
    const covered = {
      ...mutant("Timeout", 1, 1_200_000),
      static: true,
      coveredBy: ["7"],
    };
    const uncovered = {
      ...mutant("Killed", 2, 1_200_000),
      static: true,
      coveredBy: [],
    };
    const minutes = measuredMinutes([
      { files: { "src/a.ts": { mutants: [covered, uncovered] } } },
    ])["src/a.ts"]!;
    expect(minutes.get(mutantKey(covered))).toBeCloseTo(5.4, 3);
    expect(minutes.get(mutantKey(uncovered))).toBe(0);
  });
});

describe("a chunk that ran out of time", () => {
  it("shares the minutes it ran among its unpriced mutants, inside its entries only", () => {
    const span = (from: number, to: number, key: string) => ({
      span: [from, to] as [number, number],
      key,
    });
    const spans = {
      "src/a.ts": [span(1, 2, "a1"), span(5, 6, "a5"), span(9, 30, "a9")],
      "src/b.ts": [span(3, 3, "b3")],
    };
    const measured = { "src/a.ts": new Map([["a1", 10]]) };
    priceOverran(measured, spans, [
      { entries: ["src/a.ts:1-20", "src/b.ts"], minutes: 360 },
    ]);
    // a1's 10 minutes are priced; a5 and b3 share the other 350. a9 runs
    // past line 20, so the chunk did not mutate it.
    expect(measured["src/a.ts"]!.get("a1")).toBe(10);
    expect(measured["src/a.ts"]!.get("a5")).toBe(175);
    expect(
      (measured as Record<string, Map<string, number>>)["src/b.ts"]!.get("b3"),
    ).toBe(175);
    expect(measured["src/a.ts"]!.has("a9")).toBe(false);
    expect(() =>
      priceOverran(measured, spans, [{ entries: ["src/c.ts"], minutes: 1 }]),
    ).toThrow(/not a file in src/);
  });
});

describe("mutation baseline report order", () => {
  it("reads by folder, then by chunk number, so the later run wins", () => {
    expect(
      [
        "b-run2/baseline-2.json",
        "a-run1/baseline-10.json",
        "a-run1/baseline-9.json",
      ].sort(reportOrder),
    ).toEqual([
      "a-run1/baseline-9.json",
      "a-run1/baseline-10.json",
      "b-run2/baseline-2.json",
    ]);
  });
});

describe("mutation baseline config", () => {
  it("gives a mutant less than Stryker's 30 seconds over its own slack", async () => {
    const before = process.env.STRYKER_AREA;
    const { default: config } =
      await import("../../stryker/baseline.config.mjs");
    if (before === undefined) delete process.env.STRYKER_AREA;
    else process.env.STRYKER_AREA = before;
    expect(config.timeoutMS).toBeLessThan(30_000);
  });
});

describe("mutation baseline workflow", () => {
  it("runs at most 8 chunks at once, so pull requests keep runners, never stopping the others on a failure", () => {
    expect(workflow).toMatch(/^\s+max-parallel: 8$/m);
    expect(workflow).toMatch(/^\s+fail-fast: false$/m);
    expect(workflow).toMatch(
      /^concurrency:\n {2}group: \$\{\{ inputs\.coverage_from != '' && format\('mutation-coverage-\{0\}', github\.run_id\) \|\| 'mutation-baseline' \}\}\n {2}cancel-in-progress: false$/m,
    );
  });

  it("refreshes the coverage map alone without mutating, so it need not queue behind a night", () => {
    // The coverage-map run's own group skips the queue only because it
    // starts no chunk: the plan job skips them for coverage_from.
    expect(workflow).toContain(
      "if: ${{ !cancelled() && (needs.plan.outputs.skip != 'true' || inputs.coverage_from != '') }}",
    );
    expect(workflow).toMatch(
      /COVERAGE_FROM: \$\{\{ inputs\.coverage_from \}\}/,
    );
    // The map script imports Stryker, so its job installs dependencies first.
    const job = workflow.slice(workflow.indexOf("\n  coverage-map:"));
    expect(job.indexOf("run: npm ci")).toBeGreaterThan(0);
    expect(job.indexOf("run: npm ci")).toBeLessThan(
      job.indexOf("node stryker/coverage-map.mjs"),
    );
  });

  it("runs each chunk the plan job lists, with the baseline config", () => {
    expect(workflow).toContain("fromJSON(needs.plan.outputs.chunks)");
    expect(workflow).toContain("MUTATION_CHUNK: ${{ matrix.chunk }}");
    expect(workflow).toContain("stryker/baseline.config.mjs");
  });

  it("gives the plan and every chunk the same chosen files and budget", () => {
    for (const name of ["MUTATION_FILES", "MUTATION_BUDGET"])
      expect(workflow.match(new RegExp(`^ +${name}: `, "gm"))).toHaveLength(2);
    expect(workflow).toContain("MUTATION_FILES: ${{ inputs.mutate }}");
    expect(workflow).toContain("MUTATION_BUDGET: ${{ inputs.budget }}");
  });

  it("gives every chunk the night the plan packed, not the day it starts on", () => {
    expect(workflow).toContain("night: ${{ steps.chunks.outputs.night }}");
    expect(workflow).toContain(
      "MUTATION_NIGHT: ${{ needs.plan.outputs.night }}",
    );
    expect(workflow).toContain('night="${INPUT:-$(date -u +%w)}"');
  });

  it("runs every night off the hour, where GitHub queues scheduled runs least", () => {
    const crons = [...workflow.matchAll(/^\s+- cron: "([^"]+)"/gm)].map(
      (m) => m[1]!,
    );
    for (const cron of crons)
      expect(cron).toMatch(/^([1-9]|[1-5]\d) \d+ \* \* \*$/);
  });

  it("backs the nightly time up with a second, and runs only the first scheduled run queued on a day", () => {
    const hours = [...workflow.matchAll(/^\s+- cron: "\d+ (\d+) /gm)].map((m) =>
      Number(m[1]),
    );
    expect(hours).toHaveLength(2);
    expect(Math.abs(hours[0]! - hours[1]!)).toBeGreaterThanOrEqual(8);
    expect(workflow).toContain('night=$(date -u -d "$queued" +%w)');
    expect(workflow).toContain("if: ${{ needs.plan.outputs.skip != 'true' }}");
    expect(workflow).toContain(
      "if: ${{ !cancelled() && needs.plan.outputs.skip != 'true' }}",
    );
  });
});

describe("the nightly run's plan", () => {
  /** The shell script of the plan job's "Chunks this run covers" step. */
  const script = /id: chunks\n[\s\S]*?\n {8}run: \|\n((?: {10}.*\n|\n)+)/
    .exec(workflow)![1]!
    .replace(/^ {10}/gm, "");

  /**
   * Whether the plan step of a scheduled run queued on 2026-12-15 at 13:50
   * runs nothing, given that day's runs and the jobs of each. `gh` is a
   * stand-in that answers from these with the step's own `--jq` filter.
   */
  function skips(
    runs: { id: number; created_at: string; conclusion: string | null }[],
    jobs: Record<number, { name: string; conclusion: string | null }[]> = {},
  ): boolean {
    const dir = mkdtempSync(join(tmpdir(), "baseline-plan-"));
    try {
      const answer = (path: string, body: unknown) =>
        writeFileSync(join(dir, path), JSON.stringify(body));
      answer("run.json", { created_at: "2026-12-15T13:50:00Z" });
      answer("runs.json", { workflow_runs: runs });
      for (const { id } of runs)
        answer(`jobs-${id}.json`, { jobs: jobs[id] ?? [] });
      writeFileSync(
        join(dir, "gh"),
        [
          "#!/usr/bin/env bash",
          'for arg in "$@"; do',
          '  case "$arg" in',
          '    */runs/*/jobs*) id=${arg%/jobs*}; file="jobs-${id##*/}.json" ;;',
          "    */actions/runs/*) file=run.json ;;",
          "    */workflows/*/runs*) file=runs.json ;;",
          "  esac",
          "done",
          'exec jq -r "${@: -1}" "$(dirname "$0")/$file"',
          "",
        ].join("\n"),
        { mode: 0o755 },
      );
      writeFileSync(join(dir, "output"), "");
      execFileSync("bash", ["-e", "-c", script], {
        env: {
          ...process.env,
          PATH: `${dir}:${process.env.PATH}`,
          GITHUB_OUTPUT: join(dir, "output"),
          EVENT: "schedule",
          REPO: "o/r",
          RUN_ID: "9",
          INPUT: "",
          MUTATION_FILES: "",
          MUTATION_BUDGET: "",
          COVERAGE_FROM: "",
        },
        stdio: "pipe",
      });
      const output = readFileSync(join(dir, "output"), "utf8");
      if (output.includes("skip=true")) return true;
      // Tuesday's chunks.
      expect(output).toContain("night=2");
      return false;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const early = "2026-12-15T01:20:00Z";
  const self = {
    id: 9,
    created_at: "2026-12-15T13:50:00Z",
    conclusion: null,
  };

  it("runs the night when no earlier run that day did", () => {
    expect(skips([self])).toBe(false);
  });

  it("runs nothing after a run that finished, well or badly", () => {
    for (const conclusion of ["success", "failure"])
      expect(skips([self, { id: 1, created_at: early, conclusion }])).toBe(
        true,
      );
  });

  it("runs nothing after a run GitHub calls cancelled because one chunk hit the 6-hour limit", () => {
    expect(
      skips([self, { id: 1, created_at: early, conclusion: "cancelled" }], {
        1: [
          { name: "plan", conclusion: "success" },
          { name: "chunk 1", conclusion: "cancelled" },
          { name: "chunk 2", conclusion: "success" },
        ],
      }),
    ).toBe(true);
  });

  it("runs the night after a run cancelled before any chunk finished", () => {
    const cancelled = { id: 1, created_at: early, conclusion: "cancelled" };
    expect(skips([self, cancelled])).toBe(false);
    expect(
      skips([self, cancelled], {
        1: [
          { name: "plan", conclusion: "success" },
          { name: "chunk 1", conclusion: "cancelled" },
        ],
      }),
    ).toBe(false);
  });
});

describe("mutation baseline report", () => {
  const mutant = (status: string, line: number) => ({
    mutatorName: "StringLiteral",
    replacement: '""',
    status,
    location: { start: { line, column: 1 } },
  });
  const scores = fileScores([
    {
      files: {
        "src/state/rez/rez.ts": {
          mutants: [
            mutant("Killed", 3),
            mutant("Survived", 9),
            {
              ...mutant("Timeout", 4),
              statusReason: "Hit limit reached (501/500)",
            },
            mutant("Timeout", 6),
            mutant("NoCoverage", 2),
          ],
        },
      },
    },
    {
      files: {
        "/home/runner/work/x/src/effects/misc/thing.ts": {
          mutants: [mutant("Killed", 1)],
        },
      },
    },
  ]);

  it("owns a file by its Phase 3 area, or else by its folder", () => {
    expect(ownerOf("src/state/rez/rez.ts")).toBe("7. Rez and derez");
    expect(ownerOf("src/effects/misc/thing.ts")).toBe("src/effects/misc/");
  });

  it("counts a timeout as killed only at the loop limit, and lists open mutants by line", () => {
    const rez = scores.find((s) => s.file === "src/state/rez/rez.ts")!;
    expect([
      rez.mutants,
      rez.killed,
      rez.survived,
      rez.timedOut,
      rez.noCoverage,
    ]).toEqual([5, 2, 1, 1, 1]);
    expect(rez.open.map((m) => m.location.start.line)).toEqual([2, 6, 9]);
    expect(scores.map((s) => s.file)).toContain("src/effects/misc/thing.ts");
  });

  it("counts a mutant two runs both report once, as the later run has it", () => {
    const [merged] = fileScores([
      {
        files: { "src/state/rez/rez.ts": { mutants: [mutant("Survived", 9)] } },
      },
      {
        files: {
          "src/state/rez/rez.ts": {
            mutants: [mutant("Killed", 9), mutant("Killed", 10)],
          },
        },
      },
    ]);
    expect([merged!.mutants, merged!.killed, merged!.survived]).toEqual([
      2, 2, 0,
    ]);
  });

  it("keeps only the fields the scores use from each mutant, not its test lists", () => {
    const [kept] = fileScores([
      {
        files: {
          "src/state/rez/rez.ts": {
            mutants: [
              {
                ...mutant("Survived", 9),
                coveredBy: ["t1", "t2"],
                killedBy: [],
              } as ReturnType<typeof mutant>,
            ],
          },
        },
      },
    ]);
    expect(Object.keys(kept!.open[0]!).sort()).toEqual([
      "location",
      "mutatorName",
      "replacement",
      "status",
    ]);
  });

  it("reports the whole engine and each area, and lists each open mutant", () => {
    const report = baselineReport(scores, 2);
    expect(report).toContain(
      "| **Whole engine** | 6 | 3 | 1 | 1 | 1 | 50.0% |",
    );
    expect(report).toContain(
      "| 7. Rez and derez | 5 | 2 | 1 | 1 | 1 | 40.0% |",
    );
    const survivors = survivorList(scores);
    expect(survivors).toContain("- line 2: StringLiteral (no test runs it)");
    expect(survivors).toContain("- line 6: StringLiteral (timed out)");
    expect(survivors).toContain("- line 9: StringLiteral survived");
    expect(survivors).not.toContain("src/effects/misc/");
    expect(report).not.toContain("No report from");
    expect(baselineReport(scores, 2, [5, 9])).toContain(
      "**No report from chunk(s) 5, 9: their files are left out.",
    );
    expect(report).not.toContain("span a line");
    expect(baselineReport(scores, 2, [], 7)).toContain(
      "7 mutant(s) span a line where a heavy file is cut into pieces",
    );
  });

  it("adds up the pieces of a cut file from different chunks", () => {
    const pieces = fileScores([
      {
        files: {
          "src/state/rez/rez.ts": { mutants: [mutant("Survived", 50)] },
        },
      },
      {
        files: {
          "src/state/rez/rez.ts": {
            mutants: [mutant("Killed", 3), mutant("NoCoverage", 2)],
          },
        },
      },
    ]);
    expect(pieces).toHaveLength(1);
    const [rez] = pieces;
    expect([rez!.mutants, rez!.killed, rez!.survived, rez!.noCoverage]).toEqual(
      [3, 1, 1, 1],
    );
    expect(rez!.open.map((m) => m.location.start.line)).toEqual([2, 50]);
  });
});
