/**
 * Finds every access to a game state's text log (`state.log`) in TypeScript
 * files, by type: every `.log` (or `["log"]`) on a value of type `GameState`,
 * and every `{ log }` taken out of one. A new state's starting log
 * (`log: [...]` in an object literal) is not an access. It does not see a log
 * replaced with no `.log` access (`Object.assign(state, { log })`, a spread
 * into a new state) or reached through a value typed `any`.
 *
 * Used by tests/state/log-guard.test.ts (src/**: one writer, no reader but
 * the command-line tool) and tests/known-failures/log-reading-tests.test.ts
 * (tests/**: the shrink-only list of test files that read the log).
 */
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

export const ROOT = process.cwd();

export interface LogAccess {
  file: string;
  line: number;
  /** The function the access sits in, or "" at the top of a file. */
  inFunction: string;
  kind: "write" | "read";
}

/** Array methods that change the array they are called on. */
const MUTATORS = new Set([
  "push",
  "pop",
  "shift",
  "unshift",
  "splice",
  "sort",
  "reverse",
  "fill",
  "copyWithin",
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (path.endsWith(".ts")) out.push(path);
  }
  return out;
}

function program(files: string[]): ts.Program {
  const configPath = join(ROOT, "tsconfig.json");
  const config = ts.readConfigFile(configPath, (p) => ts.sys.readFile(p));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, ROOT);
  return ts.createProgram({
    rootNames: files,
    options: { ...parsed.options, noEmit: true },
  });
}

function isGameState(checker: ts.TypeChecker, node: ts.Expression): boolean {
  const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
  const types = type.isUnion() ? type.types : [type];
  return types.some(
    (t) => (t.aliasSymbol ?? t.getSymbol())?.getName() === "GameState",
  );
}

function enclosingFunction(node: ts.Node): string {
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
    if (ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) {
      return n.name?.getText() ?? "(anonymous)";
    }
  }
  return "";
}

/** Strips parentheses, `!`, `as` and `satisfies` around an expression. */
function outer(node: ts.Node): ts.Node {
  let n = node;
  while (
    n.parent &&
    (ts.isParenthesizedExpression(n.parent) ||
      ts.isNonNullExpression(n.parent) ||
      ts.isAsExpression(n.parent) ||
      ts.isSatisfiesExpression(n.parent))
  ) {
    n = n.parent;
  }
  return n;
}

/** Whether the access `node` (a `state.log`) changes the log. */
function isWrite(node: ts.Expression): boolean {
  const n = outer(node);
  const parent = n.parent;
  // state.log = …, state.log ??= …
  if (
    ts.isBinaryExpression(parent) &&
    parent.left === n &&
    parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  ) {
    return true;
  }
  if (ts.isDeleteExpression(parent)) return true;
  // state.log.push(…), state.log.length = 0, state.log[0] = …
  if (
    (ts.isPropertyAccessExpression(parent) ||
      ts.isElementAccessExpression(parent)) &&
    parent.expression === n
  ) {
    const name = ts.isPropertyAccessExpression(parent)
      ? parent.name.text
      : ts.isStringLiteralLike(parent.argumentExpression)
        ? parent.argumentExpression.text
        : "";
    const grand = outer(parent).parent;
    if (
      MUTATORS.has(name) &&
      ts.isCallExpression(grand) &&
      grand.expression === outer(parent)
    ) {
      return true;
    }
    if (
      ts.isBinaryExpression(grand) &&
      grand.left === outer(parent) &&
      grand.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      grand.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Every access to a game state's log in src/**, or in `dir` (relative to the
 * engine root), or in the one file `path`.
 */
export function scanLogAccess(
  options: { path?: string; dir?: string } = {},
): LogAccess[] {
  const files = options.path
    ? [join(ROOT, options.path)]
    : walk(join(ROOT, options.dir ?? "src"));
  const prog = program(files);
  const checker = prog.getTypeChecker();
  const out: LogAccess[] = [];
  for (const file of files) {
    const sf = prog.getSourceFile(file);
    if (!sf) throw new Error(`not in program: ${file}`);
    const record = (node: ts.Node, kind: LogAccess["kind"]) =>
      out.push({
        file: relative(ROOT, file).split("\\").join("/"),
        line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
        inFunction: enclosingFunction(node),
        kind,
      });
    const visit = (node: ts.Node): void => {
      if (
        ts.isPropertyAccessExpression(node) &&
        node.name.text === "log" &&
        isGameState(checker, node.expression)
      ) {
        record(node, isWrite(node) ? "write" : "read");
      } else if (
        ts.isElementAccessExpression(node) &&
        ts.isStringLiteralLike(node.argumentExpression) &&
        node.argumentExpression.text === "log" &&
        isGameState(checker, node.expression)
      ) {
        record(node, isWrite(node) ? "write" : "read");
      } else if (
        ts.isBindingElement(node) &&
        ts.isObjectBindingPattern(node.parent) &&
        (node.propertyName ?? node.name).getText() === "log" &&
        ts.isVariableDeclaration(node.parent.parent) &&
        node.parent.parent.initializer &&
        isGameState(checker, node.parent.parent.initializer)
      ) {
        // const { log } = state: the log taken out to be read or written.
        record(node, "read");
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}
