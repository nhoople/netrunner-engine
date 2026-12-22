/**
 * scripts/open-refresh-pr.sh, which the playouts and full-game playouts
 * workflows run to propose their refreshed known list (TL-playout-list), and
 * scripts/follow-refresh-pr.sh, which brings the other one up to date with
 * master once one merges (TL-test-speed-2).
 * It runs here against a local bare remote, with a stand-in `gh` that logs
 * what it was asked to do.
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { isolateGit } from "../helpers/isolateGit.js";

beforeAll(isolateGit);

const SCRIPT = resolve("scripts/open-refresh-pr.sh");
const FOLLOW = resolve("scripts/follow-refresh-pr.sh");

const FAKE_GH = `#!/usr/bin/env bash
echo "$*" >> "$GH_LOG"
case "$1 $2" in
  "pr list") if [ -f "$GH_LOG.opened" ]; then echo 7; fi ;;
  "pr create") touch "$GH_LOG.opened" ;;
  "pr view") case "$*" in *title*) echo "Refresh (run 5)" ;; *) echo "the change" ;; esac ;;
esac
`;

function git(cwd: string, ...args: string[]): string {
  const run = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=test@example.invalid", ...args],
    { cwd, encoding: "utf8" },
  );
  if (run.status !== 0) throw new Error(run.stderr);
  return run.stdout.trim();
}

/** A clone of a bare remote whose master holds list.json, and a stand-in gh. */
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "refresh-pr-"));
  const remote = join(dir, "remote.git");
  const work = join(dir, "work");
  git(dir, "init", "--quiet", "--bare", "-b", "master", remote);
  git(dir, "clone", "--quiet", remote, work);
  git(work, "checkout", "--quiet", "-b", "master");
  writeFileSync(join(work, "list.json"), "[1]\n");
  writeFileSync(join(work, "other.json"), "{}\n");
  git(work, "add", ".");
  git(work, "commit", "--quiet", "-m", "start");
  git(work, "push", "--quiet", "origin", "master");
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), FAKE_GH);
  chmodSync(join(bin, "gh"), 0o755);
  writeFileSync(join(dir, "body.md"), "the change\n");
  const log = join(dir, "gh.log");
  const runScript =
    (script: string) =>
    (args: string[], env: Record<string, string> = {}) =>
      spawnSync("bash", [script, ...args], {
        cwd: work,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          GH_LOG: log,
          GITHUB_REPOSITORY: "owner/repo",
          ...env,
        },
      });
  const run = (...args: string[]) => runScript(SCRIPT)(args);
  const app = (...args: string[]) =>
    runScript(SCRIPT)(args, { REFRESH_BY_APP: "true" });
  const follow = (env: Record<string, string>, ...args: string[]) =>
    runScript(FOLLOW)(args, env);
  const calls = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .split("\n")
          .filter((l) => l !== "")
      : [];
  return { dir, remote, work, run, app, follow, calls };
}

describe("the refresh pull request (scripts/open-refresh-pr.sh)", () => {
  it("opens nothing when the known list did not change", () => {
    const { work, remote, run, calls } = setup();
    // Another file's change is not the list's.
    writeFileSync(join(work, "other.json"), '{"a":1}\n');
    const out = run("bot/list", "Refresh", "../body.md", "list.json");
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).toContain("did not change");
    expect(calls()).toEqual([]);
    expect(git(remote, "branch", "--list", "bot/list")).toBe("");
  });

  it("pushes the changed list as one commit on master, opens the pull request, then dispatches CI and records pr-body on that commit", () => {
    const { work, remote, run, calls } = setup();
    const master = git(work, "rev-parse", "HEAD");
    writeFileSync(join(work, "list.json"), "[1,2]\n");
    writeFileSync(join(work, "other.json"), '{"a":1}\n');
    const out = run("bot/list", "Refresh (run 5)", "../body.md", "list.json");
    expect(out.status, out.stderr).toBe(0);
    const sha = git(remote, "rev-parse", "bot/list");
    expect(git(remote, "rev-parse", "bot/list~1")).toBe(master);
    expect(git(remote, "show", "--name-only", "--format=%s", "bot/list")).toBe(
      "Refresh (run 5)\n\nlist.json",
    );
    expect(calls()).toEqual([
      "pr list --head bot/list --base master --state open --json number --jq .[0].number // empty",
      "pr create --base master --head bot/list --title Refresh (run 5) --body-file ../body.md",
      "pr list --head bot/list --base master --state open --json number --jq .[0].number",
      "workflow run ci.yml --ref bot/list",
      expect.stringMatching(
        new RegExp(
          `^api repos/owner/repo/check-runs --silent -f name=pr-body -f head_sha=${sha} -f status=completed -f conclusion=skipped `,
        ),
      ),
    ]);
    expect(out.stdout).toContain(`Pull request #7 holds ${sha}`);
  });

  it("updates the pull request already open from its branch", () => {
    const { dir, work, run, calls } = setup();
    writeFileSync(join(dir, "gh.log.opened"), "");
    writeFileSync(join(work, "list.json"), "[3]\n");
    const out = run("bot/list", "Refresh (run 6)", "../body.md", "list.json");
    expect(out.status, out.stderr).toBe(0);
    expect(calls()[1]).toBe(
      "pr edit 7 --title Refresh (run 6) --body-file ../body.md",
    );
  });

  it("leaves a branch a person pushed to, and says so on its pull request", () => {
    const { dir, remote, work, run, calls } = setup();
    writeFileSync(join(work, "list.json"), "[1,2]\n");
    expect(run("bot/list", "Refresh", "../body.md", "list.json").status).toBe(
      0,
    );
    // A person tags an entry on the open pull request.
    const person = join(dir, "person");
    git(dir, "clone", "--quiet", "-b", "bot/list", remote, person);
    writeFileSync(join(person, "list.json"), '[1,{"area":"area 11"}]\n');
    git(person, "commit", "--quiet", "-am", "Tag the new entry");
    git(person, "push", "--quiet", "origin", "bot/list");
    const tagged = git(remote, "rev-parse", "bot/list");
    // The next week's run, from master.
    git(work, "checkout", "--quiet", "master");
    writeFileSync(join(work, "list.json"), "[1,2,3]\n");
    writeFileSync(join(dir, "gh.log"), "");
    const out = run("bot/list", "Refresh (run 6)", "../body.md", "list.json");
    expect(out.status, out.stderr).toBe(0);
    expect(git(remote, "rev-parse", "bot/list")).toBe(tagged);
    expect(calls()).toEqual([
      expect.stringMatching(
        /^pr comment bot\/list --body This run's refresh was not pushed/,
      ),
    ]);
  });

  it("sees a person's commit however many bot commits lie under it", () => {
    const { remote, work, run, calls } = setup();
    // More than a pipe holds: a reader that stops at the person's commit,
    // the newest, leaves git log writing to a closed pipe.
    const bot = "41898282+github-actions[bot]@users.noreply.github.com";
    const commit = (n: number, email: string) =>
      `commit refs/heads/bot/list\ncommitter t <${email}> ${1_700_000_000 + n} +0000\ndata 1\nx\n`;
    const history = Array.from({ length: 3000 }, (_, n) => commit(n, bot));
    history.push(commit(3000, "person@example.invalid"));
    const made = spawnSync("git", ["fast-import", "--quiet"], {
      cwd: remote,
      input: history.join(""),
      encoding: "utf8",
    });
    expect(made.status, made.stderr).toBe(0);
    const tagged = git(remote, "rev-parse", "bot/list");
    writeFileSync(join(work, "list.json"), "[1,2]\n");
    const out = run("bot/list", "Refresh (run 6)", "../body.md", "list.json");
    expect(out.status, out.stderr).toBe(0);
    expect(git(remote, "rev-parse", "bot/list")).toBe(tagged);
    expect(calls()).toHaveLength(1);
  });

  it("with the refresh App's token, leaves the checks to the pull request's own runs", () => {
    const { work, remote, app, calls } = setup();
    writeFileSync(join(work, "list.json"), "[1,2]\n");
    const out = app("bot/list", "Refresh (run 5)", "../body.md", "list.json");
    expect(out.status, out.stderr).toBe(0);
    expect(git(remote, "rev-parse", "bot/list~1")).toBe(
      git(work, "rev-parse", "master"),
    );
    expect(calls()).toEqual([
      "pr list --head bot/list --base master --state open --json number --jq .[0].number // empty",
      "pr create --base master --head bot/list --title Refresh (run 5) --body-file ../body.md",
      "pr list --head bot/list --base master --state open --json number --jq .[0].number",
    ]);
    expect(out.stdout).toContain("its checks start on their own");
  });

  it("refuses to run without a list to commit", () => {
    const { run } = setup();
    const out = run("bot/list", "Refresh", "../body.md");
    expect(out.status).toBe(2);
    expect(out.stderr).toContain("usage:");
  });
});

describe("following master (scripts/follow-refresh-pr.sh)", () => {
  // The table both refreshes regenerate: here, the two lists side by side.
  const REGENERATE =
    "cat list.json other.json > tests/generated/known-failures-by-area.json";
  const TABLE = "tests/generated/known-failures-by-area.json";

  /** master and an open refresh of list.json, then the other list's refresh merged. */
  function branched() {
    const setupResult = setup();
    const { dir, work, run } = setupResult;
    mkdirSync(join(work, "tests/generated"), { recursive: true });
    writeFileSync(join(work, TABLE), "[1]\n{}\n");
    git(work, "add", ".");
    git(work, "commit", "--quiet", "-m", "table");
    git(work, "push", "--quiet", "origin", "master");
    writeFileSync(join(work, "list.json"), "[1,2]\n");
    writeFileSync(join(work, TABLE), "[1,2]\n{}\n");
    expect(
      run("bot/list", "Refresh (run 5)", "../body.md", "list.json", TABLE)
        .status,
    ).toBe(0);
    writeFileSync(join(dir, "gh.log"), "");
    // The other refresh merges: its list and the table change on master.
    git(work, "checkout", "--quiet", "master");
    writeFileSync(join(work, "other.json"), '{"b":2}\n');
    writeFileSync(join(work, TABLE), '[1]\n{"b":2}\n');
    git(work, "commit", "--quiet", "-am", "Other refresh");
    git(work, "push", "--quiet", "origin", "master");
    return setupResult;
  }

  it("moves the open refresh onto master, its list's change kept and the table regenerated from both", () => {
    const { dir, remote, work, follow, calls } = branched();
    const master = git(work, "rev-parse", "HEAD");
    const out = follow({ REGENERATE }, "bot/list", "list.json");
    expect(out.status, out.stderr).toBe(0);
    expect(git(remote, "rev-parse", "bot/list~1")).toBe(master);
    expect(git(remote, "show", "bot/list:list.json")).toBe("[1,2]");
    expect(git(remote, "show", `bot/list:${TABLE}`)).toBe('[1,2]\n{"b":2}');
    expect(calls()).toContainEqual(
      expect.stringMatching(
        /^pr edit 7 --title Refresh \(run 5\) --body-file /,
      ),
    );
    expect(readFileSync(join(dir, "gh.log"), "utf8")).toContain(
      "workflow run ci.yml --ref bot/list",
    );
  });

  it("leaves a refresh whose change no longer applies to master's list, and says so", () => {
    const { remote, work, follow, calls } = branched();
    const before = git(remote, "rev-parse", "bot/list");
    writeFileSync(join(work, "list.json"), "[9]\n");
    git(work, "commit", "--quiet", "-am", "A person rewrites the list");
    const out = follow({ REGENERATE }, "bot/list", "list.json");
    expect(out.status, out.stderr).toBe(0);
    expect(git(remote, "rev-parse", "bot/list")).toBe(before);
    expect(calls()).toEqual([
      "pr list --head bot/list --base master --state open --json number --jq .[0].number // empty",
      expect.stringMatching(/^pr comment 7 --body Master changed `list.json`/),
    ]);
  });

  it("says to close a refresh that changed only the table, once master's table is regenerated the same", () => {
    const { remote, work, follow, calls } = branched();
    // The refresh's own list change is undone: its branch now changes the
    // table alone, as a run that only re-tagged areas would.
    const master = git(work, "rev-parse", "HEAD");
    git(work, "checkout", "--quiet", "-B", "bot/list", "origin/bot/list");
    writeFileSync(join(work, "list.json"), "[1]\n");
    git(work, "commit", "--quiet", "-am", "Table only");
    git(work, "push", "--quiet", "--force", "origin", "bot/list");
    git(work, "checkout", "--quiet", master);
    const before = git(remote, "rev-parse", "bot/list");
    const out = follow({ REGENERATE }, "bot/list", "list.json");
    expect(out.status, out.stderr).toBe(0);
    expect(git(remote, "rev-parse", "bot/list")).toBe(before);
    expect(calls().at(-1)).toMatch(
      /^pr comment 7 --body Master now holds everything/,
    );
  });

  it("does nothing when the branch has no open pull request", () => {
    const { work, follow, calls } = setup();
    const out = follow({ REGENERATE: "false" }, "bot/list", "list.json");
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).toContain("no open pull request");
    expect(calls()).toHaveLength(1);
    expect(git(work, "status", "--porcelain")).toBe("");
  });
});
