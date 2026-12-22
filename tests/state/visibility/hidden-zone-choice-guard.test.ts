/**
 * Hidden-zone choice guard (slice FX-hidden-sweep-2).
 *
 * HQ, the grip, R&D, the stack and facedown cards in Archives are hidden
 * information (CR 10.2.2a). When an ability lets a player choose among the
 * cards there that have some property, the other player may not learn which
 * cards have it from how the choice runs (CR 10.2.2b): whether it opens, how
 * many options it offers, and whether it resolves itself. The shared helper
 * `openHiddenZoneChoice` in src/state/visibility/hiddenZoneChoice.ts does
 * all three, as does `chooseCards`, which uses the same test.
 *
 * A choice built by hand over cards filtered out of a hidden zone skips that,
 * so no effect step under src/ may open a choice over a list it filtered from
 * HQ, the grip, R&D, the stack or Archives unless it goes through a shared
 * piece: `openHiddenZoneChoice`, `chooseCards`, `optionCountHidden`, or
 * `hiddenFromOpponent: true` (the whole choice hidden from the other seat).
 * The allowlist names the steps that still do, each with why.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../..");
const SRC = join(ROOT, "src");

type Site = { path: string; site: string };

const ALLOWLIST: Array<Site & { why: string }> = [
  {
    path: "src/effects/access/breachKinds.ts",
    site: "breach_instead_record_reconstructor_archives",
    why: "Record Reconstructor offers only faceup Archives cards, which are open (CR 10.2.3a)",
  },
  {
    path: "src/effects/hostingAndTrash/corpInstalledTrashKinds.ts",
    site: "trash_next",
    why: "Invasion of Privacy has revealed the grip to both players first (CR 1.21.3)",
  },
  {
    path: "src/effects/searchAndDeck/deckOrderKinds.ts",
    site: "draw_n_then_bottom_one_of_drawn",
    why: "every card just drawn is an option, so the count is the public number drawn",
  },
  {
    path: "src/effects/searchAndDeck/deckOrderKinds.ts",
    site: "choose_n_grip_to_stack_top_continue",
    why: "every grip card not yet chosen is an option, so the count follows the public grip size",
  },
  {
    path: "src/effects/visibility/visibilityKinds.ts",
    site: "may_turn_facedown_archives_faceup_then",
    why: "every facedown Archives card is an option, so the count is public (CR 10.2.3a)",
  },
  {
    path: "src/state/damageAndPrevention/damage.ts",
    site: "openRibsPick",
    why: "every grip card not yet picked is an option, so the count follows the public grip size; the whole choice is hidden unless the grip is revealed (CR 10.2.3b)",
  },
];

/** The choice places FX-hidden-sweep-2 moved onto the shared helper. */
const SHARED_CHOICES: Site[] = [
  {
    path: "src/effects/continuous/continuousKinds.ts",
    site: "cannot_steal_copies_of_revealed_agenda",
  },
  {
    path: "src/effects/hostingAndTrash/corpHandAndDeckTrashKinds.ts",
    site: "trash_twins_hq_copy_reencounter",
  },
  {
    path: "src/effects/hostingAndTrash/corpInstalledTrashKinds.ts",
    site: "trash_named_type",
  },
  {
    path: "src/effects/hostingAndTrash/hostedCardKinds.ts",
    site: "advance_caissa_host_inward_or_install",
  },
  {
    path: "src/effects/hostingAndTrash/hostedCardKinds.ts",
    site: "supplier_host_from_grip",
  },
  {
    path: "src/effects/hostingAndTrash/hostedCardKinds.ts",
    site: "host_on_agenda",
  },
  {
    path: "src/effects/hostingAndTrash/runnerInstalledTrashKinds.ts",
    site: "trash_exec_sysop_clone_remove_bp",
  },
  {
    path: "src/effects/install/runnerInstallFromOtherZonesKinds.ts",
    site: "install_scavenge_program",
  },
  {
    path: "src/effects/searchAndDeck/addKinds.ts",
    site: "add_agenda_from_hq_to_score_worth_exact_hosted_power",
  },
  {
    path: "src/effects/searchAndDeck/archivesAndHeapRetrievalKinds.ts",
    site: "reclamation_order_archives_to_hq",
  },
  {
    path: "src/effects/swap/swapKinds.ts",
    site: "swap_yagi_hq_with_attacked_root_or_ice",
  },
  {
    path: "src/effects/swap/swapKinds.ts",
    site: "swap_this_root_with_other_root_or_hq",
  },
  { path: "src/effects/swap/swapKinds.ts", site: "swap_ice_with_hq" },
  { path: "src/effects/swap/swapKinds.ts", site: "swap_source_ice_with_other" },
  {
    path: "src/effects/swap/swapKinds.ts",
    site: "may_swap_ice_with_other_installed",
  },
  { path: "src/effects/swap/swapKinds.ts", site: "swap_2_non_ice" },
  { path: "src/effects/swap/swapKinds.ts", site: "swap_with_grip_subtype" },
  { path: "src/effects/triggers/chooseCard.ts", site: "applyChooseCard" },
  {
    path: "src/effects/turnAndActions/scoreAndForfeitKinds.ts",
    site: "score_another_installed_copy_of_self",
  },
  {
    path: "src/effects/turnAndActions/turnAndActionKinds.ts",
    site: "play_current_from_hq_or_archives",
  },
];

const BLOCK_START = /^\s*case "([a-z_0-9]+)":|^(?:export )?function (\w+)/;
const OPENS_CHOICE = /\bopenPendingChoose\(|\bpendingChoice = \{/;
const ZONE =
  "state\\.(?:corp\\.(?:hand|deck|discardPile)|runner\\.(?:hand|deck))";
/**
 * One hidden zone, or a spread of several (`[...state.corp.hand,
 * ...state.corp.discardPile]`, also inside `new Set(...)`).
 */
const ZONE_LIST = `(?:\\[\\s*\\.\\.\\.(?:new Set\\(\\[\\s*\\.\\.\\.)?)?${ZONE}(?:,\\s*\\.\\.\\.${ZONE})*(?:\\s*\\]\\),?)?\\s*\\]?`;
/** A list filtered out of a hidden zone, kept or offered as options. */
const HIDDEN_CANDIDATES = new RegExp(
  `(?:(?:const|let) \\w+ =|options:)\\s*${ZONE_LIST}\\.filter\\(`,
);
const SHARED =
  /\bopenHiddenZoneChoice\(|\bchooseCards\(|\boptionCountHidden\b|\bhiddenFromOpponent: true\b/;
const HELPER = /\bopenHiddenZoneChoice\(/;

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

/** True when a block opens a choice over hidden-zone cards it filtered itself. */
function handBuiltHiddenChoice(text: string): boolean {
  return (
    OPENS_CHOICE.test(text) &&
    HIDDEN_CANDIDATES.test(text) &&
    !SHARED.test(text)
  );
}

function blockOf(site: Site): string | undefined {
  const text = readFileSync(join(ROOT, site.path), "utf8");
  return blocks(text).find((b) => b.site === site.site)?.text;
}

function handBuiltHiddenChoiceSites(): string[] {
  const hits: string[] = [];
  for (const file of tsFiles(SRC)) {
    const path = relative(ROOT, file);
    for (const block of blocks(readFileSync(file, "utf8"))) {
      if (!handBuiltHiddenChoice(block.text)) continue;
      if (ALLOWLIST.some((a) => a.path === path && a.site === block.site)) {
        continue;
      }
      hits.push(`${path} ${block.site}`);
    }
  }
  return hits;
}

describe("hidden-zone choice guard", () => {
  it("no effect step opens a choice over hidden-zone cards it filtered itself, outside the shared pieces (CR 10.2.2a, 10.2.2b)", () => {
    expect(handBuiltHiddenChoiceSites()).toEqual([]);
  });

  it("each choice place this slice moved still calls openHiddenZoneChoice", () => {
    for (const site of SHARED_CHOICES) {
      const text = blockOf(site);
      expect(text, `${site.path} ${site.site}`).toBeDefined();
      expect(HELPER.test(text!), `${site.site} calls the helper`).toBe(true);
    }
  });

  it("allowlists only steps that exist and still build a hidden-zone choice by hand", () => {
    for (const site of ALLOWLIST) {
      const text = blockOf(site);
      expect(text, `${site.path} ${site.site}`).toBeDefined();
      expect(handBuiltHiddenChoice(text!), `${site.path} ${site.site}`).toBe(
        true,
      );
    }
  });

  it("finds a hand-built hidden-zone choice when one is there", () => {
    // The scan itself must catch the shape, or the guard passes on nothing.
    const handBuilt = [
      'case "add_agenda_example": {',
      "  const agendas = state.corp.hand.filter((id) => isAgenda(id));",
      "  if (agendas.length === 0) return { ok: true };",
      "  openPendingChoose(state, { options: agendas.map(toOption) });",
      "}",
    ].join("\n");
    expect(handBuiltHiddenChoice(handBuilt)).toBe(true);
    const shared = handBuilt.replace(
      "openPendingChoose(state,",
      "openHiddenZoneChoice(state,",
    );
    expect(handBuiltHiddenChoice(shared)).toBe(false);
  });

  it("finds a hand-built choice over a list spread from two hidden zones", () => {
    for (const list of [
      "[...state.corp.hand, ...state.corp.discardPile]",
      "[\n    ...new Set([...state.corp.hand, ...state.corp.discardPile]),\n  ]",
    ]) {
      const handBuilt = [
        'case "play_current_example": {',
        `  const cands = ${list}.filter((id) => isCurrent(id));`,
        "  openPendingChoose(state, { options: cands.map(toOption) });",
        "}",
      ].join("\n");
      expect(handBuiltHiddenChoice(handBuilt), list).toBe(true);
    }
  });
});
