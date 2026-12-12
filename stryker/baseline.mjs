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
 * A run can take a chosen set instead (the workflow's `mutate` input, read
 * here from MUTATION_FILES): src files and line ranges (`src/x.ts:400-650`),
 * such as the chunks of an earlier run that did not report, packed by the
 * same table (and the `budget` input, MUTATION_BUDGET, sets a smaller
 * chunk).
 *
 * If a whole run takes over a day, the weekly run covers one quarter of the
 * chunks (chunk % 4) instead, turning by week (Nathaniel, 2026-12-10).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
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
 * What a run mutates: MUTATION_FILES's entries (space- or comma-separated
 * src files, each whole or as `file:from-to`), or every file in src/.
 */
export function baselineTargets(chosen = process.env.MUTATION_FILES) {
  const files = baselineFiles();
  if (!chosen?.trim()) return files;
  const known = new Set(files);
  const taken = [];
  return chosen
    .trim()
    .split(/[\s,]+/)
    .map((entry) => {
      const m = /^([^:]+?)(?::(\d+)-(\d+))?$/.exec(entry);
      if (!m || !known.has(m[1]) || (m[2] && Number(m[2]) > Number(m[3])))
        throw new Error(
          `"${entry}" is not a file in src/ or a file:from-to range of one`,
        );
      const [from, to] = m[2] ? [Number(m[2]), Number(m[3])] : [1, Infinity];
      if (taken.some((t) => t.rel === m[1] && t.from <= to && from <= t.to))
        throw new Error(`"${entry}" overlaps another entry of ${m[1]}`);
      taken.push({ rel: m[1], from, to });
      return entry;
    });
}

/**
 * A chunk's most minutes: MUTATION_BUDGET (the workflow's `budget` input),
 * or BASELINE_BUDGET_MINUTES. A smaller budget makes smaller pieces of the
 * ranges a run of chosen entries takes, for a re-run of chunks that the
 * table priced too low.
 */
export function baselineBudget(chosen = process.env.MUTATION_BUDGET) {
  if (!chosen?.trim()) return BASELINE_BUDGET_MINUTES;
  const budget = Number(chosen);
  if (!(budget > 0))
    throw new Error(`budget must be minutes above 0, not "${chosen}"`);
  return budget;
}

/**
 * A file's pieces as the table cuts it, each [first line, last line,
 * minutes] (the last piece runs to LAST_LINE).
 */
function tablePieces(rel, cost, rate) {
  if (!cost) return [[1, LAST_LINE, rate * weight(rel)]];
  if (!cost.pieces) return [[1, LAST_LINE, cost.minutes]];
  return cost.pieces.map(([from, minutes], i) => [
    from,
    i + 1 < cost.pieces.length ? cost.pieces[i + 1][0] - 1 : LAST_LINE,
    minutes,
  ]);
}

/**
 * An entry's pieces. A whole file: the table's pieces. A range: one piece,
 * priced by the share of each table piece's lines it covers; a range over
 * `budget` is cut where the table cuts its file.
 */
function entryPieces(entry, costs, rate, budget) {
  const [rel, range] = entry.split(":");
  const table = tablePieces(rel, costs.files[rel], rate);
  const piece = (from, to, minutes) => ({
    rel,
    mutate: from === 1 && to === LAST_LINE ? rel : `${rel}:${from}-${to}`,
    minutes,
  });
  if (!range) return table.map(([from, to, m]) => piece(from, to, m));
  const [from, to] = range.split("-").map(Number);
  const lines = readFileSync(join(root, rel), "utf8").split("\n").length;
  const parts = table
    .map(([a, b, m]) => {
      const lo = Math.max(a, from);
      const hi = Math.min(b, to);
      const span = Math.min(b, lines) - a + 1;
      const share = span > 0 ? (Math.min(hi, lines) - lo + 1) / span : 0;
      return { from: lo, to: hi, minutes: m * Math.max(0, share) };
    })
    .filter((p) => p.from <= p.to);
  const total = parts.reduce((t, p) => t + p.minutes, 0);
  if (total <= budget || parts.length < 2) return [piece(from, to, total)];
  return parts.map((p) => piece(p.from, p.to, p.minutes));
}

/**
 * The entries (baselineTargets) packed into chunks of at most `budget`
 * minutes: the costliest piece first, each into the first chunk it fits
 * that holds no other piece of its file (Stryker takes one range per file).
 * A piece over the budget gets a chunk of its own. Each chunk's entries are
 * sorted. The same entries and costs give the same chunks.
 */
export function baselineChunks(
  files = baselineTargets(),
  costs = baselineCosts(),
  budget = baselineBudget(),
) {
  const known = Object.keys(costs.files).filter((rel) =>
    existsSync(join(root, rel)),
  );
  const knownWeight = known.reduce((t, rel) => t + weight(rel), 0);
  const knownMinutes = known.reduce(
    (t, rel) => t + costs.files[rel].minutes,
    0,
  );
  const rate = knownWeight > 0 ? knownMinutes / knownWeight : 0;
  const pieces = files.flatMap((entry) =>
    entryPieces(entry, costs, rate, budget),
  );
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
