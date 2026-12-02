/**
 * The release tag check (scripts/check-release-tags.mjs), which CI's
 * `release-tags` job runs on the real tags. Here it runs on throwaway
 * repositories, so each case shows the check failing on the break it
 * guards.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  KNOWN_OFF_MASTER,
  tagsOffBranch,
} from "../../scripts/check-release-tags.mjs";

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

function commit(cwd: string, message: string): string {
  writeFileSync(join(cwd, "file.txt"), message);
  git(cwd, "add", "file.txt");
  git(cwd, "commit", "--quiet", "-m", message);
  return git(cwd, "rev-parse", "HEAD");
}

/** A repository with master at a release commit, tagged v1.0.0. */
function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "release-tags-"));
  repos.push(dir);
  git(dir, "init", "--quiet", "--initial-branch=master");
  commit(dir, "first release");
  git(dir, "tag", "-a", "v1.0.0", "-m", "v1.0.0");
  return dir;
}

afterEach(() => {
  for (const dir of repos.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

describe("release tags on master", () => {
  it("passes when every release tag is on master, annotated or lightweight", () => {
    const dir = repo();
    commit(dir, "second release");
    git(dir, "tag", "v1.1.0");
    expect(tagsOffBranch(dir, "master", {})).toEqual([]);
  });

  it("fails a tag on a pull request's branch head that master never merged", () => {
    const dir = repo();
    git(dir, "checkout", "--quiet", "-b", "claude/fix");
    const head = commit(dir, "branch head");
    git(dir, "tag", "-a", "v1.0.1", "-m", "v1.0.1");
    git(dir, "checkout", "--quiet", "master");
    // The squash merge: the same change, as a different commit.
    commit(dir, "branch head (#1)");
    expect(tagsOffBranch(dir, "master", {})).toEqual([
      { tag: "v1.0.1", commit: head },
    ]);
  });

  it("allows a known tag only while it points at its recorded commit", () => {
    const dir = repo();
    git(dir, "checkout", "--quiet", "-b", "old");
    const old = commit(dir, "old branch");
    git(dir, "tag", "v0.9.0");
    git(dir, "checkout", "--quiet", "master");
    expect(tagsOffBranch(dir, "master", { "v0.9.0": old })).toEqual([]);
    const moved = commit(dir, "elsewhere");
    git(dir, "checkout", "--quiet", "old");
    const other = commit(dir, "moved");
    git(dir, "tag", "-f", "v0.9.0", other);
    expect(moved).not.toBe(other);
    expect(tagsOffBranch(dir, "master", { "v0.9.0": old })).toEqual([
      { tag: "v0.9.0", commit: other },
    ]);
  });

  it("fails loudly on a branch that does not exist, rather than passing", () => {
    expect(() => tagsOffBranch(repo(), "origin/master", {})).toThrow();
  });

  it("knows only the two tags that were off master before the check", () => {
    // Adding a tag here needs Nathaniel's agreement in the PR.
    expect(Object.keys(KNOWN_OFF_MASTER).sort()).toEqual([
      "v1.142.0",
      "v1.148.5",
    ]);
  });
});
