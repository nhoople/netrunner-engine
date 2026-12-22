/**
 * Stryker config for a pull request (TL-test-speed): mutates the lines the
 * PR changes in src/ and the statements that call a function it changed,
 * from the scope scripts/mutation-scope.ts writes, and runs every test that
 * runs the engine (prTestFiles in stryker/areas.mjs).
 *
 * In CI, stryker/pr-run.mjs runs it once per shard: MUTATION_SCOPE_FILE names
 * that shard's entries, MUTATION_TESTS (read by stryker/vitest.config.mjs) may
 * narrow the tests, and MUTATION_REUSE=1 lets Stryker reuse the pull
 * request's last results (reports/mutation/pr-incremental.json). Never run
 * it locally: CI's `mutation` job does.
 *
 * Stryker runs every test against a static mutant (code that runs when a
 * module loads), even one that tests also cover on their own. ignoreStatic
 * gives such a mutant its covering tests only, as the nightly run does, and
 * leaves the rest Ignored; pr-run.mjs then runs again with MUTATION_STATIC=1,
 * which tests those, and only those, against every test.
 *
 * Any mutant that survives, or that no test runs, fails the run. A mutant
 * that cannot change behaviour (an equivalent mutant) is turned off where it
 * sits, with the reason: `// Stryker disable next-line <mutator>: <why>`. A
 * plain log line needs none: stryker/log-lines.mjs ignores its mutants.
 */
import { existsSync, readFileSync } from "node:fs";
import { strykerConfig } from "./base.mjs";

const scopePath =
  process.env.MUTATION_SCOPE_FILE ?? "reports/mutation/pr-scope.json";
const scopeFile = new URL(`../${scopePath}`, import.meta.url);
// Without a scope (knip loads this file too), the pattern matches no file and
// Stryker stops with "no files to mutate" rather than mutating all of src/.
const scope = existsSync(scopeFile)
  ? JSON.parse(readFileSync(scopeFile, "utf8"))
  : { mutate: [`${scopePath} is missing`] };

const everyStatic = process.env.MUTATION_STATIC === "1";

export default {
  ...strykerConfig("pr", scope.mutate),
  // A change that only touches comments or types has no mutants.
  allowEmpty: existsSync(scopeFile),
  // The first run is every engine test with coverage per test, in one
  // process; Stryker's default limit for it is 5 minutes.
  dryRunTimeoutMinutes: 60,
  thresholds: { high: 100, low: 100, break: 100 },
  // Each run writes its results; only a run pr-run.mjs lets reuse them
  // (MUTATION_REUSE=1) reads them, and the rest test every mutant (force).
  incremental: true,
  incrementalFile: "reports/mutation/pr-incremental.json",
  force: process.env.MUTATION_REUSE !== "1",
  ignoreStatic: !everyStatic,
  // Stryker's default is 1.5 times the first run's time, which it takes with
  // one process. Four at once are slower: in CI run 50935780770 mutants that
  // survive the whole suite hit that limit, and a timeout counts as caught.
  timeoutFactor: everyStatic ? 4 : 1.5,
};
