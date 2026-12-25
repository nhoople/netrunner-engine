/**
 * The cost table the whole-engine mutation baseline packs its chunks by
 * (stryker/baseline-costs.json; stryker/baseline.mjs). After a complete
 * baseline run, refresh it from the run's chunk reports (and an earlier
 * run's, for files a re-run covered: the later folder wins per mutant):
 *
 *   node stryker/baseline-costs.mjs "<run ids>" <folder of baseline-*.json>...
 *
 * A chunk that ran out of time leaves no report, so its mutants would cost
 * their file's mean. Name each such chunk's entries and its minutes: those it
 * ran plus those its log says Stryker still expected (`--overran "<entries>=<minutes>"`, once per chunk, before the run ids):
 * its mutants no report priced then share what the chunk's priced ones leave
 * of those minutes (priceOverran).
 *
 * A mutant's minutes are its test time from the reports ÷ Stryker's
 * concurrency, times OVERHEAD (none for a static mutant no test covers on
 * its own: the nightly run leaves those out); a file's minutes are its
 * mutants'. A file over PIECE_MINUTES is cut by line into pieces of about
 * PIECE_MINUTES, by those minutes. Stryker mutates only a node that lies
 * wholly inside a line range, so a node that crosses a cut (a whole function body, a
 * large object) is left out of every piece; each cut goes where the fewest
 * mutants cross it, near its share of the file's minutes, and `crossing`
 * counts the ones left out.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Instrumenter } from "@stryker-mutator/instrumenter";
import { format, resolveConfig } from "prettier";
import { baselineFiles } from "./baseline.mjs";
import { logLines } from "./log-lines.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A piece's aim, in minutes of mutation testing. */
export const PIECE_MINUTES = 60;
/** Stryker's concurrency in stryker/base.mjs: test minutes ÷ this ≈ elapsed minutes. */
const CONCURRENCY = 4;
/**
 * Elapsed time over test time ÷ CONCURRENCY. Over the 387 finished chunks of
 * nine runs (49638198964 to 50659778403), a chunk's job took 18.5 minutes
 * (setup and the first test run, which the budget in stryker/baseline.mjs
 * leaves room for) plus 1.08 times its mutants' summed test time ÷ 4.
 */
const OVERHEAD = 1.08;

/**
 * Where to cut a file whose mutants span `spans` ([first line, last line,
 * cost?], 1-based) and which takes `minutes`: each piece's first line and
 * minutes, and how many mutants cross a cut. A mutant's cost is its share
 * of the file's minutes; without one, every mutant costs the same. Cuts and
 * piece minutes follow cost, so a cluster of slow mutants (a loop's
 * conditions, each a timeout that waits out every test covering it) gets a
 * piece of its own instead of a mutant-count share.
 */
export function cutFile(spans, minutes, pieceMinutes = PIECE_MINUTES) {
  const count = Math.ceil(minutes / pieceMinutes);
  if (count <= 1 || spans.length < count)
    return { pieces: [[1, minutes]], crossing: 0 };
  const sorted = spans
    .map(([s, , cost]) => [s, cost ?? 1])
    .sort((a, b) => a[0] - b[0]);
  const starts = sorted.map(([s]) => s);
  // before[i]: the cost of the mutants before index i.
  const before = [0];
  for (const [, cost] of sorted) before.push(before.at(-1) + cost);
  const total = before.at(-1);
  if (total <= 0) return { pieces: [[1, minutes]], crossing: 0 };
  /** Mutants a cut before `line` leaves out: those that start before it and end on or after it. */
  const crossingAt = (line) =>
    spans.filter(([s, e]) => s < line && e >= line).length;
  const cuts = [];
  let crossing = 0;
  for (let j = 1; j < count; j++) {
    const aim = (j * total) / count;
    const slack = total / count / 4;
    // Near the aim, the cut that the fewest mutants cross; with none near
    // (one slow mutant can outweigh the slack), the nearest cut.
    let best;
    for (let i = 1; i < starts.length; i++) {
      const line = starts[i];
      if (line <= (cuts.at(-1) ?? 1) || starts[i - 1] === line) continue;
      const off = Math.abs(before[i] - aim);
      const c = off <= slack ? crossingAt(line) : Infinity;
      if (!best || c < best.c || (c === best.c && off < best.off))
        best = { line, c, off };
    }
    if (best?.c === Infinity) best.c = crossingAt(best.line);
    if (!best) continue;
    cuts.push(best.line);
    crossing += best.c;
  }
  const bounds = [1, ...cuts, Infinity];
  const pieces =
    cuts.length === 0
      ? [[1, minutes]]
      : bounds.slice(0, -1).map((from, k) => {
          const cost = sorted
            .filter(([s]) => s >= from && s < bounds[k + 1])
            .reduce((t, [, c]) => t + c, 0);
          return [from, round((minutes * cost) / total)];
        });
  return { pieces, crossing };
}

const round = (m) => Math.round(m * 10) / 10;

/**
 * A mutant's identity across runs, from its place (1-based, as Stryker's
 * JSON report gives it), mutator and replacement.
 */
export function mutantKey(m) {
  const { start, end } = m.location;
  return `${start.line}:${start.column}-${end.line}:${end.column} ${m.mutatorName} ${m.replacement ?? ""}`;
}

/**
 * Each file's mutants that Stryker runs (none it ignores), as it places
 * them: their [first line, last line] (1-based), key, and whether their code
 * is outside every function, so runs when the module loads (`atLoad`).
 */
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
    const functions = [];
    // Ignores nothing: Stryker shows an ignorer every node.
    const noteFunctions = {
      shouldIgnore({ node }) {
        if (/Function|Method/.test(node.type) && node.loc)
          functions.push(node.loc);
      },
    };
    const { mutants } = await instrumenter.instrument(
      [
        {
          name: rel,
          content: readFileSync(join(root, rel), "utf8"),
          mutate: true,
        },
      ],
      {
        plugins: null,
        excludedMutations: [],
        ignorers: [noteFunctions, logLines],
        noHeader: false,
        legacyDecorators: true,
      },
    );
    const run = mutants.filter((m) => m.status !== "Ignored");
    out[rel] = run.map((m) => ({
      span: [m.location.start.line + 1, m.location.end.line + 1],
      atLoad: !functions.some((f) => isInside(m.location, f)),
      key: mutantKey({
        ...m,
        location: {
          start: {
            line: m.location.start.line + 1,
            column: m.location.start.column + 1,
          },
          end: {
            line: m.location.end.line + 1,
            column: m.location.end.column + 1,
          },
        },
      }),
    }));
  }
  return out;
}

/** Whether `a` lies inside `b` and is not all of it. Babel counts lines from 1, Stryker's mutants here from 0. */
function isInside(a, b) {
  const from =
    a.start.line + 1 - b.start.line || a.start.column - b.start.column;
  const to = b.end.line - (a.end.line + 1) || b.end.column - a.end.column;
  return from >= 0 && to >= 0 && from + to > 0;
}

/**
 * Prices, in `measured`, the mutants of chunks that ran out of time
 * (`overran`: each chunk's entries, `file` or `file:from-to`, and the
 * minutes it needed): a mutant wholly inside an entry that no report priced
 * gets an equal share of the minutes the entries' priced mutants leave.
 * `spans` are each file's mutants (mutantSpans).
 */
export function priceOverran(measured, spans, overran) {
  for (const { entries, minutes } of overran) {
    let priced = 0;
    const unpriced = [];
    for (const entry of entries) {
      const m = /^([^:]+?)(?::(\d+)-(\d+))?$/.exec(entry);
      if (!m || !spans[m[1]])
        throw new Error(`"${entry}" is not a file in src/ or a range of one`);
      const [from, to] = m[2] ? [Number(m[2]), Number(m[3])] : [1, Infinity];
      const known = (measured[m[1]] ??= new Map());
      for (const { span, key } of spans[m[1]]) {
        if (span[0] < from || span[1] > to) continue;
        if (known.has(key)) priced += known.get(key);
        else unpriced.push([known, key]);
      }
    }
    const each = Math.max(minutes - priced, 0) / unpriced.length;
    for (const [known, key] of unpriced) known.set(key, each);
  }
  return measured;
}

/**
 * The table, from `measured`: each file's mutants' minutes by key, as
 * measuredMinutes gives them. A measured file's minutes are its mutants'
 * minutes, a mutant no report ran (it crosses a cut) at the file's mean; it
 * is cut by those minutes. A file no report covered keeps its entry in
 * `previous` (the table as it was), if it has one, cut by mutant count.
 */
export async function costTable(
  measured,
  source,
  previous = { files: {} },
  overran = [],
) {
  const files = baselineFiles();
  const spans = await mutantSpans(files);
  priceOverran(measured, spans, overran);
  const table = { source, pieceMinutes: PIECE_MINUTES, files: {} };
  for (const rel of files) {
    const known = measured[rel];
    let minutes;
    let costed;
    if (known && known.size > 0) {
      const mean = [...known.values()].reduce((t, m) => t + m, 0) / known.size;
      costed = spans[rel].map(({ span, key }) => [
        ...span,
        known.get(key) ?? mean,
      ]);
      minutes = round(costed.reduce((t, [, , m]) => t + m, 0));
    } else if (previous.files[rel]) {
      minutes = previous.files[rel].minutes;
      costed = spans[rel].map(({ span }) => span);
    } else continue;
    const { pieces, crossing } = cutFile(costed, minutes);
    table.files[rel] =
      pieces.length > 1 ? { minutes, pieces, crossing } : { minutes };
  }
  return table;
}

/**
 * Each file's mutants' minutes by key (mutantKey), from chunk reports read
 * in order: a later report's mutant replaces an earlier one's. A mutant's
 * minutes are its test time from the report ÷ Stryker's concurrency, times
 * OVERHEAD; a timeout's test time is the time Stryker waited for it, and a
 * mutant no test covers costs nothing.
 *
 * A static mutant (code that runs when a module loads) costs nothing only
 * when no test covers it on its own: the nightly run's `ignoreStatic` leaves
 * just those out. One that tests cover too runs like any other, and a loop's
 * is a timeout of 10 to 20 minutes. Priced at nothing, they were over half
 * of the test time of run 50659778403, and chunks packed for two hours ran
 * for up to 18.
 */
export function measuredMinutes(reports) {
  const out = {};
  for (const report of reports)
    for (const [raw, { mutants }] of Object.entries(report.files)) {
      const rel = raw
        .split("\\")
        .join("/")
        .replace(/^.*?(?=src\/)/, "");
      const byKey = (out[rel] ??= new Map());
      for (const m of mutants)
        byKey.set(
          mutantKey(m),
          // A report from before the nightly run left them out has a time
          // for a static mutant no test covers.
          m.static && !m.coveredBy?.length
            ? 0
            : ((m.duration ?? 0) / 60000 / CONCURRENCY) * OVERHEAD,
        );
    }
  return out;
}

/**
 * Every baseline-<n>.json under `dir`, in reportOrder, parsed one at a time: a
 * whole run's reports are gigabytes, more than node's heap holds at once.
 */
export function* readReports(dir) {
  const files = readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => /(^|\/)baseline-\d+\.json$/.test(f))
    .sort(reportOrder);
  for (const f of files) yield JSON.parse(readFileSync(join(dir, f), "utf8"));
}

/**
 * The order chunk reports are read in, the same here and in
 * scripts/mutation-baseline.ts: by folder, then by chunk number. Where two
 * reports have the same mutant, the later one wins.
 */
export function reportOrder(a, b) {
  const folder = (f) => f.slice(0, f.lastIndexOf("/") + 1);
  const chunk = (f) => Number(/(\d+)\.json$/.exec(f)[1]);
  return folder(a) < folder(b)
    ? -1
    : folder(a) > folder(b)
      ? 1
      : chunk(a) - chunk(b);
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const overran = [];
  while (args[0] === "--overran") {
    const m = /^(.+)=(\d+(?:\.\d+)?)$/.exec(args[1] ?? "");
    if (!m) break;
    overran.push({
      entries: m[1].trim().split(/[\s,]+/),
      minutes: Number(m[2]),
    });
    args.splice(0, 2);
  }
  const [runs, ...dirs] = args;
  if (!runs || dirs.length === 0 || runs === "--overran") {
    console.error(
      'usage: node stryker/baseline-costs.mjs [--overran "<entries>=<minutes>"]... <run ids> <folder of baseline-*.json>... (oldest run first)',
    );
    process.exit(1);
  }
  const out = join(root, "stryker/baseline-costs.json");
  const table = await costTable(
    measuredMinutes(dirs.values().flatMap(readReports)),
    `baseline run(s) ${runs}: each mutant's test time ÷ ${CONCURRENCY} × ${OVERHEAD}, the latest run's where several ran it; a file no report covered keeps its minutes from the table before${overran.map((o) => `; the mutants of ${o.entries.join(" ")} share the ${o.minutes} minutes that chunk ran out of time at`).join("")}`,
    JSON.parse(readFileSync(out, "utf8")),
    overran,
  );
  writeFileSync(
    out,
    await format(JSON.stringify(table), {
      ...(await resolveConfig(out)),
      filepath: out,
    }),
  );
}
