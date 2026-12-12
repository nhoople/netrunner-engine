/**
 * The source-read guard (tests/setup/source-reads.ts, TL-mutation-baseline):
 * `npm test` fails a test file that reads src/ as text unless Stryker leaves
 * it out (strykerSkipsTest in stryker/areas.mjs), because Stryker rewrites
 * src/ and such a test fails every mutation run's dry run.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  prTestFiles,
  sourceScanTests,
  strykerSkipsTest,
} from "../../stryker/areas.mjs";
import { sourceReadProblem } from "../setup/source-reads.js";

describe("tests that read src/ as text", () => {
  it("vitest.config.ts loads the guard and Stryker's vitest config does not", () => {
    expect(readFileSync("vitest.config.ts", "utf8")).toContain(
      '"tests/setup/source-reads.ts"',
    );
    expect(readFileSync("stryker/vitest.config.mjs", "utf8")).not.toContain(
      "source-reads",
    );
  });

  it("fails a test file outside Stryker's skip list that reads src/", () => {
    expect(
      sourceReadProblem("tests/state/rez/rez.test.ts", [
        "src/state/rez/rez.ts",
      ]),
    ).toMatch(
      /^tests\/state\/rez\/rez\.test\.ts reads src\/ as text \(src\/state\/rez\/rez\.ts\)\..*sourceScanTests in stryker\/areas\.mjs/,
    );
  });

  it("passes a file that reads nothing in src/, and each kind Stryker skips", () => {
    const reads = ["src/index.ts"];
    expect(
      sourceReadProblem("tests/state/rez/rez.test.ts", []),
    ).toBeUndefined();
    for (const file of [
      "tests/state/access/access-procedure-guard.test.ts",
      "tests/repo/src-file-size.test.ts",
      "tests/ability-fire/ability-fire-coverage.test.ts",
      "tests/jnet/anything.test.ts",
    ])
      expect(sourceReadProblem(file, reads)).toBeUndefined();
  });

  it("lists only test files that exist, and Stryker runs none of them", () => {
    const run = new Set(prTestFiles());
    for (const file of sourceScanTests) {
      expect(existsSync(file), file).toBe(true);
      expect(strykerSkipsTest(file), file).toBe(true);
      expect(run.has(file), file).toBe(false);
    }
  });
});
