/**
 * Known tricky cards (TL-rulings): for each open CR audit area
 * (tests/known-failures/areas.ts), the cards with the most official rulings
 * and FAQ entries (vendor/cards-data/rulings/rulings/<card>.json) whose
 * rulings touch that area's subject (the ruling's question and answer; the
 * card's printed text is not read). An area session tests its list first.
 *
 * A ruling touches an area when its question or answer uses one of the
 * area's words (`AREA_WORDS`, taken from the titles of the CR sections the
 * area owns in tests/cr-citations/cr-section-owners.json). A card's rank in
 * an area is the number of its rulings that touch it, then its rulings in
 * all. A card can be on several lists. A ruling netrunnerdb.com has replaced
 * (`supersededBy`) is not counted: its replacement is.
 *
 * The lists are generated to tests/generated/tricky-cards-by-area.json and
 * checked fresh here; regenerate with
 * `UPDATE_TRICKY_CARDS=1 npx vitest run tests/rulings/tricky-cards.test.ts`.
 * The `filed` counts read tests/generated/rulings-coverage.json, so after a
 * ruling test is filed or unskipped regenerate that first
 * (`UPDATE_RULINGS_COVERAGE=1`), then this list.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OPEN_AREAS } from "../known-failures/areas.js";

const RULINGS_DIR = "vendor/cards-data/rulings/rulings";
const OUT = "tests/generated/tricky-cards-by-area.json";
const COVERAGE = "tests/generated/rulings-coverage.json";
/** Cards per area. */
const LIST_LENGTH = 10;

/**
 * Each open area's subject, as words: the titles of the CR sections it owns
 * (area 15: 1.10, 10.5-10.7, 10.9-10.13; area 12: 1.9, 1.18; area 13: 4.2,
 * 4.8, 8.4, 8.7; area 11: 1.11, 1.14-1.17, 4.5, 5.x, 6.5, 8.6, 9.5, 9.7, 9.8,
 * 10.8, 10.14) and, for area 10 (no section of its own), card flags and
 * declarations: limits, restrictions ("cannot", "can only"), subtypes,
 * blanking and abilities that last while a card is installed or rezzed. Cut C has no subject of its own and no list.
 */
const AREA_WORDS: Record<string, RegExp> = {
  "area 15":
    /\b(credits?|recurring|tags?|tagged|bad publicity|link|load(ed|s)?|empty|charge|mark|sabotage|dividends?)\b/i,
  "area 12": /\b(counters?|tokens?|advance(d|ment|s)?)\b/i,
  "area 13":
    /\b(draws?|drawing|drawn|search(es|ed|ing)?|shuffl(e[sd]?|ing)|set aside|top (\d+ )?cards? of (R&D|the stack|your stack)|arrange[sd]?|arranging)\b/i,
  "area 11":
    /\b(clicks?|\[click\]|scor(e[sd]?|ing)|steal(s|ing)?|stolen|costs?|targets?|break(s|ing)?|broken|subroutines?|trace|psi|bid|action phase|discard phase|when (your|the) turn begins)\b/i,
  "area 10":
    /\b(once per turn|unique|limit \d|install only|play only|use (this|these) .* only|cannot|can only|can.t|is considered|treated as|counts as|gains? (the )?\w+ subtype|subtypes?|loses? (all )?abilit\w*|blank(ed|s)?|persistent|lingering|constant abilit\w*|static abilit\w*|while (it is |this is )?(installed|rezzed|active))\b/i,
};

interface Ruling {
  question: string;
  answer: string;
  /** The later ruling of the same card that replaced this one. */
  supersededBy?: number;
}

interface CardRulings {
  cardId: string;
  rulings: Ruling[];
}

interface Entry {
  card: string;
  /** Its rulings that touch the area. */
  touching: number;
  rulings: number;
  /** Rulings filed as a skipped test (tests/generated/rulings-coverage.json). */
  filed: number;
}

function loadCards(): CardRulings[] {
  return readdirSync(RULINGS_DIR)
    .filter((f: string) => f.endsWith(".json"))
    .sort()
    .map(
      (f) =>
        JSON.parse(readFileSync(join(RULINGS_DIR, f), "utf8")) as CardRulings,
    );
}

function filedRulings(): Set<string> {
  const coverage = JSON.parse(readFileSync(COVERAGE, "utf8")) as {
    filed: string[];
  };
  return new Set(coverage.filed);
}

function trickyCards(): Record<string, Entry[]> {
  const filed = filedRulings();
  const cards = loadCards();
  const out: Record<string, Entry[]> = {};
  for (const { tag } of OPEN_AREAS) {
    if (tag === "cut C" || tag === "round 2") continue; // no subject of its own
    const words = AREA_WORDS[tag];
    if (!words) throw new Error(`${tag}: an open area with no AREA_WORDS`);
    const entries: Entry[] = [];
    for (const card of cards) {
      const current = card.rulings.filter((r) => r.supersededBy === undefined);
      const touching = current.filter((r) =>
        words.test(`${r.question}\n${r.answer}`),
      ).length;
      if (touching === 0) continue;
      entries.push({
        card: card.cardId,
        touching,
        rulings: current.length,
        filed: card.rulings.filter((_, i) =>
          filed.has(`${card.cardId}#${i + 1}`),
        ).length,
      });
    }
    entries.sort(
      (a, b) =>
        b.touching - a.touching ||
        b.rulings - a.rulings ||
        a.card.localeCompare(b.card),
    );
    out[tag] = entries.slice(0, LIST_LENGTH);
  }
  return out;
}

describe("known tricky cards", () => {
  it("lists, per open area, the cards with the most rulings that touch it, fresh", () => {
    const lists = trickyCards();
    const generated = {
      _comment:
        "Generated by tests/rulings/tricky-cards.test.ts (TL-rulings). Per open CR audit area, the cards with the most official rulings and FAQ entries ranked by how many of their rulings touch the area's subject; an area session tests its list first. Do not edit by hand; regenerate with UPDATE_TRICKY_CARDS=1.",
      listLength: LIST_LENGTH,
      areas: lists,
    };
    const text = `${JSON.stringify(generated, null, 2)}\n`;
    if (process.env.UPDATE_TRICKY_CARDS) {
      writeFileSync(OUT, text);
      return;
    }
    expect(readFileSync(OUT, "utf8")).toBe(text);
  });

  it("gives every open area with a subject a full list", () => {
    const lists = trickyCards();
    for (const [tag, list] of Object.entries(lists))
      expect(list.length, tag).toBe(LIST_LENGTH);
  });
});
