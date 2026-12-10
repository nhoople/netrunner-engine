/**
 * The whole-engine mutation baseline (TL-test-speed): its chunks
 * (stryker/baseline.mjs), its workflow (.github/workflows/mutation-baseline.yml)
 * and the merge of its chunk reports (scripts/mutation-baseline.ts).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BASELINE_CHUNKS,
  baselineChunks,
  baselineFiles,
  baselineRunChunks,
} from "../../stryker/baseline.mjs";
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

describe("mutation baseline chunks", () => {
  const chunks = baselineChunks();

  it("puts every src/ file in exactly one of the chunks", () => {
    expect(chunks).toHaveLength(BASELINE_CHUNKS);
    expect(chunks.flat().sort()).toEqual(baselineFiles());
    expect(chunks.every((c) => c.length > 0)).toBe(true);
  });

  it("gives the same chunks each time", () => {
    expect(baselineChunks()).toEqual(chunks);
  });

  it("splits a run into four quarters that cover every chunk once", () => {
    const quarters = [0, 1, 2, 3].map((q) => baselineRunChunks(String(q)));
    expect(quarters.flat().sort((a, b) => a - b)).toEqual(
      baselineRunChunks("all"),
    );
    expect(quarters.every((q) => q.length === BASELINE_CHUNKS / 4)).toBe(true);
    expect(() => baselineRunChunks("4")).toThrow(/quarter must be/);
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
  });
});
