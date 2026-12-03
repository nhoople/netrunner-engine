/**
 * The text log's guard (TL-log-off).
 *
 * `log(state, message)` in src/state/setupAndEnd/createGame.ts is the one
 * writer of `state.log`, and it writes nothing when the game's config turns
 * the log off (`config.log === false`). That switch is safe only if no engine
 * code reads the log, so a game plays the same with it on or off: only the
 * command-line tool (src/cli.ts) prints it. No CR rule governs a log.
 *
 * The scan is type-aware: it finds every `.log` (or `["log"]`) on a value of
 * type `GameState`, and every `{ log }` taken out of one, in src/**. A new
 * state's starting log (`log: [...]` in an object literal) is not an access.
 * `scanLogAccess` with a path checks a fixture instead, so the test shows the
 * scanner sees each kind of access. It does not see a log replaced with no
 * `.log` access (`Object.assign(state, { log })`, a spread into a new state)
 * or through a value typed `any`.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

interface LogAccess {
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

/** Every access to a game state's log in src/** (or in the one file `path`). */
function scanLogAccess(path?: string): LogAccess[] {
  const files = path ? [join(ROOT, path)] : walk(join(ROOT, "src"));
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

const where = (a: LogAccess) =>
  `${a.file}:${a.line}${a.inFunction ? ` (in ${a.inFunction})` : ""}`;

const WRITER = (a: LogAccess) =>
  a.file === "src/state/setupAndEnd/createGame.ts" && a.inFunction === "log";

describe("the text log (TL-log-off)", () => {
  const accesses = scanLogAccess();

  it("only log() writes state.log", () => {
    const writes = accesses.filter((a) => a.kind === "write");
    // The one writer exists, so the scan sees writes at all.
    expect(writes.filter(WRITER)).toHaveLength(1);
    expect(
      writes.filter((a) => !WRITER(a)).map(where),
      "write the log through log(state, message) in src/state/setupAndEnd/createGame.ts",
    ).toEqual([]);
  });

  it("no engine code but the command-line tool reads the log", () => {
    const reads = accesses.filter((a) => a.kind === "read");
    // The command-line tool prints it, so the scan sees reads at all.
    expect(reads.some((a) => a.file === "src/cli.ts")).toBe(true);
    expect(
      reads.filter((a) => a.file !== "src/cli.ts").map(where),
      "no rule may read the text log: the playouts and the game host turn it off (config.log)",
    ).toEqual([]);
  });

  it("the scanner sees each way of writing or reading the log", () => {
    const sample = "tests/fixtures/log-access-sample.ts";
    const marked = readFileSync(join(ROOT, sample), "utf8")
      .split("\n")
      .flatMap((text, i) => {
        const kind = /\/\/ (write|read)$/.exec(text)?.[1];
        return kind ? [`${i + 1} ${kind}`] : [];
      });
    expect(marked.length).toBeGreaterThan(0);
    expect(
      scanLogAccess(sample).map((a) => `${a.line} ${a.kind}`),
      `${sample} marks each line with what it does`,
    ).toEqual(marked);
  });
});
