/**
 * Scanner for made-up test cards (TL-test-quality), used by
 * tests/repo/test-cards.test.ts.
 *
 * Tests use real cards by default (Nathaniel, 2026-12-08). A test that
 * names a real card uses it as printed (tests/repo/hand-built-state.ts
 * counts a printed characteristic written by hand). A made-up card, built
 * with `testCard` (tests/helpers/setup.ts), is allowed only when no printed
 * card exercises the rule, and each one is on the allow list in
 * tests/baselines/test-cards.json with a one-line reason and the open area
 * whose rules it tests, so that area can swap in a real card where one
 * exists. The list may only shrink.
 *
 * This reads every `testCard(…)` call under tests/ except the helpers'
 * own folder (tests/helpers/, which defines and tests `testCard`) and the
 * check's sample, and reports its file, line and id (null when the id is
 * passed along by a local helper rather than written at the call; `testCard`
 * itself refuses an id not on the list when the test runs).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

export const ROOT = process.cwd();
const SKIP_DIRS = new Set(["tests/helpers"]);
/** The check's own sample of made-up cards it must catch. */
const SAMPLE = "tests/fixtures/test-cards-sample.ts";

export type TestCardUse = { file: string; line: number; id: string | null };

function testFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return SKIP_DIRS.has(relative(ROOT, path)) ? [] : testFiles(path);
    }
    return name.endsWith(".ts") && relative(ROOT, path) !== SAMPLE
      ? [path]
      : [];
  });
}

function isTestCardCall(node: ts.CallExpression): boolean {
  const callee = node.expression;
  return (
    (ts.isIdentifier(callee) && callee.text === "testCard") ||
    (ts.isPropertyAccessExpression(callee) && callee.name.text === "testCard")
  );
}

/** The `id` of a `testCard` call's options, when it is a string literal. */
function literalId(node: ts.CallExpression): string | null {
  const options = node.arguments[3];
  if (!options || !ts.isObjectLiteralExpression(options)) return null;
  for (const prop of options.properties) {
    if (
      ts.isPropertyAssignment(prop) &&
      ts.isIdentifier(prop.name) &&
      prop.name.text === "id" &&
      ts.isStringLiteralLike(prop.initializer)
    ) {
      return prop.initializer.text;
    }
  }
  return null;
}

function scanTestCardSource(file: string, text: string): TestCardUse[] {
  // Most test files never call it: skip parsing them.
  if (!text.includes("testCard")) return [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: TestCardUse[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && isTestCardCall(node)) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      out.push({ file, line: line + 1, id: literalId(node) });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** Every `testCard` call in the tests, or in the one file `samplePath` names. */
export function scanTestCards(samplePath?: string): TestCardUse[] {
  const paths = samplePath
    ? [join(ROOT, samplePath)]
    : testFiles(join(ROOT, "tests")).sort();
  return paths.flatMap((path) =>
    scanTestCardSource(relative(ROOT, path), readFileSync(path, "utf8")),
  );
}

/** One allowed made-up card. */
export type AllowedTestCard = {
  id: string;
  file: string;
  /** The open area whose rules the card tests (tests/known-failures/areas.ts). */
  area: string;
  /** Why no printed card exercises the rule. */
  reason: string;
};

/**
 * Whether `file` still names `id` as a string ("test-…"), anywhere in it.
 * An id a local helper passes to `testCard` is written apart from the call
 * (`const RUNNER_ABILITY = "test-runner-ability"`), so the entry stays while
 * the file names it; drop the string with the card.
 */
function fileNames(file: string, id: string): boolean {
  try {
    return readFileSync(join(ROOT, file), "utf8").includes(`"${id}"`);
  } catch {
    return false;
  }
}

/**
 * What is wrong between the made-up cards in use and the allow list: a
 * literal id not on it, an entry whose file no longer names its id, an
 * entry without a reason or an open area. An id a helper passes along
 * (not a literal at the call) is checked when the test runs: `testCard`
 * refuses an id not on the list.
 */
export function testCardProblems(
  uses: readonly TestCardUse[],
  allowed: readonly AllowedTestCard[],
  isOpenArea: (tag: string) => boolean,
  names: (file: string, id: string) => boolean = fileNames,
): string[] {
  const key = (file: string, id: string) => `${file} ${id}`;
  const listed = new Map(allowed.map((a) => [key(a.file, a.id), a]));
  const used = new Set<string>();
  const problems: string[] = [];
  for (const use of uses) {
    if (use.id === null) continue;
    used.add(key(use.file, use.id));
    if (!listed.has(key(use.file, use.id))) {
      problems.push(
        `${use.file}:${use.line}: made-up card ${use.id} is not on the allow list (tests/baselines/test-cards.json). Use a real card that prints what the test needs; a made-up card is allowed only when none does (Nathaniel, 2026-12-08)`,
      );
    }
  }
  for (const entry of allowed) {
    if (!used.has(key(entry.file, entry.id)) && !names(entry.file, entry.id)) {
      problems.push(
        `${entry.file}: ${entry.id} is on the allow list but no test makes it: remove it (the list only shrinks)`,
      );
    }
    if (!entry.reason.trim()) {
      problems.push(`${entry.file}: ${entry.id} has no reason`);
    }
    if (!isOpenArea(entry.area)) {
      problems.push(
        `${entry.file}: ${entry.id} names ${entry.area}, not an open area (tests/known-failures/areas.ts)`,
      );
    }
  }
  return problems;
}
