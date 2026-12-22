/** Finds the places in a source file that open a choice, and wraps each for the field check. */
import ts from "typescript";

export interface Site {
  /** `src/file.ts:12 (case or function name)`. */
  id: string;
  /** The lines of the `case` clause or function that builds and opens the choice. */
  lines: [number, number];
  /** Where the choice is written, and the expression for the state it opens on. */
  start: number;
  end: number;
  state: string;
  /** The call that opens the choice, when it is one: it may refuse to. */
  call?: [number, number];
}

/**
 * Where a `git diff -U0` changed each file, as the lines it wrote. A hunk
 * that only removes lines is the two lines around the place they were.
 */
export function changedPlaces(
  diff: string,
): Map<string, { from: number; to: number; removed: boolean }[]> {
  const places = new Map<
    string,
    { from: number; to: number; removed: boolean }[]
  >();
  let file = "";
  for (const line of diff.split("\n")) {
    file = /^\+\+\+ b\/(.+)$/.exec(line)?.[1] ?? file;
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!hunk) continue;
    const from = Number(hunk[1]);
    const count = Number(hunk[2] ?? 1);
    const removed = count === 0;
    const to = removed ? from + 1 : from + count - 1;
    places.set(file, [...(places.get(file) ?? []), { from, to, removed }]);
  }
  return places;
}

/** The choices of `text` that a diff changed, or removed a line from. */
export function changedSites(
  file: string,
  text: string,
  places: { from: number; to: number; removed: boolean }[],
): Site[] {
  return sitesIn(file, text).filter(({ lines: [first, last] }) =>
    places.some(({ from, to, removed }) =>
      removed ? from >= first && to <= last : from <= last && to >= first,
    ),
  );
}

const OPENERS = new Set(["openPendingChoose", "openHiddenZoneChoice"]);
const FIELDS = new Set(["pendingTrashProgram", "pendingCost"]);

export function sitesIn(file: string, text: string): Site[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const line = (pos: number) =>
    source.getLineAndCharacterOfPosition(pos).line + 1;
  const sites: Site[] = [];
  const add = (node: ts.Node, choice: ts.Node, state: string) => {
    const [name, owner] = ownerOf(node, source);
    sites.push({
      id: `${file}:${line(node.getStart(source))} (${name})`,
      lines: [line(owner.getStart(source)), line(owner.getEnd())],
      start: choice.getStart(source),
      end: choice.getEnd(),
      state,
      ...(ts.isCallExpression(node)
        ? { call: [node.getStart(source), node.getEnd()] as [number, number] }
        : {}),
    });
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      OPENERS.has(node.expression.text) &&
      node.arguments.length === 2
    )
      add(node, node.arguments[1]!, node.arguments[0]!.getText(source));
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      FIELDS.has(node.left.name.text) &&
      ts.isObjectLiteralExpression(node.right)
    )
      add(node, node.right, node.left.expression.getText(source));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return sites;
}

/** The nearest `case` clause or named function around `node`, with its name. */
function ownerOf(node: ts.Node, source: ts.SourceFile): [string, ts.Node] {
  for (let at = node.parent; at; at = at.parent) {
    if (ts.isCaseClause(at)) return [at.expression.getText(source), at];
    if (ts.isFunctionDeclaration(at) && at.name) return [at.name.text, at];
    if (
      ts.isVariableDeclaration(at) &&
      at.initializer &&
      ts.isArrowFunction(at.initializer)
    )
      return [at.name.getText(source), at];
  }
  return ["module", source];
}

/**
 * `text` with each choice passed through `__fieldCheck` (runner.ts) as it
 * opens, and what each opening call returned through `__fieldOpened`.
 */
export function wrapSites(file: string, text: string): string {
  const edits = sitesIn(file, text).flatMap((s) => [
    { at: s.end, insert: ")" },
    {
      at: s.start,
      insert: `globalThis.__fieldCheck(${s.state}, ${JSON.stringify(s.id)}, `,
    },
    ...(s.call
      ? [
          { at: s.call[1], insert: ")" },
          {
            at: s.call[0],
            insert: `globalThis.__fieldOpened(${JSON.stringify(s.id)}, `,
          },
        ]
      : []),
  ]);
  for (const { at, insert } of edits.sort((a, b) => b.at - a.at))
    text = text.slice(0, at) + insert + text.slice(at);
  return text;
}
