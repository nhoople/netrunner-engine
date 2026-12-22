/**
 * Deck search guard (slice FX-mutation-leaks).
 *
 * A player searching a deck for a card with a named property may fail to
 * find one (CR 8.7.2e), and the other player may not see the deck
 * (CR 10.2.2a). So a search must ask the same question whatever the deck
 * holds: it always opens, always offers "None", and hides how many cards
 * are on offer. The shared search `chooseCards({ search: true })` in
 * src/effects/triggers/chooseCards.ts does all three.
 *
 * A choice built by hand over cards filtered out of a deck skips that, so
 * no effect step under src/ may open a choice (`openPendingChoose`) over
 * `deck.filter(...)` or a spread of the deck unless it also goes through
 * `chooseCards`. The allowlist names the steps that still do, each with why;
 * the ones that are searches are listed under "Found, not fixed" in the
 * slice's PR.
 *
 * "You may search" comes before the search (slice FX-search-leaks). A deck
 * is hidden (CR 4.1.5) and only a searching player looks at it (CR 8.7.1),
 * so the player says whether they search before they see a card of it, and a
 * player who does not search leaves it as it is (CR 8.7.3, 9.6.9c). So no
 * choice may list deck cards beside a decline, and every card that prints
 * "may ... search" is named in `ASKS_FIRST` with the place that asks. A new
 * card with such a search fails here until it is listed.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { getCardDef, supportedCardIds } from "../../../src/cards/load.js";

const ROOT = join(import.meta.dirname, "../../..");
const SRC = join(ROOT, "src");

type Site = { path: string; site: string };

const ALLOWLIST: Array<Site & { why: string }> = [
  {
    path: "src/effects/install/corpInstallFromHqKinds.ts",
    site: "win_remote_enforcement",
    why: "Remote Enforcement: always opens, offers find nothing, hides the count",
  },
  {
    path: "src/effects/install/runnerStackSearchInstall.ts",
    site: "searchStackToInstall",
    why: "stack install searches: always open, offer find nothing, hide the count",
  },
  {
    path: "src/effects/searchAndDeck/deckOrderKinds.ts",
    site: "choose_hq",
    why: "Bamboo Dome orders 3 revealed cards (CR 1.21), not a search",
  },
  {
    path: "src/effects/searchAndDeck/deckOrderKinds.ts",
    site: "bamboo_dome_order_rest",
    why: "Bamboo Dome orders revealed cards (CR 1.21), not a search",
  },
  {
    path: "src/effects/searchAndDeck/searchKinds.ts",
    site: "search_stack_icebreaker",
    why: "Special Order: always opens, offers find nothing, hides the count",
  },
  {
    path: "src/effects/searchAndDeck/searchKinds.ts",
    site: "search_stack_icebreaker_resolve",
    why: "Special Order's follow-up after the hidden search",
  },
  {
    path: "src/effects/turnAndActions/turnAndActionKinds.ts",
    site: "play_resolve",
    why: "plays a card already found by the shared search; the play is public",
  },
];

/** The eleven searches this slice moved onto the shared search. */
const SHARED_SEARCHES: Site[] = [
  {
    path: "src/effects/triggers/resolveKinds.ts",
    site: "resolve_meeting_of_minds",
  },
  {
    path: "src/effects/searchAndDeck/searchKinds.ts",
    site: "search_stack_subtype_add_to_grip",
  },
  {
    path: "src/effects/searchAndDeck/searchKinds.ts",
    site: "search_stack_copy_of_last_installed_hardware_add_to_grip",
  },
  {
    path: "src/effects/turnAndActions/turnAndActionKinds.ts",
    site: "play_run_event_from_stack",
  },
  {
    path: "src/effects/searchAndDeck/searchKinds.ts",
    site: "search_rd_ice_install_central_discount",
  },
  {
    path: "src/effects/searchAndDeck/searchAndShuffleKinds.ts",
    site: "search_rd_play_operation",
  },
  {
    path: "src/effects/searchAndDeck/searchAndShuffleKinds.ts",
    site: "search_rd_or_archives_agenda_to_bottom_rd",
  },
  {
    path: "src/effects/searchAndDeck/searchKinds.ts",
    site: "search_rd_operation_to_top_rd",
  },
  {
    path: "src/effects/searchAndDeck/searchAndShuffleKinds.ts",
    site: "search_rd_for_any_subtype_to_hq",
  },
  {
    path: "src/effects/searchAndDeck/searchAndShuffleKinds.ts",
    site: "search_stack_type_add_to_grip",
  },
  {
    path: "src/effects/searchAndDeck/searchKinds.ts",
    site: "search_zone_agenda_to_hq_or_rd_bottom",
  },
];

const KINDS = "src/effects/searchAndDeck/searchKinds.ts";
const SHUFFLE_KINDS = "src/effects/searchAndDeck/searchAndShuffleKinds.ts";

/**
 * Every card whose printed text says a player "may ... search", and where
 * the player is asked: "card data" when the card's own effect asks, or the
 * engine step that does.
 */
const ASKS_FIRST: Record<string, "card data" | Site> = {
  "code-siphon": {
    path: "src/effects/access/accessKinds.ts",
    site: "may_breach_instead_code_siphon",
  },
  compile: "card data",
  "editorial-division-ad-nihilum": {
    path: KINDS,
    site: "may_search_rd_non_agenda_any_subtype_to_hq",
  },
  "embedded-reporting": "card data",
  "eminent-domain": {
    path: KINDS,
    site: "may_search_rd_install_rez_ignore_costs",
  },
  graft: "card data",
  "let-them-dream": {
    path: KINDS,
    site: "may_search_hq_rd_archives_agenda_to_hq_or_rd_bottom",
  },
  logos: { path: SHUFFLE_KINDS, site: "search_stack_take_to_grip" },
  "malapert-data-vault": {
    path: "src/actions/score.ts",
    site: "fireScoreOrStealSideEffects",
  },
  "meeting-of-minds": {
    path: "src/effects/triggers/resolveKinds.ts",
    site: "resolve_meeting_of_minds",
  },
  "ob-superheavy-logistics-extract-export-excel": {
    path: KINDS,
    site: "search_rd_install_rez_by_printed_rez_cost",
  },
  "off-the-books": "card data",
  "paige-piper": "card data",
  "rabbit-hole": {
    path: KINDS,
    site: "search_stack_same_title_may_install_paying",
  },
  "remote-enforcement": "card data",
  replicator: {
    path: KINDS,
    site: "may_search_stack_copy_of_last_installed_hardware_add_to_grip",
  },
  "the-foundry-refining-the-process": {
    path: SHUFFLE_KINDS,
    site: "search_foundry_copy_to_hq",
  },
  tucana: "card data",
  wave: "card data",
  // World Tree asks which card to trash, or none, before the search.
  "world-tree": {
    path: "src/effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts",
    site: "may_trash_other_installed_search_stack_same_type_install",
  },
};

const BLOCK_START = /^\s*case "([a-z_0-9]+)":|^(?:export )?function (\w+)/;
const OPENS_CHOICE = /\bopenPendingChoose\(/;
const DECK_CANDIDATES =
  /\b(?:runner|corp)\.deck\.filter\(|\.\.\.state\.(?:runner|corp)\.deck\b/;
const SHARED_SEARCH = /\bchooseCards\(/;

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsFiles(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}

/** Each `case "kind":` or top-level function of a file, with its text. */
function blocks(text: string): Array<{ site: string; text: string }> {
  const lines = text.split("\n");
  const out: Array<{ site: string; text: string }> = [];
  let site = "(file start)";
  let start = 0;
  lines.forEach((line, i) => {
    const m = BLOCK_START.exec(line);
    if (!m) return;
    out.push({ site, text: lines.slice(start, i).join("\n") });
    site = m[1] ?? m[2]!;
    start = i;
  });
  out.push({ site, text: lines.slice(start).join("\n") });
  return out;
}

/** True when a block opens a choice over deck cards it filtered itself. */
function handBuiltDeckChoice(text: string): boolean {
  return (
    OPENS_CHOICE.test(text) &&
    DECK_CANDIDATES.test(text) &&
    !SHARED_SEARCH.test(text)
  );
}

/** The text of each `openPendingChoose(...)` call in `text`. */
function choiceCalls(text: string): string[] {
  const calls: string[] = [];
  for (const m of text.matchAll(/\bopenPendingChoose\(/g)) {
    let depth = 0;
    let end = m.index;
    for (; end < text.length; end++) {
      if (text[end] === "(") depth++;
      if (text[end] === ")" && --depth === 0) break;
    }
    calls.push(text.slice(m.index, end + 1));
  }
  return calls;
}

const DECLINE = /id: "[\w-]*(?:decline|do-not-search)[\w-]*"/;

/** True when one choice lists deck cards beside a way to decline. */
function mayBesideDeckCards(text: string): boolean {
  if (!DECK_CANDIDATES.test(text) || !DECLINE.test(text)) return false;
  return (
    handBuiltDeckChoice(text) ||
    choiceCalls(text).some((c) => DECLINE.test(c) && /\.map\(/.test(c))
  );
}

/** True when the step asks whether to search, with a way to say no. */
function asksToSearch(text: string): boolean {
  return (
    /\baskToSearch\(/.test(text) ||
    (/\bopenPendingChoose\(|op: "choose"/.test(text) &&
      DECLINE.test(text) &&
      /label: ["`][^"`]*search|; search for a /i.test(text))
  );
}

/** True when the card's own effect offers a search or a decline. */
function cardDataAsks(node: unknown): boolean {
  if (typeof node !== "object" || node === null) return false;
  const { op, options } = node as {
    op?: string;
    options?: Array<{ id: string; label: string }>;
  };
  if (op === "choose" && options) {
    return (
      options.some((o) => o.id === "decline") &&
      options.some((o) => o.id !== "decline" && /search/i.test(o.label))
    );
  }
  return Object.values(node).some(cardDataAsks);
}

/** The supported cards that print "may ... search" in one sentence. */
function optionalSearchCards(): string[] {
  return supportedCardIds().filter((id) => {
    const file = join(ROOT, "vendor/cards-data/print/printed", `${id}.json`);
    const { strippedText } = JSON.parse(readFileSync(file, "utf8")) as {
      strippedText?: string;
    };
    return /\bmay\b[^.\n]*\bsearch\b/i.test(strippedText ?? "");
  });
}

function blockOf(site: Site): string | undefined {
  const text = readFileSync(join(ROOT, site.path), "utf8");
  return blocks(text).find((b) => b.site === site.site)?.text;
}

function handBuiltDeckChoiceSites(): string[] {
  const hits: string[] = [];
  for (const file of tsFiles(SRC)) {
    const path = relative(ROOT, file);
    for (const block of blocks(readFileSync(file, "utf8"))) {
      if (!handBuiltDeckChoice(block.text)) continue;
      if (ALLOWLIST.some((a) => a.path === path && a.site === block.site)) {
        continue;
      }
      hits.push(`${path} ${block.site}`);
    }
  }
  return hits;
}

describe("deck search guard", () => {
  it("no effect step opens a choice over deck cards it filtered itself, outside the shared search (CR 8.7.2e, 10.2.2a)", () => {
    expect(handBuiltDeckChoiceSites()).toEqual([]);
  });

  it("each of the eleven searches this slice fixed goes through the shared search with search: true", () => {
    for (const site of SHARED_SEARCHES) {
      const text = blockOf(site);
      expect(text, `${site.path} ${site.site}`).toBeDefined();
      expect(SHARED_SEARCH.test(text!), `${site.site} calls chooseCards`).toBe(
        true,
      );
      expect(/\bsearch: true\b/.test(text!), `${site.site} search: true`).toBe(
        true,
      );
    }
  });

  it("allowlists only steps that exist and still build a deck choice by hand", () => {
    for (const site of ALLOWLIST) {
      const text = blockOf(site);
      expect(text, `${site.path} ${site.site}`).toBeDefined();
      expect(handBuiltDeckChoice(text!), `${site.path} ${site.site}`).toBe(
        true,
      );
    }
  });

  it("finds a hand-built deck choice when one is there", () => {
    // The scan itself must catch the shape, or the guard passes on nothing.
    const handBuilt = [
      'case "search_example": {',
      "  const hits = state.runner.deck.filter((id) => isIcebreaker(id));",
      "  openPendingChoose(state, { options: hits.map(toOption) });",
      "}",
    ].join("\n");
    expect(handBuiltDeckChoice(handBuilt)).toBe(true);
    const shared = handBuilt.replace(
      "openPendingChoose(state,",
      "chooseCards(ctx, { search: true }); openPendingChoose(state,",
    );
    expect(handBuiltDeckChoice(shared)).toBe(false);
  });

  it("no step lists deck cards in the same choice as its decline: the player says whether they search first (CR 4.1.5, 8.7.1)", () => {
    const hits = tsFiles(SRC).flatMap((file) =>
      blocks(readFileSync(file, "utf8"))
        .filter((b) => mayBesideDeckCards(b.text))
        .map((b) => `${relative(ROOT, file)} ${b.site}`),
    );
    expect(hits).toEqual([]);
  });

  it('every card that prints "may ... search" is listed with the place that asks first (CR 9.6.9c)', () => {
    expect(optionalSearchCards().sort()).toEqual(
      Object.keys(ASKS_FIRST).sort(),
    );
  });

  it("each listed place asks whether to search", () => {
    const silent = Object.entries(ASKS_FIRST)
      .filter(([id, where]) =>
        where === "card data"
          ? !cardDataAsks(getCardDef(id))
          : !asksToSearch(blockOf(where) ?? ""),
      )
      .map(([id]) => id);
    expect(silent).toEqual([]);
  });

  it("finds a decline beside deck cards, and a search nobody was asked about", () => {
    const beside = [
      'case "may_search_example": {',
      "  const hits = state.corp.deck.filter((id) => isIce(id));",
      "  openPendingChoose(state, {",
      "    options: [",
      "      ...hits.map((id) => ({ id, label: `Search for ${title(id)}` })),",
      '      { id: "decline-search", label: "Decline" },',
      "    ],",
      "  });",
      "}",
    ].join("\n");
    expect(mayBesideDeckCards(beside)).toBe(true);
    const straightToSearch = [
      'case "may_search_example": {',
      "  const hits = state.corp.deck.filter((id) => isIce(id));",
      "  return evalEffect(ctx, chooseCards({ candidates: hits, search: true }));",
      "}",
    ].join("\n");
    expect(asksToSearch(straightToSearch)).toBe(false);
  });
});
