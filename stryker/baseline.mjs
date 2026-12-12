/**
 * The whole-engine mutation baseline (TL-test-speed): every file in src/,
 * packed into chunks of at most BASELINE_BUDGET_MINUTES of mutation testing,
 * one CI job each (.github/workflows/mutation-baseline.yml, at most 12 at
 * once), so every job ends well inside GitHub's 6-hour limit. A file's cost
 * comes from stryker/baseline-costs.json, measured on a baseline run (a file
 * new since then: its weight at the table's mean minutes per weighed line).
 * A file the table cuts into pieces goes in as line ranges
 * (`src/x.ts:1-120`), so one heavy file spreads over several chunks. A chunk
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

/** A chunk's most minutes of mutation testing, about a third of GitHub's 6-hour job limit. */
export const BASELINE_BUDGET_MINUTES = 120;
export const BASELINE_QUARTERS = 4;
/** Past the last line of any file: a piece's range runs to the file's end. */
const LAST_LINE = 99999;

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

/** stryker/baseline-costs.json: each file's minutes, and its pieces ([first line, minutes]) if it is cut. */
export function baselineCosts() {
  return JSON.parse(
    readFileSync(join(root, "stryker/baseline-costs.json"), "utf8"),
  );
}

/**
 * The files packed into chunks of at most `budget` minutes: the costliest
 * piece first, each into the first chunk it fits that holds no other piece
 * of its file (Stryker takes one range per file). A piece over the budget
 * gets a chunk of its own. Each chunk's entries are sorted. The same files
 * and costs give the same chunks.
 */
export function baselineChunks(
  files = baselineFiles(),
  costs = baselineCosts(),
  budget = BASELINE_BUDGET_MINUTES,
) {
  const known = files.filter((rel) => costs.files[rel]);
  const knownWeight = known.reduce((t, rel) => t + weight(rel), 0);
  const knownMinutes = known.reduce(
    (t, rel) => t + costs.files[rel].minutes,
    0,
  );
  const rate = knownWeight > 0 ? knownMinutes / knownWeight : 0;
  const pieces = files.flatMap((rel) => {
    const cost = costs.files[rel];
    if (!cost) return [{ rel, mutate: rel, minutes: rate * weight(rel) }];
    if (!cost.pieces) return [{ rel, mutate: rel, minutes: cost.minutes }];
    return cost.pieces.map(([from, minutes], i) => ({
      rel,
      mutate: `${rel}:${from}-${i + 1 < cost.pieces.length ? cost.pieces[i + 1][0] - 1 : LAST_LINE}`,
      minutes,
    }));
  });
  pieces.sort(
    (a, b) => b.minutes - a.minutes || (a.mutate < b.mutate ? -1 : 1),
  );
  const chunks = [];
  for (const piece of pieces) {
    let chunk = chunks.find(
      (c) => c.minutes + piece.minutes <= budget && !c.files.has(piece.rel),
    );
    if (!chunk) {
      chunk = { mutate: [], files: new Set(), minutes: 0 };
      chunks.push(chunk);
    }
    chunk.mutate.push(piece.mutate);
    chunk.files.add(piece.rel);
    chunk.minutes += piece.minutes;
  }
  return chunks.map((c) => c.mutate.sort());
}

/**
 * The chunk numbers a run covers: every chunk for "all", or one quarter's
 * (chunk % 4 === quarter).
 */
export function baselineRunChunks(
  quarter = "all",
  count = baselineChunks().length,
) {
  const all = Array.from({ length: count }, (_, i) => i);
  if (quarter === "all") return all;
  const q = Number(quarter);
  if (!Number.isInteger(q) || q < 0 || q >= BASELINE_QUARTERS)
    throw new Error(
      `quarter must be "all" or 0 to ${BASELINE_QUARTERS - 1}, not "${quarter}"`,
    );
  return all.filter((i) => i % BASELINE_QUARTERS === q);
}
