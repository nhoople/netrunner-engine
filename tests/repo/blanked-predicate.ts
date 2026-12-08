/**
 * Scanner for blanked tests that check the engine's own blanking predicate
 * (TL-test-quality), used by tests/repo/blanked-predicate.test.ts.
 *
 * A test-quality audit (2026-12-07) found every test in tests/blanked/
 * passing with the engine's blanking checks deleted. The tests blanked a
 * card and then asserted `abilitiesSuppressed`, or copied that predicate
 * into the test, so they checked the engine against itself. A blanked test
 * fires the card's real trigger, unblanked and then blanked, through
 * `unblankedThenBlanked` (tests/blanked/blanked-helpers.ts), and checks what
 * a player sees.
 *
 * In each file under tests/blanked/ (subfolders too) except the helper, this
 * reports:
 *   - `predicate`: a name of the blanking machinery used at all, imported,
 *     called or read: `abilitiesSuppressed`, `resolveBlankedCardIds`,
 *     `collectBlankingEffects`, `orderBlankingEffects`,
 *     `blankingEffectDependsOn`, `facedownInstalledRunnerCard`,
 *     `LINGERING_KIND_ABILITY_BLANK`, or `lingeringEffects` (the record the
 *     blank lives in);
 *   - `continuousImport`: an import from `src/state/continuous/`, where
 *     the predicate and the blank's writer live. The helper blanks the card;
 *     a test has no other reason to reach in there;
 *   - `noFire`: a test (`it` or `test`, skipped ones too) that does not call
 *     `unblankedThenBlanked`, so it has no unblanked control and no real
 *     trigger.
 * It reads syntax only, so the name counts wherever it appears.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const ROOT = process.cwd();
const BLANKED = "tests/blanked";
const HELPER = "tests/blanked/blanked-helpers.ts";

const PREDICATE_NAMES: ReadonlySet<string> = new Set([
  "abilitiesSuppressed",
  "resolveBlankedCardIds",
  "collectBlankingEffects",
  "orderBlankingEffects",
  "blankingEffectDependsOn",
  "facedownInstalledRunnerCard",
  "LINGERING_KIND_ABILITY_BLANK",
  "lingeringEffects",
]);

export type BlankedProblem = {
  file: string;
  line: number;
  kind: "predicate" | "continuousImport" | "noFire";
  text: string;
};

const TEST_CALLS = new Set(["it", "test"]);

/** `it(...)`, `it.skip(...)`, `test.fails(...)`, …: the test's name, or null. */
function testCallName(call: ts.CallExpression): string | null {
  let callee: ts.Expression = call.expression;
  // `it.each(cases)(name, fn)`: the test is the outer call.
  if (ts.isCallExpression(callee)) callee = callee.expression;
  if (ts.isPropertyAccessExpression(callee)) callee = callee.expression;
  if (!ts.isIdentifier(callee) || !TEST_CALLS.has(callee.text)) return null;
  const first = call.arguments[0];
  return first && ts.isStringLiteralLike(first) ? first.text : "(unnamed)";
}

function callsHelper(node: ts.Node): boolean {
  let found = false;
  const visit = (n: ts.Node) => {
    if (found) return;
    if (
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === "unblankedThenBlanked"
    ) {
      found = true;
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

function scanBlankedSource(file: string, text: string): BlankedProblem[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: BlankedProblem[] = [];
  const add = (node: ts.Node, kind: BlankedProblem["kind"], what: string) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    out.push({ file, line: line + 1, kind, text: what });
  };
  const visit = (node: ts.Node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text.includes("state/continuous/")
    ) {
      add(node, "continuousImport", node.moduleSpecifier.text);
    }
    if (ts.isIdentifier(node) && PREDICATE_NAMES.has(node.text)) {
      add(node, "predicate", node.text);
    }
    if (ts.isCallExpression(node)) {
      const name = testCallName(node);
      if (name !== null && !callsHelper(node)) add(node, "noFire", name);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** Every .ts file under `dir`, subfolders included. */
function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsFiles(path);
    return name.endsWith(".ts") ? [path] : [];
  });
}

/** Scan tests/blanked/ (or one sample file) for blanked tests that check the predicate. */
export function scanBlankedTests(samplePath?: string): BlankedProblem[] {
  const files = samplePath
    ? [join(ROOT, samplePath)]
    : tsFiles(join(ROOT, BLANKED))
        .filter((f) => relative(ROOT, f) !== HELPER)
        .sort();
  return files.flatMap((path) =>
    scanBlankedSource(relative(ROOT, path), readFileSync(path, "utf8")),
  );
}
