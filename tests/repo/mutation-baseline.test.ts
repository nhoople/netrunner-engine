/**
 * The whole-engine mutation baseline (TL-test-speed): its chunks
 * (stryker/baseline.mjs), its workflow (.github/workflows/mutation-baseline.yml)
 * and the merge of its chunk reports (scripts/mutation-baseline.ts).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BASELINE_BUDGET_MINUTES,
  baselineChunks,
  baselineCosts,
  baselineFiles,
  baselineRunChunks,
  type BaselineCosts,
} from "../../stryker/baseline.mjs";
import { cutFile } from "../../stryker/baseline-costs.mjs";
import {
  baselineReport,
  fileScores,
  ownerOf,
  survivorList,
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

  it("never gives one chunk two pieces of a file, which Stryker cannot take", () => {
    for (const chunk of chunks) {
      const files = chunk.map((m) => entry(m).file);
      expect(new Set(files).size).toBe(files.length);
    }
  });

  it("gives the same chunks each time", () => {
    expect(baselineChunks()).toEqual(chunks);
  });

  it("keeps a chunk with its setup well inside GitHub's 6-hour job limit", () => {
    // About 15 minutes a job go to installing, fetching data and Stryker's
    // first run of every test before any mutant.
    expect(BASELINE_BUDGET_MINUTES + 15).toBeLessThanOrEqual(180);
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
    // Three pieces of one file need three chunks.
    expect(packed).toHaveLength(3);
  });

  it("splits a run into four quarters that cover every chunk once", () => {
    const quarters = [0, 1, 2, 3].map((q) => baselineRunChunks(String(q)));
    expect(quarters.flat().sort((a, b) => a - b)).toEqual(
      baselineRunChunks("all"),
    );
    const sizes = quarters.map((q) => q.length);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    expect(() => baselineRunChunks("4")).toThrow(/quarter must be/);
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

  it("leaves a light file whole", () => {
    expect(cutFile([[1, 2]], 30, 60)).toEqual({
      pieces: [[1, 30]],
      crossing: 0,
    });
  });
});

describe("mutation baseline workflow", () => {
  it("runs at most 12 chunks at once, never stopping the others on a failure", () => {
    expect(workflow).toMatch(/^\s+max-parallel: 12$/m);
    expect(workflow).toMatch(/^\s+fail-fast: false$/m);
    expect(workflow).toMatch(
      /^concurrency:\n {2}group: mutation-baseline\n {2}cancel-in-progress: false$/m,
    );
  });

  it("runs each chunk the plan job lists, with the baseline config", () => {
    expect(workflow).toContain("fromJSON(needs.plan.outputs.chunks)");
    expect(workflow).toContain("MUTATION_CHUNK: ${{ matrix.chunk }}");
    expect(workflow).toContain("stryker/baseline.config.mjs");
  });

  it("runs on Saturdays off the hour, where GitHub queues scheduled runs least", () => {
    expect(workflow).toMatch(/^\s+- cron: "([1-9]|[1-5]\d) \d+ \* \* 6"/m);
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
            mutant("Timeout", 4),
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

  it("counts a timeout as killed, and lists survivors by line", () => {
    const rez = scores.find((s) => s.file === "src/state/rez/rez.ts")!;
    expect([rez.mutants, rez.killed, rez.survived, rez.noCoverage]).toEqual([
      4, 2, 1, 1,
    ]);
    expect(rez.open.map((m) => m.location.start.line)).toEqual([2, 9]);
    expect(scores.map((s) => s.file)).toContain("src/effects/misc/thing.ts");
  });

  it("reports the whole engine and each area, and lists each open mutant", () => {
    const report = baselineReport(scores, 2);
    expect(report).toContain("| **Whole engine** | 5 | 3 | 1 | 1 | 60.0% |");
    expect(report).toContain("| 7. Rez and derez | 4 | 2 | 1 | 1 | 50.0% |");
    const survivors = survivorList(scores);
    expect(survivors).toContain("- line 2: StringLiteral (no test runs it)");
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
