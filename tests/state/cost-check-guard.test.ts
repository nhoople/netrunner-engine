/**
 * Cost check guard (CR audit area 15, slice 15c; CR 1.16.1, 1.16.10b).
 *
 * A cost is paid in full or not at all, so one check decides whether it can
 * be paid (`canPayAll` in src/state/keywordsAndCredits/payability.ts) and a
 * few modules beside it take it. This test counts the code in src/** that
 * decides or takes a cost anywhere else:
 *   - "asks credits": calls `canSpendCredits`, `canSpendAfter` or
 *     `creditsAvailable`, so it looks at the credits alone;
 *   - "asks forfeit": reads `cannotForfeit`, so it picks by hand which agendas
 *     can pay (use `forfeitableAgendas`);
 *   - "compares pool": compares a player's credits or clicks with a number by
 *     hand (`state.runner.credits >= 2`). Card conditions ("if the Corp has 6
 *     or more credits") and turn steps do this too: they are not costs, and
 *     their places are in the recorded counts;
 *   - "takes a cost": opens the checkpoint after a cost (`withCostCheckpoint`),
 *     trashes a card with `cause: "cost"`, or resolves a card's
 *     `...AdditionalCost` with `evalEffect`.
 *
 * tests/baselines/cost-checks.json holds the counts by file. It may only
 * shrink: a count above it fails, and a count below it fails until
 *   UPDATE_COST_CHECKS=1 npx vitest run tests/state/cost-check-guard.test.ts
 * lowers it. Raising one needs a hand edit and a dated reason in `raised`.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const BASELINE = join(ROOT, "tests/baselines/cost-checks.json");
const REGENERATE =
  "UPDATE_COST_CHECKS=1 npx vitest run tests/state/cost-check-guard.test.ts";

/** The modules that hold the one check and the payments behind it. */
const HELPERS: readonly string[] = [
  "src/state/keywordsAndCredits/payability.ts",
  "src/state/keywordsAndCredits/costs.ts",
  "src/state/keywordsAndCredits/basicTrashResource.ts",
  "src/state/keywordsAndCredits/playCosts.ts",
  "src/state/keywordsAndCredits/spendCredits.ts",
  "src/state/access/additionalTrashCost.ts",
  "src/effects/keywordsAndCredits/paidOptions.ts",
  // payToPlay: the one way an ability pays to play a card.
  "src/effects/turnAndActions/playByAbility.ts",
  // Defines withCostCheckpoint.
  "src/legality/checkpoints.ts",
];

type Kind = "asks credits" | "asks forfeit" | "compares pool" | "takes a cost";
type Site = { file: string; line: number; kind: Kind; text: string };
type Baseline = {
  about: string;
  counts: Record<string, Record<string, number>>;
  raised: { file: string; kind: string; date: string; reason: string }[];
};

const CREDIT_CHECKS = new Set([
  "canSpendCredits",
  "canSpendAfter",
  "creditsAvailable",
]);

function isCostTrash(node: ts.CallExpression): boolean {
  return node.arguments.some(
    (a) =>
      ts.isObjectLiteralExpression(a) &&
      a.properties.some(
        (p) =>
          ts.isPropertyAssignment(p) &&
          p.name.getText() === "cause" &&
          ts.isStringLiteral(p.initializer) &&
          p.initializer.text === "cost",
      ),
  );
}

function isAssigned(node: ts.Node): boolean {
  const p = node.parent;
  return (
    ts.isBinaryExpression(p) &&
    p.left === node &&
    p.operatorToken.kind === ts.SyntaxKind.EqualsToken
  );
}

const COMPARISONS = new Set([
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
]);

/** `state.corp.credits`, `state[side].clicks`, `player.credits`, `creditsInPool(...)`. */
function isPool(node: ts.Node): boolean {
  if (ts.isCallExpression(node))
    return node.expression.getText() === "creditsInPool";
  return (
    ts.isPropertyAccessExpression(node) &&
    (node.name.text === "credits" || node.name.text === "clicks") &&
    /(\b(runner|corp|player)|\])$/.test(node.expression.getText())
  );
}

function kindOf(node: ts.Node): Kind | undefined {
  if (
    ts.isBinaryExpression(node) &&
    COMPARISONS.has(node.operatorToken.kind) &&
    (isPool(node.left) || isPool(node.right))
  )
    return "compares pool";
  // `action.cannotForfeit` is the effect that adds such an agenda, not a card.
  if (
    ts.isPropertyAccessExpression(node) &&
    node.name.text === "cannotForfeit" &&
    node.expression.getText() !== "action" &&
    !isAssigned(node)
  )
    return "asks forfeit";
  if (!ts.isCallExpression(node)) return undefined;
  const name = ts.isIdentifier(node.expression) ? node.expression.text : "";
  if (CREDIT_CHECKS.has(name)) return "asks credits";
  if (name === "withCostCheckpoint" || isCostTrash(node)) return "takes a cost";
  if (
    name === "evalEffect" &&
    /additionalCost/i.test(node.arguments[1]?.getText() ?? "")
  )
    return "takes a cost";
  return undefined;
}

function scan(file: string, text: string): Site[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const sites: Site[] = [];
  const visit = (node: ts.Node): void => {
    const kind = kindOf(node);
    if (kind) {
      const line = source.getLineAndCharacterOfPosition(node.getStart()).line;
      const first = node.getText().split("\n")[0]!;
      sites.push({ file, line: line + 1, kind, text: first });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return sites;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(path);
    return e.name.endsWith(".ts") ? [path] : [];
  });
}

const sites = sourceFiles(join(ROOT, "src"))
  .map((path) => relative(ROOT, path).split("\\").join("/"))
  .filter((file) => !HELPERS.includes(file))
  .flatMap((file) => scan(file, readFileSync(join(ROOT, file), "utf8")));

const found: Record<string, Record<string, number>> = {};
for (const s of sites) {
  const kinds = (found[s.file] ??= {});
  kinds[s.kind] = (kinds[s.kind] ?? 0) + 1;
}

const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as Baseline;

/** Every `file | kind` in either table, with both counts. */
function compare(): { key: string; now: number; recorded: number }[] {
  const keys = new Set(
    [found, baseline.counts].flatMap((table) =>
      Object.entries(table).flatMap(([file, kinds]) =>
        Object.keys(kinds).map((kind) => `${file} | ${kind}`),
      ),
    ),
  );
  return [...keys].sort().map((key) => {
    const [file, kind] = key.split(" | ") as [string, string];
    return {
      key,
      now: found[file]?.[kind] ?? 0,
      recorded: baseline.counts[file]?.[kind] ?? 0,
    };
  });
}

describe("one check decides whether a cost can be paid (CR 1.16.1, 1.16.10b)", () => {
  it("sees each way of deciding or taking a cost by hand", () => {
    const sample = scan(
      "src/sample.ts",
      `if (canSpendCredits(state, "corp", 2, use)) pay();
       if (creditsAvailable(state, "corp", use) >= 2) pay();
       if (canSpendAfter(state, "corp", first, 1, use)) pay();
       const agendas = area.filter((id) => !state.cards[id]?.cannotForfeit);
       source.cannotForfeit = action.cannotForfeit;
       withCostCheckpoint(state, id, () => {});
       trashCard(state, id, { by: "corp", cause: "cost" });
       trashCard(state, id, { by: "corp", cause: "ability" });
       evalEffect(ctx, card.playAdditionalCost);
       evalEffect(ctx, card.onPlay);
       if (state.runner.credits >= 2) pay();
       if (cost.clicks > state[side].clicks) return;
       if (creditsInPool(state, "corp") < price) return;
       if (cost.credits > 0) pay();`,
    );
    expect(sample.map((s) => `${s.line} ${s.kind}`)).toEqual([
      "1 asks credits",
      "2 asks credits",
      "3 asks credits",
      "4 asks forfeit",
      "6 takes a cost",
      "7 takes a cost",
      "9 takes a cost",
      "11 compares pool",
      "12 compares pool",
      "13 compares pool",
    ]);
  });

  it("no code outside the shared modules decides or takes a cost, beyond the recorded counts", () => {
    const over = compare()
      .filter((c) => c.now > c.recorded)
      .map((c) => {
        const where = sites
          .filter((s) => `${s.file} | ${s.kind}` === c.key)
          .map((s) => `    ${s.file}:${s.line} ${s.text}`);
        return [`${c.key}: ${c.now} > ${c.recorded}`, ...where].join("\n");
      });
    expect(
      over,
      "ask canPayAll or canPayCost (payability.ts) whether a cost can be paid, and pay it with payCost",
    ).toEqual([]);
  });

  it("the recorded counts only shrink", () => {
    const under = compare().filter((c) => c.now < c.recorded);
    if (process.env.UPDATE_COST_CHECKS && under.length > 0) {
      const counts: Baseline["counts"] = {};
      for (const c of compare()) {
        const n = Math.min(c.now, c.recorded);
        const [file, kind] = c.key.split(" | ") as [string, string];
        if (n > 0) (counts[file] ??= {})[kind] = n;
      }
      writeFileSync(
        BASELINE,
        `${JSON.stringify({ ...baseline, counts }, null, 2)}\n`,
      );
      return;
    }
    expect(
      under.map((c) => `${c.key}: ${c.now} < ${c.recorded}`),
      `lower the baseline with ${REGENERATE}`,
    ).toEqual([]);
  });

  it("every raised count has a date and a reason", () => {
    for (const r of baseline.raised) {
      expect(r.date, JSON.stringify(r)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.reason.length, JSON.stringify(r)).toBeGreaterThan(10);
    }
  });
});
