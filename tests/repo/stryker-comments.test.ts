/**
 * Stryker reads every `// Stryker disable` and `// Stryker restore` comment
 * in `src/`, and each `disable` ends where its `restore` says (15a).
 *
 * Stryker reads such a comment only when it leads a node of the syntax tree:
 * a statement, a `case`, a declaration. A `restore` that is the last thing in
 * its block leads nothing, so it is skipped without a word and the mutators
 * stay off to the end of the file. Seven such comments kept 1,031 mutants out
 * of every run until 2026-12-25. Put the comment after the block's `}`,
 * before the code that follows.
 *
 * The comments are read with switchLines (stryker/pr-plan.mjs), as the pull
 * request's mutation run reads them.
 */
import { globSync, readFileSync } from "node:fs";
import { Instrumenter } from "@stryker-mutator/instrumenter";
import { describe, expect, it } from "vitest";
import { switchLines } from "../../stryker/pr-plan.mjs";

/** Code no comment above it can lead: a closing bracket, or the rest of an expression or statement. */
const LEADS_NOTHING = /^\s*([)}\]?:,;&|=]|\.(?!\.\.)|(else|catch|finally)\b)/;

const isCode = (line: string) => !/^\s*(\/\/|$)/.test(line);

/** What is wrong with a file's Stryker comments, as `line: problem`. */
function problems(text: string): string[] {
  const lines = text.split("\n");
  const read = new Map(switchLines(text));
  const out: string[] = [];
  let open: { line: number; mutators: string } | undefined;
  lines.forEach((code, i) => {
    const m = /Stryker (disable|restore) (?!next-line)([\w, ]+)/.exec(code);
    if (!m) return;
    const line = i + 1;
    const next = read.get(line);
    // At the end of the file nothing is left to turn on again.
    const atEnd = m[1] === "restore" && !lines.slice(line).some(isCode);
    if (
      !atEnd &&
      (next === undefined || LEADS_NOTHING.test(lines[next - 1]!))
    ) {
      out.push(`${line}: Stryker does not read this ${m[1]}`);
      return;
    }
    const mutators = m[2]!.trim();
    if (m[1] === "disable") {
      if (open) out.push(`${open.line}: no restore before the next disable`);
      open = { line, mutators };
    } else if (open?.mutators === mutators) open = undefined;
    else out.push(`${line}: restores what no disable above it turned off`);
  });
  if (open) out.push(`${open.line}: never restored`);
  return out;
}

const quiet = () => false;
const silent = () => {};
const logger = {
  isTraceEnabled: quiet,
  isDebugEnabled: quiet,
  isInfoEnabled: quiet,
  isWarnEnabled: quiet,
  isErrorEnabled: quiet,
  isFatalEnabled: quiet,
  trace: silent,
  debug: silent,
  info: silent,
  warn: silent,
  error: silent,
  fatal: silent,
};

/** Whether Stryker mutates the `"end"` text of a source, which comes after its restore. */
async function endIsTested(text: string): Promise<boolean> {
  const { mutants } = await new Instrumenter(logger as never).instrument(
    [{ name: "sample.ts", content: text, mutate: true }],
    {
      plugins: null,
      excludedMutations: [],
      ignorers: [],
      noHeader: false,
      legacyDecorators: true,
    },
  );
  const line = text.split("\n").findIndex((l) => l.includes('"end"'));
  const at = mutants.filter(
    (m) => m.location.start.line === line && m.mutatorName === "StringLiteral",
  );
  expect(at).toHaveLength(1);
  return at[0]!.status !== "Ignored";
}

const OFF = "// Stryker disable StringLiteral: a reason";
const ON = "// Stryker restore StringLiteral";

/** Where a restore can sit, and whether Stryker reads it there. */
const PLACES: [string, boolean, string][] = [
  [
    "before a statement",
    true,
    `function f(a) {\n${OFF}\na("x");\n${ON}\na("end");\n}`,
  ],
  [
    "after an if's block",
    true,
    `function f(a) {\nif (a) {\n${OFF}\nreturn "x";\n}\n${ON}\nreturn "end";\n}`,
  ],
  [
    "last in an if's block",
    false,
    `function f(a) {\nif (a) {\n${OFF}\nreturn "x";\n${ON}\n}\nreturn "end";\n}`,
  ],
  [
    "before a case",
    true,
    `function f(a) {\nswitch (a) {\ncase 1: {\n${OFF}\nreturn "x";\n}\n${ON}\ncase 2:\nreturn "end";\n}\n}`,
  ],
  [
    "last in a case's block",
    false,
    `function f(a) {\nswitch (a) {\ncase 1: {\n${OFF}\nreturn "x";\n${ON}\n}\ncase 2:\nreturn "end";\n}\n}`,
  ],
  [
    "before a function and its comment",
    true,
    `function f() {\n${OFF}\nreturn "x";\n}\n\n${ON}\n/**\n * Text.\n */\nfunction g() {\nreturn "end";\n}`,
  ],
  [
    "last in a function",
    false,
    `function f() {\n${OFF}\nreturn "x";\n${ON}\n}\n\nfunction g() {\nreturn "end";\n}`,
  ],
  [
    "before a loop",
    true,
    `function f(a) {\n${OFF}\na("x");\n${ON}\nwhile (a("end")) a();\n}`,
  ],
  [
    "before a spread",
    true,
    `const l = [\n${OFF}\n"x",\n${ON}\n...f("end"),\n];`,
  ],
  [
    "before the rest of an expression",
    false,
    `function f(a) {\n${OFF}\nreturn a("x")\n${ON}\n&& a("end");\n}`,
  ],
];

describe("Stryker's comments in src/", () => {
  it.each(PLACES)(
    "a restore %s: read by Stryker, and passed here, is %s",
    async (_place, read, text) => {
      expect(await endIsTested(text)).toBe(read);
      const line = text.split("\n").indexOf(ON) + 1;
      const found = problems(text);
      if (read) expect(found).toEqual([]);
      else
        expect(found).toContain(`${line}: Stryker does not read this restore`);
    },
  );

  it("sees a disable never restored, one restored by another name, and a comment switchLines does not find", () => {
    expect(problems(`${OFF}\na("x"); ${ON}\nb();`)).toEqual([
      "2: Stryker does not read this restore",
      "1: never restored",
    ]);
    // The last thing in a file has nothing to turn on again.
    expect(problems(`${OFF}\na("x");\n${ON}\n`)).toEqual([]);
    expect(problems(`${OFF}\na("x");`)).toEqual(["1: never restored"]);
    expect(
      problems(`${OFF}\na("x");\n// Stryker restore ObjectLiteral\nb();`),
    ).toEqual([
      "3: restores what no disable above it turned off",
      "1: never restored",
    ]);
  });

  it("each is read, and each disable has its restore: put a restore after the block's closing bracket, before the code that follows", () => {
    const files = globSync("src/**/*.ts");
    let comments = 0;
    const found = files.flatMap((file) => {
      const text = readFileSync(file, "utf8");
      comments += switchLines(text).length;
      return problems(text).map((p) => `${file}:${p}`);
    });
    // Not passing because it reads nothing.
    expect(comments).toBeGreaterThan(20);
    expect(found).toEqual([]);
  });
});
