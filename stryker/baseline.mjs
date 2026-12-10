/**
 * The whole-engine mutation baseline (TL-test-speed): every file in src/,
 * split into BASELINE_CHUNKS chunks of about the same size, one CI job each
 * (.github/workflows/mutation-baseline.yml, at most 12 at once). A chunk
 * runs Stryker with stryker/baseline.config.mjs against every test that runs
 * the engine (prTestFiles in stryker/areas.mjs), and the `report` job merges
 * the chunks' reports by owning area (scripts/mutation-baseline.ts).
 *
 * If a whole run takes over a day, the weekly run covers one quarter of the
 * chunks (chunk % 4) instead, turning by week (Nathaniel, 2026-12-10).
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export const BASELINE_CHUNKS = 60;
export const BASELINE_QUARTERS = 4;

/** Every TypeScript file in src/, relative to the repo root, sorted. */
export function baselineFiles() {
  return readdirSync(join(root, "src"), { recursive: true })
    .map((file) => `src/${file.split("\\").join("/")}`)
    .filter((rel) => rel.endsWith(".ts") && !rel.endsWith(".d.ts"))
    .sort();
}

/** Lines that are not blank, a comment line or an import: a rough mutant count. */
function weight(rel) {
  return readFileSync(join(root, rel), "utf8")
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      return (
        t !== "" &&
        !t.startsWith("//") &&
        !t.startsWith("*") &&
        !t.startsWith("/*") &&
        !t.startsWith("import ")
      );
    }).length;
}

/**
 * The files split into `count` chunks of about the same weight: the
 * heaviest file first, each into the lightest chunk so far. Each chunk's
 * files are sorted. The same files give the same chunks.
 */
export function baselineChunks(
  count = BASELINE_CHUNKS,
  files = baselineFiles(),
) {
  const weighed = files
    .map((rel) => ({ rel, weight: weight(rel) }))
    .sort((a, b) => b.weight - a.weight || (a.rel < b.rel ? -1 : 1));
  const chunks = Array.from({ length: count }, () => ({
    files: [],
    weight: 0,
  }));
  for (const file of weighed) {
    let lightest = chunks[0];
    for (const chunk of chunks)
      if (chunk.weight < lightest.weight) lightest = chunk;
    lightest.files.push(file.rel);
    lightest.weight += file.weight;
  }
  return chunks.map((c) => c.files.sort());
}

/**
 * The chunk numbers a run covers: every chunk for "all", or one quarter's
 * (chunk % 4 === quarter).
 */
export function baselineRunChunks(quarter = "all", count = BASELINE_CHUNKS) {
  const all = Array.from({ length: count }, (_, i) => i);
  if (quarter === "all") return all;
  const q = Number(quarter);
  if (!Number.isInteger(q) || q < 0 || q >= BASELINE_QUARTERS)
    throw new Error(
      `quarter must be "all" or 0 to ${BASELINE_QUARTERS - 1}, not "${quarter}"`,
    );
  return all.filter((i) => i % BASELINE_QUARTERS === q);
}
