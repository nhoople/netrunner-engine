/**
 * The events' guard (TL-events).
 *
 * A step's events are output only: no engine rule reads one, so history a
 * rule needs ("the first time each turn") stays in the game state
 * (src/state/events.ts). Only `applyAction` takes a step's events, to return
 * them, and only `applyActionCore` carries them on into a nested action.
 * Each helper that owns a procedure records its own events, so `recordEvent`
 * is called only from those helpers' modules; a later area adds its
 * helper's module to RECORDERS as it records its events (the CR audit
 * program's recipe step 9).
 *
 * The scan is type-aware: in src/**, a property or element read on a value
 * of an event type (`GameEvent` or one of its members) or a list of them, a
 * `.events` (or `{ events }`) read on a `StepResult`, iterating events, and
 * each call of `takeEvents`, `carryEvents` and `recordEvent`.
 * `scanEventAccess` with a path checks a fixture instead, so the test shows
 * the scanner sees each kind of access. It does not see an event reached
 * through a value typed `any`.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

interface EventAccess {
  file: string;
  line: number;
  /** The function the access sits in, or "" at the top of a file. */
  inFunction: string;
  kind: "read" | "record";
}

/** The modules of the helpers that record events, one per procedure. */
const RECORDERS = new Set([
  "src/state/zones.ts",
  "src/state/counters/counters.ts",
  "src/state/hostingAndTrash/host.ts",
  "src/state/hostingAndTrash/trash.ts",
  "src/state/hostingAndTrash/trashPrevent.ts",
  "src/state/uninstallAndPosition/uninstall.ts",
  "src/state/uninstallAndPosition/rearrange.ts",
  "src/state/uninstallAndPosition/runPosition.ts",
  "src/state/run/run.ts",
  "src/state/swap/swap.ts",
  "src/state/install/installCorp.ts",
  "src/state/install/installRunner.ts",
  "src/state/rez/rez.ts",
  "src/state/setupAndEnd/gameEnd.ts",
  "src/state/setupAndEnd/setupGame.ts",
  "src/state/access/accessCard.ts",
  "src/state/damageAndPrevention/damage.ts",
  "src/state/damageAndPrevention/prevent.ts",
]);

/** The module that keeps the events (src/state/events.ts) handles its own lists. */
const STORE = "src/state/events.ts";

/**
 * The only reads: applyActionOnce (under applyAction) returns a step's events,
 * applyAction hands them to the tests' hook, applyActionCore carries them.
 */
const READERS = [
  {
    file: "src/actions/apply.ts",
    inFunction: "applyAction",
    name: "access",
  },
  {
    file: "src/actions/apply.ts",
    inFunction: "applyActionOnce",
    name: "takeEvents",
  },
  {
    file: "src/actions/apply.ts",
    inFunction: "applyActionCore",
    name: "carryEvents",
  },
];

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

const EVENT_TYPES = new Set(["GameEvent"]);

/** The names of GameEvent's members, read from src/state/types/events.ts. */
function eventTypeNames(): Set<string> {
  const text = readFileSync(join(ROOT, "src/state/types/events.ts"), "utf8");
  const names = new Set(EVENT_TYPES);
  for (const m of text.matchAll(/export interface (\w+Event) \{/g))
    names.add(m[1]!);
  return names;
}

function enclosingFunction(node: ts.Node): string {
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
    if (ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) {
      return n.name?.getText() ?? "(anonymous)";
    }
  }
  return "";
}

/** Every event access in src/**, or in the one file `path`. */
function scanEventAccess(path?: string): Array<EventAccess & { name: string }> {
  const files = path ? [join(ROOT, path)] : walk(join(ROOT, "src"));
  const prog = program(files);
  const checker = prog.getTypeChecker();
  const names = eventTypeNames();
  const named = (t: ts.Type): boolean =>
    names.has((t.aliasSymbol ?? t.getSymbol())?.getName() ?? "");
  const isEvent = (t: ts.Type): boolean => {
    const type = checker.getNonNullableType(t);
    if (named(type)) return true;
    return type.isUnion() && type.types.every((u) => named(u));
  };
  const isEvents = (t: ts.Type): boolean => {
    const type = checker.getNonNullableType(t);
    if (!checker.isArrayType(type) && !checker.isTupleType(type)) return false;
    const args = checker.getTypeArguments(type as ts.TypeReference);
    return args.length > 0 && args.every(isEvent);
  };
  const isStep = (t: ts.Type): boolean => {
    const type = checker.getNonNullableType(t);
    const events = type.getProperty("events");
    if (!events) return false;
    return isEvents(checker.getTypeOfSymbol(events));
  };
  const typeOf = (n: ts.Node) => checker.getTypeAtLocation(n);
  const out: Array<EventAccess & { name: string }> = [];
  for (const file of files) {
    const sf = prog.getSourceFile(file);
    if (!sf) throw new Error(`not in program: ${file}`);
    const record = (node: ts.Node, kind: EventAccess["kind"], name: string) =>
      out.push({
        file: relative(ROOT, file).split("\\").join("/"),
        line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
        inFunction: enclosingFunction(node),
        kind,
        name,
      });
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        ["takeEvents", "carryEvents", "recordEvent"].includes(
          node.expression.text,
        )
      ) {
        const name = node.expression.text;
        record(node, name === "recordEvent" ? "record" : "read", name);
      } else if (
        (ts.isPropertyAccessExpression(node) ||
          ts.isElementAccessExpression(node)) &&
        (isEvent(typeOf(node.expression)) ||
          isEvents(typeOf(node.expression)) ||
          (isStep(typeOf(node.expression)) &&
            (ts.isPropertyAccessExpression(node)
              ? node.name.text
              : node.argumentExpression.getText().replace(/["']/g, "")) ===
              "events"))
      ) {
        record(node, "read", "access");
      } else if (
        ts.isBindingElement(node) &&
        ts.isObjectBindingPattern(node.parent) &&
        (node.propertyName ?? node.name).getText() === "events" &&
        ts.isVariableDeclaration(node.parent.parent) &&
        node.parent.parent.initializer &&
        isStep(typeOf(node.parent.parent.initializer))
      ) {
        record(node, "read", "access");
      } else if (
        ts.isForOfStatement(node) &&
        isEvents(typeOf(node.expression))
      ) {
        record(node, "read", "access");
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}

const where = (a: EventAccess) =>
  `${a.file}:${a.line}${a.inFunction ? ` (in ${a.inFunction})` : ""}`;

describe("events are output only (TL-events)", () => {
  const accesses = scanEventAccess();

  it("no engine code reads an event", () => {
    const reads = accesses.filter((a) => a.kind === "read" && a.file !== STORE);
    const allowed = (a: (typeof reads)[number]) =>
      READERS.some(
        (r) =>
          r.file === a.file &&
          r.inFunction === a.inFunction &&
          r.name === a.name,
      );
    // applyAction takes them, so the scan sees reads at all.
    for (const r of READERS)
      expect(
        reads.some(
          (a) =>
            a.file === r.file &&
            a.inFunction === r.inFunction &&
            a.name === r.name,
        ),
        `${r.name} in ${r.inFunction}`,
      ).toBe(true);
    expect(
      reads.filter((a) => !allowed(a)).map(where),
      "no rule may read an event: keep what a rule needs in the game state",
    ).toEqual([]);
  });

  it("each event is recorded by the helper that owns its procedure", () => {
    const records = accesses.filter((a) => a.kind === "record");
    for (const file of RECORDERS)
      expect(
        records.some((a) => a.file === file),
        `${file} records no event`,
      ).toBe(true);
    expect(
      records.filter((a) => !RECORDERS.has(a.file)).map(where),
      "record an event in the helper that owns the procedure, not at a call site (add a new helper's module to RECORDERS)",
    ).toEqual([]);
  });

  it("the scanner sees each way of reading or recording an event", () => {
    const sample = "tests/fixtures/event-access-sample.ts";
    const marked = readFileSync(join(ROOT, sample), "utf8")
      .split("\n")
      .flatMap((text, i) => {
        const kind = /\/\/ (read|record)$/.exec(text)?.[1];
        return kind ? [`${i + 1} ${kind}`] : [];
      });
    expect(marked.length).toBeGreaterThan(0);
    const seen = scanEventAccess(sample).map((a) => `${a.line} ${a.kind}`);
    expect(
      [...new Set(seen)],
      `${sample} marks each line with what it does`,
    ).toEqual(marked);
  });
}, 60_000);
