/**
 * Scanner for hand-built state in tests (CR audit tool 1.21), used by
 * tests/repo/hand-built-state.test.ts.
 *
 * It counts two kinds of write in `tests/**\/*.ts` (fixtures excepted), read
 * from the syntax tree so a write split over lines or through a cast counts:
 *   - `run`: a run object written to `run` by hand, as a literal
 *     (`s.run = { … }`) or from a local factory (`s.run = runState(…)`). Only
 *     `null` or `undefined`, which end a run, is not counted;
 *   - `zone`: a card's `zone` written directly (`card.zone = …`, any
 *     assignment operator, or `Object.assign(card, { zone })`).
 * The scan reads syntax only, so a `run` or `zone` field on any object
 * counts; a false hit can only add to the baseline, never hide a write.
 * The engine reaches a run only through its run start and steps, and a zone
 * only through `moveCard`, so `tests/helpers/setup.ts` sets both up that way.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

export const ROOT = process.cwd();

const KINDS = ["run", "zone"] as const;
type HandBuiltKind = (typeof KINDS)[number];

export type HandBuiltWrite = {
  file: string;
  line: number;
  kind: HandBuiltKind;
  text: string;
};

/** Scanner samples, not test setup. */
const SKIPPED_FOLDERS = ["tests/fixtures/"];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts"))
      out.push(path);
  }
  return out.sort();
}

/** Strip parentheses, `as`, `satisfies`, `<T>x` and `x!`. */
function strip(node: ts.Expression): ts.Expression {
  let n = node;
  while (
    ts.isParenthesizedExpression(n) ||
    ts.isAsExpression(n) ||
    ts.isNonNullExpression(n) ||
    ts.isTypeAssertionExpression(n) ||
    ts.isSatisfiesExpression(n)
  ) {
    n = n.expression;
  }
  return n;
}

/** The property a target names: `x.name` or `x["name"]`. */
function propertyName(target: ts.Expression): string | null {
  const t = strip(target);
  if (ts.isPropertyAccessExpression(t)) return t.name.text;
  if (
    ts.isElementAccessExpression(t) &&
    ts.isStringLiteralLike(t.argumentExpression)
  ) {
    return t.argumentExpression.text;
  }
  return null;
}

/** `null` or `undefined`: ending a run, not building one. */
function endsRun(value: ts.Expression): boolean {
  const v = strip(value);
  return (
    v.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isIdentifier(v) && v.text === "undefined")
  );
}

const ASSIGNMENT_OPERATORS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
]);

/** The hand-built writes in one file's text. */
function scanSource(file: string, text: string): HandBuiltWrite[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: HandBuiltWrite[] = [];
  const record = (node: ts.Node, kind: HandBuiltKind): void => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    out.push({
      file,
      line: line + 1,
      kind,
      text: node.getText(sf).replace(/\s+/g, " ").slice(0, 120),
    });
  };
  const check = (
    node: ts.Node,
    name: string | null,
    value: ts.Expression,
  ): void => {
    if (name === "zone") record(node, "zone");
    else if (name === "run" && !endsRun(value)) record(node, "run");
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isBinaryExpression(node) &&
      ASSIGNMENT_OPERATORS.has(node.operatorToken.kind)
    ) {
      check(node, propertyName(node.left), node.right);
    } else if (ts.isCallExpression(node)) {
      const callee = strip(node.expression);
      if (
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === "assign" &&
        ts.isIdentifier(callee.expression) &&
        callee.expression.text === "Object"
      ) {
        for (const arg of node.arguments.slice(1)) {
          const literal = strip(arg);
          if (!ts.isObjectLiteralExpression(literal)) continue;
          for (const prop of literal.properties) {
            if (ts.isShorthandPropertyAssignment(prop)) {
              check(prop, prop.name.text, prop.name);
            } else if (
              ts.isPropertyAssignment(prop) &&
              (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))
            ) {
              check(prop, prop.name.text, prop.initializer);
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** Every hand-built write in the tests, or in the one file `samplePath` names. */
export function scanHandBuiltState(samplePath?: string): HandBuiltWrite[] {
  const paths = samplePath
    ? [join(ROOT, samplePath)]
    : walk(join(ROOT, "tests"));
  const out: HandBuiltWrite[] = [];
  for (const path of paths) {
    const file = relative(ROOT, path).split("\\").join("/");
    if (!samplePath && SKIPPED_FOLDERS.some((f) => file.startsWith(f))) {
      continue;
    }
    out.push(...scanSource(file, readFileSync(path, "utf8")));
  }
  return out;
}

/** `{ file: { kind: count } }`, keys sorted. */
export type HandBuiltCounts = Record<
  string,
  Partial<Record<HandBuiltKind, number>>
>;

export function countHandBuilt(
  writes: readonly HandBuiltWrite[],
): HandBuiltCounts {
  const counts: HandBuiltCounts = {};
  for (const w of [...writes].sort((a, b) => a.file.localeCompare(b.file))) {
    const entry = (counts[w.file] ??= {});
    entry[w.kind] = (entry[w.kind] ?? 0) + 1;
  }
  for (const entry of Object.values(counts)) {
    for (const kind of Object.keys(entry).sort() as HandBuiltKind[]) {
      const n = entry[kind]!;
      delete entry[kind];
      entry[kind] = n;
    }
  }
  return counts;
}

/**
 * What differs from the baseline: a count above it (a new hand-built write)
 * or below it (a converted one, so the baseline must be lowered).
 */
export function baselineProblems(
  baseline: HandBuiltCounts,
  found: HandBuiltCounts,
  regenerate: string,
): string[] {
  const problems: string[] = [];
  const files = [
    ...new Set([...Object.keys(baseline), ...Object.keys(found)]),
  ].sort();
  for (const file of files) {
    for (const kind of KINDS) {
      const was = baseline[file]?.[kind] ?? 0;
      const now = found[file]?.[kind] ?? 0;
      if (now > was) {
        problems.push(
          kind === "run"
            ? `${file}: run objects written by hand: ${now}, baseline ${was}. Set up the run with startRunAt in tests/helpers/setup.ts, which starts it with the basic run action and walks its steps (CR 6.1, 6.9)`
            : `${file}: direct zone writes: ${now}, baseline ${was}. Put the card with putCard, or host it with hostCard, in tests/helpers/setup.ts, which move it with moveCard (CR 4.1.1c, 4.1.2b)`,
        );
      } else if (now < was) {
        problems.push(
          `${file}: ${kind} ${was}→${now}, below the baseline. Lower it with ${regenerate}`,
        );
      }
    }
  }
  return problems;
}
