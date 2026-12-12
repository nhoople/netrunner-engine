/**
 * The cost table the whole-engine mutation baseline packs its chunks by
 * (stryker/baseline-costs.json; stryker/baseline.mjs). After a complete
 * baseline run, refresh it from the run's chunk reports:
 *
 *   node stryker/baseline-costs.mjs <folder of baseline-*.json> <run id>
 *
 * A file's minutes are its mutants' test time from the reports ÷ Stryker's
 * concurrency, times OVERHEAD. A file over PIECE_MINUTES is cut by line into
 * pieces of about PIECE_MINUTES. Stryker mutates only a node that lies wholly
 * inside a line range, so a node that crosses a cut (a whole function body, a
 * large object) is left out of every piece; each cut goes where the fewest
 * mutants cross it, near its share of the file's mutants, and `crossing`
 * counts the ones left out.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Instrumenter } from "@stryker-mutator/instrumenter";
import { format, resolveConfig } from "prettier";
import { baselineFiles } from "./baseline.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A piece's aim, in minutes of mutation testing. */
export const PIECE_MINUTES = 60;
/** Stryker's concurrency in stryker/base.mjs: test minutes ÷ this ≈ elapsed minutes. */
const CONCURRENCY = 4;
/**
 * Elapsed time over test time ÷ CONCURRENCY. In run 48602091576 a finished
 * chunk's mutation time in its log was 1.04 to 1.3 times its mutants' summed
 * test time ÷ 4.
 */
const OVERHEAD = 1.15;

/**
 * Where to cut a file whose mutants span `spans` ([first line, last line],
 * 1-based) and which takes `minutes`: each piece's first line and minutes,
 * and how many mutants cross a cut.
 */
export function cutFile(spans, minutes, pieceMinutes = PIECE_MINUTES) {
  const count = Math.ceil(minutes / pieceMinutes);
  if (count <= 1 || spans.length < count)
    return { pieces: [[1, minutes]], crossing: 0 };
  const starts = spans.map(([s]) => s).sort((a, b) => a - b);
  /** Mutants a cut before `line` leaves out: those that start before it and end on or after it. */
  const crossingAt = (line) =>
    spans.filter(([s, e]) => s < line && e >= line).length;
  const cuts = [];
  let crossing = 0;
  for (let j = 1; j < count; j++) {
    const aim = (j * starts.length) / count;
    const lo = Math.floor(aim - starts.length / count / 4);
    const hi = Math.floor(aim + starts.length / count / 4);
    let best;
    for (let i = Math.max(lo, 0); i <= hi && i < starts.length; i++) {
      const line = starts[i];
      if (line <= (cuts.at(-1) ?? 1)) continue;
      const c = crossingAt(line);
      if (
        !best ||
        c < best.c ||
        (c === best.c && Math.abs(i - aim) < Math.abs(best.i - aim))
      )
        best = { line, c, i };
    }
    if (!best) continue;
    cuts.push(best.line);
    crossing += best.c;
  }
  const bounds = [1, ...cuts, Infinity];
  const pieces =
    cuts.length === 0
      ? [[1, minutes]]
      : bounds.slice(0, -1).map((from, k) => {
          const n = starts.filter((s) => s >= from && s < bounds[k + 1]).length;
          return [from, round((minutes * n) / starts.length)];
        });
  return { pieces, crossing };
}

const round = (m) => Math.round(m * 10) / 10;

/** Each file's mutants as [first line, last line], 1-based, as Stryker places them. */
export async function mutantSpans(files) {
  const quiet = () => false;
  const log = {
    isTraceEnabled: quiet,
    isDebugEnabled: quiet,
    isInfoEnabled: quiet,
    isWarnEnabled: () => true,
    isErrorEnabled: () => true,
    isFatalEnabled: () => true,
    trace() {},
    debug() {},
    info() {},
    warn: console.warn,
    error: console.error,
    fatal: console.error,
  };
  const instrumenter = new Instrumenter(log);
  const out = {};
  for (const rel of files) {
    const { mutants } = await instrumenter.instrument(
      [
        {
          name: rel,
          content: readFileSync(join(root, rel), "utf8"),
          mutate: true,
        },
      ],
      { plugins: null, excludedMutations: [], ignorers: [], noHeader: false },
    );
    out[rel] = mutants.map((m) => [
      m.location.start.line + 1,
      m.location.end.line + 1,
    ]);
  }
  return out;
}

/** The table: `minutes` per file a report covered, and `pieces` ([first line, minutes]) for a file that is cut. */
export async function costTable(minutesByFile, source) {
  const files = baselineFiles();
  const spans = await mutantSpans(files);
  const table = { source, pieceMinutes: PIECE_MINUTES, files: {} };
  for (const rel of files) {
    // A file no report covered (its chunk failed) stays out of the table, so
    // baselineChunks prices it by weight rather than as free.
    if (!(rel in minutesByFile)) continue;
    const minutes = round(minutesByFile[rel]);
    const { pieces, crossing } = cutFile(spans[rel], minutes);
    table.files[rel] =
      pieces.length > 1 ? { minutes, pieces, crossing } : { minutes };
  }
  return table;
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const [dir, run] = process.argv.slice(2);
  if (!dir || !run) {
    console.error(
      "usage: node stryker/baseline-costs.mjs <folder of baseline-*.json> <run id>",
    );
    process.exit(1);
  }
  const minutes = {};
  for (const f of readdirSync(dir, { recursive: true }).map(String)) {
    if (!/(^|\/)baseline-\d+\.json$/.test(f)) continue;
    const report = JSON.parse(readFileSync(join(dir, f), "utf8"));
    for (const [raw, { mutants }] of Object.entries(report.files)) {
      const rel = raw
        .split("\\")
        .join("/")
        .replace(/^.*?(?=src\/)/, "");
      const ms = mutants.reduce((t, m) => t + (m.duration ?? 0), 0);
      minutes[rel] =
        (minutes[rel] ?? 0) + (ms / 60000 / CONCURRENCY) * OVERHEAD;
    }
  }
  const table = await costTable(
    minutes,
    `baseline run ${run}: each file's mutant test time ÷ ${CONCURRENCY} × ${OVERHEAD}`,
  );
  const out = join(root, "stryker/baseline-costs.json");
  writeFileSync(
    out,
    await format(JSON.stringify(table), {
      ...(await resolveConfig(out)),
      filepath: out,
    }),
  );
}
