/**
 * The record of checked rulings (part of CR audit tool 1.14):
 * tests/rulings/ruling-checks.json says, for each official ruling someone has
 * judged against the card's printed text and the Comprehensive Rules (CR),
 * what they found. One line per ruling, keyed by `card#n` (the nth ruling in
 * vendor/cards-data/rulings/rulings/<card>.json):
 *
 *   "daruma#2": {"cr":"26.03","checked":"2026-12-23","verdict":"holds","rules":["6.9.5"],"hash":"0123456789ab"}
 *
 * - `cr`: the CR version it was judged against.
 * - `checked`: the day we judged it. It is not NetrunnerDB's date.
 * - `verdict`: `holds` (the text and the CR give the same answer), `outdated`
 *   (they contradict it, in whole or in part, and we follow the CR), `gap`
 *   (they leave the question open, and the ruling is the only source) or
 *   `followed` (they contradict it, and we follow the ruling because
 *   Nathaniel decided so for that ruling; no session chooses it).
 * - `rules`: the CR rules that decide it; empty when the printed text alone does.
 * - `hash`: the ruling's fingerprint, so that a later cards pin that changes
 *   the ruling shows here.
 * - `reason`: one sentence in our own words, on every entry but a `holds`. A `followed`
 *   one names his decision and its date.
 *
 * The record never holds the ruling's text. tests/rulings/ruling-checks.test.ts
 * runs `recordProblems` on it.
 *
 * Commands, from the engine folder:
 *
 *   node scripts/ruling-checks.mjs add <results.json> [--date YYYY-MM-DD]
 *     Saves results ([{key, verdict, rules, reason}]) at the CR pin, replacing
 *     an earlier entry for the same ruling. Saves nothing when one is wrong.
 *   node scripts/ruling-checks.mjs changelog <version.yaml> ...
 *     For a new CR version: lists the checked rulings that rest on a rule its
 *     changelog names, every gap and followed ruling, and the names the pinned
 *     CR does not have.
 *     It adds to reading the changelog and does not replace it: a changelog
 *     entry can remove a rule without naming it.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const RECORD_PATH = "tests/rulings/ruling-checks.json";
const VERDICTS = ["holds", "outdated", "gap", "followed"];
const COMMENT =
  "Official rulings judged against the printed text and the CR. Written by scripts/ruling-checks.mjs, which describes the fields. No ruling text goes in here.";

/** The first 12 hex digits of the SHA-256 of the ruling's question and answer. */
export function fingerprint(ruling) {
  const text = JSON.stringify([
    ruling.question ?? "",
    ruling.answer ?? "",
    ruling.text ?? "",
  ]);
  return createHash("sha256").update(text).digest("hex").slice(0, 12);
}

/** The ruling `card#n` at the cards pin, or undefined. */
export function pinnedRuling(key) {
  const match = /^([a-z0-9-]+)#([1-9]\d*)$/.exec(key);
  if (!match) return undefined;
  const file = `vendor/cards-data/rulings/rulings/${match[1]}.json`;
  if (!existsSync(file)) return undefined;
  return JSON.parse(readFileSync(file, "utf8")).rulings[Number(match[2]) - 1];
}

function realDate(text) {
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text))
    return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

/**
 * What is wrong with the record's entries, one line each.
 * `rulingFor(key)` gives the pinned ruling; `crNumbers` holds every CR number.
 */
export function recordProblems(checks, rulingFor, crNumbers) {
  const problems = [];
  for (const [key, entry] of Object.entries(checks)) {
    const say = (what) => problems.push(`${key}: ${what}`);
    const ruling = rulingFor(key);
    if (!ruling) say("no such ruling at the cards pin");
    else if (ruling.supersededBy !== undefined)
      say(
        `replaced by ruling ${ruling.supersededBy}: check that one, and remove this entry`,
      );
    else if (entry.hash !== fingerprint(ruling))
      say("the ruling changed since it was checked: check it again");
    if (!VERDICTS.includes(entry.verdict))
      say(`verdict "${entry.verdict}" is not one of ${VERDICTS.join(", ")}`);
    if (!/^\d+\.\d+$/.test(entry.cr ?? "")) say("no CR version");
    if (!realDate(entry.checked)) say("no date of our check (YYYY-MM-DD)");
    if (!Array.isArray(entry.rules)) say("no list of CR rules");
    else
      for (const rule of entry.rules)
        if (!crNumbers.has(rule))
          say(`CR ${rule} does not exist at the pin: check it again`);
    if (entry.verdict !== "holds" && !entry.reason?.trim())
      say(`${entry.verdict} needs a one-sentence reason`);
    for (const field of Object.keys(entry))
      if (
        !["cr", "checked", "verdict", "rules", "hash", "reason"].includes(field)
      )
        say(`unknown field "${field}"`);
  }
  return problems;
}

/** The rules a CR changelog names, as pinned numbers, and the names the pin lacks. */
export function changelogRules(yaml, nodes) {
  const numbers = new Map(nodes.map((n) => [n.id.toLowerCase(), n.number]));
  const touched = new Set();
  const unknown = new Set();
  for (const [, refs] of yaml.matchAll(/\{ref:([^}]+)\}/g))
    for (const ref of refs.split(",").map((r) => r.trim())) {
      const number = numbers.get(ref.toLowerCase());
      if (number) touched.add(number);
      else unknown.add(ref);
    }
  return { touched: [...touched].sort(), unknown: [...unknown].sort() };
}

/** `9.2` holds `9.2.8` and `9.2.8d`; `9.2.8` holds `9.2.8d`; not `9.20`. */
function within(rule, outer) {
  return (
    rule === outer ||
    (rule.startsWith(outer) && /^(\.|[a-z])/.test(rule.slice(outer.length)))
  );
}

/** The checked rulings that rest on a touched rule, or on one inside or around it. */
export function rulingsTouched(checks, touched) {
  return Object.entries(checks).flatMap(([key, entry]) => {
    const rules = entry.rules.filter((r) =>
      touched.some((t) => within(r, t) || within(t, r)),
    );
    return rules.length > 0 ? [{ key, verdict: entry.verdict, rules }] : [];
  });
}

export function formatRecord(checks) {
  const lines = Object.entries(checks)
    .sort(([a], [b]) => {
      const [cardA, nA] = a.split("#");
      const [cardB, nB] = b.split("#");
      return cardA === cardB ? nA - nB : cardA < cardB ? -1 : 1;
    })
    .map(
      ([key, entry]) => `    ${JSON.stringify(key)}: ${JSON.stringify(entry)}`,
    );
  return `{\n  "_comment": ${JSON.stringify(COMMENT)},\n  "checks": {\n${lines.join(",\n")}\n  }\n}\n`;
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function loadRecord() {
  return existsSync(RECORD_PATH) ? readJson(RECORD_PATH).checks : {};
}

function pinnedCrNumbers() {
  return new Set(Object.keys(readJson("vendor/cr-data/index.json").numbers));
}

function add(args) {
  const at = args.indexOf("--date");
  const date =
    at >= 0 ? args.splice(at, 2)[1] : new Date().toLocaleDateString("en-CA");
  const cr = readJson("data/cr-pin.json").tag.replace(/^v/, "");
  const added = {};
  for (const file of args)
    for (const { key, verdict, rules, reason } of readJson(file)) {
      const ruling = pinnedRuling(key);
      added[key] = {
        cr,
        checked: date,
        verdict,
        rules,
        hash: ruling ? fingerprint(ruling) : "",
        ...(verdict === "holds" ? {} : { reason }),
      };
    }
  const problems = recordProblems(added, pinnedRuling, pinnedCrNumbers());
  if (problems.length > 0) {
    console.error(`Nothing saved.\n${problems.join("\n")}`);
    process.exit(1);
  }
  const checks = { ...loadRecord(), ...added };
  writeFileSync(RECORD_PATH, formatRecord(checks));
  const count = (v) =>
    Object.values(checks).filter((e) => e.verdict === v).length;
  console.log(
    `Saved ${Object.keys(added).length}. The record has ${Object.keys(checks).length}: ${VERDICTS.map((v) => `${count(v)} ${v}`).join(", ")}.`,
  );
}

function changelog(files) {
  const checks = loadRecord();
  const { touched, unknown } = changelogRules(
    files.map((f) => readFileSync(f, "utf8")).join("\n"),
    readJson("vendor/cr-data/nodes.json"),
  );
  const hits = rulingsTouched(checks, touched);
  console.log(`Rules the changelog names: ${touched.join(", ") || "none"}`);
  console.log(
    `Names the pinned CR does not have (new rules; read their entries): ${unknown.join(", ") || "none"}`,
  );
  console.log(`\nChecked rulings that rest on those rules: ${hits.length}`);
  for (const { key, verdict, rules } of hits)
    console.log(`- ${key} (${verdict}; CR ${rules.join(", ")})`);
  for (const [verdict, title] of [
    ["gap", "Gaps the new version may have filled"],
    ["followed", "Rulings followed against the CR, which it may have settled"],
  ]) {
    const open = Object.entries(checks).filter(
      ([, e]) => e.verdict === verdict,
    );
    console.log(`\n${title}: ${open.length}`);
    for (const [key, e] of open) console.log(`- ${key}: ${e.reason}`);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [command, ...args] = process.argv.slice(2);
  if (command === "add" && args.length > 0) add(args);
  else if (command === "changelog" && args.length > 0) changelog(args);
  else {
    console.error(
      "Usage: node scripts/ruling-checks.mjs add <results.json> ... [--date YYYY-MM-DD] | changelog <version.yaml> ...",
    );
    process.exit(2);
  }
}
