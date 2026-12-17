/**
 * What CI's `mutation` job mutates on a pull request (TL-test-speed,
 * scripts/mutation-scope.ts): the changed src/ lines and the statements that
 * call a changed function.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  MAX_CALL_SITES,
  changedLines,
  mutationScope,
  toRanges,
} from "../../scripts/mutation-scope.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

/** A throwaway repo root holding these src/ files. */
function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "mutation-scope-"));
  dirs.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

describe("changedLines", () => {
  it("reads the new-side lines of each hunk, skipping pure deletions and deleted files", () => {
    const diff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -3,0 +4,2 @@ function f() {",
      "+  one();",
      "+  two();",
      "@@ -10 +12 @@",
      "-  old();",
      "+  new();",
      "@@ -20,3 +21,0 @@",
      "diff --git a/src/gone.ts b/src/gone.ts",
      "--- a/src/gone.ts",
      "+++ /dev/null",
      "@@ -1,4 +0,0 @@",
    ].join("\n");
    expect([...changedLines(diff)]).toEqual([
      ["src/a.ts", new Set([4, 5, 12])],
    ]);
  });

  it("does not count a line that only gains or loses a leading export", () => {
    const diff = [
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,2 +1,3 @@",
      "-/** Old doc. */",
      "-export function f(n: number): number {",
      "+/** New doc. */",
      "+function f(n: number): number {",
      "+  // note",
      "@@ -9 +10 @@",
      "-function g() {",
      "+export function g() {",
    ].join("\n");
    expect([...changedLines(diff)]).toEqual([["src/a.ts", new Set([1, 3])]]);
  });

  it("still counts the export line's neighbours, and a line whose text changes too", () => {
    const diff = [
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,2 +1,2 @@",
      "-export function f(n: number): number {",
      "-  return n + 1;",
      "+function f(n: number, m: number): number {",
      "+  return n + m;",
    ].join("\n");
    expect([...changedLines(diff)]).toEqual([["src/a.ts", new Set([1, 2])]]);
  });

  it("counts context lines toward the new-side line numbers without marking them", () => {
    const diff = [
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -4,3 +4,3 @@",
      " keep();",
      "-  old();",
      "+  new();",
      " keep();",
    ].join("\n");
    expect([...changedLines(diff)]).toEqual([["src/a.ts", new Set([5])]]);
  });
});

describe("toRanges", () => {
  it("joins neighbouring lines into inclusive ranges", () => {
    expect(toRanges([9, 3, 4, 5, 7, 9])).toEqual([
      [3, 5],
      [7, 7],
      [9, 9],
    ]);
  });
});

describe("mutationScope", () => {
  it("adds the statements that call a changed function, not the import that names it", () => {
    const root = tree({
      "src/rules.ts": [
        "export function gain(n: number): number {", // 1
        "  return n + 1;", // 2
        "}", // 3
        "export const untouched = (n: number) => n * 2;", // 4
      ].join("\n"),
      "src/caller.ts": [
        'import { gain, untouched } from "./rules.js";', // 1
        "export function twice(n: number): number {", // 2
        "  const once = gain(n);", // 3
        "  return gain(", // 4
        "    once,", // 5
        "  );", // 6
        "}", // 7
        "export const other = untouched(3);", // 8
      ].join("\n"),
    });
    const scope = mutationScope(
      root,
      ["src/rules.ts", "src/caller.ts"],
      new Map([["src/rules.ts", new Set([2])]]),
    );
    expect(scope).toEqual({
      mutate: ["src/caller.ts:3-6", "src/rules.ts:2-2"],
      widelyCalled: [],
    });
  });

  it("adds no callers for a function that only loses its export, and adds them when its body changes too", () => {
    const after = [
      "function gain(n: number): number {", // 1
      "  return n + 2;", // 2
      "}", // 3
      "export const twice = (n: number) => gain(gain(n));", // 4
    ].join("\n");
    const root = tree({ "src/rules.ts": after });
    const exportOnly = [
      "--- a/src/rules.ts",
      "+++ b/src/rules.ts",
      "@@ -1 +1 @@",
      "-export function gain(n: number): number {",
      "+function gain(n: number): number {",
    ];
    expect(
      mutationScope(root, ["src/rules.ts"], changedLines(exportOnly.join("\n")))
        .mutate,
    ).toEqual([]);
    const bodyToo = [
      ...exportOnly,
      "@@ -2 +2 @@",
      "-  return n + 1;",
      "+  return n + 2;",
    ];
    expect(
      mutationScope(root, ["src/rules.ts"], changedLines(bodyToo.join("\n")))
        .mutate,
    ).toEqual(["src/rules.ts:2-2", "src/rules.ts:4-4"]);
  });

  it("follows a changed arrow function held in a const", () => {
    const root = tree({
      "src/rules.ts": "export const lose = (n: number) =>\n  n - 1;\n",
      "src/caller.ts":
        'import { lose } from "./rules.js";\nexport const left = lose(4);\n',
    });
    const scope = mutationScope(
      root,
      ["src/rules.ts", "src/caller.ts"],
      new Map([["src/rules.ts", new Set([2])]]),
    );
    expect(scope.mutate).toEqual(["src/caller.ts:2-2", "src/rules.ts:2-2"]);
  });

  it(`leaves out the callers of a function called from more than ${MAX_CALL_SITES} statements`, () => {
    const calls = Array.from(
      { length: MAX_CALL_SITES + 1 },
      (_, i) => `export const c${i} = gain(${i});`,
    );
    const root = tree({
      "src/rules.ts": "export function gain(n: number) {\n  return n + 1;\n}\n",
      "src/caller.ts": ['import { gain } from "./rules.js";', ...calls].join(
        "\n",
      ),
    });
    const scope = mutationScope(
      root,
      ["src/rules.ts", "src/caller.ts"],
      new Map([["src/rules.ts", new Set([2])]]),
    );
    expect(scope).toEqual({
      mutate: ["src/rules.ts:2-2"],
      widelyCalled: [
        { name: "gain", file: "src/rules.ts", callSites: MAX_CALL_SITES + 1 },
      ],
    });
  });

  it("mutates nothing outside src/ TypeScript", () => {
    const root = tree({ "src/data.json": "{}" });
    const scope = mutationScope(
      root,
      [],
      new Map([
        ["scripts/tool.ts", new Set([1])],
        ["src/data.json", new Set([1])],
      ]),
    );
    expect(scope.mutate).toEqual([]);
  });
});
