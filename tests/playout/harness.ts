/**
 * Seeded random playouts (CR audit tool 1.3).
 *
 * A playout deals two decks, then applies a seeded random pick from the legal
 * actions (`queryLegality`) until the game ends or the step budget runs out.
 * After every action it runs the state invariant checker
 * (`src/debug/invariants.ts`). It reports four kinds of failure:
 * - `CRASH`: `queryLegality`, `applyAction` or the invariant checker threw;
 * - `REFUSED`: `applyAction` refused an action `queryLegality` offered;
 * - `NO_LEGAL_ACTION`: the game is not over and nothing is legal;
 * - an invariant `ProblemCode`, at the first step it appears.
 * The first three end the playout. Invariant problems do not.
 *
 * Decks come from three places:
 * - the Learn to play lists (the System Gateway starter and expanded lists,
 *   copied from netrunner-game `src/decks.ts`; the cards data has no deck
 *   lists);
 * - random legal decks per format, built from the pinned `pool.json`, the
 *   format's current card pool and its restriction (CR 1.4, 1.4.8);
 * - saved real decklists (`DECKLIST_FORMATS`): recent tournament lists and
 *   NSG's sample decks, card ids and counts only, in
 *   tests/fixtures/playout-decklists.json (scripts/playout-decklists.ts).
 *
 * One seed decides the decks, the deal, the engine's random stream and every
 * pick, so a `(format, seed)` pair replays the same match.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  agendaPointBand,
  applyAction,
  checkInvariants,
  createInitialState,
  deckbuildingReport,
  instantiateCard as instantiateCardLean,
  loadCardCatalog,
  queryLegality,
  seedRng,
  startingHandSizeFor,
  type DeckEntry,
} from "../../src/index.js";
import { setApplyHook, type ApplyHook } from "../../src/debug/applyHook.js";
import { passIdle } from "../../src/demo/passIdle.js";
import { fireOnGameStartSetup } from "../../src/state/setupAndEnd/createGame.js";
import { instantiateCardWithEmptyFields } from "../../src/cards/instantiateCard.js";
import type { CardDef } from "../../src/cards/cardDef.js";
import type { CardInstance } from "../../src/state/types/card.js";
import type { GameState } from "../../src/state/types/game.js";
import type { DeclaredCardDef } from "../cards/declared-card-def.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CARDS = join(ROOT, "vendor/cards-data");

export const SEEDS_PATH = join(ROOT, "tests/fixtures/playout-seeds.json");

/** Steps per playout (tool 1.3c). */
export const PLAYOUT_STEPS = 200;

/** The Learn to play lists, then the formats in the order the plan covers them. */
export const FORMATS = [
  "learn_to_play_starter",
  "learn_to_play_expanded",
  "startup",
  "core",
  "standard",
  "eternal",
  "standard_meta",
  "startup_meta",
  "sample_decks",
] as const;
export type Format = (typeof FORMATS)[number];

/**
 * Formats that deal saved decklists instead of random piles, and the rules
 * (CR 1.4) each list is checked with: a format of the pinned card data, at
 * its latest snapshot unless `cardPoolId` names another card pool, without
 * its restriction (CR 1.4.8) when `restriction` is false.
 *
 * NSG's sample decks are built from System Gateway and Elevation for casual
 * play, so they are checked against the Startup (Elevation) card pool with
 * no ban list.
 */
export const DECKLIST_FORMATS = {
  standard_meta: { rules: "standard" },
  startup_meta: { rules: "startup" },
  sample_decks: {
    rules: "startup",
    cardPoolId: "startup_elevation",
    restriction: false,
  },
} as const satisfies Partial<Record<Format, DecklistRules>>;

export interface DecklistRules {
  /** A format id in the pinned card data (`formats/formats/<id>.json`). */
  rules: string;
  cardPoolId?: string;
  restriction?: boolean;
}

export type DecklistFormat = keyof typeof DECKLIST_FORMATS;

export function isDecklistFormat(format: string): format is DecklistFormat {
  return Object.hasOwn(DECKLIST_FORMATS, format);
}

type FailureCode = "CRASH" | "REFUSED" | "NO_LEGAL_ACTION" | string;

export interface Failure {
  code: FailureCode;
  /** 0-based index of the action that led to it. */
  step: number;
  detail: string;
}

/** One entry of `tests/fixtures/playout-seeds.json`. */
export interface SeedEntry {
  format: Format;
  deckSeed: number;
  step: number;
  code: FailureCode;
  /** First time this entry was recorded (YYYY-MM-DD). */
  recorded: string;
  detail: string;
  /**
   * The CR audit area that clears it (`area 14`, `cut B`; the open areas are
   * in tests/known-failures/areas.ts). The writers keep it; a new entry has
   * none until someone tags it, and tests/known-failures/ fails until then.
   */
  area?: string;
}

export interface SeedsFile {
  steps: number;
  entries: SeedEntry[];
}

export function readSeeds(): SeedsFile {
  return JSON.parse(readFileSync(SEEDS_PATH, "utf8")) as SeedsFile;
}

/** Per-format CI seed counts. `npm run playouts` plays more. */
const CI_SEEDS: Record<Format, number> = {
  learn_to_play_starter: 4,
  learn_to_play_expanded: 4,
  startup: 4,
  core: 2,
  standard: 2,
  eternal: 2,
  standard_meta: 2,
  startup_meta: 2,
  sample_decks: 2,
};

/**
 * The seeds CI plays for `format`: 1..`CI_SEEDS`, then every other seed
 * `tests/fixtures/playout-seeds.json` records for it, in order.
 */
export function playoutSeedList(format: Format, seeds = readSeeds()): number[] {
  const pinned = seeds.entries
    .filter((e) => e.format === format)
    .map((e) => e.deckSeed);
  const list = [
    ...new Set([
      ...Array.from({ length: CI_SEEDS[format] }, (_, i) => i + 1),
      ...pinned,
    ]),
  ];
  return list.sort((a, b) => a - b);
}

// ---------------------------------------------------------------- weekly

/**
 * Failures the weekly 200-seed run (`npm run playouts:nightly`) already knows
 * about, for seeds CI does not play. CI never reads this file; the CR audit
 * owns these failures by area. `--write-weekly` rewrites it.
 */
export const WEEKLY_SEEDS_PATH = join(
  ROOT,
  "tests/fixtures/playout-seeds-weekly.json",
);

export function readWeeklySeeds(): SeedsFile {
  return JSON.parse(readFileSync(WEEKLY_SEEDS_PATH, "utf8")) as SeedsFile;
}

/**
 * The weekly runs match on format, seed and code: a step can move. The
 * full-game known list (below) matches the same way.
 */
export function weeklyKey(format: Format, seed: number, code: string): string {
  return `${format}#${seed}#${code}`;
}

/**
 * The full-game known list (TL-full-games-known): the breaks after step 200
 * that the weekly full-game run (scripts/full-games.ts) already knows about,
 * one entry per (format, seed, code), each tagged with its CR audit area. Its
 * `steps` is the safety cap it was recorded with. CI never plays it; the
 * full-game report separates new breaks from these, and
 * `npm run playouts:full -- --write-known` is its only writer.
 */
export const FULL_GAME_SEEDS_PATH = join(
  ROOT,
  "tests/fixtures/playout-seeds-full-games.json",
);

export function readFullGameSeeds(): SeedsFile {
  return JSON.parse(readFileSync(FULL_GAME_SEEDS_PATH, "utf8")) as SeedsFile;
}

/**
 * What the weekly run reports. `unlisted`: a (format, seed, code) that
 * neither the CI fixture nor the weekly list holds. `gone`: a weekly entry
 * whose seed this run played at full length without hitting its code, so it
 * must leave the list (it only shrinks).
 */
/**
 * Joins the `--json` results of several `scripts/playouts.ts` runs (the
 * weekly workflow plays one format per job) into one list, sorted by format
 * then seed as a single run would give it. Throws when two runs played the
 * same (format, seed), so a merge never counts a playout twice.
 */
export function mergeResults(
  runs: readonly (readonly PlayoutResult[])[],
): PlayoutResult[] {
  const seen = new Set<string>();
  const all: PlayoutResult[] = [];
  for (const run of runs)
    for (const r of run) {
      const key = `${r.format}#${r.seed}`;
      if (seen.has(key)) throw new Error(`${key} is in more than one run`);
      seen.add(key);
      all.push(r);
    }
  return all.sort(
    (a, b) =>
      FORMATS.indexOf(a.format) - FORMATS.indexOf(b.format) || a.seed - b.seed,
  );
}

export function weeklyCheck(
  results: readonly PlayoutResult[],
  ciEntries: readonly SeedEntry[],
  weeklyEntries: readonly SeedEntry[],
  steps: number,
): { unlisted: string[]; gone: string[] } {
  const known = new Set(
    [...ciEntries, ...weeklyEntries].map((e) =>
      weeklyKey(e.format, e.deckSeed, e.code),
    ),
  );
  const found = new Set<string>();
  const unlisted: string[] = [];
  for (const r of results) {
    for (const f of r.failures) {
      const key = weeklyKey(r.format, r.seed, f.code);
      if (found.has(key)) continue;
      found.add(key);
      if (!known.has(key))
        unlisted.push(
          `${r.format} seed ${r.seed}: ${failureKey(f)} ${f.detail}`,
        );
    }
  }
  const played = new Set(results.map((r) => `${r.format}#${r.seed}`));
  const gone =
    steps === PLAYOUT_STEPS
      ? weeklyEntries
          .filter(
            (e) =>
              played.has(`${e.format}#${e.deckSeed}`) &&
              !found.has(weeklyKey(e.format, e.deckSeed, e.code)),
          )
          .map((e) => `${e.format} seed ${e.deckSeed}: ${e.code}`)
      : [];
  return { unlisted, gone };
}

/** Key a failure compares on. The detail is for people, not for matching. */
export function failureKey(f: { code: string; step: number }): string {
  return `${f.code}@${f.step}`;
}

// ---------------------------------------------------------------- random

/** mulberry32, the same stream the engine and the game use. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)]!;
}

function shuffle<T>(items: T[], random: () => number): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const swap = items[i]!;
    items[i] = items[j]!;
    items[j] = swap;
  }
}

// ---------------------------------------------------------------- decks

export interface Deck {
  identityId: string;
  /** Card ids, one per copy. */
  cards: string[];
}

/** netrunner-game `src/decks.ts`, Corp starter list. 34 cards. */
const LTP_CORP: Record<string, number> = {
  "offworld-office": 3,
  "send-a-message": 2,
  "superconducting-hub": 2,
  "nico-campaign": 2,
  "urtica-cipher": 2,
  "regolith-mining-license": 2,
  "bran-1-0": 2,
  diviner: 2,
  karuna: 2,
  palisade: 3,
  tithe: 2,
  whitespace: 2,
  "seamless-launch": 2,
  "government-subsidy": 2,
  "hedge-fund": 3,
  "manegarm-skunkworks": 1,
};

/** netrunner-game `src/decks.ts`, Corp booster cards. 10 cards. */
const LTP_CORP_BOOSTER: Record<string, number> = {
  "orbital-superiority": 2,
  funhouse: 2,
  "public-trail": 2,
  "predictive-planogram": 2,
  retribution: 1,
  "amaze-amusements": 1,
};

/** netrunner-game `src/decks.ts`, Runner starter list. 30 cards. */
const LTP_RUNNER: Record<string, number> = {
  "tread-lightly": 2,
  "creative-commission": 2,
  vrcation: 2,
  overclock: 2,
  jailbreak: 3,
  "sure-gamble": 3,
  "docklands-pass": 1,
  pennyshaver: 1,
  cleaver: 2,
  carmen: 2,
  unity: 2,
  mayfly: 2,
  "red-team": 1,
  "telework-contract": 2,
  "smartware-distributor": 2,
  "verbal-plasticity": 1,
};

/** netrunner-game `src/decks.ts`, Runner booster cards. 10 cards. */
const LTP_RUNNER_BOOSTER: Record<string, number> = {
  "wildcat-strike": 2,
  "mutual-favor": 2,
  "dzmz-optimizer": 2,
  leech: 2,
  conduit: 2,
};

/** The Gateway starter identities, legal only with their own lists (CR 1.4.1a). */
const STARTER_IDENTITIES = new Set([
  "the-syndicate-profit-over-principle",
  "the-catalyst-convention-breaker",
]);

function flat(...lists: Record<string, number>[]): string[] {
  const out: string[] = [];
  for (const list of lists) {
    for (const [id, count] of Object.entries(list)) {
      for (let n = 0; n < count; n++) out.push(id);
    }
  }
  return out;
}

export function learnToPlayDecks(list: "starter" | "expanded"): {
  corp: Deck;
  runner: Deck;
} {
  const expanded = list === "expanded";
  return {
    corp: {
      identityId: "the-syndicate-profit-over-principle",
      cards: expanded ? flat(LTP_CORP, LTP_CORP_BOOSTER) : flat(LTP_CORP),
    },
    runner: {
      identityId: "the-catalyst-convention-breaker",
      cards: expanded ? flat(LTP_RUNNER, LTP_RUNNER_BOOSTER) : flat(LTP_RUNNER),
    },
  };
}

interface Restriction {
  id: string;
  banned?: string[];
  /** Startup: at most this many copies of 3-point agendas. */
  max3PointAgendas?: number;
  /** Eternal: points per card; the deck's unique pointed cards may total `pointLimit`. */
  points?: Record<string, string[]>;
  pointLimit?: number;
  [key: string]: unknown;
}

/** Restriction fields this builder applies. Any other field fails loudly. */
const KNOWN_RESTRICTION_FIELDS = new Set([
  "id",
  "name",
  "formatId",
  "dateStart",
  "banned",
  "max3PointAgendas",
  "points",
  "pointLimit",
]);

export interface FormatPool {
  format: string;
  cardPoolId: string;
  restriction: Restriction | null;
  /** Card ids legal in the format, both sides, identities included. */
  cards: string[];
}

function readJson<T>(rel: string): T {
  return JSON.parse(readFileSync(join(CARDS, rel), "utf8")) as T;
}

const poolCache = new Map<string, FormatPool>();

/** A format's snapshots, oldest first (the pinned `formats/formats/<id>.json`). */
export function formatSnapshots(
  format: string,
): { dateStart: string; cardPoolId: string; restrictionId?: string }[] {
  return readJson<{
    snapshots: {
      dateStart: string;
      cardPoolId: string;
      restrictionId?: string;
    }[];
  }>(`formats/formats/${format}.json`).snapshots;
}

/**
 * The format's latest snapshot: its card pool, and its restriction if any.
 * `rules` (for a decklist format) can name another card pool or leave the
 * restriction off.
 */
export function formatPool(
  format: string,
  rules: Omit<DecklistRules, "rules"> = {},
): FormatPool {
  const key = `${format}#${rules.cardPoolId ?? ""}#${rules.restriction ?? true}`;
  const cached = poolCache.get(key);
  if (cached) return cached;
  const latest = formatSnapshots(format).at(-1)!;
  const snapshot = {
    cardPoolId: rules.cardPoolId ?? latest.cardPoolId,
    restrictionId:
      rules.restriction === false ? undefined : latest.restrictionId,
  };
  const cardPool = readJson<{ waves: string[] }>(
    `formats/card-pools/${snapshot.cardPoolId}.json`,
  );
  const pool = readJson<{ waves: Record<string, { cards: string[] }> }>(
    "rules/pool.json",
  );
  const restriction = snapshot.restrictionId
    ? readJson<Restriction>(
        `formats/restrictions/${snapshot.restrictionId}.json`,
      )
    : null;
  for (const key of Object.keys(restriction ?? {})) {
    if (!KNOWN_RESTRICTION_FIELDS.has(key)) {
      throw new Error(
        `${snapshot.restrictionId}: the playout deck builder does not apply "${key}"`,
      );
    }
  }
  const banned = new Set(restriction?.banned ?? []);
  const catalog = loadCardCatalog();
  const cards = new Set<string>();
  for (const wave of cardPool.waves) {
    const listed = pool.waves[wave];
    if (!listed)
      throw new Error(
        `pool.json has no wave ${wave} (card pool ${snapshot.cardPoolId})`,
      );
    for (const id of listed.cards) {
      if (!banned.has(id) && catalog.has(id)) cards.add(id);
    }
  }
  const out = {
    format,
    cardPoolId: snapshot.cardPoolId,
    restriction,
    cards: [...cards].sort(),
  };
  poolCache.set(key, out);
  return out;
}

/** The pool a decklist format's lists are checked with (CR 1.4). */
export function decklistPool(format: DecklistFormat): FormatPool {
  const { rules, ...rest } = DECKLIST_FORMATS[format] as DecklistRules;
  return formatPool(rules, rest);
}

const NEUTRAL = new Set(["neutral-corp", "neutral-runner"]);

/**
 * In the identity's faction. Neutral cards are out-of-faction (CR 1.4.5), so
 * a neutral card is never in-faction and its printed influence counts.
 */
function inFaction(def: CardDef, identityFaction: string | undefined): boolean {
  if (!def.faction || NEUTRAL.has(def.faction)) return false;
  return def.faction === identityFaction;
}

function deckEntry(
  def: CardDef,
  identityFaction: string | undefined,
): DeckEntry {
  // Only out-of-faction cards cost influence (CR 1.4.5).
  const influence = inFaction(def, identityFaction) ? 0 : def.influence;
  return {
    defId: def.id,
    influence,
    faction: def.faction,
    type: def.type,
    agendaPoints: def.agendaPoints,
    deckLimit: def.deckLimit,
    deckLimitOne: (def as DeclaredCardDef).deckLimitOne,
    zeroInfluenceIfIceInDeckLte: def.zeroInfluenceIfIceInDeckLte,
    zeroInfluenceIfCardsInDeckGte: def.zeroInfluenceIfCardsInDeckGte,
    zeroInfluenceIfAssetsInDeckGte: def.zeroInfluenceIfAssetsInDeckGte,
    zeroInfluenceIfNonAllianceFactionCardsGte:
      def.zeroInfluenceIfNonAllianceFactionCardsGte?.threshold,
    zeroInfluenceIfCardCopiesGte: def.zeroInfluenceIfCardCopiesGte?.threshold,
  };
}

function copyLimit(def: CardDef): number {
  return (def as DeclaredCardDef).deckLimitOne ? 1 : (def.deckLimit ?? 3);
}

function eternalPoints(restriction: Restriction | null): Map<string, number> {
  const out = new Map<string, number>();
  for (const [points, ids] of Object.entries(restriction?.points ?? {})) {
    for (const id of ids) out.set(id, Number(points));
  }
  return out;
}

/**
 * Why the deck is not legal in the format, or [] when it is. Checks CR 1.4.3
 * (size), 1.4.4 (side, identities, out-of-faction cards with no influence
 * cost), 1.4.5 (influence), 1.4.6 (agenda points), 1.4.7 (copies), and the
 * format's restriction (CR 1.4.8).
 */
export function deckProblems(format: FormatPool, deck: Deck): string[] {
  const catalog = loadCardCatalog();
  const identity = catalog.get(deck.identityId);
  if (!identity) return [`unknown identity ${deck.identityId}`];
  const problems: string[] = [];
  const legal = new Set(format.cards);
  if (!legal.has(deck.identityId))
    problems.push(`${deck.identityId} is not in ${format.format}`);
  if (STARTER_IDENTITIES.has(deck.identityId))
    problems.push(`${deck.identityId}: CR 1.4.1a`);
  const entries: DeckEntry[] = [];
  for (const id of deck.cards) {
    const def = catalog.get(id);
    if (!def) {
      problems.push(`unknown card ${id}`);
      continue;
    }
    if (!legal.has(id)) problems.push(`${id} is not in ${format.format}`);
    if (def.type === "identity")
      problems.push(`${id} is an identity (CR 1.4.4)`);
    if (def.side !== identity.side)
      problems.push(`${id} is from the wrong side (CR 1.4.4)`);
    // Neutral cards print an influence cost of 0; the pinned card data leaves
    // the field off a few of them (Hedge Fund, PAD Campaign), so only
    // faction cards are held to this check.
    const factionCard = !NEUTRAL.has(def.faction ?? "");
    if (
      factionCard &&
      !inFaction(def, identity.faction) &&
      def.influence === undefined
    ) {
      problems.push(
        `${id} is out of faction with no influence cost (CR 1.4.4)`,
      );
    }
    entries.push(deckEntry(def, identity.faction));
  }
  const report = deckbuildingReport(entries, {
    side: identity.side,
    faction: identity.faction,
    minimumDeckSize: identity.minimumDeckSize,
    influenceLimit: identity.influenceLimit,
  });
  if (report.underMinimum)
    problems.push(`${report.deckSize} cards is under the minimum (CR 1.4.3)`);
  if (report.overInfluence)
    problems.push(`influence ${report.influence} is over the limit (CR 1.4.5)`);
  if (report.agendaOutOfRange)
    problems.push(`${report.agendaPoints} agenda points (CR 1.4.6)`);
  for (const id of report.overLimit)
    problems.push(`too many copies of ${id} (CR 1.4.7)`);
  const restriction = format.restriction;
  if (restriction?.max3PointAgendas !== undefined) {
    const threes = deck.cards.filter(
      (id) => catalog.get(id)?.agendaPoints === 3,
    ).length;
    if (threes > restriction.max3PointAgendas)
      problems.push(`${threes} 3-point agendas (${restriction.id})`);
  }
  if (restriction?.pointLimit !== undefined) {
    const points = eternalPoints(restriction);
    let total = 0;
    for (const id of new Set(deck.cards)) total += points.get(id) ?? 0;
    if (total > restriction.pointLimit)
      problems.push(`${total} points (${restriction.id})`);
  }
  return problems;
}

/**
 * A random legal deck for `side` in `format`. The deck is exactly the
 * identity's minimum size; a Corp deck takes agendas first until it is in the
 * agenda band (CR 1.4.6), then fills with non-agenda cards. A draft that
 * cannot finish is thrown away and redrafted from the same stream.
 */
function randomDeck(
  format: FormatPool,
  side: "corp" | "runner",
  random: () => number,
): Deck {
  const catalog = loadCardCatalog();
  const defs = format.cards
    .map((id) => catalog.get(id)!)
    .filter((def) => def.side === side);
  const identities = defs.filter(
    (def) => def.type === "identity" && !STARTER_IDENTITIES.has(def.id),
  );
  if (identities.length === 0)
    throw new Error(`${format.format} has no ${side} identity`);
  const points = eternalPoints(format.restriction);
  for (let attempt = 0; attempt < 200; attempt++) {
    const identity = pick(identities, random);
    const size = identity.minimumDeckSize ?? (side === "corp" ? 45 : 40);
    const influenceLimit = identity.influenceLimit ?? 15;
    const usable = defs.filter((def) => {
      if (def.type === "identity") return false;
      return (
        inFaction(def, identity.faction) ||
        NEUTRAL.has(def.faction ?? "") ||
        def.influence !== undefined
      );
    });
    const agendas = usable.filter((def) => def.type === "agenda");
    const others = usable.filter((def) => def.type !== "agenda");
    const counts = new Map<string, number>();
    let influence = 0;
    let pointTotal = 0;
    let threes = 0;
    let cards = 0;
    const cost = (def: CardDef) =>
      inFaction(def, identity.faction) ? 0 : (def.influence ?? 0);
    const fits = (def: CardDef): boolean => {
      const have = counts.get(def.id) ?? 0;
      if (have >= copyLimit(def)) return false;
      if (influence + cost(def) > influenceLimit) return false;
      if (
        have === 0 &&
        pointTotal + (points.get(def.id) ?? 0) >
          (format.restriction?.pointLimit ?? Infinity)
      ) {
        return false;
      }
      if (
        def.agendaPoints === 3 &&
        threes >= (format.restriction?.max3PointAgendas ?? Infinity)
      )
        return false;
      return true;
    };
    const add = (def: CardDef, copies: number) => {
      for (let n = 0; n < copies && cards < size && fits(def); n++) {
        if ((counts.get(def.id) ?? 0) === 0)
          pointTotal += points.get(def.id) ?? 0;
        counts.set(def.id, (counts.get(def.id) ?? 0) + 1);
        influence += cost(def);
        if (def.agendaPoints === 3) threes += 1;
        cards += 1;
      }
    };
    if (side === "corp") {
      // A deck under 40 cards has no agenda point band and stops here, as before.
      const band = agendaPointBand(size)!;
      let agendaPoints = 0;
      for (let tries = 0; tries < 200 && agendaPoints < band.min; tries++) {
        const def = pick(agendas, random);
        const room = band.max - agendaPoints;
        if ((def.agendaPoints ?? 0) > room || !fits(def)) continue;
        add(def, 1);
        agendaPoints += def.agendaPoints ?? 0;
      }
      if (agendaPoints < band.min || agendaPoints > band.max) continue;
    }
    for (let tries = 0; tries < 2000 && cards < size; tries++) {
      add(pick(others, random), 1 + Math.floor(random() * 3));
    }
    if (cards < size) continue;
    const deck: Deck = { identityId: identity.id, cards: [] };
    for (const [id, n] of counts)
      for (let i = 0; i < n; i++) deck.cards.push(id);
    deck.cards.sort();
    if (deckProblems(format, deck).length === 0) return deck;
  }
  throw new Error(`could not build a legal ${side} deck for ${format.format}`);
}

// ---------------------------------------------------------------- decklists

export const DECKLISTS_PATH = join(
  ROOT,
  "tests/fixtures/playout-decklists.json",
);

/** One saved decklist: card ids and counts, and where it came from. */
export interface SavedDecklist {
  identity: string;
  /** Card id → copies, the identity left out. */
  cards: Record<string, number>;
  /** The list on NetrunnerDB. */
  link: string;
  /** Where it was found: the ABR tournament, or NSG's sample decks page. */
  found: string;
}

export interface DecklistsFile {
  _comment: string;
  /**
   * The cards data tag of the last refresh (of any format). The test
   * re-checks every list against the pinned tag.
   */
  cards: string;
  formats: Record<
    DecklistFormat,
    {
      /** How the lists were chosen, and when. */
      source: string;
      fetched: string;
      corp: SavedDecklist[];
      runner: SavedDecklist[];
      /** Lists fetched and left out, and why (unsupported cards, CR 1.4). */
      dropped: { side: string; link: string; reason: string }[];
    }
  >;
}

export function readDecklists(): DecklistsFile {
  return JSON.parse(readFileSync(DECKLISTS_PATH, "utf8")) as DecklistsFile;
}

export function savedDeck(list: SavedDecklist): Deck {
  return { identityId: list.identity, cards: flat(list.cards).sort() };
}

/**
 * The decklists a seed deals. Seeds walk every Corp × Runner pairing in
 * turn (seed 1 is the first Corp list against the first Runner list, seed 2
 * the second Corp list against it), then start over, so 1..C×R plays each
 * pairing once and later seeds replay them with other shuffles.
 */
export function decklistPairing(
  format: DecklistFormat,
  seed: number,
  file: DecklistsFile = readDecklists(),
): { corp: SavedDecklist; runner: SavedDecklist } {
  const { corp, runner } = file.formats[format];
  if (corp.length === 0 || runner.length === 0)
    throw new Error(`${format} has no saved Corp or Runner decklist`);
  const n = Math.max(0, seed - 1);
  return {
    corp: corp[n % corp.length]!,
    runner: runner[Math.floor(n / corp.length) % runner.length]!,
  };
}

let decklistCache: DecklistsFile | undefined;

export function decksFor(
  format: Format,
  seed: number,
): { corp: Deck; runner: Deck } {
  if (format === "learn_to_play_starter") return learnToPlayDecks("starter");
  if (format === "learn_to_play_expanded") return learnToPlayDecks("expanded");
  if (isDecklistFormat(format)) {
    decklistCache ??= readDecklists();
    const pair = decklistPairing(format, seed, decklistCache);
    return { corp: savedDeck(pair.corp), runner: savedDeck(pair.runner) };
  }
  const pool = formatPool(format);
  const random = rng(seed ^ 0x5eed);
  return {
    corp: randomDeck(pool, "corp", random),
    runner: randomDeck(pool, "runner", random),
  };
}

// ---------------------------------------------------------------- deal

/** How a playout deals its match. */
interface DealOptions {
  /**
   * The text log (`config.log`). Off in playouts, since no rule or playout
   * reads it and it grows with every copy of the state. `replayTo` turns it
   * on for the tests that check a step by hand.
   */
  log?: boolean;
  /**
   * Build each card with every empty field present, as `instantiateCard`
   * did before TL-log-off. Only for the test that proves leaving them off
   * changes nothing.
   */
  emptyCardFields?: boolean;
}

/**
 * Deals a match the way netrunner-game `dealSetup` does: shuffled decks,
 * opening hands at the identity's starting hand size, Corp first. The
 * Learn to play lists play to 6 agenda points, as the game does; other decks
 * play to 7 (CR 1.7.2).
 */
export function dealMatch(
  format: Format,
  seed: number,
  options: DealOptions = {},
): GameState {
  const learnToPlay = format.startsWith("learn_to_play");
  return dealDecks(decksFor(format, seed), seed, {
    ...options,
    agendaPointsToWin: learnToPlay ? 6 : 7,
    label: `Playout ${format} seed ${seed}.`,
  });
}

/**
 * Deals these two decks as `dealMatch` deals a format's: shuffled by `seed`,
 * opening hands drawn, Corp first, and the game left at the Corp's mulligan
 * (CR 1.6.5, 1.6.6). For a test that needs a game's own set-up with decks it
 * names, such as a Runner identity that acts during set-up.
 */
export function dealDecks(
  decks: { corp: Deck; runner: Deck },
  seed: number,
  {
    log = false,
    emptyCardFields = false,
    agendaPointsToWin = 7,
    label = `Dealt seed ${seed}.`,
  }: DealOptions & { agendaPointsToWin?: number; label?: string } = {},
): GameState {
  const instantiateCard = emptyCardFields
    ? instantiateCardWithEmptyFields
    : instantiateCardLean;
  const state = createInitialState({
    agendaPointsToWin,
    stopAfterFirstCycle: false,
    log,
  });
  const random = rng(seed);
  const cards: Record<string, CardInstance> = {};
  const put = (card: CardInstance) => {
    cards[card.id] = card;
  };
  put(instantiateCard(decks.corp.identityId, "corp-id", "corp:hq"));
  put(instantiateCard(decks.runner.identityId, "runner-id", "runner:grip"));
  const pile = (side: "corp" | "runner", deck: Deck) => {
    const ids = deck.cards.map((defId, n) => ({
      defId,
      id: `${side}:${defId}:${n}`,
    }));
    shuffle(ids, random);
    return ids;
  };
  const corpPile = pile("corp", decks.corp);
  const runnerPile = pile("runner", decks.runner);
  seedRng(state, Math.floor(random() * 4294967296));
  for (const card of corpPile)
    put(instantiateCard(card.defId, card.id, "corp:rd"));
  for (const card of runnerPile)
    put(instantiateCard(card.defId, card.id, "runner:stack"));
  const corpDeck = corpPile.map((card) => card.id);
  const runnerDeck = runnerPile.map((card) => card.id);
  const corpHand = corpDeck.splice(0, startingHandSizeFor(cards["corp-id"]));
  const runnerHand = runnerDeck.splice(
    0,
    startingHandSizeFor(cards["runner-id"]),
  );
  for (const id of corpHand) cards[id]!.zone = "corp:hq";
  for (const id of runnerHand) {
    cards[id]!.zone = "runner:grip";
    cards[id]!.faceup = true;
  }
  state.cards = cards;
  for (const [player, identityId, deck, hand] of [
    [state.corp, "corp-id", corpDeck, corpHand],
    [state.runner, "runner-id", runnerDeck, runnerHand],
  ] as const) {
    player.identityId = identityId;
    player.deck = deck;
    player.hand = hand;
    player.discardPile = [];
    player.scoreArea = [];
    player.installed = [];
    player.playArea = [];
    player.credits = 5;
    player.clicks = 0;
    player.tags = 0;
  }
  state.runner.link = cards["runner-id"]?.link ?? 0;
  for (const server of Object.values(state.servers)) {
    server.ice = [];
    server.root = [];
  }
  state.done = false;
  state.winner = null;
  state.winReason = null;
  state.log = log ? [label] : [];
  fireOnGameStartSetup(state);
  return state;
}

// ---------------------------------------------------------------- play

export interface PlayoutResult {
  format: Format;
  seed: number;
  /** Actions applied. */
  steps: number;
  /** True when the game ended inside the budget. */
  finished: boolean;
  /**
   * How the game was won, as the engine records it (`state.winReason`, set
   * by the CR 1.7 win checks); null when it did not end inside the budget.
   */
  winReason: GameState["winReason"];
  failures: Failure[];
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Called at each position a playout reaches, with the moves listed there. */
export type Observe = (
  state: GameState,
  step: number,
  legal: ReturnType<typeof queryLegality>["legal"],
) => void;

/**
 * Plays `format` from `seed` for up to `steps` actions. The global
 * invariant hook (`tests/setup/invariants.ts`) is paused while it runs: this
 * function checks the same invariants after every action and reports them as
 * failures, so the playouts keep one baseline (`tests/fixtures/playout-seeds.json`)
 * instead of two.
 *
 * `applied`, if given, is the apply hook while the playout runs: it sees
 * every action the playout applies, the driver's passes for idle seats
 * included (the timing walk, tests/playout/timing-walk.ts).
 */
export function playout(
  format: Format,
  seed: number,
  steps = PLAYOUT_STEPS,
  observe?: Observe,
  applied?: ApplyHook,
  options: PlayoutOptions = {},
): PlayoutResult {
  const previousHook = setApplyHook(applied ?? null);
  try {
    return play(format, seed, steps, observe, options);
  } finally {
    setApplyHook(previousHook);
  }
}

/** How `playout` deals, and a look at the state it ends on. */
export interface PlayoutOptions extends DealOptions {
  /** Called with the last state the playout reached. */
  end?: (state: GameState) => void;
}

function play(
  format: Format,
  seed: number,
  steps: number,
  observe: Observe | undefined,
  options: PlayoutOptions,
): PlayoutResult {
  const failures: Failure[] = [];
  const seenInvariant = new Set<string>();
  // False when the checker itself threw: a CRASH that ends this playout,
  // so one game cannot stop a whole run.
  const noteInvariants = (state: GameState, step: number): boolean => {
    let problems: ReturnType<typeof checkInvariants>;
    try {
      problems = checkInvariants(state);
    } catch (error) {
      failures.push({
        code: "CRASH",
        step,
        detail: `checkInvariants at ${state.timingKey}: ${message(error)}`,
      });
      return false;
    }
    for (const problem of problems) {
      if (seenInvariant.has(problem.code)) continue;
      seenInvariant.add(problem.code);
      failures.push({ code: problem.code, step, detail: problem.message });
    }
    return true;
  };
  let state = dealMatch(format, seed, options);
  const checked = noteInvariants(state, -1);
  const random = rng(seed * 2654435761);
  let step = 0;
  for (; checked && step < steps && !state.winner && !state.done; step++) {
    let legal: ReturnType<typeof queryLegality>["legal"];
    try {
      legal = queryLegality(state).legal;
    } catch (error) {
      failures.push({
        code: "CRASH",
        step,
        detail: `queryLegality at ${state.timingKey}: ${message(error)}`,
      });
      break;
    }
    observe?.(state, step, legal);
    if (legal.length === 0) {
      failures.push({
        code: "NO_LEGAL_ACTION",
        step,
        detail: `at ${state.timingKey}`,
      });
      break;
    }
    const action = pick(legal, random).action;
    let result: ReturnType<typeof applyAction>;
    try {
      result = applyAction(state, action);
    } catch (error) {
      failures.push({
        code: "CRASH",
        step,
        detail: `${action.type} at ${state.timingKey}: ${message(error)}`,
      });
      break;
    }
    if (!result.ok) {
      failures.push({
        code: "REFUSED",
        step,
        detail: `${action.type} at ${state.timingKey}: ${result.error}`,
      });
      break;
    }
    // The driver passes for a seat with nothing to do, where the engine used
    // to; it is not a pick and does not count as a step (CR 9.2.7a, 9.2.7f).
    try {
      state = passIdle(result.state);
    } catch (error) {
      failures.push({
        code: "CRASH",
        step,
        detail: `pass for an idle seat at ${result.state.timingKey}: ${message(error)}`,
      });
      break;
    }
    if (!noteInvariants(state, step)) {
      step++;
      break;
    }
  }
  options.end?.(state);
  return {
    format,
    seed,
    steps: step,
    finished: Boolean(state.winner || state.done),
    winReason: state.winReason,
    failures,
  };
}

/**
 * The state after the first `steps` picks of a playout, for tests that
 * check one step of a seed by hand. Stops early if the game ends or an
 * action is refused.
 */
export function replayTo(
  format: Format,
  seed: number,
  steps: number,
): GameState {
  const previousHook = setApplyHook(null);
  try {
    let state = dealMatch(format, seed, { log: true });
    const random = rng(seed * 2654435761);
    for (let step = 0; step < steps && !state.winner && !state.done; step++) {
      const legal = queryLegality(state).legal;
      if (legal.length === 0) break;
      const result = applyAction(state, pick(legal, random).action);
      if (!result.ok) break;
      state = passIdle(result.state);
    }
    return state;
  } finally {
    setApplyHook(previousHook);
  }
}

/**
 * The differences between a playout and its recorded entries. A failure no
 * entry lists is new; an entry that no longer happens must leave the fixture
 * (the fixture only shrinks).
 */
export function compareWithSeeds(
  result: PlayoutResult,
  entries: readonly SeedEntry[],
): string[] {
  const recorded = entries.filter(
    (e) => e.format === result.format && e.deckSeed === result.seed,
  );
  const found = new Map(result.failures.map((f) => [failureKey(f), f]));
  const listed = new Set(recorded.map(failureKey));
  const errors: string[] = [];
  for (const [key, failure] of found) {
    if (!listed.has(key))
      errors.push(`new playout failure ${key}: ${failure.detail}`);
  }
  for (const entry of recorded) {
    if (!found.has(failureKey(entry))) {
      errors.push(
        `${failureKey(entry)} is in tests/fixtures/playout-seeds.json but no longer happens: ` +
          "remove the entry (npm run playouts -- --write)",
      );
    }
  }
  return errors;
}
