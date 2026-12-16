/**
 * scripts/open-refresh-pr.sh, which the playouts and full-game playouts
 * workflows run to propose their refreshed known list (TL-playout-list).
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
import { describe, expect, it } from "vitest";

const SCRIPT = resolve("scripts/open-refresh-pr.sh");

const FAKE_GH = `#!/usr/bin/env bash
echo "$*" >> "$GH_LOG"
case "$1 $2" in
  "pr list") if [ -f "$GH_LOG.opened" ]; then echo 7; fi ;;
  "pr create") touch "$GH_LOG.opened" ;;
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
  const run = (...args: string[]) =>
    spawnSync("bash", [SCRIPT, ...args], {
      cwd: work,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        GH_LOG: log,
        GITHUB_REPOSITORY: "owner/repo",
      },
    });
  const calls = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .split("\n")
          .filter((l) => l !== "")
      : [];
  return { dir, remote, work, run, calls };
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

  it("refuses to run without a list to commit", () => {
    const { run } = setup();
    const out = run("bot/list", "Refresh", "../body.md");
    expect(out.status).toBe(2);
    expect(out.stderr).toContain("usage:");
  });
});
