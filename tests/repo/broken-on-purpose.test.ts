/**
 * The PR body's Broken on purpose check (scripts/check-broken-on-purpose.mjs),
 * which the `pr-body` workflow runs on every PR: a PR that changes a check
 * tool says under Proof what it broke on purpose and how the check failed.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  brokenOnPurposeProblem,
  CHECK_TOOLS,
  checkTools,
} from "../../scripts/check-broken-on-purpose.mjs";

const body = (proof: string): string =>
  [
    "## Summary",
    "",
    "- A change.",
    "",
    "## Proof",
    "",
    "<!-- How the maintainer can see this working. -->",
    proof,
    "",
    "## Review",
    "",
    "high: nothing found.",
  ].join("\n");

describe("Broken on purpose in the PR body", () => {
  it("names the check tools among a PR's files: workflows, scripts, baselines, guard and coverage tests", () => {
    expect(
      checkTools([
        "src/state/run/run.ts",
        ".github/workflows/ci.yml",
        "scripts/update-ability-fire.ts",
        "tests/baselines/kind-liveness.json",
        "tests/effects/kind-liveness.test.ts",
        "tests/state/run/run.test.ts",
        "tests/generated/cr-section-owners.md",
        "vitest.config.ts",
      ]),
    ).toEqual([
      ".github/workflows/ci.yml",
      "scripts/update-ability-fire.ts",
      "tests/baselines/kind-liveness.json",
      "tests/effects/kind-liveness.test.ts",
      "vitest.config.ts",
    ]);
  });

  it("the pr-body workflow runs the rule from the base branch, so a PR cannot loosen the rule that checks it", () => {
    const workflow = readFileSync(".github/workflows/pr-body.yml", "utf8");
    expect(workflow).toMatch(
      /ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}\s+path: base\b/,
    );
    const run = workflow.slice(
      workflow.indexOf("Check the Broken on purpose line"),
    );
    expect(run).toMatch(
      /node base\/scripts\/check-broken-on-purpose\.mjs "\$RUNNER_TEMP\/changed-files\.txt"/,
    );
    expect(run).not.toMatch(/node "?scripts\/check-broken-on-purpose\.mjs/);
  });

  it("the pr-body workflow runs from the base branch's copy of itself and checks out no PR code, so a PR cannot skip it by editing it", () => {
    const workflow = readFileSync(".github/workflows/pr-body.yml", "utf8");
    // pull_request_target runs the base branch's copy of this file.
    expect(workflow).toMatch(/^ {2}pull_request_target:$/m);
    // and not pull_request, which runs the PR's own copy.
    expect(workflow).not.toMatch(/^ {2}pull_request:$/m);
    // Every checkout is of the base branch: none of the PR's head.
    const checkouts = workflow.split("uses: actions/checkout@").slice(1);
    expect(checkouts.length).toBeGreaterThan(0);
    for (const step of checkouts)
      expect(step.split(/\n\s+- /)[0]).toMatch(
        /ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/,
      );
    expect(workflow).not.toMatch(
      /pull_request\.(head|merge_commit)|github\.head_ref|refs\/pull\//,
    );
  });

  it("the pr-body workflow reads today's body from the API, so a re-run after a body fix checks the fixed body", () => {
    // The event holds the body as it was when the run started; a re-run of
    // an old failed run checked that old text (TL-slice-check).
    const workflow = readFileSync(".github/workflows/pr-body.yml", "utf8");
    expect(workflow).toMatch(
      /gh api "repos\/\$GITHUB_REPOSITORY\/pulls\/\$PR" --jq '\.body \/\/ ""' > "\$RUNNER_TEMP\/body-raw\.md"/,
    );
    expect(workflow).toMatch(/< "\$RUNNER_TEMP\/body-raw\.md"/);
    expect(workflow).toMatch(
      /BODY="\$\(cat "\$RUNNER_TEMP\/body-raw\.md"\)" node base\/scripts/,
    );
    expect(workflow).not.toMatch(/github\.event\.pull_request\.body/);
  });

  it("every check tool it names exists, so a renamed tool is not left unguarded", () => {
    expect(CHECK_TOOLS.filter((path) => !existsSync(path))).toEqual([]);
  });

  it("fails a body with no Broken on purpose line under Proof", () => {
    expect(brokenOnPurposeProblem(body("A test names the behavior."))).toBe(
      'no "Broken on purpose:" line under "## Proof"',
    );
    // Only under Proof, and not inside the template's comment.
    expect(
      brokenOnPurposeProblem(
        body("<!-- Broken on purpose: what you broke -->") +
          "\n\n## Found, not fixed\n\nBroken on purpose: misplaced",
      ),
    ).toBe('no "Broken on purpose:" line under "## Proof"');
  });

  it("fails an empty line, and an n/a without a reason", () => {
    expect(brokenOnPurposeProblem(body("Broken on purpose:"))).toBe(
      'the "Broken on purpose:" line is empty',
    );
    expect(brokenOnPurposeProblem(body("Broken on purpose: n/a"))).toBe(
      '"Broken on purpose: n/a" needs a reason: n/a — <reason>',
    );
  });

  it("passes the line in plain text, bold or a list item, and an n/a with a reason", () => {
    for (const line of [
      "Broken on purpose: a stale row in the table failed CI",
      "**Broken on purpose:** a stale row in the table failed CI",
      "- **Broken on purpose**: a stale row in the table failed CI",
      "Broken on purpose: n/a — the baseline only shrinks",
      "Broken on purpose: N/A - table regenerated, no check changed",
    ])
      expect(brokenOnPurposeProblem(body(line)), line).toBeNull();
  });
});
