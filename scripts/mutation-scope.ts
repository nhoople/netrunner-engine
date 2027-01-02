/**
 * What a pull request's mutation run mutates (TL-test-speed): the `src/`
 * lines the PR changes, and the statements that call a function it changed.
 * Of a statement longer than MAX_STATEMENT_LINES, such as a table of timing
 * steps, it takes only the function or entry the call sits in.
 * CI's `mutation` job runs Stryker on this scope with every test, and a
 * mutant that survives fails the PR (`stryker/pr.config.mjs`).
 *
 *   npx tsx scripts/mutation-scope.ts [--base origin/master] [--out reports/mutation/pr-scope.json]
 *
 * Writes the Stryker `mutate` entries (`src/file.ts:12-30`) as JSON and
 * prints them. A function called from more than MAX_CALL_SITES statements
 * keeps its own changed lines but not its callers: those are listed, and the
 * whole-engine run covers them.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import ts from "typescript";

export const MAX_CALL_SITES = 20;

/** The longest statement taken whole for one call in it. */
export const MAX_STATEMENT_LINES = 20;

/**
 * The new-side line numbers each file's hunks add or change, from `git diff -U0`.
 * A line that only gains or loses a leading `export` against a line its hunk
 * removes is not a change: code in its own module calls the same function
 * as before, so its callers there need no new mutants.
 */
export function changedLines(diff: string): Map<string, Set<number>> {
  const changed = new Map<string, Set<number>>();
  let file: string | undefined;
  let next = 0;
  let removed: string[] = [];
  for (const line of diff.split("\n")) {
    const header = /^\+\+\+ (?:b\/(.+)|\/dev\/null)$/.exec(line);
    if (header) {
      file = header[1];
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      next = Number(hunk[1]);
      removed = [];
      continue;
    }
    if (file === undefined || line.startsWith("--- ")) continue;
    // A context line (a diff with -U1 or more) keeps its place but is no change.
    if (line.startsWith(" ")) next += 1;
    if (line.startsWith("-")) removed.push(line.slice(1));
    if (!line.startsWith("+")) continue;
    const at = next;
    next += 1;
    if (removed.some((old) => onlyExportDiffers(old, line.slice(1)))) continue;
    const lines = changed.get(file) ?? new Set<number>();
    lines.add(at);
    changed.set(file, lines);
  }
  return changed;
}

/** Whether two lines differ only by a leading `export `. */
function onlyExportDiffers(a: string, b: string): boolean {
  const bare = (text: string) => text.replace(/^(\s*)export /, "$1");
  return a !== b && bare(a) === bare(b);
}

/** Sorted line numbers as inclusive ranges, joining neighbours. */
export function toRanges(lines: Iterable<number>): [number, number][] {
  const ranges: [number, number][] = [];
  for (const n of [...new Set(lines)].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && n <= last[1] + 1) last[1] = n;
    else ranges.push([n, n]);
  }
  return ranges;
}

function lineOf(source: ts.SourceFile, pos: number): number {
  return source.getLineAndCharacterOfPosition(pos).line + 1;
}

/** The name of each function, method or function-valued const whose body holds a changed line. */
function changedFunctions(
  source: ts.SourceFile,
  lines: Set<number>,
): ts.Identifier[] {
  const names: ts.Identifier[] = [];
  const touches = (node: ts.Node) => {
    const first = lineOf(source, node.getStart(source));
    const last = lineOf(source, node.getEnd());
    for (const n of lines) if (n >= first && n <= last) return true;
    return false;
  };
  const visit = (node: ts.Node): void => {
    if (!touches(node)) return;
    if (
      (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name)
    )
      names.push(node.name);
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) ||
        ts.isFunctionExpression(node.initializer))
    )
      names.push(node.name);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

/**
 * What a reference sits in, as a line range: its statement, or for one of
 * more than MAX_STATEMENT_LINES lines a part of it. An arrow function without
 * braces and a table entry hold no statement of their own, so one call there
 * would otherwise take the whole table (engine#1308: 322 lines of breach
 * steps, engine#1323: 747 lines of run ends steps). The part is the largest
 * function of at most that many lines around the reference, else the
 * smallest table entry or function around it, else the whole statement.
 */
function enclosingStatement(
  source: ts.SourceFile,
  pos: number,
): [number, number] | undefined {
  const lines = (node: ts.Node): [number, number] => [
    lineOf(source, node.getStart(source)),
    lineOf(source, node.getEnd()),
  ];
  const isShort = ([first, last]: [number, number]) =>
    last - first < MAX_STATEMENT_LINES;
  let entry: [number, number] | undefined;
  let fn: [number, number] | undefined;
  let node: ts.Node | undefined = findNode(source, pos);
  while (node && !(ts.isStatement(node) || ts.isClassElement(node))) {
    const isFunction =
      ts.isArrowFunction(node) || ts.isFunctionExpression(node);
    if (isFunction && isShort(lines(node))) fn = lines(node);
    if (isFunction || isEntry(node)) entry ??= lines(node);
    node = node.parent;
  }
  if (!node || ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node))
    return undefined;
  const whole = lines(node);
  return isShort(whole) ? whole : (fn ?? entry ?? whole);
}

/** An object's property or a list's item. */
function isEntry(node: ts.Node): boolean {
  return (
    ts.isObjectLiteralElementLike(node) ||
    (node.parent !== undefined && ts.isArrayLiteralExpression(node.parent))
  );
}

function findNode(node: ts.Node, pos: number): ts.Node | undefined {
  if (pos < node.getStart() || pos >= node.getEnd()) return undefined;
  for (const child of node.getChildren()) {
    const found = findNode(child, pos);
    if (found) return found;
  }
  return node;
}

export interface Scope {
  /** Stryker `mutate` entries. */
  mutate: string[];
  /** Functions whose callers were left out, with how many call sites they have. */
  widelyCalled: { name: string; file: string; callSites: number }[];
}

/**
 * The scope for these changed lines: each changed file's lines, plus each
 * statement in `src/` that calls a changed function. `files` are the
 * program's root files; paths in and out are relative to `root`.
 */
export function mutationScope(
  root: string,
  files: string[],
  changed: Map<string, Set<number>>,
): Scope {
  const options: ts.CompilerOptions = {
    allowJs: false,
    module: ts.ModuleKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
  };
  const host: ts.LanguageServiceHost = {
    getScriptFileNames: () => files.map((file) => resolve(root, file)),
    getScriptVersion: () => "0",
    getScriptSnapshot: (name) => {
      const text = ts.sys.readFile(name);
      return text === undefined
        ? undefined
        : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => root,
    getCompilationSettings: () => options,
    getDefaultLibFileName: (o) => ts.getDefaultLibFilePath(o),
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
  };
  const service = ts.createLanguageService(host);
  const program = service.getProgram()!;
  const lines = new Map<string, Set<number>>();
  const add = (file: string, [from, to]: [number, number]) => {
    const set = lines.get(file) ?? new Set<number>();
    for (let n = from; n <= to; n += 1) set.add(n);
    lines.set(file, set);
  };
  const widelyCalled: Scope["widelyCalled"] = [];
  for (const [file, changedHere] of changed) {
    if (!file.startsWith("src/") || !file.endsWith(".ts")) continue;
    for (const n of changedHere) add(file, [n, n]);
    const source = program.getSourceFile(resolve(root, file));
    if (!source) continue;
    for (const name of changedFunctions(source, changedHere)) {
      const sites: [string, [number, number]][] = [];
      for (const symbol of service.findReferences(
        source.fileName,
        name.getStart(source),
      ) ?? []) {
        for (const ref of symbol.references) {
          if (ref.isDefinition) continue;
          const at = relative(root, ref.fileName);
          if (!at.startsWith("src/")) continue;
          const refSource = program.getSourceFile(ref.fileName)!;
          // An import or export line names the function without calling it.
          const range = enclosingStatement(refSource, ref.textSpan.start);
          const statement = range && findNode(refSource, ref.textSpan.start);
          if (!range || !statement) continue;
          let up: ts.Node | undefined = statement;
          while (
            up &&
            !ts.isImportDeclaration(up) &&
            !ts.isExportDeclaration(up)
          )
            up = up.parent;
          if (up) continue;
          sites.push([at, range]);
        }
      }
      if (sites.length > MAX_CALL_SITES) {
        widelyCalled.push({ name: name.text, file, callSites: sites.length });
        continue;
      }
      for (const [at, range] of sites) add(at, range);
    }
  }
  const mutate = [...lines]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([file, set]) =>
      toRanges(set).map(([from, to]) => `${file}:${from}-${to}`),
    );
  return { mutate, widelyCalled };
}

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(import.meta.filename)
) {
  const root = resolve(import.meta.dirname, "..");
  const base = arg("base") ?? "origin/master";
  const out = arg("out") ?? "reports/mutation/pr-scope.json";
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 1 << 28,
    });
  const mergeBase = git("merge-base", base, "HEAD").trim();
  const diff = git(
    "diff",
    "-U0",
    "--no-color",
    "--no-ext-diff",
    mergeBase,
    "HEAD",
    "--",
    "src",
  );
  const files = git("ls-files", "src")
    .split("\n")
    .filter((file) => file.endsWith(".ts"));
  const scope = mutationScope(root, files, changedLines(diff));
  mkdirSync(dirname(resolve(root, out)), { recursive: true });
  writeFileSync(resolve(root, out), `${JSON.stringify(scope, null, 2)}\n`);
  console.log(`${scope.mutate.length} ranges to mutate against ${base}:`);
  for (const entry of scope.mutate) console.log(`  ${entry}`);
  for (const { name, file, callSites } of scope.widelyCalled)
    console.log(
      `  callers left out: ${name} (${file}) has ${callSites} call sites; the whole-engine run covers them`,
    );
}
