/**
 * Every derez goes through `derezCard` in src/state/rez/rez.ts (CR 8.1.3;
 * area 7, slice 7c). A rezzed card is turned facedown only there, so each
 * derez gets the same steps after it: the `derez_card` event, "this run"
 * for ice (Saker), the cards hosted on it, Keros Mcintyre's "the first time
 * you derez a piece of ice each turn" and Maui's count.
 *
 * This guard reads src/** for code that marks a card not rezzed itself
 * (`x.rezzed = false`, or `rezzed: false` in an object) outside
 * src/state/rez/. A card that leaves play, or enters it as a new object,
 * is not derezzed (CR 8.1.3a, 1.12.1): it uses `markNotRezzed` in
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
      count: 3,
      why: "the default board's placeholder cards are created in R&D, the stack and the grip, never in play",
    },
  ];

const PATTERN = /\.rezzed\s*=\s*false\b|\brezzed\s*:\s*false\b/g;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (entry.name.endsWith(".ts")) out.push(path);
  }
  return out;
}

/** Writes that mark a card not rezzed outside src/state/rez/, by file. */
function inlineDerezWrites(): Record<string, string[]> {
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

describe("Every derez goes through derezCard (CR 8.1.3)", () => {
  it("no code outside src/state/rez/ marks a card not rezzed, except the listed exceptions", () => {
    const found = inlineDerezWrites();
    const problems: string[] = [];
    for (const [file, writes] of Object.entries(found)) {
      const allowed = EXCEPTIONS.find((e) => e.path === file)?.count ?? 0;
      if (writes.length > allowed) {
        problems.push(
          ...writes,
          `  → ${file} marks a card not rezzed ${writes.length} time(s), ${allowed} allowed. Derez it with derezCard (src/state/rez/rez.ts); for a card that leaves play or enters it as a new object, use markNotRezzed (src/state/rez/active.ts).`,
        );
      }
    }
    expect(problems).toEqual([]);
  });

  it("each exception is still needed, so the list only shrinks", () => {
    const found = inlineDerezWrites();
    const stale = EXCEPTIONS.filter(
      (e) => (found[e.path]?.length ?? 0) < e.count,
    ).map(
      (e) =>
        `${e.path} keeps ${found[e.path]?.length ?? 0} of ${e.count}: lower its count in EXCEPTIONS`,
    );
    expect(stale).toEqual([]);
  });
});
