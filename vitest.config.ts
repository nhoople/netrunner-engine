import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { abilityFireHooks } from "./tests/setup/ability-fire-hooks.js";

export default defineConfig({
  // Hooks evalEffect, applyChooseCard and collectCandidateActions where they
  // are defined, for the ability fire recorder (tests/setup/ability-fire.ts,
  // CR audit tool 1.18). The files in src/ do not change.
  plugins: [abilityFireHooks(fileURLToPath(new URL(".", import.meta.url)))],
  test: {
    include: ["tests/**/*.test.ts"],
    // Quarantined jnet ports run through vitest.jnet.config.ts (`npm run test:jnet`).
    exclude: ["**/node_modules/**", "**/dist/**", "tests/jnet/**"],
    // Checks state invariants after every applyAction against a shrink-only
    // baseline (tests/baselines/invariants.json).
    // Records which card abilities resolve (tests/setup/ability-fire.ts,
    // CR audit tool 1.18).
    setupFiles: [
      "tests/setup/ability-fire.ts",
      "tests/setup/invariants.ts",
      // Off unless LEGALITY_AGREEMENT_OUT is set (scripts/legality-agreement.mjs).
      "tests/setup/legality-agreement.ts",
      // Fails a test file that reads src/ as text and that Stryker does not
      // leave out (stryker/areas.mjs, strykerSkipsTest).
      "tests/setup/source-reads.ts",
    ],
  },
});
