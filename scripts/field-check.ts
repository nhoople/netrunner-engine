/**
 * The field check (TL-gate-fixes): which settings of a choice no test checks.
 * For each choice a pull request opens or moves, it changes one setting at a
 * time (the cards offered, the count, who chooses, whether they may decline,
 * the prompt and labels, where a card goes and which way it faces), runs the
 * tests that open the choice, and lists each change that no test catches.
 *
 *   npx tsx scripts/field-check.ts                    the choices changed since origin/master
 *   npx tsx scripts/field-check.ts --all              every choice in src/
 *   npx tsx scripts/field-check.ts --files src/a.ts   every choice in these files
 *
 * More options: `--base <ref>`, `--tests <file>...` (only these test files),
 * `--budget <seconds>` (how long one test may be repeated; default 30).
 * Exits 1 when a change is uncaught or unsettled. Writes
 * `reports/field-check.md`. How it works and what it cannot see:
 * docs/field-check.md.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { strykerSkipsTest } from "../stryker/areas.mjs";
import type { Line } from "./field-check/runner.js";
import {
  changedPlaces,
  changedSites,
  sitesIn,
  type Site,
} from "./field-check/sites.js";

const { values } = parseArgs({
  options: {
    all: { type: "boolean" },
    base: { type: "string", default: "origin/master" },
    files: { type: "string", multiple: true },
    tests: { type: "string", multiple: true },
    budget: { type: "string", default: "30" },
  },
});

/** Every file under `dir`, as a path from the working folder. */
const filesIn = (dir: string, end: string) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((f) => `${dir}/${f.split("\\").join("/")}`)
    .filter((f) => f.endsWith(end))
    .sort();

function choicesToCheck(): Site[] {
  if (values.all || values.files)
    return (values.files ?? filesIn("src", ".ts")).flatMap((file) =>
      sitesIn(file, readFileSync(file, "utf8")),
    );
  const diff = execFileSync(
    "git",
    [
      "diff",
      "-U0",
      "--no-ext-diff",
      "--dst-prefix=b/",
      // A moved file is all new, so each choice in it moved.
      "--no-renames",
      "--diff-filter=d",
      "--merge-base",
      values.base,
      "--",
      "src",
    ],
    { encoding: "utf8", maxBuffer: 1 << 28 },
  );
  return [...changedPlaces(diff)]
    .filter(([file]) => file.endsWith(".ts"))
    .flatMap(([file, places]) =>
      changedSites(file, readFileSync(file, "utf8"), places),
    );
}

interface Found {
  seen: Set<string>;
  caught: Map<string, string>;
  /** Change → test files that reached it and were not tried against it. */
  untried: Map<string, Set<string>>;
  /** Test file → the changes to choices it opened. */
  byFile: Map<string, Set<string>>;
  /** Tests that failed with nothing changed, and files that did not finish. */
  failed: string[];
}

const sites = choicesToCheck().map((s) => s.id);
if (sites.length === 0) {
  console.log("Field check: no choice to check.");
  process.exit(0);
}
// Left out: the seeded playouts replay saved games, so nearly any change fails
// them without a test of the setting; the card sweep runs every card's effects
// and checks only that none throws.
const CARD_SWEEP = "tests/cards/card-executes.test.ts";
const tests =
  values.tests ??
  filesIn("tests", ".test.ts").filter(
    (f) =>
      !strykerSkipsTest(f) &&
      !f.startsWith("tests/playout/") &&
      f !== CARD_SWEEP,
  );

const out = mkdtempSync(join(tmpdir(), "field-check-"));
mkdirSync(join(out, "caught"));
process.once("exit", () => rmSync(out, { recursive: true, force: true }));

function pass(files: string[], only: string[] | null, budget: number): Found {
  const lines = join(out, "lines");
  rmSync(lines, { recursive: true, force: true });
  mkdirSync(lines);
  // In a file: every choice's changes are too long for an environment variable.
  const settings = join(out, "settings.json");
  writeFileSync(
    settings,
    JSON.stringify({ out, tests: files, sites, only, budget }),
  );
  const run = spawnSync(
    "npx",
    [
      "vitest",
      "run",
      "--config",
      fileURLToPath(new URL("./field-check/vitest.config.ts", import.meta.url)),
    ],
    {
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
      maxBuffer: 1 << 28,
      env: { ...process.env, FIELD_CHECK: settings },
    },
  );
  if (run.error) throw run.error;
  const summary = /^.*Test Files .*$/m.exec(run.stdout)?.[0];
  if (!summary)
    throw new Error(`The tests did not run:\n${run.stdout}${run.stderr}`);
  const found: Found = {
    seen: new Set(),
    caught: new Map(),
    untried: new Map(),
    byFile: new Map(),
    failed: [],
  };
  const add = (map: Map<string, Set<string>>, key: string, value: string) =>
    map.set(key, (map.get(key) ?? new Set()).add(value));
  const byTest = new Map<string, Set<string>>();
  const finished = new Set<string>();
  for (const file of readdirSync(lines))
    for (const text of readFileSync(join(lines, file), "utf8")
      .trim()
      .split("\n")) {
      const line = JSON.parse(text) as Line;
      if ("seen" in line)
        for (const c of line.seen) {
          found.seen.add(c);
          add(found.byFile, line.file, c);
          add(byTest, line.test, c);
        }
      else if ("untried" in line)
        for (const c of line.untried) add(found.untried, c, line.file);
      else {
        finished.add(line.file);
        found.failed.push(...line.failed);
      }
    }
  // What a failed test, or a file whose worker died, says proves nothing.
  for (const test of found.failed)
    for (const c of byTest.get(test) ?? [])
      add(found.untried, c, test.split(" > ")[0]!);
  for (const file of files.filter((f) => !finished.has(f))) {
    found.failed.push(`${file} (did not finish)`);
    for (const c of found.byFile.get(file) ?? []) add(found.untried, c, file);
  }
  const caught = new Set(readdirSync(join(out, "caught")));
  const name = (c: string) => encodeURIComponent(c).replace(/%/g, "_");
  for (const c of found.seen)
    if (caught.has(name(c)))
      found.caught.set(c, readFileSync(join(out, "caught", name(c)), "utf8"));
  for (const c of found.caught.keys()) found.untried.delete(c);
  return found;
}

const budget = Number(values.budget) * 1000;
const first = pass(tests, null, budget);
let unsettled = first.untried;
const caught = new Set(first.caught.keys());
const failed = new Set(first.failed);
if (unsettled.size > 0) {
  // A test that ran out of time tries what is still open, with more of it.
  const files = [...new Set([...unsettled.values()].flatMap((f) => [...f]))];
  console.log(
    `${unsettled.size} changes left open by ${files.length} slow test files: trying those again.`,
  );
  const second = pass(files.sort(), [...unsettled.keys()], budget * 4);
  for (const c of second.caught.keys()) caught.add(c);
  for (const test of second.failed) failed.add(test);
  // Settled only when every file that left it open has now tried it.
  unsettled = new Map(
    [...unsettled].filter(
      ([c, left]) =>
        !caught.has(c) &&
        (second.untried.has(c) ||
          [...left].some((f) => !second.byFile.get(f)?.has(c))),
    ),
  );
}

const uncaught = [...first.seen]
  .filter((c) => !caught.has(c) && !unsettled.has(c))
  .sort();
const opened = new Set([...first.seen].map((c) => c.split(" — ")[0]!));
const never = sites.filter((s) => !opened.has(s));
const list = (items: string[]) =>
  items.map((i) => `- ${i}`).join("\n") || "None.";
const report = `# Field check

${sites.length} choices, ${opened.size} opened by a test; ${first.seen.size} changes tried, ${caught.size} caught.

## No test catches (${uncaught.length})

${list(uncaught)}

## Not settled: a test that opens it was slow, failed, or cannot run twice (${unsettled.size})

${list([...unsettled].map(([c, f]) => `${c}: ${[...f].join(", ")}`).sort())}

## Choices no test opens (${never.length})

${list(never)}

## Tests that failed with nothing changed (${failed.size})

${list([...failed].sort())}
`;
mkdirSync("reports", { recursive: true });
writeFileSync("reports/field-check.md", report);
console.log(report);
process.exitCode =
  uncaught.length + unsettled.size + never.length + failed.size > 0 ? 1 : 0;
