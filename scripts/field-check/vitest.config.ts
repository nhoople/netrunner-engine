/** Vitest config of the field check (scripts/field-check.ts): never used by `npm test`. */
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { wrapSites } from "./sites.js";

const here = (file: string) => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig({
  plugins: [
    {
      name: "field-check",
      enforce: "pre",
      transform(code, id) {
        const file = relative(process.cwd(), id.split("?")[0]!);
        return /^src\/.*\.ts$/.test(file) ? wrapSites(file, code) : null;
      },
    },
  ],
  test: {
    root: process.cwd(),
    include: JSON.parse(readFileSync(process.env.FIELD_CHECK!, "utf8")).tests,
    exclude: ["**/node_modules/**"],
    setupFiles: [here("./setup.ts")],
    runner: here("./runner.ts"),
    // Each test runs many times over: the budget bounds it, not the clock.
    testTimeout: 0,
    hookTimeout: 120_000,
    reporters: ["dot"],
    silent: true,
  },
});
