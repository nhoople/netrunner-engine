/**
 * Advance target guard (slice FX-advance-targets).
 *
 * Whether a facedown card can be advanced is hidden from the Runner
 * (CR 10.2.2a, 10.2.2b). A Corp choice over installed cards it can advance
 * must therefore hide how many cards are on offer once a facedown card goes
 * through that test, and open even when none can take the counters. The
 * shared helper in src/state/counters/advanceTargets.ts does both, and
 * follows CR 1.18.3 (an agenda can always be advanced).
 *
 * A choice that tests advanceability on its own skips that, so no file
 * under src/ may call the tests directly or read `canAdvance`: each goes
 * through `installedCardsCorpCanAdvance` or `advanceTargetTest`. The
 * allowlist names the files that define the test, copy the printed field,
 * or ask whether the basic advance action (CR 1.18.1) is legal on one card,
 * which opens no choice over installed cards.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../..");
const SRC = join(ROOT, "src");

const ALLOWLIST: Array<{ path: string; why: string }> = [
  { path: "src/state/counters/advanceable.ts", why: "defines the test" },
  { path: "src/state/counters/advanceTargets.ts", why: "the shared helper" },
  {
    path: "src/cards/instantiateCard.ts",
    why: "copies the printed field onto the instance",
  },
  { path: "src/actions/score.ts", why: "advance action on one card" },
  {
    path: "src/legality/candidateClicks.ts",
    why: "lists the advance action per card",
  },
];

/** Direct advanceability tests that bypass the shared helper. */
const DIRECT_TESTS: Array<{ pattern: RegExp; what: string }> = [
  { pattern: /\bprintsCanBeAdvanced\s*\(/, what: "printsCanBeAdvanced(" },
  {
    pattern: /\bmayAdvanceInstalledCard\s*\(/,
    what: "mayAdvanceInstalledCard(",
  },
  { pattern: /\.canAdvance\b/, what: ".canAdvance" },
  { pattern: /\bcanAdvance\s*\(/, what: "canAdvance(" },
];

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsFiles(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}

function directTestSites(): string[] {
  const hits: string[] = [];
  for (const file of tsFiles(SRC)) {
    if (ALLOWLIST.some((a) => relative(ROOT, file) === a.path)) continue;
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      for (const { pattern, what } of DIRECT_TESTS) {
        if (pattern.test(line)) {
          hits.push(`${relative(ROOT, file)}:${i + 1} ${what}`);
        }
      }
    });
  }
  return hits;
}

describe("advance target guard", () => {
  it("no choice tests advanceability outside the shared helper (CR 10.2.2a, 1.18.3)", () => {
    expect(directTestSites()).toEqual([]);
  });

  it("allowlists only files that exist and still test advanceability", () => {
    for (const { path } of ALLOWLIST) {
      const text = readFileSync(join(ROOT, path), "utf8");
      expect(
        DIRECT_TESTS.some(({ pattern }) => pattern.test(text)),
        path,
      ).toBe(true);
    }
  });

  it("finds a direct test when one is there", () => {
    // The scan itself must catch each pattern, or the guard passes on
    // nothing.
    const samples = [
      "if (printsCanBeAdvanced(c)) return true;",
      "return mayAdvanceInstalledCard(card);",
      'if (c && (c.type === "agenda" || c.canAdvance)) {',
      "installedCorpCards(state).filter((id) => canAdvance(state, id))",
    ];
    for (const [i, sample] of samples.entries()) {
      expect(DIRECT_TESTS[i]!.pattern.test(sample)).toBe(true);
    }
  });
});
