/**
 * "Broken on purpose" in a pull request body. A new or changed check must
 * show it can fail: the PR breaks what the check guards on purpose, shows
 * the check failing, and says so in a `Broken on purpose:` line under
 * `## Proof` (Sustain in the meta repo's docs/how-we-work.md, decided
 * 2026-12-02). The `pr-body` workflow runs this on every engine PR, from
 * the base branch, so a PR cannot loosen the rule that checks it.
 *
 *   BODY="$(cat body.md)" node scripts/check-broken-on-purpose.mjs changed-files.txt
 *
 * `changed-files.txt` lists the PR's files, one per line. When one of them
 * is a check tool (CHECK_TOOLS), the body needs the line, with what was
 * broken and how the check failed, or `n/a — <reason>` (a baseline that
 * only shrinks, a table regenerated, a comment). Exits 1 without it.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * The check tools: workflows, scripts, the test setup, the baselines, and
 * the guard and coverage tests that compare the engine against them. A path
 * ending in `/` covers its folder.
 */
export const CHECK_TOOLS = [
  ".github/workflows/",
  "scripts/",
  "eslint.config.js",
  "knip.json",
  "vitest.config.ts",
  "vitest.jnet.config.ts",
  "tests/setup/",
  "tests/baselines/",
  // The playouts' known failures.
  "tests/fixtures/playout-seeds.json",
  "tests/fixtures/playout-seeds-weekly.json",
  // Every known failure names its area (TL-known-failures).
  "tests/known-failures/",
  // Tools 1.5, 1.13, 1.17, 1.19 and 1.18.
  "tests/cr-citations/",
  "tests/ability-fire/",
  // Tool 1.6.
  "tests/cr-examples/cr-example-coverage.test.ts",
  // Tool 1.14.
  "tests/rulings/rulings.test.ts",
  "tests/rulings/ruling-checks.test.ts",
  // Tools 1.3 and 1.15: the playouts, their harness and the timing walk.
  "tests/playout/",
  // Tool 1.12 and the printed-text sweep record.
  "tests/printed/printed-phrases.test.ts",
  "tests/printed/printed-numbers.test.ts",
  "tests/printed/printed-sweep.test.ts",
  // Tool 1.2, Phase 2 guard 2 and the kind names.
  "tests/effects/kind-liveness.test.ts",
  "tests/effects/kind-effect-coverage.test.ts",
  "tests/effects/kind-coverage.ts",
  "tests/effects/effect-ir-names.test.ts",
  // The procedure write guard and tool 1.10.
  "tests/state/procedure-write-guard.test.ts",
  "tests/state/direct-writes.ts",
  "tests/state/cardFlags/card-flag-inventory.test.ts",
  "tests/debug/invariants-baseline.test.ts",
  // Checks on the repository itself.
  "tests/repo/",
];

/** The files in `files` that are check tools. */
export function checkTools(files) {
  return files.filter((file) =>
    CHECK_TOOLS.some((tool) =>
      tool.endsWith("/") ? file.startsWith(tool) : file === tool,
    ),
  );
}

/** The text of the `## Proof` section, without HTML comments. */
function proofSection(body) {
  const lines = body
    .replace(/\r/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .split("\n");
  const start = lines.findIndex((l) => l.trim() === "## Proof");
  if (start < 0) return "";
  const end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
}

/**
 * What is wrong with `body`'s Broken on purpose line, or null when it has
 * one: `Broken on purpose: <what>` under `## Proof`, in bold or a list item
 * or not, with text after the colon, and a reason after an `n/a`.
 */
export function brokenOnPurposeProblem(body) {
  const line =
    /^[ \t]*(?:[-*][ \t]+)?(?:\*\*)?Broken on purpose(?:\*\*)?[ \t]*:(?:\*\*)?[ \t]*(.*)$/im.exec(
      proofSection(body),
    );
  if (!line) return 'no "Broken on purpose:" line under "## Proof"';
  const text = line[1].trim();
  if (!text) return 'the "Broken on purpose:" line is empty';
  if (/^n\/a\b/i.test(text) && !/^n\/a\s*[—–:-]\s*\S/i.test(text))
    return '"Broken on purpose: n/a" needs a reason: n/a — <reason>';
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = process.argv[2];
  if (!list)
    throw new Error("usage: check-broken-on-purpose.mjs <changed-files.txt>");
  const files = readFileSync(list, "utf8").split("\n").filter(Boolean);
  if (files.length === 0) throw new Error(`${list} lists no changed files`);
  const tools = checkTools(files);
  if (tools.length === 0) {
    console.log("No check tool changed; no Broken on purpose line needed.");
    process.exit(0);
  }
  const problem = brokenOnPurposeProblem(process.env.BODY ?? "");
  if (problem) {
    console.error(`This PR changes check tools:\n  ${tools.join("\n  ")}\n`);
    console.error(`${problem}.`);
    console.error(
      "\nBreak what the check guards on purpose, show the check failing, and " +
        "say so under ## Proof: `Broken on purpose: <what you broke, and how the check failed>`. " +
        "When nothing about a check changed (a baseline that only shrinks, a table regenerated), " +
        "write `Broken on purpose: n/a — <reason>`. See Sustain in " +
        "https://github.com/nhoople/netrunner/blob/main/docs/how-we-work.md",
    );
    process.exit(1);
  }
  console.log(
    `Check tools changed (${tools.length}); the Broken on purpose line is there.`,
  );
}
