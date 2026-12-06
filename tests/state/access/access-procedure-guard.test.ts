/**
 * Every access goes through the access procedure, and every access trash
 * through its one access-trash point (CR 7.1; area 8, slice 8a):
 *
 * - `accessCard` in src/state/access/accessCard.ts is the only code that
 *   starts an access (writes `run.accessingCardId` to a card, notes it in
 *   `run.accessedCardIds`), fires a card's on-access abilities
 *   (`fireOnAccess`) and steals the accessed agenda (`stealAgenda`), so each
 *   access gets the "cannot access" check (CR 7.4.2), ends when its card
 *   moves (CR 7.1.7) and charges every additional cost to steal (CR 1.16.10).
 * - `trashAccessedCard` in src/state/access/accessTrash.ts is the only code
 *   that trashes an accessed card (`trashCard` with `cause: "access"`) or
 *   notes an access trash (`noteAccessTrash`), so every means gets the
 *   Archives check (CR 7.1.5b), the "cannot trash" check (CR 1.2.2) and the
 *   triggers on the turn's first access trash (CR 9.3.2b).
 *
 * - The breach (src/state/access/ and its timing steps in
 *   src/timing/graph/breachSteps.ts) is the only code that writes the
 *   breach's candidates (`run.accessCandidates`), so a card becomes or
 *   ceases to be a candidate by the breach's rules (CR 7.4.2a, 7.4.5,
 *   7.4.6; area 8, slice 8b).
 *
 * - An access an ability grants outside a breach (Quest Completed, Otoroshi,
 *   Detente, Khusyuk, Deep Dive) is asked for only through
 *   `accessCardOutsideBreach` in src/state/access/accessOutsideBreach.ts,
 *   which alone writes `state.pendingAccess` and makes the access record
 *   (`newAccessShell`), so no such access walks a breach (CR 7.1, 6.7.4b;
 *   slice 8c).
 *
 * This guard reads src/** for those writes and calls outside their module.
 * The few exceptions are listed below by file and count, each with the slice
 * that routes it; the list only shrinks.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const ACCESS_CARD = "src/state/access/accessCard.ts";
const ACCESS_TRASH = "src/state/access/accessTrash.ts";

interface Rule {
  name: string;
  pattern: RegExp;
  /** The modules allowed to write or call it; a path ending in "/" is a folder. */
  owner: string | readonly string[];
  fix: string;
}

function ownedBy(rule: Rule, rel: string): boolean {
  const owners = typeof rule.owner === "string" ? [rule.owner] : rule.owner;
  return owners.some((o) => (o.endsWith("/") ? rel.startsWith(o) : rel === o));
}

const RULES: Rule[] = [
  {
    name: "starts an access",
    // `accessingCardId = x` with x not null (`=== x` is a read).
    pattern: /\baccessingCardId\s*=(?!=)(?!\s*null\b)/g,
    owner: ACCESS_CARD,
    fix: "Access the card with accessCard (src/state/access/accessCard.ts).",
  },
  {
    name: "notes an access",
    pattern: /\baccessedCardIds\.push\(/g,
    owner: ACCESS_CARD,
    fix: "Access the card with accessCard (src/state/access/accessCard.ts).",
  },
  {
    name: "fires on-access abilities",
    pattern: /(?<!function )\bfireOnAccess\(/g,
    owner: ACCESS_CARD,
    fix: "Access the card with accessCard, which fires them (src/state/access/accessCard.ts).",
  },
  {
    name: "steals an agenda",
    pattern: /(?<!function )\bstealAgenda\(/g,
    owner: ACCESS_CARD,
    fix: "Steal through stealAccessedAgenda (src/state/access/accessCard.ts).",
  },
  {
    name: "trashes an accessed card",
    pattern: /\bcause:\s*"access"/g,
    owner: ACCESS_TRASH,
    fix: "Trash it with trashAccessedCard and a means (src/state/access/accessTrash.ts).",
  },
  {
    name: "writes breach candidates",
    // `accessCandidates = x` (`===` is a read), the array's own writes, and
    // a run built with candidates (`newBreachShell(sid, { accessCandidates:
    // ids })` or the shorthand `{ accessCandidates }`). A type (`: string[];`),
    // a new run's empty list (`: [],`) and a destructuring read are none.
    pattern:
      /\baccessCandidates\s*=(?!=)|\baccessCandidates\.(?:splice|push|unshift|pop|shift)\(|\baccessCandidates\s*:(?!\s*\[\s*\]\s*,)(?![^,{}\n]*;)|(?<!(?:const|let|var)\s*(?:\{[^}\n]*)?)[{,]\s*accessCandidates\s*(?=[,}])/g,
    owner: ["src/state/access/", "src/timing/graph/breachSteps.ts"],
    fix: "Change the breach's candidates in src/state/access/ (beginBreachAccess, noteCandidateAdded, pruneDepartedCandidates).",
  },
  {
    name: "starts an access outside a breach",
    // `pendingAccess = x` with x not null, and the access record.
    pattern:
      /\bpendingAccess\s*=(?!=)(?!\s*null\b)|(?<!function )\bnewAccessShell\(/g,
    owner: ["src/state/access/accessOutsideBreach.ts", "src/state/run/run.ts"],
    fix: "Ask for the access with accessCardOutsideBreach (src/state/access/accessOutsideBreach.ts).",
  },
  {
    name: "notes an access trash",
    pattern: /(?<!function )\bnoteAccessTrash\(/g,
    owner: ACCESS_TRASH,
    fix: "Trash it with trashAccessedCard, which notes it (src/state/access/accessTrash.ts).",
  },
];

/** Exceptions: file, rule, how many it may keep, and the slice that routes it. */
const EXCEPTIONS: ReadonlyArray<{
  path: string;
  rule: string;
  count: number;
  why: string;
}> = [
  {
    path: "src/actions/chooseOption.ts",
    rule: "writes breach candidates",
    count: 4,
    why: "The breach's pre-access choices resolved by option id (Immolation Script, Archives Interface, the access tax, Heliamphora): slice 8b's second PR or 8c",
  },
  {
    path: "src/actions/accessActions.ts",
    rule: "writes breach candidates",
    count: 2,
    why: "HQ's random card replaced by the card drawn, and Heliamphora's pre-access choice: with the pre-access choices (8b's second PR or 8c)",
  },
  {
    path: "src/effects/searchAndDeck/addKinds.ts",
    rule: "writes breach candidates",
    count: 1,
    why: "A card leaving its zone drops out of the candidates (CR 7.4.5): slice 8c, through pruneDepartedCandidates",
  },
  {
    path: "src/state/turnAndActions/scoring.ts",
    rule: "writes breach candidates",
    count: 1,
    why: "A scored or stolen card drops out of the candidates (CR 7.4.5): slice 8c, through pruneDepartedCandidates",
  },
  {
    path: "src/state/cardFlags/cardDeclarations.ts",
    rule: "writes breach candidates",
    count: 1,
    why: '"You cannot access any cards in HQ during this breach" drops HQ\'s random card (CR 7.3.5, 7.4.4): slice 8c',
  },
];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (entry.name.endsWith(".ts")) out.push(path);
  }
  return out;
}

/**
 * Each rule's hits outside its owner, by rule then file. `files` lets a test
 * scan a planted file instead of src/**.
 */
export function scanAccessPaths(
  files: ReadonlyArray<{ rel: string; text: string }>,
): Record<string, Record<string, string[]>> {
  const found: Record<string, Record<string, string[]>> = {};
  for (const { rel, text } of files) {
    text.split("\n").forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, "");
      if (code.trimStart().startsWith("*")) return;
      for (const rule of RULES) {
        if (ownedBy(rule, rel)) continue;
        for (const _ of code.matchAll(rule.pattern)) {
          ((found[rule.name] ??= {})[rel] ??= []).push(
            `${rel}:${i + 1}: ${line.trim()}`,
          );
        }
      }
    });
  }
  return found;
}

function srcFiles(): Array<{ rel: string; text: string }> {
  return walk(join(ROOT, "src")).map((file) => ({
    rel: relative(ROOT, file).split("\\").join("/"),
    text: readFileSync(file, "utf8"),
  }));
}

function problems(found: Record<string, Record<string, string[]>>): string[] {
  const out: string[] = [];
  for (const rule of RULES) {
    for (const [file, hits] of Object.entries(found[rule.name] ?? {})) {
      const allowed =
        EXCEPTIONS.find((e) => e.path === file && e.rule === rule.name)
          ?.count ?? 0;
      if (hits.length > allowed) {
        out.push(
          ...hits,
          `  → ${file} ${rule.name} ${hits.length} time(s), ${allowed} allowed. ${rule.fix}`,
        );
      }
    }
  }
  return out;
}

describe("Every access goes through the access procedure (CR 7.1, 7.1.5)", () => {
  it("no code outside the access procedure starts an access, fires on-access abilities, steals, or trashes an accessed card, except the listed exceptions", () => {
    expect(problems(scanAccessPaths(srcFiles()))).toEqual([]);
  });

  it("each exception is still needed, so the list only shrinks", () => {
    const found = scanAccessPaths(srcFiles());
    const stale = EXCEPTIONS.filter(
      (e) => (found[e.rule]?.[e.path]?.length ?? 0) < e.count,
    ).map(
      (e) =>
        `${e.path} ${e.rule} ${found[e.rule]?.[e.path]?.length ?? 0} of ${e.count} times: lower its count in EXCEPTIONS`,
    );
    expect(stale).toEqual([]);
  });

  it("fails on a planted access trash, a planted access, planted candidate writes (object literals too) and a planted access outside a breach outside the procedure", () => {
    const planted = [
      {
        rel: "src/effects/planted.ts",
        text: [
          'trashCard(state, id, { by: "runner", cause: "access" });',
          "noteAccessTrash(state, 0);",
          "state.run.accessingCardId = id;",
          "state.run.accessedCardIds.push(id);",
          "fireOnAccess(state, id);",
          "stealAgenda(state, id);",
          "state.run.accessCandidates.push(id);",
          "state.pendingAccess = { sourceId, cardId };",
          "state.run = newBreachShell(sid, { accessCandidates: ids });",
          "const shell = { ...base, accessCandidates };",
          // Reads, clears and types are fine.
          "if (state.run.accessingCardId === id) state.run.accessingCardId = null;",
          "if (state.run.accessCandidates === list) return;",
          "const { accessCandidates } = run;",
          "type T = { accessCandidates: string[]; };",
        ].join("\n"),
      },
    ];
    const found = problems(scanAccessPaths(planted));
    expect(found.filter((line) => line.startsWith("  →"))).toHaveLength(8);
    // The two candidate writes in object literals are each a hit.
    expect(found.filter((line) => line.includes("accessCandidates"))).toEqual([
      "src/effects/planted.ts:7: state.run.accessCandidates.push(id);",
      "src/effects/planted.ts:9: state.run = newBreachShell(sid, { accessCandidates: ids });",
      "src/effects/planted.ts:10: const shell = { ...base, accessCandidates };",
    ]);
  });
});
