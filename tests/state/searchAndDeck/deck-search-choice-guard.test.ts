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
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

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
    path: "src/effects/searchAndDeck/searchAndShuffleKinds.ts",
    site: "search_rd_for_any_subtype_to_hq",
    why: "Executive Search Firm: leaks the match count; Found, not fixed (fix-now)",
  },
  {
    path: "src/effects/searchAndDeck/searchAndShuffleKinds.ts",
    site: "search_stack_type_add_to_grip",
    why: "Tyson Observatory: leaks the match count; Found, not fixed (fix-now)",
  },
  {
    path: "src/effects/searchAndDeck/searchAndShuffleKinds.ts",
    site: "search_stack_take_to_grip",
    why: "Logos: any card, so the count follows the public stack size",
  },
  {
    path: "src/effects/searchAndDeck/searchKinds.ts",
    site: "search_rd_reveal_may_install_ignore_costs_else_hq",
    why: "Off the Books: any card, so the count follows the public R&D size",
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
    path: "src/effects/searchAndDeck/searchKinds.ts",
    site: "search_zone_agenda_to_hq_or_rd_bottom",
    why: "Let Them Dream: leaks the agenda count; Found, not fixed (fix-now)",
  },
  {
    path: "src/effects/searchAndDeck/searchKinds.ts",
    site: "may_search_rd_install_rez_ignore_costs",
    why: "Eminent Domain: always opens, offers find nothing, hides the count",
  },
  {
    path: "src/effects/turnAndActions/turnAndActionKinds.ts",
    site: "play_resolve",
    why: "plays a card already found by the shared search; the play is public",
  },
];

/** The eight searches this slice moved onto the shared search. */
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
];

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

  it("each of the eight searches this slice fixed goes through the shared search with search: true", () => {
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
});
