/**
 * The push gate (TL-ci-rounds): before an engine branch is pushed, run on
 * this machine what CI's required `test` check runs, apart from mutation
 * and the jnet ports, and record the result for the tree it ran on.
 *
 *   bash ../.claude/scripts/heavy.sh --label "engine push gate" -- node scripts/push-gate.mjs
 *   node scripts/push-gate.mjs --check [<rev>]
 *
 * The run (a heavy job: run it through heavy.sh, in the background) does the
 * quick steps first, 1 to 3, and goes on after a failure so one run names
 * every quick failure. The suite takes most of the time, so it runs only when
 * all of them passed: on 2026-12-31 four runs in nine failed, each on
 * something the quick steps catch, and each still ran the whole suite.
 *
 * 1. `npm run prepare-data`, so vendor/ matches the pins of this tree. It
 *    stamps the time it fetched in vendor/cr-data/PIN.json, a tracked file:
 *    the gate puts that file back as it was. The gate does not start when
 *    vendor/ holds a link: the fetch would write through it into the
 *    checkout it points to.
 * 2. Rewrites the generated tables the suite checks, where they are stale:
 *    CR section owners, CR example coverage, CR subrule coverage (its
 *    baseline only shrinks or regroups) and the mutation nights.
 * 3. All at once, the repo checks (format:check, lint, typecheck,
 *    typecheck:tests, knip) and the bookkeeping tests: the parts of the
 *    suite that check the repo, its CR citations and its card flag list
 *    rather than play.
 * 4. The whole suite (`vitest run`), recording the abilities each test
 *    resolved, as CI's test shards do.
 * 5. Regenerates ability fire coverage from those records
 *    (scripts/update-ability-fire.ts --from), as CI's `generated` job does.
 *
 * A step may only rewrite files under tests/generated/ and tests/baselines/,
 * and the mutation nights table in docs/mutation-scores.md (nothing else in
 * that file). The end of the run names each file it rewrote.
 * The record goes in the clone's git folder (`push-gate/<tree>.json`, shared
 * by its worktrees), keyed by the tree the run started from, uncommitted and
 * untracked files included, and the fetch time in PIN.json left out: a
 * `fetch-cr` before or after the run blocks no push. When the run passed but
 * regenerated a table, it is also kept under the tree with the regenerated
 * files, so committing them as they are clears the push without another run.
 *
 * `--check` is what the meta repo's push-gate hook asks before a `git push`
 * from an engine worktree: exit 0 when <rev> (default HEAD) may be pushed,
 * 1 with the reason when not. A commit may be pushed when a passed run's
 * tree is its tree, or when it differs from origin/master only in Markdown
 * outside tests/ or only in the version of a release.
 *
 * Test: tests/repo/push-gate.test.ts.
 */
import { execFileSync, spawn } from "node:child_process";
import {
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The files a step may rewrite: the generated tables and the baselines. */
export const GENERATED = ["tests/generated/", "tests/baselines/"];

/** The one generated table outside them, between its two marker lines (scripts/mutation-baseline.ts). */
const NIGHTS = {
  file: "docs/mutation-scores.md",
  start: "<!-- nights:",
  end: "<!-- /nights -->",
};

const RUN =
  "bash ../.claude/scripts/heavy.sh --label 'engine push gate' -- node scripts/push-gate.mjs";

function git(cwd, args, env) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: env ? { ...process.env, ...env } : process.env,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** The pinned rules data's record: its version, its files, and when they were fetched. */
const CR_PIN = "vendor/cr-data/PIN.json";

function tryGit(cwd, args) {
  try {
    return git(cwd, args);
  } catch {
    return null;
  }
}

/** The folder that holds the records: `push-gate/` in the clone's common git folder. */
export function recordDir(cwd) {
  return resolve(cwd, git(cwd, ["rev-parse", "--git-common-dir"]), "push-gate");
}

/**
 * The tree of the working folder as it is: tracked files with their edits and
 * untracked files not ignored, written through a copy of the index so the
 * real one is left alone. The CR pin's fetch time is left out (`writeTree`).
 */
export function worktreeTree(cwd) {
  const tmp = mkdtempSync(join(tmpdir(), "push-gate-index-"));
  const index = join(tmp, "index");
  const real = resolve(cwd, git(cwd, ["rev-parse", "--git-path", "index"]));
  if (existsSync(real)) {
    copyFileSync(real, index);
    // Git reads a file again when it is as new as the index. A copy with a
    // later time hides one rewritten in the second it was committed, at the
    // same size: the tree would hold its old text.
    const { atime, mtime } = statSync(real);
    utimesSync(index, atime, mtime);
  }
  try {
    git(cwd, ["add", "-A"], { GIT_INDEX_FILE: index });
    return writeTree(cwd, index);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** A commit's tree, as `worktreeTree` gives it for a folder that holds just that commit. */
export function commitTree(cwd, commit) {
  const tmp = mkdtempSync(join(tmpdir(), "push-gate-index-"));
  const index = join(tmp, "index");
  try {
    git(cwd, ["read-tree", commit], { GIT_INDEX_FILE: index });
    return writeTree(cwd, index);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * The tree of an index, with the CR pin's fetch time blanked. Each fetch
 * stamps a new time in that tracked file, and the time changes nothing a
 * step checks, so a run clears a commit that differs only there. Every other
 * byte of the file, and the fetched rules beside it, still count.
 */
function writeTree(cwd, index) {
  const env = { ...process.env, GIT_INDEX_FILE: index };
  const entry = git(cwd, ["ls-files", "--stage", "--", CR_PIN], env);
  const [, mode, blob] = /^(100\d+) (\w+) 0\t/.exec(entry) ?? [];
  if (blob) {
    const pin = execFileSync("git", ["cat-file", "blob", blob], {
      cwd,
      encoding: "utf8",
    });
    const timeless = execFileSync("git", ["hash-object", "-w", "--stdin"], {
      cwd,
      encoding: "utf8",
      input: pin.replace(/^( *"fetchedAt": )"[^"]*"/m, '$1""'),
    }).trim();
    git(
      cwd,
      ["update-index", "--cacheinfo", `${mode},${timeless},${CR_PIN}`],
      env,
    );
  }
  return git(cwd, ["write-tree"], env);
}

/** The steps of a run. `out` is the folder for the suite's ability fire records. */
export function defaultSteps(out) {
  const npx = (...args) => ["npx", ...args];
  const check = (name) => ({ name, cmd: ["npm", "run", name], together: true });
  const quick = [
    {
      name: "prepare-data",
      cmd: ["npm", "run", "prepare-data"],
      restore: [CR_PIN],
      fills: ["vendor/cards-data", "vendor/cr-data"],
    },
    {
      name: "generated tables",
      cmd: npx(
        "vitest",
        "run",
        "tests/cr-citations/cr-section-owners.test.ts",
        "tests/cr-citations/cr-subrule-coverage.test.ts",
        "tests/cr-examples/cr-example-coverage.test.ts",
        "tests/repo/mutation-baseline.test.ts",
      ),
      env: {
        UPDATE_CR_SECTION_OWNERS: "1",
        UPDATE_CR_SUBRULE_COVERAGE: "1",
        UPDATE_CR_EXAMPLE_COVERAGE: "1",
        UPDATE_MUTATION_NIGHTS: "1",
      },
    },
    ...["format:check", "lint", "typecheck", "typecheck:tests", "knip"].map(
      check,
    ),
    {
      name: "bookkeeping tests",
      cmd: npx(
        "vitest",
        "run",
        "tests/repo",
        "tests/cr-citations",
        "tests/state/cardFlags/card-flag-inventory.test.ts",
        // The checks beside them slow them down. The suite holds them to the
        // usual limit.
        "--testTimeout=30000",
      ),
      together: true,
    },
  ];
  return [
    ...quick,
    {
      name: "suite",
      cmd: npx("vitest", "run"),
      env: { ABILITY_FIRE_OUT: out },
      after: quick.map((step) => step.name),
    },
    {
      name: "ability fire coverage",
      cmd: npx("tsx", "scripts/update-ability-fire.ts", "--from", out),
      after: "suite",
    },
  ];
}

const isGenerated = (file) => GENERATED.some((dir) => file.startsWith(dir));

/** Whether `file` is the nights table's and nothing outside the table changed between the trees. */
function onlyNights(cwd, file, from, to) {
  if (file !== NIGHTS.file) return false;
  const [before, after] = [from, to].map((tree) => {
    const text = tryGit(cwd, ["show", `${tree}:${file}`]) ?? "";
    const start = text.indexOf(NIGHTS.start);
    const end = text.indexOf(NIGHTS.end);
    return start < 0 || end < start
      ? null
      : [text.slice(0, text.indexOf("\n", start)), text.slice(end)].join("\n");
  });
  return before !== null && before === after;
}

function changedBetween(cwd, from, to) {
  if (from === to) return [];
  return git(cwd, ["diff", "--name-only", from, to])
    .split("\n")
    .filter(Boolean);
}

const isLink = (path) =>
  lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;

/** The links at, above or directly in `folder`, as paths from `cwd`. */
function linksOn(cwd, folder) {
  const parts = folder.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const path = parts.slice(0, i).join("/");
    if (isLink(join(cwd, path))) return [path];
  }
  if (!existsSync(join(cwd, folder))) return [];
  return readdirSync(join(cwd, folder))
    .map((name) => `${folder}/${name}`)
    .filter((path) => isLink(join(cwd, path)));
}

/** Runs a step with its output in `logFile`: whether it passed, and how long it took. */
async function runStep(step, cwd, logFile) {
  const started = Date.now();
  writeFileSync(logFile, `\n===== ${step.name}: ${step.cmd.join(" ")}\n`, {
    flag: "a",
  });
  const kept = (step.restore ?? []).map((rel) => {
    const file = join(cwd, rel);
    return { file, bytes: existsSync(file) ? readFileSync(file) : null };
  });
  const fd = openSync(logFile, "a");
  const code = await new Promise((done) => {
    const child = spawn(step.cmd[0], step.cmd.slice(1), {
      cwd,
      env: { ...process.env, ...step.env },
      stdio: ["ignore", fd, fd],
    });
    child.once("error", (error) => {
      writeFileSync(logFile, `${error.message}\n`, { flag: "a" });
      done(1);
    });
    child.once("close", done);
  });
  closeSync(fd);
  for (const { file, bytes } of kept)
    if (bytes) writeFileSync(file, bytes);
    else rmSync(file, { force: true });
  return {
    name: step.name,
    status: code === 0 ? "pass" : "fail",
    seconds: Math.round((Date.now() - started) / 1000),
  };
}

/**
 * Runs the steps in `cwd` and records the result. Steps in a row marked
 * `together` run at once. A step is skipped unless every step its `after`
 * names passed. Returns the record. Throws before the first step when a
 * folder a step fills is a link or holds one.
 */
export async function runGate({
  cwd,
  steps,
  log = (line) => console.log(line),
}) {
  const links = new Set(
    steps.flatMap((step) => step.fills ?? []).flatMap((f) => linksOn(cwd, f)),
  );
  if (links.size > 0)
    throw new Error(
      `not started, nothing recorded. ${[...links].join(", ")} links to files elsewhere, and the gate's data fetch would overwrite them. Remove only the link (rm, with no slash at the end), then run the gate again: it fetches this worktree's own copy.`,
    );
  const dir = recordDir(cwd);
  mkdirSync(dir, { recursive: true });
  const commit = git(cwd, ["rev-parse", "HEAD"]);
  const source = worktreeTree(cwd);
  const logFile = join(dir, `${source}.log`);
  writeFileSync(logFile, "");
  log(
    `Push gate at ${commit.slice(0, 12)}, tree ${source.slice(0, 12)}. Full output: ${logFile}`,
  );
  const results = [];
  const report = (result, output) => {
    results.push(result);
    log(`- ${result.name}: ${result.status} (${result.seconds}s)`);
    if (result.status === "fail")
      for (const line of output.trimEnd().split("\n").slice(-30))
        log(`    ${line}`);
  };
  const parts = mkdtempSync(join(tmpdir(), "push-gate-log-"));
  try {
    for (let i = 0; i < steps.length;) {
      const batch = [steps[i++]];
      while (batch[0].together && steps[i]?.together) batch.push(steps[i++]);
      const ready = batch.filter((step) => {
        const missing = [step.after ?? []]
          .flat()
          .filter(
            (name) => results.find((r) => r.name === name)?.status !== "pass",
          );
        if (missing.length === 0) return true;
        results.push({ name: step.name, status: "skipped", seconds: 0 });
        log(`- ${step.name}: skipped (${missing.join(", ")} did not pass)`);
        return false;
      });
      if (ready.length === 1) {
        const result = await runStep(ready[0], cwd, logFile);
        report(result, readFileSync(logFile, "utf8"));
        continue;
      }
      // Each writes its own file, so their lines do not mix in the log.
      const part = (n) => join(parts, `${i}-${n}`);
      const done = await Promise.all(
        ready.map((step, n) => runStep(step, cwd, part(n))),
      );
      done.forEach((result, n) => {
        const output = readFileSync(part(n), "utf8");
        writeFileSync(logFile, output, { flag: "a" });
        report(result, output);
      });
    }
  } finally {
    rmSync(parts, { recursive: true, force: true });
  }
  const tree = worktreeTree(cwd);
  const changed = changedBetween(cwd, source, tree);
  const regenerated = changed.filter(
    (f) => isGenerated(f) || onlyNights(cwd, f, source, tree),
  );
  const unexpected = changed.filter((f) => !regenerated.includes(f));
  const passed =
    unexpected.length === 0 && results.every((r) => r.status === "pass");
  const record = {
    commit,
    source,
    tree,
    passed,
    steps: results,
    regenerated,
    unexpected,
    at: new Date().toISOString(),
    log: logFile,
  };
  const json = `${JSON.stringify(record, null, 2)}\n`;
  writeFileSync(join(dir, `${source}.json`), json);
  if (passed && tree !== source) writeFileSync(join(dir, `${tree}.json`), json);
  return record;
}

/** What the end of a run says, and its exit code. */
export function verdict(record) {
  const failed = record.steps
    .filter((s) => s.status !== "pass")
    .map((s) => `${s.name} (${s.status})`);
  if (record.unexpected.length > 0)
    return {
      code: 1,
      text: `Push gate: not recorded as passed. Files outside ${GENERATED.join(", ")} and the nights table in ${NIGHTS.file} changed during the run: ${record.unexpected.join(", ")}. Do not edit the worktree while the gate runs; run it again.`,
    };
  if (!record.passed)
    return {
      code: 1,
      text: `Push gate: FAILED: ${failed.join(", ")}. Fix them, then run it again.${record.regenerated.length > 0 ? ` It also rewrote ${record.regenerated.join(", ")}: commit them with the fix.` : ""} Log: ${record.log}`,
    };
  if (record.regenerated.length > 0)
    return {
      code: 1,
      text: `Push gate: passed, but it regenerated ${record.regenerated.join(", ")}. Commit them as they are (git add ${record.regenerated.join(" ")}); that commit may be pushed with no second run.`,
    };
  return {
    code: 0,
    text: `Push gate: passed. A commit with tree ${record.tree.slice(0, 12)} may be pushed.`,
  };
}

function readRecord(cwd, tree) {
  const file = join(recordDir(cwd), `${tree}.json`);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Why `rev` may be pushed with no run, or null: it differs from origin/master
 * only in Markdown outside tests/ (a docs push), or only in the version
 * field of package.json and package-lock.json (a release).
 */
export function exemption(cwd, rev) {
  const base = tryGit(cwd, ["merge-base", "origin/master", rev]);
  if (!base) return null;
  const files = git(cwd, ["diff", "--name-only", base, rev])
    .split("\n")
    .filter(Boolean);
  if (files.length === 0) return "it has no change from origin/master";
  if (files.every((f) => f.endsWith(".md") && !f.startsWith("tests/"))) {
    // Some tests read Markdown (README.md's layout map, docs/cr-glossary.md),
    // and a new file can add a top-level folder the README must name. So a
    // file is free only when it already exists and no test or script names it.
    const added = git(cwd, [
      "diff",
      "--name-only",
      "--diff-filter=A",
      base,
      rev,
    ])
      .split("\n")
      .filter(Boolean);
    const read = files.filter((f) =>
      tryGit(cwd, [
        "grep",
        "-l",
        "-F",
        "-e",
        basename(f),
        rev,
        "--",
        "tests",
        "scripts",
        "stryker",
      ]),
    );
    if (added.length === 0 && read.length === 0)
      return "it changes only Markdown outside tests/ that no test reads, from origin/master";
  }
  const release = ["package.json", "package-lock.json"];
  if (files.every((f) => release.includes(f))) {
    const lines = git(cwd, ["diff", "-U0", base, rev, "--", ...release])
      .split("\n")
      .filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l));
    if (lines.every((l) => /^[+-]\s*"version": "[^"]+",?$/.test(l)))
      return "it changes only the release version from origin/master";
  }
  return null;
}

/** Whether `rev` may be pushed: `{ allow, reason }`. */
export function checkPush(cwd, rev = "HEAD") {
  const commit = tryGit(cwd, [
    "rev-parse",
    "--verify",
    "--quiet",
    `${rev}^{commit}`,
  ]);
  if (!commit)
    return {
      allow: true,
      reason: `${rev} is not a commit here; nothing to check.`,
    };
  const free = exemption(cwd, commit);
  if (free) return { allow: true, reason: `No push gate run needed: ${free}.` };
  const tree = commitTree(cwd, commit);
  const record = readRecord(cwd, tree);
  const short = commit.slice(0, 12);
  if (!record)
    return {
      allow: false,
      reason: `No push gate run has passed at ${short} (tree ${tree.slice(0, 12)}). Run the full suite, the generated tables and the repo checks on this machine first, from the engine worktree: \`${RUN}\` with run_in_background (or through watch.sh). It takes as long as the suite; when it passes, push again.`,
    };
  if (!record.passed) {
    const failed = record.steps
      .filter((s) => s.status !== "pass")
      .map((s) => `${s.name} (${s.status})`);
    const why = record.unexpected.length
      ? `files changed during the run: ${record.unexpected.join(", ")}`
      : failed.join(", ");
    return {
      allow: false,
      reason: `The push gate failed at ${short}'s tree: ${why}. Log: ${record.log}. Fix it and run \`${RUN}\` again.`,
    };
  }
  if (record.tree !== tree)
    return {
      allow: false,
      reason: `The push gate passed at ${short}'s tree but regenerated ${record.regenerated.join(", ")}, which this commit has stale. Commit them as the gate left them, then push; no second run is needed.`,
    };
  return {
    allow: true,
    reason: `The push gate passed at this tree (${record.at}).`,
  };
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const cwd = process.cwd();
  if (args[0] === "--check") {
    // Exit 1 only for a refusal: the hook lets a push through on any other code.
    try {
      const { allow, reason } = checkPush(cwd, args[1]);
      console.log(reason);
      process.exit(allow ? 0 : 1);
    } catch (error) {
      console.error(
        `push gate check failed: ${error instanceof Error ? error.message : error}`,
      );
      process.exit(2);
    }
  }
  if (args.length > 0) {
    console.error("usage: node scripts/push-gate.mjs [--check [<rev>]]");
    process.exit(2);
  }
  const out = mkdtempSync(join(tmpdir(), "push-gate-ability-fire-"));
  try {
    const record = await runGate({ cwd, steps: defaultSteps(out) });
    const { code, text } = verdict(record);
    console.log(text);
    process.exitCode = code;
  } catch (error) {
    console.error(
      `Push gate: ${error instanceof Error ? error.message : error}`,
    );
    process.exitCode = 1;
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}
