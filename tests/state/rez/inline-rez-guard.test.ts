/**
 * Every rez goes through the rez procedure, `rezCard` in
 * src/state/rez/rez.ts (CR 8.1.2, 8.1.2e; area 7, slice 7b). A card is
 * marked rezzed only there, so each rez gets the "cannot rez" check, the
 * rez cost's modifiers, the additional costs, the alternate payments, the
 * checkpoint and the steps after the rez (EMP Device's count among them).
 *
 * This guard reads src/** for code that marks a card rezzed itself
 * (`x.rezzed = true`, or `rezzed: true` in an object) outside
 * src/state/rez/. A card that becomes active without a rez (an agenda in a
 * score area, a card turned into a counter) uses `markActiveWithoutRez` in
 * src/state/rez/active.ts. The few exceptions are listed below by file and
 * count, each with its reason; the list only shrinks.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

/** Exceptions: file, how many writes it may keep, and why. */
const EXCEPTIONS: ReadonlyArray<{ path: string; count: number; why: string }> =
  [
    {
      path: "src/state/setupAndEnd/createGame.ts",
      count: 1,
      why: "an identity starts the game faceup and active; it is never rezzed (CR 1.8.3d)",
    },
    {
      path: "src/effects/access/accessKinds.ts",
      count: 1,
      why: "Archangel-class ice accessed from R&D or HQ is marked rezzed to be encountered; slice 7c clears it with the Leech skipped test (CR 8.1.1)",
    },
  ];

const PATTERN = /\.rezzed\s*=\s*true\b|\brezzed\s*:\s*true\b/g;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (entry.name.endsWith(".ts")) out.push(path);
  }
  return out;
}

/** Writes that mark a card rezzed outside src/state/rez/, by file. */
function inlineRezWrites(): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  for (const file of walk(join(ROOT, "src"))) {
    const rel = relative(ROOT, file).split("\\").join("/");
    if (rel.startsWith("src/state/rez/")) continue;
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, "");
      if (code.trimStart().startsWith("*")) return;
      for (const _ of code.matchAll(PATTERN)) {
        (found[rel] ??= []).push(`${rel}:${i + 1}: ${line.trim()}`);
      }
    });
  }
  return found;
}

describe("Every rez goes through the rez procedure (CR 8.1.2e)", () => {
  it("no code outside src/state/rez/ marks a card rezzed, except the listed exceptions", () => {
    const found = inlineRezWrites();
    const problems: string[] = [];
    for (const [file, writes] of Object.entries(found)) {
      const allowed = EXCEPTIONS.find((e) => e.path === file)?.count ?? 0;
      if (writes.length > allowed) {
        problems.push(
          ...writes,
          `  → ${file} marks a card rezzed ${writes.length} time(s), ${allowed} allowed. Rez it with rezCard (src/state/rez/rez.ts); for an agenda or counter that becomes active without a rez, use markActiveWithoutRez (src/state/rez/active.ts).`,
        );
      }
    }
    expect(problems).toEqual([]);
  });

  it("each exception is still needed, so the list only shrinks", () => {
    const found = inlineRezWrites();
    const stale = EXCEPTIONS.filter(
      (e) => (found[e.path]?.length ?? 0) < e.count,
    ).map(
      (e) =>
        `${e.path} keeps ${found[e.path]?.length ?? 0} of ${e.count}: lower its count in EXCEPTIONS`,
    );
    expect(stale).toEqual([]);
  });
});
