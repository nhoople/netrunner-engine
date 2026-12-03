/**
 * The term check (CR audit tool 1.20): finds names the engine does not have
 * in source and fixture text. The banned names are the `aliasesBanned` of
 * data/cr-term-map.json, the engine's CR glossary map.
 *
 * The engine's tests/repo/term-denylist.test.ts runs it on src/ and tests/,
 * and netrunner-game runs it on its match and UI strings, importing this
 * file and reading the map from its pinned engine (deps/netrunner-engine).
 *
 * How a banned alias is matched:
 * - an alias of lowercase words joined by `-` or `:`, or a single lowercase
 *   word, is a string value (a ZoneId, a run phase), so it matches only as a
 *   whole quoted string: `"corp:hand"` is banned but `"server:hq:ice"` is not;
 * - an alias of lowercase words joined by `_` only (an Effect IR kind, a run
 *   phase) matches as a whole word anywhere, quoted or as an object key:
 *   a banned `encounter_ice` would match, `trash_encounter_ice_if_strength_lte`
 *   would not;
 * - an alias with a `.` is a member path (`PlayerState.discard`), which the
 *   engine's test checks names nothing in src/; it is not matched in text;
 * - any other alias is an identifier (`advancementTokens`) and matches
 *   anywhere in the text;
 * - a server zone without its `server:` prefix (`"hq:ice"`,
 *   `"remote-1:root"`) is matched by pattern.
 */
import { readFileSync } from "node:fs";

const LITERAL = /^[a-z][a-z0-9_:-]*$/;
const SNAKE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/;
const QUOTE = "[\"'`]";
const SERVER_ZONE_WITHOUT_PREFIX = new RegExp(
  `${QUOTE}((?:hq|rd|archives|remote-[\\w\${}-]*):(?:ice|root))${QUOTE}`,
  "g",
);

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Reads a CR term map (data/cr-term-map.json). */
export function loadTermMap(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

/**
 * The banned aliases of a term map, by how they are matched, each with the
 * CR term to use instead.
 */
export function bannedTerms(map) {
  const literals = [];
  const identifiers = [];
  const paths = [];
  for (const t of map.terms) {
    for (const alias of t.aliasesBanned ?? []) {
      const entry = { alias, term: t.term };
      if (alias.includes(".")) paths.push(entry);
      else if (LITERAL.test(alias)) literals.push(entry);
      else identifiers.push(entry);
    }
  }
  return { literals, identifiers, paths };
}

/**
 * Every banned name in `text`, with its 1-based line and the CR term to use
 * instead.
 */
export function findBannedTerms(text, banned) {
  const hits = [];
  const seen = new Set();
  const lineAt = (index) => text.slice(0, index).split("\n").length;
  for (const { alias, term } of banned.literals) {
    const re = SNAKE.test(alias)
      ? new RegExp(`\\b${escape(alias)}\\b`, "g")
      : new RegExp(`${QUOTE}${escape(alias)}${QUOTE}`, "g");
    for (const m of text.matchAll(re)) {
      seen.add(m.index);
      seen.add(m.index - 1);
      hits.push({ name: alias, line: lineAt(m.index), term });
    }
  }
  for (const { alias, term } of banned.identifiers) {
    let from = text.indexOf(alias);
    while (from !== -1) {
      hits.push({ name: alias, line: lineAt(from), term });
      from = text.indexOf(alias, from + alias.length);
    }
  }
  for (const m of text.matchAll(SERVER_ZONE_WITHOUT_PREFIX)) {
    if (seen.has(m.index)) continue;
    hits.push({ name: m[1], line: lineAt(m.index), term: "server" });
  }
  return hits.sort((a, b) => a.line - b.line);
}
