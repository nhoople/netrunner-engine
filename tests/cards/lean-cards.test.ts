/**
 * Lean cards (TL-log-off): `instantiateCard` leaves a field the card's data
 * leaves empty off the card, so a card instance holds only the fields it
 * uses. That is safe only while engine code reads a field's value and never
 * asks whether the key is there: a missing key and an `undefined` one must
 * read the same. This type-aware scan of src/** fails on code that asks:
 * `"key" in card`, `for (… in card)`, `Object.keys`, `Object.entries`,
 * `Object.values`, `Object.getOwnPropertyNames` or `Object.hasOwn` on a card,
 * and `card.hasOwnProperty(…)`. instantiateCard itself is the one exception.
 * tests/playout/log-off-and-lean-cards.test.ts shows the playouts unchanged.
 */
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const ALLOWED = "src/cards/instantiateCard.ts";
const OBJECT_READS = new Set([
  "keys",
  "entries",
  "values",
  "getOwnPropertyNames",
  "hasOwn",
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (path.endsWith(".ts")) out.push(path);
  }
  return out;
}

function isCard(checker: ts.TypeChecker, node: ts.Expression): boolean {
  const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
  const types = type.isUnion() ? type.types : [type];
  return types.some(
    (t) => (t.aliasSymbol ?? t.getSymbol())?.getName() === "CardInstance",
  );
}

/** Each place in src/** that asks whether a card has a key. */
function keyPresenceReads(): string[] {
  const files = walk(join(ROOT, "src"));
  const configPath = join(ROOT, "tsconfig.json");
  const config = ts.readConfigFile(configPath, (p) => ts.sys.readFile(p));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, ROOT);
  const prog = ts.createProgram({
    rootNames: files,
    options: { ...parsed.options, noEmit: true },
  });
  const checker = prog.getTypeChecker();
  const out: string[] = [];
  for (const file of files) {
    const rel = relative(ROOT, file).split("\\").join("/");
    if (rel === ALLOWED) continue;
    const sf = prog.getSourceFile(file);
    if (!sf) throw new Error(`not in program: ${file}`);
    const note = (node: ts.Node, what: string) => {
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      out.push(`${rel}:${line + 1} ${what}`);
    };
    const visit = (node: ts.Node): void => {
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.InKeyword &&
        isCard(checker, node.right)
      ) {
        note(node, "`in` on a card");
      } else if (
        ts.isForInStatement(node) &&
        isCard(checker, node.expression)
      ) {
        note(node, "`for … in` over a card");
      } else if (ts.isCallExpression(node)) {
        const callee = node.expression;
        const first = node.arguments[0];
        if (
          ts.isPropertyAccessExpression(callee) &&
          ts.isIdentifier(callee.expression) &&
          callee.expression.text === "Object" &&
          OBJECT_READS.has(callee.name.text) &&
          first &&
          isCard(checker, first)
        ) {
          note(node, `Object.${callee.name.text} on a card`);
        } else if (
          ts.isPropertyAccessExpression(callee) &&
          callee.name.text === "hasOwnProperty" &&
          isCard(checker, callee.expression)
        ) {
          note(node, "hasOwnProperty on a card");
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}

describe("lean cards (TL-log-off)", () => {
  it("no engine code asks whether a card has a field, only what its value is", () => {
    expect(
      keyPresenceReads(),
      "read the field's value (card.x === undefined), since instantiateCard leaves empty fields off",
    ).toEqual([]);
    // Building the type-checked program takes a few seconds under load.
  }, 60_000);
});
