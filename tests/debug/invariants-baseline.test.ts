/**
 * The shape of tests/baselines/invariants.json, which the setup hook in
 * tests/setup/invariants.ts compares each test against. The hook fails a
 * test that finds a new problem or no longer finds a recorded one; this file
 * catches entries the hook never visits, so the baseline only shrinks.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PROBLEM_RULES } from "../../src/index.js";

type Baseline = Record<string, Record<string, Record<string, string | null>>>;

const baseline = JSON.parse(
  readFileSync(
    new URL("../baselines/invariants.json", import.meta.url),
    "utf8",
  ),
) as Baseline;

/** Ignore quoting and escapes when looking for a test name in its source. */
const plain = (text: string) => text.replace(/[\\"'`]/g, "");

/**
 * Template-literal titles in `source` (a test named in a loop, such as
 * `the ${viewer} sees ...`), each as a pattern where `${...}` stands for any
 * text, so a baseline entry for each name the loop makes is still found.
 */
function titleTemplates(source: string): RegExp[] {
  return [...source.matchAll(/`((?:[^`\\]|\\.)*\$\{(?:[^`\\]|\\.)*)`/g)].map(
    ([, body]) =>
      new RegExp(
        `^${plain(body!)
          .split(/\$\{[^}]*\}/)
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join(".+")}$`,
      ),
  );
}

describe("invariants baseline", () => {
  it("names only test files that exist", () => {
    const missing = Object.keys(baseline).filter((file) => !existsSync(file));
    expect(missing).toEqual([]);
  });

  it("names only tests that are still in their file", () => {
    const missing: string[] = [];
    for (const [file, tests] of Object.entries(baseline)) {
      if (!existsSync(file)) continue;
      const raw = readFileSync(file, "utf8");
      const source = plain(raw);
      const templates = titleTemplates(raw);
      for (const name of Object.keys(tests)) {
        if (name === "(outside a test)") continue;
        const last = plain(name.split(" > ").pop()!);
        if (source.includes(last)) continue;
        if (templates.some((title) => title.test(last))) continue;
        missing.push(`${file} > ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("lists known problem codes, sorted, without empty entries, each with an area or null", () => {
    // Which area, and that it is still open, is tests/known-failures/'s check.
    const bad: string[] = [];
    for (const [file, tests] of Object.entries(baseline)) {
      for (const [name, entry] of Object.entries(tests)) {
        const where = `${file} > ${name}`;
        if (
          typeof entry !== "object" ||
          entry === null ||
          Array.isArray(entry)
        ) {
          bad.push(`${where}: not a { code: area } object`);
          continue;
        }
        const codes = Object.keys(entry);
        if (codes.length === 0) bad.push(`${where}: empty`);
        if (codes.join() !== [...codes].sort().join())
          bad.push(`${where}: unsorted`);
        for (const code of codes) {
          if (!(code in PROBLEM_RULES))
            bad.push(`${where}: unknown code ${code}`);
          const area = entry[code];
          if (area !== null && typeof area !== "string")
            bad.push(`${where}: ${code} names an area that is not a string`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("keeps files and tests in sorted order, as the update script writes them", () => {
    const files = Object.keys(baseline);
    expect(files).toEqual([...files].sort());
    for (const tests of Object.values(baseline)) {
      const names = Object.keys(tests);
      expect(names).toEqual([...names].sort());
    }
  });
});
