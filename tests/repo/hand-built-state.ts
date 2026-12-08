/**
 * Scanner for hand-built state in tests (CR audit tool 1.21), used by
 * tests/repo/hand-built-state.test.ts.
 *
 * It counts five kinds of write in `tests/**\/*.ts` (fixtures excepted), read
 * from the syntax tree so a write split over lines or through a cast counts:
 *   - `run`: a run object written to `run` by hand, as a literal
 *     (`s.run = { … }`) or from a local factory (`s.run = runState(…)`). Only
 *     `null` or `undefined`, which end a run, is not counted;
 *   - `runField`: a field of a run written by hand, at any depth
 *     (`s.run!.phase = …`, `s.run!.encounter!.broken[0] = true`,
 *     `s.run!.accessedCardIds.push(id)`): any assignment operator, `++`,
 *     `--`, `delete`, or a call that changes an array in place;
 *   - `zone`: a card's `zone` written directly (`card.zone = …`, any
 *     assignment operator, or `Object.assign(card, { zone })`);
 *   - `zoneList`: a zone list written directly. A zone list is one of the
 *     lists `moveCard` keeps (`ZONE_LISTS`: a player's `deck`, `hand`, …, a
 *     server's `ice` and `root`, `removedFromGame`, and a card's
 *     `hostedCardIds`). Counted: the list replaced (`s.runner.installed = […]`,
 *     or through `Object.assign(player, { hand })`), an index or its
 *     `length` written (`s.corp.deck[0] = id`), or a call that changes it in
 *     place (`s.corp.hand.push(id)`, `server.ice.unshift(id)`, `splice`,
 *     `sort`, …);
 *   - `remote`: a server written whole into `servers` by hand
 *     (`s.servers["remote-1"] = { id, kind, ice, root }`). The engine creates
 *     a remote with `createRemoteServer` (CR 4.6.8b, 8.5.16e); a test makes
 *     one with `newRemote` and puts cards in it with `putCard` (cut B5);
 *   - `card`: a card written into `cards` by hand (`s.cards[id] = card`,
 *     `s.cards.x = …`), so it can be in a zone no list holds and skip
 *     `putCard`'s check of the zone (TL-test-quality);
 *   - `hostId`: a card's host written by hand (`card.hostId = …`), one end of
 *     a hosting link the engine's `hostCard` writes both ends of (CR 1.13.4;
 *     TL-test-quality);
 *   - `cardStat`: a printed characteristic of a card written by hand
 *     (`CARD_STATS`: its title, type, side, subtypes, subroutines, paid
 *     abilities, costs, strength, memory cost, agenda points and advancement
 *     requirement, with any assignment operator, `delete`, or through
 *     `Object.assign`). It turns a real card into one that does not exist:
 *     Sure Gamble made hardware, Tyr's Hand without its paid ability,
 *     Cleaver retitled Tremolo. A test that needs a made-up card makes one
 *     with `testCard`
 *     (tests/helpers/setup.ts), clearly named; one that needs a real card
 *     uses the card as printed (TL-test-quality).
 * Not counted, on purpose:
 *   - a list sorted as the value an assertion checks
 *     (`expect(s.corp.deck.sort()).toEqual(…)`): it reads the state the test
 *     reached;
 *   - a bare variable, even one named like a list (`hand.push(id)`) or one
 *     bound to a list (`const ice = server.ice`): without types the scan
 *     cannot tell it from a local array (on 2026-11-28 the only such
 *     variables were read, not written);
 *   - an object literal written whole with list keys anywhere but a server
 *     (`{ ice: 2, draw: 2 }`): the same keys name other things.
 * The setup helpers in tests/helpers/ are the one place that may write a
 * card into `cards` and a made-up card's characteristics (`HELPER_WRITES`).
 * The scan reads syntax only, so a `run`, `zone` or zone list field on any
 * object counts; a false hit can only add to the baseline, never hide a
 * write. The engine reaches a run only through its run start and steps, and
 * a zone and its list only through `moveCard`, so `tests/helpers/setup.ts`
 * sets both up that way.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

export const ROOT = process.cwd();

const KINDS = [
  "run",
  "runField",
  "zone",
  "zoneList",
  "remote",
  "card",
  "hostId",
  "cardStat",
] as const;
type HandBuiltKind = (typeof KINDS)[number];

export type HandBuiltWrite = {
  file: string;
  line: number;
  kind: HandBuiltKind;
  text: string;
};

/**
 * Kinds the setup helpers in tests/helpers/ write on purpose: `putCard`
 * writes the new card into `cards` before `moveCard` places it, and
 * `testCard` writes a made-up card's characteristics.
 */
const HELPER_WRITES: ReadonlySet<HandBuiltKind> = new Set([
  "card",
  "hostId",
  "cardStat",
]);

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

/** The lists `moveCard` keeps a card's place in (src/state/zones.ts). */
const ZONE_LISTS: ReadonlySet<string> = new Set([
  // PlayerState
  "deck",
  "hand",
  "discardPile",
  "scoreArea",
  "installed",
  "playArea",
  "setAside",
  "corpSetAside",
  "additionalIdentities",
  // Server
  "ice",
  "root",
  // GameState
  "removedFromGame",
  // CardInstance
  "hostedCardIds",
]);

/** A card's printed characteristics (CardInstance fields from its definition). */
const CARD_STATS: ReadonlySet<string> = new Set([
  "title",
  "type",
  "side",
  "subtypes",
  "subroutines",
  "paidAbilities",
  "agendaPoints",
  "advancementRequirement",
  "rezCost",
  "installCost",
  "playCost",
  "trashCost",
  "memoryCost",
  "strength",
]);

/**
 * A write to a printed characteristic, `card.strength = …`, but not to a
 * tally that only shares the name (`this.counts.checked.paidAbilities += 1`).
 */
function isCardStat(target: ts.Expression): boolean {
  const name = propertyName(target);
  if (name === null || !CARD_STATS.has(name) || isRunField(target)) {
    return false;
  }
  const t = strip(target);
  return !(
    (ts.isPropertyAccessExpression(t) || ts.isElementAccessExpression(t)) &&
    propertyName(t.expression) === "checked"
  );
}

/** A card slot in `cards`: `x.cards[id]`, `x.cards.y`. */
function isCardSlot(target: ts.Expression): boolean {
  const t = strip(target);
  if (ts.isElementAccessExpression(t) || ts.isPropertyAccessExpression(t)) {
    return propertyName(t.expression) === "cards";
  }
  return false;
}

/** Array methods that change the array they are called on. */
const MUTATING_METHODS = new Set([
  "push",
  "unshift",
  "splice",
  "pop",
  "shift",
  "sort",
  "reverse",
  "fill",
  "copyWithin",
]);

/** A target under a run: `x.run.f`, `x.run!.f.g[0]`, … (not `x.run` itself). */
function isRunField(target: ts.Expression): boolean {
  let t = strip(target);
  while (ts.isPropertyAccessExpression(t) || ts.isElementAccessExpression(t)) {
    const owner = strip(t.expression);
    if (propertyName(owner) === "run") return true;
    t = owner;
  }
  return false;
}

/** A server written into `servers` by hand: `x.servers["remote-1"]`, `x.servers.hq`. */
function isServerSlot(target: ts.Expression): boolean {
  const t = strip(target);
  if (!ts.isPropertyAccessExpression(t) && !ts.isElementAccessExpression(t)) {
    return false;
  }
  return propertyName(t.expression) === "servers";
}

/** A zone list itself: `x.hand`, `x["ice"]`. */
function isZoneList(target: ts.Expression): boolean {
  const name = propertyName(target);
  return name !== null && ZONE_LISTS.has(name);
}

/** A zone list, an index of one (`x.deck[0]`) or its `length`. */
function isZoneListWrite(target: ts.Expression): boolean {
  if (isZoneList(target)) return true;
  const t = strip(target);
  if (ts.isElementAccessExpression(t)) return isZoneList(t.expression);
  if (ts.isPropertyAccessExpression(t) && t.name.text === "length") {
    return isZoneList(t.expression);
  }
  return false;
}

/**
 * The value an assertion reads, `expect(s.corp.deck.sort())`: sorting it there
 * is a check on the state the test reached, not setup.
 */
function isAssertedValue(call: ts.CallExpression): boolean {
  let n: ts.Node = call;
  while (
    ts.isParenthesizedExpression(n.parent) ||
    ts.isAsExpression(n.parent) ||
    ts.isNonNullExpression(n.parent)
  ) {
    n = n.parent;
  }
  const parent = n.parent;
  return (
    ts.isCallExpression(parent) &&
    parent.arguments[0] === n &&
    ts.isIdentifier(parent.expression) &&
    parent.expression.text === "expect"
  );
}

/** Writes to a run's fields and zone lists may use any assignment operator. */
function isAnyAssignment(kind: ts.SyntaxKind): boolean {
  return (
    kind >= ts.SyntaxKind.FirstAssignment &&
    kind <= ts.SyntaxKind.LastAssignment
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
    if (HELPER_WRITES.has(kind) && file.startsWith("tests/helpers/")) return;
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
    else if (name === "hostId") record(node, "hostId");
  };
  /** A write to `target` that is not a whole run object or a `zone`. */
  const checkField = (node: ts.Node, target: ts.Expression): void => {
    if (isRunField(target)) record(node, "runField");
    else if (isZoneListWrite(target)) record(node, "zoneList");
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isBinaryExpression(node) &&
      isAnyAssignment(node.operatorToken.kind)
    ) {
      if (ASSIGNMENT_OPERATORS.has(node.operatorToken.kind)) {
        check(node, propertyName(node.left), node.right);
        if (
          isServerSlot(node.left) &&
          ts.isObjectLiteralExpression(strip(node.right))
        ) {
          record(node, "remote");
        }
      }
      const name = propertyName(node.left);
      if (isCardStat(node.left)) {
        record(node, "cardStat");
      } else if (isCardSlot(node.left)) {
        record(node, "card");
      } else if (name !== "run" && name !== "zone" && name !== "hostId") {
        checkField(node, node.left);
      }
    } else if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken)
    ) {
      checkField(node, node.operand);
    } else if (ts.isDeleteExpression(node)) {
      if (isCardStat(node.expression)) record(node, "cardStat");
      else checkField(node, node.expression);
    } else if (ts.isCallExpression(node)) {
      const callee = strip(node.expression);
      if (
        ts.isPropertyAccessExpression(callee) &&
        MUTATING_METHODS.has(callee.name.text) &&
        !isAssertedValue(node)
      ) {
        if (isRunField(callee.expression)) record(node, "runField");
        else if (isZoneList(callee.expression)) record(node, "zoneList");
      }
      if (
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === "assign" &&
        ts.isIdentifier(callee.expression) &&
        callee.expression.text === "Object"
      ) {
        const into = node.arguments[0];
        const underRun =
          into !== undefined &&
          (propertyName(into) === "run" || isRunField(into));
        for (const arg of node.arguments.slice(1)) {
          const literal = strip(arg);
          if (!ts.isObjectLiteralExpression(literal)) continue;
          for (const prop of literal.properties) {
            let name: string | null = null;
            let value: ts.Expression | null = null;
            if (ts.isShorthandPropertyAssignment(prop)) {
              name = prop.name.text;
              value = prop.name;
            } else if (
              ts.isPropertyAssignment(prop) &&
              (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))
            ) {
              name = prop.name.text;
              value = prop.initializer;
            }
            if (name === null || value === null) continue;
            if (underRun) record(prop, "runField");
            else if (ZONE_LISTS.has(name)) record(prop, "zoneList");
            else if (CARD_STATS.has(name)) record(prop, "cardStat");
            else check(prop, name, value);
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

const RUN_HELPER =
  "Set up the run with startRunAt in tests/helpers/setup.ts, which starts it with the basic run action and walks its steps (CR 6.1, 6.9)";
const ZONE_HELPER =
  "Put the card with putCard, or host it with hostCard, in tests/helpers/setup.ts, which move it with moveCard (CR 4.1.1c, 4.1.2b)";

const MESSAGES: Record<HandBuiltKind, (now: number, was: number) => string> = {
  run: (now, was) =>
    `run objects written by hand: ${now}, baseline ${was}. ${RUN_HELPER}`,
  runField: (now, was) =>
    `run fields written by hand: ${now}, baseline ${was}. ${RUN_HELPER}, then reach the field through the engine's intents`,
  zone: (now, was) =>
    `direct zone writes: ${now}, baseline ${was}. ${ZONE_HELPER}`,
  zoneList: (now, was) =>
    `direct zone list writes: ${now}, baseline ${was}. ${ZONE_HELPER}`,
  remote: (now, was) =>
    `remote servers built by hand: ${now}, baseline ${was}. Make the remote with newRemote in tests/helpers/setup.ts, which creates it with the engine's createRemoteServer (CR 4.6.8b), and put its cards there with putCard`,
  card: (now, was) =>
    `cards written into state.cards by hand: ${now}, baseline ${was}. ${ZONE_HELPER}; it refuses a zone the card can never be in`,
  hostId: (now, was) =>
    `hostIds written by hand: ${now}, baseline ${was}. Host the card with hostCard in tests/helpers/setup.ts, which hosts it with the engine's hostCard and writes both ends of the link (CR 1.13.4)`,
  cardStat: (now, was) =>
    `printed characteristics written by hand: ${now}, baseline ${was}. Use the card as printed, or make a clearly named made-up card with testCard in tests/helpers/setup.ts`,
};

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
        problems.push(`${file}: ${MESSAGES[kind](now, was)}`);
      } else if (now < was) {
        problems.push(
          `${file}: ${kind} ${was}→${now}, below the baseline. Lower it with ${regenerate}`,
        );
      }
    }
  }
  return problems;
}
