/**
 * Refresh the pull request coverage map (TL-test-speed-2) from baseline
 * chunk reports: each src file they mutated gets the test files that covered
 * it, measured at `commit`; every other file keeps what the map had.
 *
 *   node stryker/coverage-map.mjs <map.json> <commit> <report folder>...
 *
 * The nightly `report` job runs it on its night's chunks, with the map the
 * Actions cache kept, and caches the result for pull requests
 * (stryker/pr-run.mjs). It reads reports one at a time: a night's are
 * gigabytes.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { readReports } from "./baseline-costs.mjs";
import { mergeCoverageMap } from "./pr-plan.mjs";

const [mapFile, commit, ...folders] = process.argv.slice(2);
if (!mapFile || !commit || folders.length === 0) {
  console.error(
    "Usage: node stryker/coverage-map.mjs <map.json> <commit> <report folder>...",
  );
  process.exit(2);
}
const previous = existsSync(mapFile)
  ? JSON.parse(readFileSync(mapFile, "utf8"))
  : undefined;
const reports = (function* () {
  for (const folder of folders) yield* readReports(folder);
})();
const map = mergeCoverageMap(previous, reports, commit);
writeFileSync(mapFile, `${JSON.stringify(map, null, 1)}\n`);
const before = Object.keys(previous?.files ?? {}).length;
console.log(
  `Coverage map: ${Object.keys(map.files).length} src file(s), ${before} before.`,
);
