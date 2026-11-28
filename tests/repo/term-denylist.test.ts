/**
 * The term check (CR audit tool 1.20). The engine's CR glossary map,
 * data/cr-term-map.json, names only identifiers the engine has, and the
 * names it bans stay out of src/ and tests/, including the .json fixtures
 * and a value cast past tsc. The matcher is scripts/term-check.mjs, which
 * netrunner-game runs on its own strings with the same map.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  bannedTerms,
  findBannedTerms,
  loadTermMap,
} from "../../scripts/term-check.mjs";
import { termCodeResolver } from "./term-codes.js";

const root = join(import.meta.dirname, "../..");
const map = loadTermMap(join(root, "data/cr-term-map.json"));
const banned = bannedTerms(map);

/** Intentional engine gaps. Expand only with a tracked follow-up. */
const ALLOWED_UNMODELED = new Set<string>([]);

/** True CR synonyms of another aligned name — not encoding backlog. */
const ALLOWED_ALIAS = new Set<string>([]);

/** Files that hold banned names on purpose: the map, its docs, the samples. */
const ALLOW_PATHS = new Set([
  "data/cr-term-map.json",
  "docs/cr-glossary.md",
  "tests/repo/term-denylist.test.ts",
  "tests/fixtures/term-denylist-sample.ts",
  "tests/fixtures/term-denylist-sample.json",
]);

/**
 * Banned names src/ still uses for something else, with the exact number of
 * uses. Shrink only: the test fails when a count changes either way.
 */
const KNOWN_USES: Array<{
  file: string;
  name: string;
  count: number;
  why: string;
}> = [
  {
    file: "src/state/triggers/triggerPredicates.ts",
    name: "approach_server",
    count: 5,
    why: "Trigger kind for the Runner approaching the attacked server (CR 6.9.4g), an event, not a run phase",
  },
  {
    file: "src/legality/checkpointRunMarks.ts",
    name: "approach_server",
    count: 1,
    why: "Reads the trigger kind above",
  },
];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name === "vendor")
      continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs|js|json)$/.test(name)) out.push(p);
  }
  return out;
}

function hitsIn(path: string): string[] {
  const rel = relative(root, path).split("\\").join("/");
  return findBannedTerms(readFileSync(path, "utf8"), banned).map(
    (h) => `${rel}:${h.line}: "${h.name}" (CR term: ${h.term})`,
  );
}

// The resolver builds a TypeScript program of src/, which can take longer
// than vitest's 5 s default on a slower computer.
describe("CR term map (glossary)", { timeout: 60_000 }, () => {
  it("cr-term-map covers a full inventory", () => {
    expect(map.terms.length).toBeGreaterThan(200);
  });

  it("only allowlisted CR terms remain unmodeled", () => {
    const unmodeled = map.terms
      .filter((t) => t.status === "unmodeled")
      .map((t) => t.term);
    expect(unmodeled.sort()).toEqual([...ALLOWED_UNMODELED].sort());
  });

  it("only allowlisted CR terms remain alias", () => {
    const aliases = map.terms
      .filter((t) => t.status === "alias")
      .map((t) => t.term);
    expect(aliases.sort()).toEqual([...ALLOWED_ALIAS].sort());
  });

  it("every aligned term names at least one engine identifier", () => {
    const empty = map.terms
      .filter((t) => t.status === "aligned" && t.code.length === 0)
      .map((t) => t.term);
    expect(empty).toEqual([]);
  });

  it("every code entry names a real type member, field path, identifier or ZoneId", () => {
    const resolver = termCodeResolver();
    const missing: string[] = [];
    for (const t of map.terms) {
      for (const code of t.code) {
        const why = resolver.check(code);
        if (why) missing.push(`${t.term}: ${code} (${why})`);
      }
    }
    expect(missing, missing.join("\n")).toEqual([]);
  });

  it("every name in a Code column of docs/cr-glossary.md names something in src/", () => {
    const resolver = termCodeResolver();
    const missing: string[] = [];
    let checked = 0;
    let codeCol = -1;
    const cells = (line: string): string[] =>
      line
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((c) => c.trim());
    const glossary = readFileSync(join(root, "docs/cr-glossary.md"), "utf8");
    for (const line of glossary.split("\n")) {
      if (!line.trim().startsWith("|")) {
        codeCol = -1;
        continue;
      }
      const row = cells(line);
      if (codeCol === -1) {
        codeCol = row.findIndex((c) => /(^|\/ )code$/i.test(c));
        continue;
      }
      for (const m of (row[codeCol] ?? "").matchAll(/`([^`]+)`/g)) {
        const code = m[1]!;
        if (code.includes("*")) continue;
        checked++;
        const why = resolver.check(code);
        if (why) missing.push(`${code} (${why})`);
      }
    }
    expect(checked).toBeGreaterThan(20);
    expect(missing, missing.join("\n")).toEqual([]);
  });

  it("every banned member path names nothing in src/", () => {
    const resolver = termCodeResolver();
    const live = banned.paths
      .filter(({ alias }) => resolver.check(alias) === null)
      .map(({ alias }) => alias);
    expect(live).toEqual([]);
  });

  it("the resolver rejects names the engine does not have", () => {
    const resolver = termCodeResolver();
    for (const fake of [
      "RunPhase.approach",
      "RunPhase.encounter_ice",
      "PlayerState.discard",
      "PlayerState.rig",
      "Action.not_an_action",
      "CardInstance.title.length",
      "moveCard.length",
      "corp:hand",
      "hq:ice",
      "hosted:",
      "noSuchFunction",
      "take action steps",
    ]) {
      expect(resolver.check(fake), fake).not.toBeNull();
    }
    for (const real of [
      "RunPhase.approach_ice",
      "RunState.phase.approach_ice",
      "PlayerState.discardPile",
      "Action.pass_window",
      "Primitive.gain_credits",
      "DamageType.core",
      "server:${id}:ice",
      "server:hq:ice",
      "removed-from-game",
      "moveCard",
    ]) {
      expect(resolver.check(real), real).toBeNull();
    }
  });
});

describe("CR term denylist", () => {
  it("bans the made-up zones and run phases tests once used", () => {
    const literals = new Set(banned.literals.map((b) => b.alias));
    for (const name of [
      "corp:hand",
      "runner:hand",
      "corp:play",
      "runner:play",
      "corp:score-area",
      "corp:scored",
      "corp:discard",
      "hq:ice",
      "corp:identity",
      "runner:identity",
      "runner:hosted",
      "corp:hosted",
      "approach",
      "approach_server",
      "approach-server",
      "encounter_ice",
    ]) {
      expect(literals.has(name), name).toBe(true);
    }
  });

  it("finds a banned kind written as an object key", () => {
    const hits = findBannedTerms(
      "const x = { trash_interrupt_paw: 1 };",
      banned,
    );
    expect(hits.map((h) => h.name)).toEqual(["trash_interrupt_paw"]);
  });

  it("matches a banned string only whole, so real names that contain one pass", () => {
    const real = `zone: "server:hq:ice", phase: "approach_ice", z: \`server:\${id}:root\`, p: "corp:play-area"`;
    expect(findBannedTerms(real, banned)).toEqual([]);
  });

  it("fails on a test that casts a made-up name past tsc", () => {
    const hits = hitsIn(join(root, "tests/fixtures/term-denylist-sample.ts"));
    expect(hits.map((h) => h.split(": ")[1])).toEqual([
      '"corp:hand" (CR term',
      '"approach" (CR term',
      '"hq:ice" (CR term',
    ]);
  });

  it("fails on a made-up name in a .json fixture", () => {
    const hits = hitsIn(join(root, "tests/fixtures/term-denylist-sample.json"));
    expect(hits.map((h) => h.split(": ")[1])).toEqual([
      '"corp:scored" (CR term',
      '"encounter_ice" (CR term',
    ]);
  });

  it("src/ and tests/ (.ts and .json) use no banned name", () => {
    const files = walk(join(root, "src")).concat(walk(join(root, "tests")));
    const hits: string[] = [];
    const counts = new Map<string, number>();
    for (const file of files) {
      const rel = relative(root, file).split("\\").join("/");
      if (ALLOW_PATHS.has(rel)) continue;
      for (const hit of hitsIn(file)) {
        const known = KNOWN_USES.find(
          (k) => k.file === rel && hit.includes(`"${k.name}"`),
        );
        if (known) {
          const key = `${known.file} ${known.name}`;
          counts.set(key, (counts.get(key) ?? 0) + 1);
        } else hits.push(hit);
      }
    }
    expect(hits, hits.slice(0, 20).join("\n")).toEqual([]);
    for (const k of KNOWN_USES) {
      expect(counts.get(`${k.file} ${k.name}`) ?? 0, k.file).toBe(k.count);
    }
  });

  it("play-area helper treats runner:installed as play area", async () => {
    const { isPlayAreaZone } = await import("../../src/state/zones.js");
    expect(isPlayAreaZone("runner:installed")).toBe(true);
    expect(isPlayAreaZone("corp:hq")).toBe(false);
  });

  it("PlayerState uses coreDamage / discardPile / scoreArea / installed", () => {
    const dir = join(root, "src/state/types");
    const types = readdirSync(dir)
      .filter((f) => f.endsWith(".ts"))
      .map((f) => readFileSync(join(dir, f), "utf8"))
      .join("\n");
    expect(types).toMatch(/coreDamage:\s*number/);
    expect(types).toMatch(/discardPile:\s*string\[\]/);
    expect(types).toMatch(/scoreArea:\s*string\[\]/);
    expect(types).toMatch(/installed:\s*string\[\]/);
    expect(types).not.toMatch(/^\s*brainDamage:/m);
    expect(types).not.toMatch(/^\s*discard:\s*string\[\]/m);
    expect(types).not.toMatch(/"runner:rig"/);
  });
});
