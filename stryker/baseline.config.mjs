/**
 * Stryker config for one chunk of the whole-engine mutation baseline
 * (stryker/baseline.mjs; .github/workflows/mutation-baseline.yml):
 *
 *   MUTATION_CHUNK=7 npx stryker run stryker/baseline.config.mjs
 *
 * It reports and fails on nothing: survivors go to their owning areas.
 */
import { baselineChunks } from "./baseline.mjs";
import { strykerConfig } from "./base.mjs";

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
  thresholds: { high: 90, low: 70, break: null },
};
