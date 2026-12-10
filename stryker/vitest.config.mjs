/**
 * Vitest config used only under Stryker. It narrows the suite to the tests
 * of the area named in STRYKER_AREA (set by stryker/base.mjs), or to every
 * test that runs the engine for a pull request run (STRYKER_AREA=pr) or a
 * chunk of the whole-engine baseline (STRYKER_AREA=baseline-<chunk>).
 */
import { defineConfig } from "vitest/config";
import { prTestFiles, testFilesFor } from "./areas.mjs";

const area = process.env.STRYKER_AREA;
if (!area)
  throw new Error(
    "STRYKER_AREA is not set; run through `npm run mutate:<area>` or `npm run mutate:pr`",
  );

export default defineConfig({
  test: {
    include:
      area === "pr" || area.startsWith("baseline-")
        ? prTestFiles()
        : testFilesFor(area),
    exclude: ["**/node_modules/**", "**/dist/**", "tests/jnet/**"],
    setupFiles: ["tests/setup/invariants.ts"],
  },
});
