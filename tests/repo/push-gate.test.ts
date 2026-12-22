/**
 * The push gate (scripts/push-gate.mjs, TL-ci-rounds): a run records whether
 * the suite, the generated tables and the repo checks passed at a tree, and
 * `--check` (asked by the meta repo's push-gate hook before a `git push`)
 * clears only a commit whose tree a passed run left. Here the steps are
 * small stand-ins in throwaway repositories, so each case shows the gate
 * refusing the push it guards against.
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  checkPush,
  defaultSteps,
  exemption,
  recordDir,
  runGate,
  verdict,
  worktreeTree,
  type GateStep,
} from "../../scripts/push-gate.mjs";
import { isolateGit } from "../helpers/isolateGit.js";

beforeAll(isolateGit);

const repos: string[] = [];

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    },
  }).trim();
}

function write(cwd: string, file: string, text: string): void {
  mkdirSync(dirname(join(cwd, file)), { recursive: true });
  writeFileSync(join(cwd, file), text);
}

function commitAll(cwd: string, message: string): void {
  git(cwd, "add", "-A");
  git(cwd, "commit", "--quiet", "-m", message);
}

/** A repository with origin/master at a base commit and a branch one source change ahead. */
function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "push-gate-"));
  repos.push(dir);
  git(dir, "init", "--quiet", "-b", "master");
  write(dir, "src/a.ts", "export const a = 1;\n");
  write(dir, "tests/generated/table.md", "old\n");
  write(
    dir,
    "package.json",
    '{\n  "name": "x",\n  "version": "1.0.0",\n  "private": true\n}\n',
  );
  write(dir, "docs/readme.md", "docs\n");
  commitAll(dir, "base");
  git(dir, "update-ref", "refs/remotes/origin/master", "HEAD");
  git(dir, "checkout", "--quiet", "-b", "claude/slice");
  write(dir, "src/a.ts", "export const a = 2;\n");
  commitAll(dir, "slice");
  return dir;
}

const node = (code: string) => ["node", "-e", code];
const pass = (name: string): GateStep => ({ name, cmd: node("") });
const fail = (name: string): GateStep => ({
  name,
  cmd: node("console.log('1 test failed'); process.exit(1)"),
});
/** A step that regenerates the table, as the CR section owners step does. */
const regenerate: GateStep = {
  name: "table",
  cmd: node(
    "require('fs').writeFileSync('tests/generated/table.md', 'new\\n')",
  ),
};
const quiet = { log: () => {} };

afterEach(() => {
  for (const dir of repos.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

describe("the push gate", () => {
  it("refuses a commit no gate run has passed, and says how to run it through heavy.sh", () => {
    const dir = repo();
    const { allow, reason } = checkPush(dir);
    expect(allow).toBe(false);
    expect(reason).toMatch(/No push gate run has passed/);
    expect(reason).toContain("heavy.sh");
    expect(reason).toContain("node scripts/push-gate.mjs");
  });

  it("refuses a commit whose run had a failing test, naming the step, and skips the step that needs it", () => {
    const dir = repo();
    const record = runGate({
      cwd: dir,
      steps: [
        fail("suite"),
        { ...pass("ability fire coverage"), after: "suite" },
        pass("lint"),
      ],
      ...quiet,
    });
    expect(record.passed).toBe(false);
    expect(record.steps.map((s) => s.status)).toEqual([
      "fail",
      "skipped",
      "pass",
    ]);
    expect(verdict(record).code).toBe(1);
    const { allow, reason } = checkPush(dir);
    expect(allow).toBe(false);
    expect(reason).toMatch(
      /failed at .*suite \(fail\), ability fire coverage \(skipped\)/,
    );
  });

  it("allows a commit whose tree a run passed at, and refuses the next commit until it runs again", () => {
    const dir = repo();
    const record = runGate({
      cwd: dir,
      steps: [pass("suite"), pass("lint")],
      ...quiet,
    });
    expect(record.passed).toBe(true);
    expect(verdict(record).code).toBe(0);
    expect(checkPush(dir).allow).toBe(true);
    // A new message on the same tree needs no new run.
    git(dir, "commit", "--quiet", "--amend", "-m", "reworded");
    expect(checkPush(dir).allow).toBe(true);
    write(dir, "src/a.ts", "export const a = 3;\n");
    commitAll(dir, "more");
    expect(checkPush(dir).allow).toBe(false);
  });

  it("refuses a commit with a stale generated table, and allows it once the regenerated table is committed", () => {
    const dir = repo();
    const record = runGate({
      cwd: dir,
      steps: [regenerate, pass("suite")],
      ...quiet,
    });
    expect(record.passed).toBe(true);
    expect(record.regenerated).toEqual(["tests/generated/table.md"]);
    expect(verdict(record)).toMatchObject({
      code: 1,
      text: expect.stringMatching(/Commit them as they are/),
    });
    const stale = checkPush(dir);
    expect(stale.allow).toBe(false);
    expect(stale.reason).toMatch(
      /regenerated tests\/generated\/table\.md, which this commit has stale/,
    );
    commitAll(dir, "regenerate the table");
    expect(checkPush(dir).allow).toBe(true);
  });

  it("sees a table rewritten at the same size in the second it was committed", async () => {
    const nextSecond = () =>
      new Promise((done) => setTimeout(done, 1020 - (Date.now() % 1000)));
    const dir = repo();
    await nextSecond();
    write(dir, "tests/generated/table.md", "one\n");
    commitAll(dir, "table");
    write(dir, "tests/generated/table.md", "two\n");
    await nextSecond();
    const tree = worktreeTree(dir);
    expect(git(dir, "show", `${tree}:tests/generated/table.md`)).toBe("two");
  });

  it("names a table it rewrote even when another step failed", () => {
    const dir = repo();
    const record = runGate({
      cwd: dir,
      steps: [regenerate, fail("lint")],
      ...quiet,
    });
    expect(verdict(record)).toMatchObject({
      code: 1,
      text: expect.stringMatching(
        /FAILED: lint \(fail\).*also rewrote tests\/generated\/table\.md/,
      ),
    });
  });

  it("lets a step rewrite the nights table in docs/mutation-scores.md, and nothing else in it", () => {
    const doc = (before: string, table: string) =>
      `${before}\n<!-- nights: how -->\n\n${table}\n\n<!-- /nights -->\nafter\n`;
    const dir = repo();
    const file = "docs/mutation-scores.md";
    write(dir, file, doc("text", "old"));
    commitAll(dir, "scores");
    const rewrite = (text: string): GateStep => ({
      name: "nights",
      cmd: node(
        `require('fs').writeFileSync('${file}', ${JSON.stringify(text)})`,
      ),
    });
    const run = (text: string) =>
      runGate({ cwd: dir, steps: [rewrite(text)], ...quiet });
    const prose = run(doc("other text", "newer"));
    expect(prose.unexpected).toEqual([file]);
    expect(prose.passed).toBe(false);
    write(dir, file, doc("text", "old"));
    expect(run("no table").unexpected).toEqual([file]);
    write(dir, file, doc("text", "old"));
    const table = run(doc("text", "newer"));
    expect(table).toMatchObject({
      passed: true,
      regenerated: [file],
      unexpected: [],
    });
    expect(checkPush(dir).allow).toBe(false);
    commitAll(dir, "nights");
    expect(checkPush(dir).allow).toBe(true);
  });

  it("leaves a linked node_modules out of the tree, as the engine's .gitignore says", () => {
    const dir = repo();
    copyFileSync(".gitignore", join(dir, ".gitignore"));
    commitAll(dir, "ignore");
    symlinkSync(tmpdir(), join(dir, "node_modules"));
    expect(worktreeTree(dir)).toBe(git(dir, "rev-parse", "HEAD^{tree}"));
  });

  it("counts uncommitted edits in the tree it runs on, so a commit without them is not cleared", () => {
    const dir = repo();
    write(dir, "src/b.ts", "export const b = 1;\n");
    expect(runGate({ cwd: dir, steps: [pass("suite")], ...quiet }).passed).toBe(
      true,
    );
    expect(checkPush(dir).allow).toBe(false);
    commitAll(dir, "add b");
    expect(checkPush(dir).allow).toBe(true);
  });

  it("does not pass a run during which a file outside the generated tables changed", () => {
    const dir = repo();
    const record = runGate({
      cwd: dir,
      steps: [
        {
          name: "edit",
          cmd: node("require('fs').writeFileSync('src/a.ts', 'x')"),
        },
      ],
      ...quiet,
    });
    expect(record.passed).toBe(false);
    expect(record.unexpected).toEqual(["src/a.ts"]);
    expect(verdict(record).text).toMatch(/changed during the run: src\/a\.ts/);
  });

  it("puts back a file a step only stamps, as prepare-data stamps the CR pin's fetch time", () => {
    const dir = repo();
    const stamp = (restore?: string[]): GateStep => ({
      name: "prepare-data",
      cmd: node("require('fs').writeFileSync('docs/readme.md', 'stamped')"),
      ...(restore ? { restore } : {}),
    });
    expect(
      runGate({ cwd: dir, steps: [stamp()], ...quiet }).unexpected,
    ).toEqual(["docs/readme.md"]);
    git(dir, "checkout", "--", "docs/readme.md");
    const record = runGate({
      cwd: dir,
      steps: [stamp(["docs/readme.md"])],
      ...quiet,
    });
    expect(record.passed).toBe(true);
    expect(git(dir, "status", "--porcelain")).toBe("");
  });

  it.each([
    ["the file", "vendor/cr-data/nodes.json", "nodes.json"],
    ["its folder", "vendor/cr-data", "."],
    ["the folder above", "vendor", ".."],
  ])(
    "does not start when a fetch would write through a link: %s",
    (_, link, to) => {
      const dir = repo();
      const other = mkdtempSync(join(tmpdir(), "push-gate-other-"));
      repos.push(other);
      write(other, "vendor/cr-data/nodes.json", "theirs");
      mkdirSync(dirname(join(dir, link)), { recursive: true });
      symlinkSync(join(other, "vendor/cr-data", to), join(dir, link));
      const fetch: GateStep = {
        name: "prepare-data",
        cmd: node(
          "require('fs').writeFileSync('vendor/cr-data/nodes.json', 'ours')",
        ),
        fills: ["vendor/cards-data", "vendor/cr-data"],
      };
      const run = () => runGate({ cwd: dir, steps: [fetch], ...quiet });
      expect(run).toThrow(`not started, nothing recorded. ${link} links`);
      expect(
        readFileSync(join(other, "vendor/cr-data/nodes.json"), "utf8"),
      ).toBe("theirs");
      expect(existsSync(recordDir(dir))).toBe(false);
      // With the link gone and a real folder there, it runs.
      rmSync(join(dir, link));
      mkdirSync(join(dir, "vendor/cr-data"), { recursive: true });
      expect(run().steps).toMatchObject([{ status: "pass" }]);
    },
  );

  it("needs no run for a commit that changes only Markdown outside tests/ that no test reads, or only the release version", () => {
    const dir = repo();
    git(dir, "checkout", "--quiet", "-b", "docs", "origin/master");
    write(dir, "docs/readme.md", "more docs\n");
    commitAll(dir, "docs");
    expect(exemption(dir, "HEAD")).toMatch(/only Markdown/);
    expect(checkPush(dir).allow).toBe(true);

    // Markdown a test reads, or a new file, still needs a run.
    git(dir, "checkout", "--quiet", "-b", "read", "origin/master");
    write(dir, "tests/layout.test.ts", "readFileSync('docs/readme.md');\n");
    commitAll(dir, "a test reads the doc");
    git(dir, "update-ref", "refs/remotes/origin/master", "HEAD");
    write(dir, "docs/readme.md", "edited docs\n");
    commitAll(dir, "edit a doc a test reads");
    expect(exemption(dir, "HEAD")).toBeNull();
    git(dir, "checkout", "--quiet", "-b", "new-doc", "origin/master");
    write(dir, "guides/new.md", "a new folder\n");
    commitAll(dir, "add a doc");
    expect(exemption(dir, "HEAD")).toBeNull();
    expect(checkPush(dir).allow).toBe(false);

    git(dir, "checkout", "--quiet", "-b", "table", "origin/master");
    write(dir, "tests/generated/table.md", "hand edit\n");
    commitAll(dir, "table");
    expect(exemption(dir, "HEAD")).toBeNull();

    git(dir, "checkout", "--quiet", "-b", "release", "origin/master");
    write(
      dir,
      "package.json",
      '{\n  "name": "x",\n  "version": "1.0.1",\n  "private": true\n}\n',
    );
    commitAll(dir, "Release v1.0.1");
    expect(exemption(dir, "HEAD")).toMatch(/release version/);

    write(
      dir,
      "package.json",
      '{\n  "name": "x",\n  "version": "1.0.1",\n  "private": false\n}\n',
    );
    commitAll(dir, "and more");
    expect(exemption(dir, "HEAD")).toBeNull();
    expect(checkPush(dir).allow).toBe(false);
  });

  it("runs the whole suite with ability fire records, rewrites the generated tables and runs every repo check", () => {
    const steps = defaultSteps("/tmp/out");
    expect(steps.map((s) => s.name)).toEqual([
      "prepare-data",
      "generated tables",
      "suite",
      "ability fire coverage",
      "format:check",
      "lint",
      "typecheck",
      "typecheck:tests",
      "knip",
    ]);
    expect(steps[0]!.restore).toEqual(["vendor/cr-data/PIN.json"]);
    expect(steps[0]!.fills).toEqual(["vendor/cards-data", "vendor/cr-data"]);
    const suite = steps.find((s) => s.name === "suite")!;
    expect(suite.cmd).toEqual(["npx", "vitest", "run"]);
    expect(suite.env).toEqual({ ABILITY_FIRE_OUT: "/tmp/out" });
    expect(steps.find((s) => s.name === "ability fire coverage")).toMatchObject(
      {
        cmd: [
          "npx",
          "tsx",
          "scripts/update-ability-fire.ts",
          "--from",
          "/tmp/out",
        ],
        after: "suite",
      },
    );
    // Every table's test, each with the variable that makes it rewrite.
    expect(steps[1]!.cmd.slice(0, 3)).toEqual(["npx", "vitest", "run"]);
    const files = steps[1]!.cmd.slice(3);
    const text = files.map((f) => readFileSync(f, "utf8")).join("\n");
    expect(files).toHaveLength(4);
    for (const name of Object.keys(steps[1]!.env!))
      expect(text).toContain(name);
    expect(Object.keys(steps[1]!.env!)).toHaveLength(4);
  });
});
