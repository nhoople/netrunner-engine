/**
 * Card coverage of the full-game run (TL-test-speed). Not a test file.
 *
 * `npm run playouts:full -- --coverage` records, for each game, the cards
 * dealt into its two decks, the cards that were ever installed, the ones
 * ever rezzed, and the ability records that resolved (the ability fire
 * recorder, tests/ability-fire/recorder.ts, through
 * scripts/ability-fire-register.ts). `coverageReport` merges the games and
 * lists, by CR audit area, what no game did:
 *
 * - cards dealt but never installed (CR 8.5) or never rezzed (CR 8.1);
 * - abilities that never fired, split into those on a card some game dealt
 *   and those on a card no deck holds, which need a deck before any game
 *   can fire them.
 *
 * An ability's area is the one tests/ability-fire/abilities.ts files it
 * under. A card never installed is filed under the owner of CR 8.5 (Corp)
 * or 8.5.4 (Runner), and a card never rezzed under the owner of CR 8.1.1.
 */
import { getCardDef, supportedCardIds } from "../../src/index.js";
import type { ApplyHook } from "../../src/debug/applyHook.js";
import { isInstalled } from "../../src/state/uninstallAndPosition/uninstall.js";
import type { GameState } from "../../src/state/types/game.js";
import { supportedAbilities } from "../ability-fire/abilities.js";
import { setSink } from "../ability-fire/recorder.js";
import {
  loadOwnerTable,
  ownerOf,
  ownerRank,
} from "../cr-citations/cr-owners.js";
import type { Format, PlayoutResult } from "./harness.js";

/** What one game did, by card definition id and ability key (`card-id#n`). */
export interface GameCoverage {
  dealt: string[];
  installed: string[];
  rezzed: string[];
  fired: string[];
}

const INSTALLABLE = new Set([
  "agenda",
  "asset",
  "upgrade",
  "ice",
  "hardware",
  "program",
  "resource",
]);
const REZZABLE = new Set(["asset", "upgrade", "ice"]);

/** Whether a card of this type can be installed (CR 8.5) or rezzed (CR 8.1). */
function installable(type: string): boolean {
  return INSTALLABLE.has(type);
}
function rezzable(type: string): boolean {
  return REZZABLE.has(type);
}

/**
 * Starts recording one game: pass `applied` as the playout's apply hook and
 * `end` as its end callback, then call `done` once it returns. `done`
 * closes the ability fire sink it opened. Abilities are recorded only where
 * the engine is hooked: under vitest, and on the workers `--coverage` starts.
 */
export function recordGame(): {
  applied: ApplyHook;
  end: (state: GameState) => void;
  done: () => GameCoverage;
} {
  const dealt = new Set<string>();
  const installed = new Set<string>();
  const rezzed = new Set<string>();
  const fired = new Set<string>();
  // The sink already open (the tests' recording) still sees each key.
  const previous = setSink((key) => {
    fired.add(key);
    previous?.(key);
  });
  const look = (state: GameState) => {
    for (const card of Object.values(state.cards)) {
      if (!card.defId) continue;
      dealt.add(card.defId);
      if (!isInstalled(state, card.id)) continue;
      installed.add(card.defId);
      if (card.rezzed) rezzed.add(card.defId);
    }
  };
  return {
    applied: (state) => look(state),
    end: look,
    done: () => {
      setSink(previous);
      const sorted = (s: Set<string>) => [...s].sort();
      return {
        dealt: sorted(dealt),
        installed: sorted(installed),
        rezzed: sorted(rezzed),
        fired: sorted(fired),
      };
    },
  };
}

/** A card or ability no game reached, with the area it is filed under. */
interface Gap {
  area: string;
  /** Card definition id, or ability key `card-id#n`. */
  id: string;
  title: string;
}

export interface CoverageSummary {
  games: number;
  formats: Format[];
  /** Supported cards some game dealt. */
  dealtCards: number;
  supportedCards: number;
  abilities: number;
  firedAbilities: number;
  neverInstalled: Gap[];
  neverRezzed: Gap[];
  /** Never fired, on a card some game dealt. */
  neverFiredDealt: Gap[];
  /** Never fired, on a card no game dealt: it needs a deck first. */
  neverFiredNoDeck: Gap[];
}

function byArea(a: Gap, b: Gap): number {
  return (
    ownerRank(a.area) - ownerRank(b.area) ||
    a.area.localeCompare(b.area) ||
    a.id.localeCompare(b.id)
  );
}

/** Merges the games' coverage. Games without a `coverage` field are an error. */
export function coverageSummary(results: PlayoutResult[]): CoverageSummary {
  const missing = results.filter((r) => !r.coverage);
  if (missing.length > 0)
    throw new Error(
      `${missing.length} game(s) have no coverage (first: ${missing[0]!.format} seed ${missing[0]!.seed}); play them with --coverage`,
    );
  const union = (field: keyof GameCoverage) =>
    new Set(results.flatMap((r) => r.coverage![field]));
  const dealt = union("dealt");
  const installed = union("installed");
  const rezzed = union("rezzed");
  const fired = union("fired");
  const table = loadOwnerTable();
  const supported = new Set(supportedCardIds());
  const title = (id: string) => getCardDef(id).title;

  const neverInstalled: Gap[] = [];
  const neverRezzed: Gap[] = [];
  for (const id of [...dealt].filter((id) => supported.has(id)).sort()) {
    const def = getCardDef(id);
    if (installable(def.type) && !installed.has(id))
      neverInstalled.push({
        area: ownerOf(table, def.side === "corp" ? "8.5" : "8.5.4"),
        id,
        title: def.title,
      });
    if (rezzable(def.type) && installed.has(id) && !rezzed.has(id))
      neverRezzed.push({ area: ownerOf(table, "8.1.1"), id, title: def.title });
  }
  const neverFiredDealt: Gap[] = [];
  const neverFiredNoDeck: Gap[] = [];
  const abilities = supportedAbilities();
  for (const ability of abilities) {
    if (fired.has(ability.key)) continue;
    const gap = {
      area: ability.area,
      id: ability.key,
      title: title(ability.cardId),
    };
    (dealt.has(ability.cardId) ? neverFiredDealt : neverFiredNoDeck).push(gap);
  }
  return {
    games: results.length,
    formats: [...new Set(results.map((r) => r.format))],
    dealtCards: [...dealt].filter((id) => supported.has(id)).length,
    supportedCards: supported.size,
    abilities: abilities.length,
    firedAbilities: abilities.filter((a) => fired.has(a.key)).length,
    neverInstalled: neverInstalled.sort(byArea),
    neverRezzed: neverRezzed.sort(byArea),
    neverFiredDealt: neverFiredDealt.sort(byArea),
    neverFiredNoDeck: neverFiredNoDeck.sort(byArea),
  };
}

function countByArea(gaps: Gap[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const g of gaps) counts.set(g.area, (counts.get(g.area) ?? 0) + 1);
  return counts;
}

function list(heading: string, gaps: Gap[]): string[] {
  if (gaps.length === 0) return [`### ${heading}`, "", "None.", ""];
  const lines = [`### ${heading} (${gaps.length})`, ""];
  let area = "";
  for (const g of gaps) {
    if (g.area !== area) {
      area = g.area;
      lines.push(`- **${area}**`);
    }
    lines.push(`  - ${g.title} (\`${g.id}\`)`);
  }
  return [...lines, ""];
}

/**
 * The summary, in Markdown: one row per area. It goes into the full-game
 * report; the lists (`coverageLists`) go to their own file.
 */
export function coverageTable(summary: CoverageSummary): string {
  const kinds = [
    summary.neverInstalled,
    summary.neverRezzed,
    summary.neverFiredDealt,
    summary.neverFiredNoDeck,
  ].map(countByArea);
  const areas = [...new Set(kinds.flatMap((k) => [...k.keys()]))].sort(
    (a, b) => ownerRank(a) - ownerRank(b) || a.localeCompare(b),
  );
  return [
    "## Card coverage",
    "",
    `${summary.games} games (${summary.formats.join(", ")}) dealt ${summary.dealtCards} of ${summary.supportedCards} supported cards and fired ${summary.firedAbilities} of ${summary.abilities} abilities.`,
    "",
    "| Area | Dealt, never installed | Installed, never rezzed | Dealt, ability never fired | In no deck, ability never fired |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...areas.map(
      (area) =>
        `| ${area} | ${kinds.map((k) => k.get(area) ?? 0).join(" | ")} |`,
    ),
    "",
  ].join("\n");
}

/** Every card and ability the table counts, by area. */
export function coverageLists(summary: CoverageSummary): string {
  return [
    "# Card coverage: the lists",
    "",
    ...list("Dealt, never installed (CR 8.5)", summary.neverInstalled),
    ...list("Installed, never rezzed (CR 8.1)", summary.neverRezzed),
    ...list("Abilities never fired, on a dealt card", summary.neverFiredDealt),
    ...list(
      "Abilities never fired, on a card no deck holds (it needs a deck)",
      summary.neverFiredNoDeck,
    ),
  ].join("\n");
}
