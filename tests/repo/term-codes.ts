/**
 * Resolves the `code` entries of `data/cr-term-map.json` against `src/`
 * (CR audit tool 1.20), so the glossary names only identifiers the engine has.
 *
 * A `code` entry is one of:
 * - a top-level name declared in `src/`: a type, interface, function or
 *   constant (`PaidAbilityWindow`, `moveCard`);
 * - a path from such a name through its members (`PlayerState.discardPile`,
 *   `RunState.phase.approach_ice`, `RunPhase.approach_ice`). A member is a
 *   property, a string literal of a union (`DamageType.core`), or the
 *   `type`, `kind` or `op` of one case of a union (`Action.pass_window`,
 *   `Primitive.gain_credits`, `Effect.choose`);
 * - a `ZoneId` (`corp:hq`, `server:${id}:root`, `hosted:${hostId}`); a
 *   `${…}` part stands for any id.
 */
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const ROOT = join(import.meta.dirname, "../..");

/** The properties whose literal value names one case of a union. */
const DISCRIMINANTS = ["type", "kind", "op"];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith(".ts")) out.push(p);
  }
  return out;
}

interface Resolver {
  /** Why `code` names nothing in `src/`, or null when it names something. */
  check(code: string): string | null;
}

let cached: Resolver | null = null;

export function termCodeResolver(): Resolver {
  if (cached) return cached;
  const configPath = join(ROOT, "tsconfig.json");
  const config = ts.readConfigFile(configPath, (p) => ts.sys.readFile(p));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, ROOT);
  const files = walk(join(ROOT, "src"));
  const program = ts.createProgram({
    rootNames: files,
    options: { ...parsed.options, noEmit: true },
  });
  const checker = program.getTypeChecker();

  const declared = new Map<string, ts.Symbol[]>();
  const add = (name: ts.Node | undefined): void => {
    if (!name || !ts.isIdentifier(name)) return;
    const sym = checker.getSymbolAtLocation(name);
    if (!sym) return;
    const list = declared.get(name.text) ?? [];
    list.push(sym);
    declared.set(name.text, list);
  };
  for (const path of files) {
    const sf = program.getSourceFile(path);
    if (!sf) throw new Error(`not in program: ${path}`);
    for (const st of sf.statements) {
      if (
        ts.isInterfaceDeclaration(st) ||
        ts.isTypeAliasDeclaration(st) ||
        ts.isClassDeclaration(st) ||
        ts.isEnumDeclaration(st) ||
        ts.isFunctionDeclaration(st)
      ) {
        add(st.name);
      } else if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) add(d.name);
      }
    }
  }

  const zoneIdSyms = declared.get("ZoneId") ?? [];
  if (zoneIdSyms.length !== 1) throw new Error("ZoneId is not declared once");
  const zoneIdType = checker.getDeclaredTypeOfSymbol(zoneIdSyms[0]!);

  const isTypeSymbol = (s: ts.Symbol): boolean =>
    (s.flags &
      (ts.SymbolFlags.TypeAlias |
        ts.SymbolFlags.Interface |
        ts.SymbolFlags.Class |
        ts.SymbolFlags.Enum)) !==
    0;

  const parts = (ts_: ts.Type[]): ts.Type[] =>
    ts_.flatMap((t) => {
      const nn = checker.getNonNullableType(t);
      return nn.isUnion() ? nn.types : [nn];
    });

  /** The types after `member`, `"literal"` at a string literal, or null. */
  const step = (t: ts.Type[], member: string): ts.Type[] | "literal" | null => {
    const next: ts.Type[] = [];
    for (const c of parts(t)) {
      if (c.isStringLiteral()) {
        if (c.value === member) return "literal";
        continue;
      }
      if (!(c.flags & ts.TypeFlags.Object) && !c.isIntersection()) continue;
      // A function's own members (`moveCard.length`) name nothing in the CR.
      if (c.getCallSignatures().length > 0) continue;
      const prop = checker.getPropertyOfType(c, member);
      if (prop) {
        next.push(checker.getTypeOfSymbol(prop));
        continue;
      }
      for (const d of DISCRIMINANTS) {
        const dp = checker.getPropertyOfType(c, d);
        if (!dp) continue;
        const values = parts([checker.getTypeOfSymbol(dp)]);
        if (values.some((v) => v.isStringLiteral() && v.value === member)) {
          next.push(c);
          break;
        }
      }
    }
    return next.length === 0 ? null : next;
  };

  const resolvePath = (sym: ts.Symbol, path: string[]): string | null => {
    let t: ts.Type[] | "literal" = [
      isTypeSymbol(sym)
        ? checker.getDeclaredTypeOfSymbol(sym)
        : checker.getTypeOfSymbol(sym),
    ];
    for (const [i, member] of path.entries()) {
      if (t === "literal") return `"${path[i - 1]}" has no members`;
      const next = step(t, member);
      if (next === null) {
        const on = t.map((x) => checker.typeToString(x)).join(" | ");
        return `no member "${member}" on ${on.slice(0, 80)}`;
      }
      t = next;
    }
    return null;
  };

  cached = {
    check(code: string): string | null {
      if (code.includes(":") || code === "removed-from-game") {
        if (code.split(":").some((part) => part === "")) {
          return "a ZoneId with an empty part";
        }
        const sample = code.replace(/\$\{[^}]*\}/g, "x");
        const lit = checker.getStringLiteralType(sample);
        return checker.isTypeAssignableTo(lit, zoneIdType)
          ? null
          : "not a ZoneId";
      }
      if (!/^[A-Za-z_$][\w$]*(\.[\w$-]+)*$/.test(code)) {
        return "not an identifier, a member path or a ZoneId";
      }
      const [root, ...path] = code.split(".");
      const syms = declared.get(root!);
      if (!syms) return `no top-level "${root}" in src/`;
      let why: string | null = "unresolved";
      for (const sym of syms) {
        why = resolvePath(sym, path);
        if (why === null) return null;
      }
      return why;
    },
  };
  return cached;
}
