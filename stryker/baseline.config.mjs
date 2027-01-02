/**
 * Stryker config for one chunk of the whole-engine mutation baseline
 * (stryker/baseline.mjs; .github/workflows/mutation-baseline.yml):
 *
 *   MUTATION_CHUNK=7 npx stryker run stryker/baseline.config.mjs
 *
 * Only that workflow runs it; never run it locally.
 *
 * It reports and fails on nothing: survivors go to their owning areas.
 */
import { baselineChunks } from "./baseline.mjs";
import { strykerConfig } from "./base.mjs";
import { TIMEOUT_FACTOR } from "./caught.mjs";

const chunk = process.env.MUTATION_CHUNK;
// Without a chunk (knip loads this file too), the pattern matches no file and
// Stryker stops with "no files to mutate" rather than mutating all of src/.
const files =
  chunk === undefined
    ? ["MUTATION_CHUNK is not set"]
    : baselineChunks()[Number(chunk)];
if (!files) throw new Error(`No baseline chunk ${chunk}`);

export default {
  ...strykerConfig(`baseline-${chunk ?? "none"}`, files),
  // The first run is every engine test with coverage per test, in one
  // process; Stryker's default limit for it is 5 minutes.
  dryRunTimeoutMinutes: 60,
  // Stryker waits for a mutant TIMEOUT_FACTOR × its tests' time + timeoutMS
  // + the first test run's overhead (5 to 6 minutes on CI) before it calls it
  // a timeout, so 30 seconds more is waste.
  timeoutFactor: TIMEOUT_FACTOR,
  timeoutMS: 5000,
  // A static mutant (code that runs once, when a module loads) has no
  // per-test coverage, so Stryker runs every engine test against it: in run
  // 49795742672 they were a sixth of chunk 22's mutants and over half its
  // time. The nightly run leaves them out, and its scores say so
  // (TL-test-speed-2; Nathaniel, 2026-12-16). A static mutant that tests
  // also cover on their own still runs, against those tests.
  ignoreStatic: true,
  thresholds: { high: 90, low: 70, break: null },
};
