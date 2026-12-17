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
 * A whole run takes more than a day, so the scheduled run is nightly and
 * each night mutates a seventh of src/ (baselineNights: MUTATION_NIGHT, 0 for
 * Sunday to 6 for Saturday), so every file runs once a week (Nathaniel,
 * 2026-12-14).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ownerOf } from "./areas.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A chunk's most minutes of mutation testing, about a third of GitHub's 6-hour job limit. */
export const BASELINE_BUDGET_MINUTES = 120;
/** The nightly rotation's nights: every file runs once in this many. */
export const BASELINE_NIGHTS = 7;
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
 * src files, each whole or as `file:from-to`); else one night's files
 * (MUTATION_NIGHT, baselineNights); else every file in src/.
 */
export function baselineTargets(
  chosen = process.env.MUTATION_FILES,
  night = process.env.MUTATION_NIGHT,
) {
  const files = baselineFiles();
  if (!chosen?.trim()) {
    if (!night?.trim() || night === "all") return files;
    const n = Number(night);
    if (!Number.isInteger(n) || n < 0 || n >= BASELINE_NIGHTS)
      throw new Error(
        `night must be "all" or 0 to ${BASELINE_NIGHTS - 1}, not "${night}"`,
      );
    return baselineNights(files)[n];
  }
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

/** The table's mean minutes per weighed line, for a file it has no time for. */
function meanRate(costs) {
  const known = Object.keys(costs.files).filter((rel) =>
    existsSync(join(root, rel)),
  );
  const knownWeight = known.reduce((t, rel) => t + weight(rel), 0);
  const knownMinutes = known.reduce(
    (t, rel) => t + costs.files[rel].minutes,
    0,
  );
  return knownWeight > 0 ? knownMinutes / knownWeight : 0;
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
 * An entry's minutes (a file, or a `file:from-to` range) by the cost table,
 * as baselineChunks prices it: stryker/pr-plan.mjs packs a pull request's
 * scope by it.
 */
export function entryMinutes(entry, costs = baselineCosts()) {
  return entryPieces(entry, costs, meanRate(costs), Infinity).reduce(
    (t, p) => t + p.minutes,
    0,
  );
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
  const rate = meanRate(costs);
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
 * The files of each night of the week (0 for Sunday to `nights` - 1), so
 * the nightly run mutates every file once a week. An owner's files (its area,
 * or its folder: ownerOf in stryker/areas.mjs) stay on one night unless they
 * come to more than a night's share of the minutes; such an owner's files go
 * one by one. The heaviest go first, each to the night with the fewest
 * minutes so far, so the nights come out about even. The same files and
 * costs give the same nights; a cost table refresh can move an owner to
 * another night. Each night's files are sorted.
 */
export function baselineNights(
  files = baselineFiles(),
  costs = baselineCosts(),
  nights = BASELINE_NIGHTS,
) {
  const rate = meanRate(costs);
  const minutesOf = (rel) =>
    tablePieces(rel, costs.files[rel], rate).reduce((t, p) => t + p[2], 0);
  const owners = new Map();
  for (const rel of files) {
    const owner = owners.get(ownerOf(rel)) ?? { files: [], minutes: 0 };
    owner.files.push(rel);
    owner.minutes += minutesOf(rel);
    owners.set(ownerOf(rel), owner);
  }
  const share =
    [...owners.values()].reduce((t, o) => t + o.minutes, 0) / nights;
  const items = [...owners].flatMap(([name, o]) =>
    o.minutes <= share
      ? [{ name, files: o.files, minutes: o.minutes }]
      : o.files.map((rel) => ({
          name: rel,
          files: [rel],
          minutes: minutesOf(rel),
        })),
  );
  items.sort((a, b) => b.minutes - a.minutes || (a.name < b.name ? -1 : 1));
  const out = Array.from({ length: nights }, () => ({ files: [], minutes: 0 }));
  for (const item of items) {
    const night = out.reduce((low, n) => (n.minutes < low.minutes ? n : low));
    night.files.push(...item.files);
    night.minutes += item.minutes;
  }
  return out.map((n) => n.files.sort());
}
