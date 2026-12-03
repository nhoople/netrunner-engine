/**
 * Release tags on master: every `v*` tag must point at a commit that master
 * contains. A tag on a pull request's branch head, not on the squash commit
 * that merged it, ships code master never reviewed or kept (v1.148.5 did,
 * and leaked hidden ids). CI's `release-tags` job runs this on every push,
 * tag and pull request.
 *
 *   node scripts/check-release-tags.mjs [--branch origin/master]
 *
 * Exits 1 and names each tag master does not contain. The two tags in
 * KNOWN_OFF_MASTER predate this check; each is allowed only while it still
 * points at the commit recorded here, and the list may only shrink.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Tag → the commit it points at, for tags off master before this check. */
export const KNOWN_OFF_MASTER = {
  // Tagged on a Magnum Opus fix commit, not the merge (#253), 2026-10-01.
  "v1.142.0": "58e7ecdd26011dacd6c9decc68ad8fe053792ac8",
  // Tagged on the FX-breach PR's branch head after a GitHub API timeout,
  // 2026-11-29; #1092 then kept card ids out of run-state keys.
  "v1.148.5": "19dbee7b463b91e5624adc2747664c25ceec6402",
};

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

/**
 * Each `v*` tag in the repository at `cwd` whose commit `branch` does not
 * contain, other than a `known` tag still at its recorded commit, as
 * `{ tag, commit }`.
 */
export function tagsOffBranch(cwd, branch, known = KNOWN_OFF_MASTER) {
  git(cwd, "rev-parse", "--verify", "--quiet", `${branch}^{commit}`);
  const out = [];
  for (const line of git(
    cwd,
    "for-each-ref",
    "--format=%(refname:short) %(*objectname) %(objectname)",
    "refs/tags/v*",
  ).split("\n")) {
    if (!line) continue;
    // An annotated tag's commit is %(*objectname); a lightweight one's is
    // %(objectname), and its %(*objectname) is empty.
    const [tag, ...ids] = line.split(" ").filter(Boolean);
    const commit = ids[0];
    if (known[tag] === commit) continue;
    try {
      git(cwd, "merge-base", "--is-ancestor", commit, branch);
    } catch {
      out.push({ tag, commit });
    }
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf("--branch");
  const branch = at >= 0 ? process.argv[at + 1] : "origin/master";
  const off = tagsOffBranch(process.cwd(), branch);
  const tags = git(process.cwd(), "tag", "--list", "v*").split("\n").length;
  if (off.length > 0) {
    console.error(`Release tag(s) not on ${branch}:`);
    for (const { tag, commit } of off)
      console.error(`  ${tag} -> ${commit.slice(0, 12)}`);
    console.error(
      "\nTag a release only on the squash commit that merged its pull request, " +
        "after the REST API shows it merged. Release tags are protected: the " +
        "release-tags ruleset blocks deleting or moving one, so a wrong tag stays. " +
        "Ask Nathaniel. If master has the same tree under another commit, list the " +
        "tag as known here and in the meta repo's .claude/skills/sync/off-branch-tags.txt " +
        "with that commit; otherwise tag the merge commit as the next patch version " +
        "(docs/git-hygiene.md in the meta repo).",
    );
    process.exit(1);
  }
  console.log(
    `${tags} release tags, all on ${branch} (or known since before this check).`,
  );
}
