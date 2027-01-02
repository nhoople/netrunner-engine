/**
 * Stryker plugin that ignores the mutants of a plain log line
 * (stryker/base.mjs turns it on for every run). Tests check the state and
 * never the text log (tests/baselines/log-reading-tests.json only shrinks),
 * so no test could catch one.
 *
 * A plain log line is the statement `log(state, message)` where:
 *
 * - `log` is the engine's own, imported from src/state/setupAndEnd/createGame.ts;
 * - both arguments only read values and build text: names, literals,
 *   templates, member reads, operators, `?:`, casts, and the few calls in
 *   `isHarmlessCall`. Anything else (an assignment, `++`, `new`, a call to
 *   another engine function, a node this file does not list) makes the line
 *   an ordinary one, whose mutants all run.
 *
 * Ignored: every mutant inside that statement, the one that deletes it, and
 * the one that empties a block holding nothing but such statements, which
 * deletes the same calls. The code around them is mutated as before: an `if`
 * around a log line keeps its condition's mutants.
 */
import { dirname, resolve } from "node:path";

const LOG = { name: "log", file: "src/state/setupAndEnd/createGame.js" };
/** The engine's functions that only read the state. */
const READERS = [
  // Names a card as a seat may see it.
  { name: "openCardName", file: "src/state/visibility/seatVisibility.js" },
  // Counts a card's counters of one type.
  { name: "countersOn", file: "src/state/counters/counters.js" },
];
const LITERALS = ["StringLiteral", "NumericLiteral", "RegExpLiteral"];

export const LOG_LINE_REASON =
  "Plain log line: tests check the state, not the log (stryker/log-lines.mjs)";

/** Whether `callee` is the name that the file at `path` imports `target` under. */
function isImported(path, callee, target) {
  if (callee.type !== "Identifier") return false;
  const found = path.scope.getBinding(callee.name)?.path;
  return (
    found?.node.type === "ImportSpecifier" &&
    found.node.imported.name === target.name &&
    resolve(
      dirname(path.hub.file.opts.filename),
      found.parent.source.value,
    ).endsWith(`/${target.file}`)
  );
}

/**
 * The calls that change nothing. The game state is plain data, so a method
 * called in a log line is a string's or an array's own. A function handed to
 * one must be written out there: `ids.map(trashIt)` is not harmless.
 */
function isHarmlessCall(path, { callee, arguments: args }) {
  const allHarmless = () => args.every((a) => isHarmless(path, a));
  if (READERS.some((r) => isImported(path, callee, r))) return allHarmless();
  if (
    (callee.type !== "MemberExpression" &&
      callee.type !== "OptionalMemberExpression") ||
    callee.computed
  )
    return false;
  const { object, property } = callee;
  if (object.type === "Identifier" && object.name === "Math")
    return property.name === "max" && allHarmless();
  if (!isHarmless(path, object)) return false;
  switch (property.name) {
    case "join":
    case "toUpperCase":
      return allHarmless();
    case "replace":
      return args.every((a) => LITERALS.includes(a.type));
    case "map":
      return (
        args.length === 1 &&
        args[0].type === "ArrowFunctionExpression" &&
        args[0].params.every((p) => p.type === "Identifier") &&
        isHarmless(path, args[0].body)
      );
    default:
      return false;
  }
}

/** Whether evaluating `node` only reads values and builds a new one. */
function isHarmless(path, node) {
  const all = (...nodes) => nodes.every((n) => isHarmless(path, n));
  switch (node.type) {
    case "Identifier":
    case "StringLiteral":
    case "NumericLiteral":
    case "BooleanLiteral":
    case "NullLiteral":
    case "RegExpLiteral":
      return true;
    case "TemplateLiteral":
      return all(...node.expressions);
    case "MemberExpression":
    case "OptionalMemberExpression":
      return all(node.object) && (!node.computed || all(node.property));
    case "BinaryExpression":
    case "LogicalExpression":
      return all(node.left, node.right);
    case "ConditionalExpression":
      return all(node.test, node.consequent, node.alternate);
    case "UnaryExpression":
      return node.operator !== "delete" && all(node.argument);
    case "ParenthesizedExpression":
    case "TSNonNullExpression":
    case "TSAsExpression":
    case "TSSatisfiesExpression":
      return all(node.expression);
    case "CallExpression":
    case "OptionalCallExpression":
      return isHarmlessCall(path, node);
    default:
      return false;
  }
}

function isLogLine(path, node) {
  if (node.type !== "ExpressionStatement") return false;
  const call = node.expression;
  return (
    call.type === "CallExpression" &&
    call.arguments.length === 2 &&
    isImported(path, call.callee, LOG) &&
    call.arguments.every((a) => isHarmless(path, a))
  );
}

/** The ignorer itself, which stryker/baseline-costs.mjs passes on directly. */
export const logLines = {
  shouldIgnore(path) {
    const { node } = path;
    const ignored =
      node.type === "BlockStatement"
        ? node.body.length > 0 && node.body.every((s) => isLogLine(path, s))
        : isLogLine(path, node);
    return ignored ? LOG_LINE_REASON : undefined;
  },
};

// What `declareValuePlugin(PluginKind.Ignore, ...)` from @stryker-mutator/api
// returns, written out so that package need not be a dependency.
export const strykerPlugins = [
  { kind: "Ignore", name: "log-lines", value: logLines },
];
