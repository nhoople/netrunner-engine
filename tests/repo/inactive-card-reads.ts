/**
 * Scanner for engine code that reads an installed Corp card's ability without
 * asking whether the card is active (FX-facedown-upgrades), used by
 * tests/repo/inactive-card-reads.test.ts.
 *
 * An installed Corp card is active only while it is rezzed (CR 1.8.3a,
 * 1.8.4a), and an inactive card's abilities do nothing (CR 9.1.7). Over a
 * dozen places in the engine once let a facedown card's ability apply, most
 * because they tested "not rezzed and not persistent". Each one changed
 * something the Runner sees, so it named a card they may not see
 * (CR 10.2.2a). `installedAbilitiesActive` (src/state/continuous/abilities.ts)
 * is the one check.
 *
 * In each file under src/ except src/debug/, type files, and the loader that
 * copies card data onto a card, this reports a read of an ability field: a
 * `CardDef` field that some Corp asset, upgrade or piece of ice in the pinned
 * catalog sets, less the printed characteristics (`NOT_ABILITIES`). A read is
 * one of three:
 *   - `checked`: the read is reached only through a condition that calls
 *     `installedAbilitiesActive`. Not reported;
 *   - `ownTest`: the function tests `rezzed`, `faceup` or
 *     `installedCardActive` itself;
 *   - `noTest`: it does neither. Most are right: the card is known to be
 *     rezzed (an encounter, a hosted-credit source), its caller asks, the
 *     card is an identity or a Runner card with the same field, or the
 *     ability is one CR 9.1.8 keeps active on an inactive card (an access
 *     trigger, a rule about installing or rezzing the card itself).
 * That old test cannot come back as it was: the card-wide `persistent` field
 * is gone, because persistence begins when the Runner trashes the rezzed card
 * (CR 9.12.5a) and is not a reason for a facedown card to apply.
 *
 * It reads syntax only: a field read through a variable key
 * (`card[field]`) is not seen, a field of the same name on another object
 * counts, and a read that runs only when the check is false passes. Agendas
 * are left out: an installed agenda is not active either, but most of their
 * fields are read in the score area.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { loadCardCatalog } from "../../src/cards/load.js";

const ROOT = process.cwd();
const CHECK = "installedAbilitiesActive";
const OWN_TESTS = /\b(rezzed|faceup|installedCardActive)\b/;
const LOADER: ReadonlySet<string> = new Set([
  "src/cards/copyOptionalCardFields.ts",
  "src/cards/instantiateCard.ts",
  "src/cards/load.ts",
  "src/effects/abilityRecord.ts",
]);

/** `CardDef` fields that are not an ability of the card. */
const NOT_ABILITIES: ReadonlySet<string> = new Set([
  "id",
  "title",
  "type",
  "side",
  "faction",
  "wave",
  "unsupported",
  "abilities",
  "deckLimit",
  "influence",
  "subtypes",
  "unique",
  "rezCost",
  "trashCost",
  "strength",
  "subroutines",
  // Read with the ability it limits, and a name many other objects use.
  "oncePerTurn",
]);

export type InactiveCardRead = {
  file: string;
  line: number;
  fn: string;
  field: string;
  kind: "ownTest" | "noTest";
};

/** The ability fields that Corp cards which can be installed facedown set. */
export function corpAbilityFields(): Set<string> {
  const out = new Set<string>();
  for (const def of loadCardCatalog().values()) {
    if (def.side !== "corp") continue;
    if (!["asset", "upgrade", "ice"].includes(def.type)) continue;
    for (const [field, value] of Object.entries(def)) {
      if (value === undefined || NOT_ABILITIES.has(field)) continue;
      // Deck construction (CR 1.4), read before the game.
      if (field.startsWith("zeroInfluenceIf")) continue;
      out.add(field);
    }
  }
  return out;
}

function callsCheck(node: ts.Node | undefined): boolean {
  if (!node) return false;
  let found = false;
  const visit = (n: ts.Node) => {
    if (found) return;
    if (
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === CHECK
    ) {
      found = true;
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

const LEAVES = new Set([
  ts.SyntaxKind.ReturnStatement,
  ts.SyntaxKind.ContinueStatement,
  ts.SyntaxKind.BreakStatement,
  ts.SyntaxKind.ThrowStatement,
]);

/** `if (...) continue;`, `if (...) return x;` and the like. */
function isExit(statement: ts.Statement): statement is ts.IfStatement {
  if (!ts.isIfStatement(statement)) return false;
  const then = statement.thenStatement;
  const last = ts.isBlock(then) ? then.statements.at(-1) : then;
  return last !== undefined && LEAVES.has(last.kind);
}

/**
 * Whether an exit that calls the check decides if the rest of the block runs:
 * one before `at`, or one after it with only `const`s and other exits
 * between (`if (!card.x) continue; if (!installedAbilitiesActive(...)) continue;`).
 */
function exitDecides(statements: readonly ts.Statement[], at: number): boolean {
  const checks = (s: ts.Statement) => isExit(s) && callsCheck(s.expression);
  if (statements.slice(0, at).some(checks)) return true;
  for (const s of statements.slice(at)) {
    if (checks(s)) return true;
    if (!ts.isVariableStatement(s) && !isExit(s)) return false;
  }
  return false;
}

/** The name of the function a node sits in, outermost first, or null. */
function functionName(node: ts.Node): string | null {
  if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) {
    return node.name?.getText() ?? null;
  }
  if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node)) return null;
  const p = node.parent;
  if (!ts.isVariableDeclaration(p) && !ts.isPropertyAssignment(p)) return null;
  return p.name.getText();
}

/** Whether a condition that calls the check decides if this read is reached. */
function isChecked(read: ts.Node): boolean {
  let child = read;
  for (let p = read.parent; p; child = p, p = p.parent) {
    if (ts.isIfStatement(p) && callsCheck(p.expression)) return true;
    if (ts.isConditionalExpression(p) && callsCheck(p.condition)) return true;
    if (
      ts.isBinaryExpression(p) &&
      (p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        p.operatorToken.kind === ts.SyntaxKind.BarBarToken) &&
      callsCheck(p)
    ) {
      return true;
    }
    if (ts.isBlock(p) || ts.isSourceFile(p) || ts.isCaseClause(p)) {
      const statements: readonly ts.Statement[] = p.statements;
      const at = statements.indexOf(child as ts.Statement);
      if (exitDecides(statements, at)) return true;
    }
    if (functionName(p) !== null) return false;
  }
  return false;
}

function fieldRead(node: ts.Node): string | null {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (
    ts.isElementAccessExpression(node) &&
    ts.isStringLiteralLike(node.argumentExpression)
  ) {
    return node.argumentExpression.text;
  }
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
    const key = node.propertyName ?? node.name;
    return ts.isIdentifier(key) ? key.text : null;
  }
  return null;
}

function isWritten(node: ts.Node): boolean {
  const p = node.parent;
  if (ts.isDeleteExpression(p)) return true;
  return (
    ts.isBinaryExpression(p) &&
    p.left === node &&
    p.operatorToken.kind === ts.SyntaxKind.EqualsToken
  );
}

function scanSource(
  file: string,
  fields: ReadonlySet<string>,
): InactiveCardRead[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(join(ROOT, file), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const reads: InactiveCardRead[] = [];
  const visit = (node: ts.Node) => {
    const field = fieldRead(node);
    if (field !== null && !isWritten(node)) {
      const line =
        source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      if (fields.has(field) && !isChecked(node)) {
        const names: string[] = [];
        let body: ts.Node = source;
        for (let p = node.parent; p; p = p.parent) {
          const name = functionName(p);
          if (name === null) continue;
          if (names.length === 0) body = p;
          names.unshift(name);
        }
        const kind =
          names.length > 0 && OWN_TESTS.test(body.getText())
            ? "ownTest"
            : "noTest";
        const fn = names.join(".") || "<module>";
        reads.push({ file, line, fn, field, kind });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return reads;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(join(ROOT, path)).isDirectory()) return sourceFiles(path);
    return name.endsWith(".ts") ? [relative(ROOT, join(ROOT, path))] : [];
  });
}

/** Scan src/ (or one sample file) for ability reads that skip the shared check. */
export function scanInactiveCardReads(
  fields: ReadonlySet<string>,
  sample?: string,
): InactiveCardRead[] {
  const files = sample
    ? [sample]
    : sourceFiles("src")
        .filter((f) => !f.startsWith("src/debug/"))
        .filter((f) => !f.startsWith("src/state/types/"))
        .filter((f) => !LOADER.has(f))
        .sort();
  return files.flatMap((f) => scanSource(f, fields));
}
