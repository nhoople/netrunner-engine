/**
 * Hand-built state in tests (CR audit tool 1.21).
 *
 * A test that writes a run object or a card's `zone` by hand can set up a
 * state the engine never reaches, and then passes while checking nothing
 * real. Tests set up a run with `startRunAt` and a card's zone with
 * `putCard` or `hostCard` (tests/helpers/setup.ts), which go through the
 * engine's run start and steps (CR 6.1, 6.9) and `moveCard`
 * (CR 4.1.1c, 4.1.2b).
 *
 * tests/baselines/hand-built-state.json holds today's hand-built writes,
 * keyed by file and kind (see tests/repo/hand-built-state.ts for what
 * counts). It may only shrink:
 *   - a count above the baseline fails: use the helpers;
 *   - a count below it fails until the baseline is lowered with
 *       UPDATE_HAND_BUILT_STATE=1 npx vitest run tests/repo/hand-built-state.test.ts
 *     which refuses to raise any count.
 * Each CR audit area converts its own tests' setup and lowers its entries.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  baselineProblems,
  countHandBuilt,
  ROOT,
  scanHandBuiltState,
  type HandBuiltCounts,
} from "./hand-built-state.js";

const BASELINE_PATH = join(ROOT, "tests/baselines/hand-built-state.json");
const REGENERATE =
  "UPDATE_HAND_BUILT_STATE=1 npx vitest run tests/repo/hand-built-state.test.ts";
const SAMPLE = "tests/fixtures/hand-built-state-sample.ts";

type Baseline = { _comment: string; counts: HandBuiltCounts };

function readBaseline(): Baseline {
  return JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Baseline;
}

const found = countHandBuilt(scanHandBuiltState());

if (process.env.UPDATE_HAND_BUILT_STATE) {
  const base = readBaseline();
  const raised = baselineProblems(base.counts, found, REGENERATE).filter(
    (p) => !p.includes("below the baseline"),
  );
  if (raised.length > 0) {
    throw new Error(
      `refusing to raise hand-built state counts:\n- ${raised.join("\n- ")}`,
    );
  }
  writeFileSync(
    BASELINE_PATH,
    JSON.stringify({ ...base, counts: found }, null, 2) + "\n",
  );
}

describe("hand-built state in tests (CR audit tool 1.21)", () => {
  it("sees a run object written by hand as a literal, from a factory and through a cast, and a zone written directly or through Object.assign", () => {
    const sample = scanHandBuiltState(SAMPLE);
    expect(sample.filter((w) => w.kind === "run").map((w) => w.line)).toEqual([
      13, 18, 20,
    ]);
    expect(sample.filter((w) => w.kind === "zone").map((w) => w.line)).toEqual([
      22, 23, 24,
    ]);
  });

  it("a new hand-built run object or zone write fails the check and names the helper to use (CR 6.9, 4.1.1c)", () => {
    const base = readBaseline().counts;
    const added = countHandBuilt(
      scanHandBuiltState(SAMPLE).map((w) => ({
        ...w,
        file: "tests/state/run/new.test.ts",
      })),
    );
    const problems = baselineProblems(base, { ...base, ...added }, REGENERATE);
    expect(problems).toEqual([
      expect.stringMatching(
        /^tests\/state\/run\/new\.test\.ts: run objects written by hand: 3, baseline 0\. Set up the run with startRunAt/,
      ),
      expect.stringMatching(
        /^tests\/state\/run\/new\.test\.ts: direct zone writes: 3, baseline 0\. Put the card with putCard/,
      ),
    ]);
  });

  it("a converted test lowers the baseline: a count below it fails until the baseline is regenerated", () => {
    const base: HandBuiltCounts = { "tests/x.test.ts": { run: 2 } };
    expect(
      baselineProblems(base, { "tests/x.test.ts": { run: 1 } }, REGENERATE),
    ).toEqual([
      `tests/x.test.ts: run 2→1, below the baseline. Lower it with ${REGENERATE}`,
    ]);
  });

  it("the test setup helpers build no state by hand", () => {
    expect(
      Object.keys(found).filter((file) => file.startsWith("tests/helpers/")),
    ).toEqual([]);
  });

  it("no test writes a run object or a zone by hand beyond the baseline", () => {
    expect(baselineProblems(readBaseline().counts, found, REGENERATE)).toEqual(
      [],
    );
  });
});
