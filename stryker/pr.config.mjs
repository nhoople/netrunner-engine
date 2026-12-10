/**
 * Stryker config for a pull request (TL-test-speed): mutates the lines the
 * PR changes in src/ and the statements that call a function it changed,
 * from the scope scripts/mutation-scope.ts writes, and runs every test that
 * runs the engine (prTestFiles in stryker/areas.mjs).
 *
 *   npx tsx scripts/mutation-scope.ts && npm run mutate:pr
 *
 * Any mutant that survives, or that no test runs, fails the run. A mutant
 * that cannot change behaviour (an equivalent mutant) is turned off where it
 * sits, with the reason: `// Stryker disable next-line <mutator>: <why>`.
 */
import { existsSync, readFileSync } from "node:fs";
import { strykerConfig } from "./base.mjs";

const scopeFile = new URL("../reports/mutation/pr-scope.json", import.meta.url);
// Without a scope (knip loads this file too), the pattern matches no file and
// Stryker stops with "no files to mutate" rather than mutating all of src/.
const scope = existsSync(scopeFile)
  ? JSON.parse(readFileSync(scopeFile, "utf8"))
  : { mutate: ["reports/mutation/pr-scope.json is missing"] };

export default {
  ...strykerConfig("pr", scope.mutate),
  // A change that only touches comments or types has no mutants.
  allowEmpty: existsSync(scopeFile),
  // The first run is every engine test with coverage per test, in one
  // process; Stryker's default limit for it is 5 minutes.
  dryRunTimeoutMinutes: 60,
  thresholds: { high: 100, low: 100, break: 100 },
};
