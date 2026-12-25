/**
 * One shard of a pull request's mutation run, in CI (TL-test-speed-2):
 *
 *   MUTATION_SHARD=2/8 node stryker/pr-run.mjs
 *
 * The second number is how many runners CI started. A scope uses some of them
 * (prShards in stryker/pr-plan.mjs); the others stop here with nothing to do.
 *
 * Reads the scope scripts/mutation-scope.ts wrote and runs Stryker
 * (stryker/pr.config.mjs) on this shard's entries (prShard in
 * stryker/pr-plan.mjs). Two things can make the run cheaper, and neither
 * changes its verdict:
 *
 * - COVERAGE_MAP (a file): the shard runs only the tests that covered its
 *   files in the nightly baseline and the test files changed since, when
 *   that leaves out more than three quarters of them (prTests). If a mutant
 *   then survives, times out, or has no test, or Stryker fails, the shard runs
 *   again with every test, and that run's verdict stands (runAgainInFull in
 *   stryker/pr-plan.mjs).
 * - REUSE_FROM (`<head>_<base>`: the pull request's head and its base
 *   branch's commit when the last run mutated their merge, whose Stryker
 *   results reports/mutation/pr-incremental.json holds; a run on a branch
 *   names its commit twice): if every file changed since on either side is
 *   a test file or Markdown, Stryker reuses those
 *   results for mutants whose code and tests did not change. The same rule
 *   as above runs it again in full on anything but a pass.
 *
 * A static mutant (code that runs when a module loads) runs only the tests
 * that cover it on their own. When the shard has some that none covers, a
 * second Stryker run tests those against every test and keeps the first
 * run's results for the rest, so the last report holds them all. One still
 * untried after that fails the shard.
 *
 * MUTATION_TESTS_MODE=all or MUTATION_REUSE_MODE=off turns either off, so a
 * run by hand can compare them with a full run on the same commit.
 *
 * Never run this locally: a full run takes hours. CI's `mutation` job runs it.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { prTestFiles } from "./areas.mjs";
import { verdict } from "./caught.mjs";
import {
  keepOwn,
  partEntry,
  partRanges,
  prParts,
  prShard,
  prShards,
  prTests,
  reusable,
  runAgainInFull,
  untriedStatic,
  withMutants,
} from "./pr-plan.mjs";

const dir = "reports/mutation";
const [shard, runners] = (process.env.MUTATION_SHARD ?? "1/1")
  .split("/")
  .map(Number);
const scope = JSON.parse(readFileSync(`${dir}/pr-scope.json`, "utf8"));
const withAny = await withMutants(scope.mutate);
// Each unit is an entry, or a part of one too large for a runner.
const count = await prShards(withAny, runners);
const minutes = await prParts(withAny, count);
const units =
  shard > count
    ? []
    : prShard([...minutes.keys()], shard, count, (unit) => minutes.get(unit));
const mutate = (await Promise.all(units.map(partRanges))).flat();
const split = units.some((unit) => partEntry(unit) !== unit);
const summary = [`### Mutation shard ${shard} of ${runners}`, ""];
const say = (line) => {
  console.log(line);
  summary.push(line);
};
// The shard's outcome, for the list of every shard's survivors
// (scripts/mutation-pr-list.ts, CI's `mutation-list` job). `counts` is set
// once Stryker has run.
let outcome = { counts: null };
const done = (status) => {
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join("\n")}\n`);
  writeFileSync(
    `${dir}/pr-result.json`,
    `${JSON.stringify({ shard, count: runners, entries: units, status, ...outcome }, null, 2)}\n`,
  );
  process.exit(status);
};

mkdirSync(dir, { recursive: true });
const without = scope.mutate.filter((entry) => !withAny.includes(entry));
if (without.length > 0)
  say(`Left out, with no mutant to run: ${without.join(", ")}`);
if (mutate.length === 0) {
  say(`No entries for this shard: the scope is split across ${count}.`);
  done(0);
}
say(
  `${units.length} scope entries: ${units.join(", ")}${split ? " (after @: the lines its mutants start on; other shards test the rest)" : ""}`,
);

const git = (...args) => {
  try {
    return execFileSync("git", args, { encoding: "utf8" });
  } catch {
    return null;
  }
};
const changedSince = (commit) => {
  if (git("cat-file", "-e", `${commit}^{commit}`) === null) return null;
  const out = git("diff", "--name-only", "--diff-filter=AMR", commit, "HEAD");
  return out === null
    ? null
    : out.split("\n").filter((f) => /^tests\/.+\.test\.ts$/.test(f));
};

// The test files this branch changes: against the base (the first parent of
// the merge commit CI checks out), or where a branch left master. They run
// first, so a mutant one of them answers is caught at once.
const base =
  git("rev-parse", "--verify", "--quiet", "HEAD^2") === null
    ? git("merge-base", "origin/master", "HEAD")
    : "HEAD^1";
const changedTests = (base && changedSince(base.trim())) ?? [];
if (changedTests.length > 0)
  say(
    `Run first: the ${changedTests.length} test file(s) this branch changes.`,
  );
writeFileSync(
  `${dir}/pr-shard.json`,
  `${JSON.stringify({ mutate, changedTests }, null, 2)}\n`,
);

let tests = null;
const mapFile = process.env.COVERAGE_MAP;
if (process.env.MUTATION_TESTS_MODE === "all")
  say("Tests: every test (by hand).");
else if (!mapFile || !existsSync(mapFile))
  say("Tests: every test (no coverage map).");
else {
  const narrowed = prTests(
    JSON.parse(readFileSync(mapFile, "utf8")),
    mutate,
    changedSince,
    prTestFiles(),
  );
  tests = narrowed.tests;
  say(
    tests
      ? `Tests: ${tests.length} of ${prTestFiles().length} test files, by the coverage map.`
      : `Tests: every test (${narrowed.why}).`,
  );
}

// The commits a run mutated: a pull request's head and base (the two
// parents of the merge commit CI checks out), or a branch's commit twice.
const sides = () => {
  const head = git("rev-parse", "--verify", "--quiet", "HEAD^2")?.trim();
  return head
    ? [head, git("rev-parse", "HEAD^1")?.trim()]
    : [git("rev-parse", "HEAD")?.trim(), git("rev-parse", "HEAD")?.trim()];
};

let reuse = false;
const from = process.env.REUSE_FROM;
if (process.env.MUTATION_REUSE_MODE === "off") say("Reuse: off (by hand).");
else if (!from || !existsSync(`${dir}/pr-incremental.json`))
  say("Reuse: no earlier run.");
else {
  // Each side diffed against its own earlier commit: diffing an old head
  // against the new merge would count every master change since the branch
  // point.
  const was = from.split("_");
  const now = sides();
  let files = was.length === 2 && now.every(Boolean) ? [] : null;
  for (let i = 0; files !== null && i < 2; i++) {
    if (git("cat-file", "-e", `${was[i]}^{commit}`) === null)
      git("fetch", "--quiet", "--no-tags", "origin", was[i]);
    const out =
      git("cat-file", "-e", `${was[i]}^{commit}`) === null
        ? null
        : git("diff", "--name-only", was[i], now[i]);
    files =
      out === null ? null : [...files, ...out.split("\n").filter(Boolean)];
  }
  reuse = files !== null && reusable(files);
  say(
    files === null
      ? `Reuse: no, ${from} cannot be read.`
      : reuse
        ? `Reuse: yes, only test files or Markdown changed since ${from} (${files.length} file(s)).`
        : `Reuse: no, a file other than a test or Markdown changed since ${from}.`,
  );
}

function stryker(narrowed, everyStatic = false) {
  const env = { ...process.env, MUTATION_SCOPE_FILE: `${dir}/pr-shard.json` };
  delete env.MUTATION_TESTS;
  delete env.MUTATION_REUSE;
  delete env.MUTATION_STATIC;
  delete env.MUTATION_PARTS;
  if (split) env.MUTATION_PARTS = JSON.stringify(units);
  if (narrowed && tests) {
    writeFileSync(
      `${dir}/pr-tests.json`,
      `${JSON.stringify(tests, null, 2)}\n`,
    );
    // Absolute: Stryker's workers run in its sandbox (.stryker-tmp), which
    // has no copy of reports/.
    env.MUTATION_TESTS = resolve(dir, "pr-tests.json");
  }
  if (everyStatic) {
    // Reuses the results of the run just done: Stryker never reuses an
    // Ignored one, so it tests only those.
    env.MUTATION_STATIC = "1";
    env.MUTATION_REUSE = "1";
  } else if (narrowed && reuse) env.MUTATION_REUSE = "1";
  // Stryker copies every result in its incremental file for code outside the
  // lines it mutates into its report, force or not: a run that reuses
  // nothing starts without the last run's file, so its report and verdict
  // hold only its own shard (CI run 50000591929 reported a file outside its
  // scope).
  else rmSync(incremental, { force: true });
  const run = spawnSync("npx", ["stryker", "run", "stryker/pr.config.mjs"], {
    stdio: "inherit",
    env,
  });
  // Out of the saved results too, which hold only what this shard tested.
  if (split)
    for (const file of [`${dir}/pr.json`, `${dir}/pr-incremental.json`])
      if (existsSync(file))
        writeFileSync(
          file,
          JSON.stringify(
            keepOwn(JSON.parse(readFileSync(file, "utf8")), units),
          ),
        );
  return run.status ?? 1;
}

/**
 * Each verdict's count (stryker/caught.mjs) in the shard's report, e.g.
 * "Killed 120, Survived 1", and how many static mutants no test has been tried on (untriedStatic).
 */
function counts() {
  if (!existsSync(`${dir}/pr.json`))
    return { by: null, untried: 0, text: "no report" };
  const report = JSON.parse(readFileSync(`${dir}/pr.json`, "utf8"));
  const by = {};
  for (const { mutants } of Object.values(report.files))
    for (const m of mutants) by[verdict(m)] = (by[verdict(m)] ?? 0) + 1;
  return {
    by,
    untried: untriedStatic(report).length,
    text: Object.entries(by)
      .sort()
      .map(([s, n]) => `${s} ${n}`)
      .join(", "),
  };
}

const incremental = `${dir}/pr-incremental.json`;
const mtime = () =>
  existsSync(incremental) ? statSync(incremental).mtimeMs : 0;
const before = mtime();
let status = stryker(true);
let result = counts();
if ((tests || reuse) && runAgainInFull(status, result.by)) {
  say(
    `Narrowed run: exit ${status}, ${result.text}. Running again with every test, in full.`,
  );
  if (existsSync(`${dir}/pr.json`)) {
    copyFileSync(`${dir}/pr.json`, `${dir}/pr-narrowed.json`);
    // So a full run that writes no report shows none, not the narrowed one's.
    rmSync(`${dir}/pr.json`);
  }
  tests = null;
  reuse = false;
  status = stryker(false);
  result = counts();
}
if (result.untried > 0) {
  say(
    `First run: exit ${status}, ${result.text}. No test covers ${result.untried} static mutant(s) on its own: running those against every test.`,
  );
  // The first run's report stays until this one replaces it: if this run
  // stops early, the list still names what is untried.
  status = stryker(false, true);
  result = counts();
  if (result.untried > 0) {
    say(`${result.untried} static mutant(s) are still untried.`);
    status ||= 1;
  }
}
// Stryker's own verdict passes a mutant that ran out of time.
if (result.by?.Timeout > 0) {
  say(
    `${result.by.Timeout} mutant(s) timed out: no test failed on them in the time every test needs, so they are not proven caught. Add a test that fails on each; the test files a pull request changes run first.`,
  );
  status ||= 1;
}
say(`Result: exit ${status}, ${result.text}.`);
outcome = { counts: result.by };
// CI keeps the results for the next push only when this run's Stryker wrote
// them, so a run that wrote none never saves an older run's under its key.
if (process.env.GITHUB_OUTPUT && mtime() > before)
  appendFileSync(process.env.GITHUB_OUTPUT, "fresh=true\n");
done(status);
