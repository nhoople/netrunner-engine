/**
 * The saved decklists the decklist playout formats deal
 * (tests/fixtures/playout-decklists.json, scripts/playout-decklists.ts).
 *
 * Each list must still be legal in its format (CR 1.4, and the restriction,
 * CR 1.4.8) with the pinned card data: a cards release that drops a card,
 * bans one or rotates a pack fails here, and the fix is to rerun the script,
 * never to edit a list. The check is the playouts' own (`deckProblems`,
 * which calls the engine's `deckbuildingReport`).
 */
import { describe, expect, it } from "vitest";
import { loadCardCatalog } from "../../src/index.js";
import {
  DECKLIST_FORMATS,
  decklistPairing,
  decklistPool,
  deckProblems,
  readDecklists,
  savedDeck,
  type DecklistFormat,
} from "./harness.js";

const file = readDecklists();
const FORMAT_NAMES = Object.keys(DECKLIST_FORMATS) as DecklistFormat[];

describe("saved playout decklists", () => {
  it.each(FORMAT_NAMES)(
    "every saved %s decklist is legal in its format and names only cards the pinned pool supports (CR 1.4)",
    (format) => {
      const pool = decklistPool(format);
      const { corp, runner } = file.formats[format];
      const problems = [...corp, ...runner].flatMap((list) =>
        deckProblems(pool, savedDeck(list)).map((p) => `${list.link}: ${p}`),
      );
      expect(
        problems,
        "rerun npm run playout-decklists for this format; do not edit a list by hand",
      ).toEqual([]);
    },
  );

  it.each(FORMAT_NAMES)(
    "%s deals Corp lists to the Corp and Runner lists to the Runner",
    (format) => {
      const catalog = loadCardCatalog();
      for (const side of ["corp", "runner"] as const) {
        const lists = file.formats[format][side];
        expect(lists.length, `${format} has no ${side} list`).toBeGreaterThan(
          0,
        );
        for (const list of lists)
          expect(catalog.get(list.identity)?.side, list.link).toBe(side);
      }
    },
  );

  it("keeps only card ids, counts and links: no deck name, notes or author", () => {
    for (const format of FORMAT_NAMES) {
      const { corp, runner } = file.formats[format];
      for (const list of [...corp, ...runner]) {
        expect(Object.keys(list).sort()).toEqual([
          "cards",
          "found",
          "identity",
          "link",
        ]);
        // The link stops at the list's id: NetrunnerDB's slug is the deck name.
        expect(list.link).toMatch(
          /^https:\/\/netrunnerdb\.com\/en\/decklist\/[0-9a-f-]+$/,
        );
        for (const count of Object.values(list.cards))
          expect(Number.isInteger(count) && count > 0).toBe(true);
      }
    }
  });

  it("seeds 1 to Corp × Runner play every pairing once", () => {
    for (const format of FORMAT_NAMES) {
      const { corp, runner } = file.formats[format];
      const pairs = new Set<string>();
      for (let seed = 1; seed <= corp.length * runner.length; seed++) {
        const pair = decklistPairing(format, seed, file);
        pairs.add(`${pair.corp.link} ${pair.runner.link}`);
      }
      expect(pairs.size).toBe(corp.length * runner.length);
      expect(decklistPairing(format, 1, file)).toEqual(
        decklistPairing(format, corp.length * runner.length + 1, file),
      );
    }
  });
});
