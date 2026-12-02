/**
 * Saves the real decklists the decklist playout formats deal
 * (`DECKLIST_FORMATS` in tests/playout/harness.ts) to
 * tests/fixtures/playout-decklists.json.
 *
 *   npm run playout-decklists -- [--formats standard_meta,startup_meta] [--per-side 10] [--dry-run]
 *
 * - `standard_meta`, `startup_meta`: recent tournament lists found through
 *   Always Be Running (https://alwaysberunning.net, its public API) and read
 *   from NetrunnerDB's public API. Events of the format played on its current
 *   card pool, newest first; from each, the top cut in final order (Startup
 *   events run no top cut, so for Startup the top 4 of the Swiss standings).
 *   One list per identity, up to `--per-side` per side.
 * - `sample_decks`: the decklists Null Signal Games publishes for new players
 *   ("Getting Started: Sample Decklists" on nullsignal.games), read from
 *   NetrunnerDB. Only refreshed when asked for by name, if NSG changes the
 *   page.
 *
 * Only card ids, counts and links are kept: no deck name, notes or author.
 * Each NetrunnerDB printing code is mapped to our card id through the pinned
 * `print/printings`. A list is left out, and reported, when it names a card
 * the pinned pool does not support or breaks the format's deckbuilding rules
 * (`deckProblems`, CR 1.4 and the restriction, 1.4.8). It is never patched.
 *
 * Rerun it when a cards release changes the card pool or a ban list, then
 * replay the weekly playouts for the refreshed formats (AGENTS.md says how). `--dry-run` fetches and reports without writing.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCardCatalog } from "../src/index.js";
import {
  DECKLISTS_PATH,
  DECKLIST_FORMATS,
  decklistPool,
  deckProblems,
  formatSnapshots,
  isDecklistFormat,
  readDecklists,
  savedDeck,
  type DecklistFormat,
  type DecklistsFile,
  type SavedDecklist,
} from "../tests/playout/harness.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CARDS = join(ROOT, "vendor/cards-data");
// A generic client name: no person or project in requests.
const HEADERS = { "User-Agent": "playout-decklist-snapshot/1.0" };
const ABR = "https://alwaysberunning.net";
const NRDB_API = "https://netrunnerdb.com/api/2.0/public/decklist";
const NSG_SAMPLE_DECKS =
  "https://nullsignal.games/players/getting-started-sample-decklists/";
/** The lists NSG's page links: 7 System Gateway only, 21 with Elevation. */
const NSG_SAMPLE_DECK_COUNT = 28;

type Side = "corp" | "runner";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const formats = (arg("formats") ?? "standard_meta,startup_meta").split(",");
for (const format of formats)
  if (!isDecklistFormat(format))
    throw new Error(
      `unknown decklist format ${format}; one of ${Object.keys(DECKLIST_FORMATS).join(", ")}`,
    );
const perSide = Number(arg("per-side") ?? 10);
if (!Number.isInteger(perSide) || perSide < 1)
  throw new Error(
    `--per-side takes a whole number from 1; got ${arg("per-side")}`,
  );
const dryRun = process.argv.includes("--dry-run");

async function get(url: string): Promise<Response> {
  await new Promise((resolve) => setTimeout(resolve, 300));
  return fetch(url, { headers: HEADERS });
}

async function getJson<T>(url: string): Promise<T> {
  const response = await get(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

/** NetrunnerDB printing code → our card id, from the pinned print data. */
function printingCodes(): Map<string, string> {
  const dir = join(CARDS, "print/printings");
  const out = new Map<string, string>();
  for (const file of readdirSync(dir)) {
    const printing = JSON.parse(readFileSync(join(dir, file), "utf8")) as {
      code: string;
      cardId: string;
    };
    out.set(printing.code, printing.cardId);
  }
  return out;
}

const codes = printingCodes();
const catalog = loadCardCatalog();

/** The decklist's id on NetrunnerDB, or undefined for a link to anything else. */
function nrdbId(url: string): string | undefined {
  return /^https:\/\/netrunnerdb\.com\/[a-z]{2}\/decklist\/([0-9a-f-]+)(?:[/?#]|$)/.exec(
    url,
  )?.[1];
}

type Fetched = (
  { list: SavedDecklist; side: Side } | { problem: string; side?: Side }
) & {
  /** NetrunnerDB's numeric id, the same whichever link form led to it. */
  nrdbNumber?: number;
};

/** Reads one NetrunnerDB decklist and checks it in `format`. */
async function readList(
  format: DecklistFormat,
  url: string,
  found: string,
  expectSide?: Side,
): Promise<Fetched> {
  const id = nrdbId(url);
  if (!id) return { problem: "not a published NetrunnerDB decklist" };
  const response = await get(`${NRDB_API}/${id}`);
  if (!response.ok)
    return { problem: `NetrunnerDB answered HTTP ${response.status}` };
  let body: { data: { id: number; cards: Record<string, number> }[] };
  try {
    body = (await response.json()) as typeof body;
  } catch {
    return { problem: "NetrunnerDB answered with no JSON" };
  }
  const nrdbNumber = body.data[0]?.id;
  const printed = body.data[0]?.cards;
  if (!printed) return { problem: "NetrunnerDB returned no cards" };
  const unknown: string[] = [];
  const unsupported: string[] = [];
  const cards: Record<string, number> = {};
  let identity: string | undefined;
  for (const [code, count] of Object.entries(printed)) {
    const cardId = codes.get(code);
    if (!cardId) {
      unknown.push(code);
      continue;
    }
    const def = catalog.get(cardId);
    if (!def) {
      unsupported.push(cardId);
      continue;
    }
    if (def.type === "identity") identity = cardId;
    else cards[cardId] = (cards[cardId] ?? 0) + count;
  }
  const side = identity ? catalog.get(identity)!.side : expectSide;
  if (unknown.length > 0)
    return {
      nrdbNumber,
      side,
      problem: `printing codes not in the pinned card data: ${unknown.join(", ")}`,
    };
  if (unsupported.length > 0)
    return {
      nrdbNumber,
      side,
      problem: `unsupported cards: ${unsupported.join(", ")}`,
    };
  if (!identity) return { nrdbNumber, side, problem: "no identity" };
  if (expectSide && side !== expectSide)
    return {
      nrdbNumber,
      side,
      problem: `a ${side} list in the ${expectSide} slot`,
    };
  const list: SavedDecklist = {
    identity,
    cards: Object.fromEntries(
      Object.entries(cards).sort(([a], [b]) => a.localeCompare(b)),
    ),
    link: `https://netrunnerdb.com/en/decklist/${id}`,
    found,
  };
  const problems = deckProblems(decklistPool(format), savedDeck(list));
  if (problems.length > 0)
    return { nrdbNumber, side, problem: [...new Set(problems)].join("; ") };
  return { nrdbNumber, list, side: side as Side };
}

interface Tournament {
  id: number;
  date: string;
  format: string;
  top_count: number | null;
}

interface Entry {
  rank_swiss: number | null;
  rank_top: number | null;
  corp_deck_url: string | null;
  corp_deck_identity_id: string | null;
  runner_deck_url: string | null;
  runner_deck_identity_id: string | null;
}

/** ABR's name for the format, and which entries count as the top. */
const TOURNAMENT_RULES = {
  standard_meta: { abrFormat: "standard", standing: "top cut" },
  // No Startup event on ABR runs a top cut (none in 2026).
  startup_meta: { abrFormat: "startup", standing: "Swiss top 4" },
} as const;

function topEntries(entries: Entry[], standing: string): Entry[] {
  if (standing === "top cut")
    return entries
      .filter((e) => (e.rank_top ?? 0) > 0)
      .sort((a, b) => a.rank_top! - b.rank_top!);
  return entries
    .filter((e) => e.rank_swiss !== null && e.rank_swiss <= 4)
    .sort((a, b) => a.rank_swiss! - b.rank_swiss!);
}

/** `2026-08-01` → ABR's `2026.08.01.` */
function abrDate(date: string): string {
  return `${date.replaceAll("-", ".")}.`;
}

/** When the format's current card pool came in: its first snapshot with that pool. */
function cardPoolStart(rules: string): string {
  const snapshots = formatSnapshots(rules);
  const pool = snapshots.at(-1)!.cardPoolId;
  return snapshots.find((s) => s.cardPoolId === pool)!.dateStart;
}

interface Result {
  source: string;
  corp: SavedDecklist[];
  runner: SavedDecklist[];
  dropped: { side: string; link: string; reason: string }[];
}

async function tournamentLists(
  format: "standard_meta" | "startup_meta",
): Promise<Result> {
  const { abrFormat, standing } = TOURNAMENT_RULES[format];
  const since = cardPoolStart(DECKLIST_FORMATS[format].rules);
  const tournaments = (
    await getJson<Tournament[]>(
      `${ABR}/api/tournaments?concluded=1&approved=1&desc=1&start=${abrDate(since)}`,
    )
  ).filter(
    (t) =>
      t.format === abrFormat &&
      (standing !== "top cut" || (t.top_count ?? 0) > 0),
  );
  const banList = formatSnapshots(DECKLIST_FORMATS[format].rules).at(
    -1,
  )!.dateStart;
  const result: Result = {
    source: `${abrFormat} events on Always Be Running (${ABR}), newest first: those since the current restriction (${banList}) first, then back to the current card pool (${since}) only until ${perSide} lists per side are kept; their ${standing}; one list per identity; only lists legal under the current restriction kept; cards from NetrunnerDB`,
    corp: [],
    runner: [],
    dropped: [],
  };
  // ABR links a list by NetrunnerDB number or UUID; both are checked.
  const seenLists = new Set<string>();
  const seenNumbers = new Set<number>();
  // By our card id: a reprinted identity has more than one printing code.
  const seenIdentities = new Set<string>();
  for (const tournament of tournaments) {
    if (result.corp.length >= perSide && result.runner.length >= perSide) break;
    const entries = await getJson<Entry[]>(
      `${ABR}/api/entries?id=${tournament.id}`,
    );
    for (const entry of topEntries(entries, standing)) {
      for (const side of ["corp", "runner"] as const) {
        const url = entry[`${side}_deck_url`];
        const identityCode = entry[`${side}_deck_identity_id`];
        if (!url || result[side].length >= perSide) continue;
        const key = nrdbId(url) ?? url;
        if (seenLists.has(key)) continue;
        seenLists.add(key);
        const identity = identityCode
          ? (codes.get(identityCode) ?? identityCode)
          : undefined;
        if (identity && seenIdentities.has(identity)) continue;
        const read = await readList(
          format,
          url,
          `${ABR}/tournaments/${tournament.id}`,
          side,
        );
        if (read.nrdbNumber !== undefined) {
          if (seenNumbers.has(read.nrdbNumber)) continue;
          seenNumbers.add(read.nrdbNumber);
        }
        if ("problem" in read) {
          result.dropped.push({ side, link: url, reason: read.problem });
          continue;
        }
        seenIdentities.add(read.list.identity);
        result[side].push(read.list);
      }
    }
  }
  return result;
}

async function sampleDecks(): Promise<Result> {
  const response = await get(NSG_SAMPLE_DECKS);
  if (!response.ok)
    throw new Error(`${NSG_SAMPLE_DECKS}: HTTP ${response.status}`);
  const page = await response.text();
  const links = [
    ...new Set(
      [
        ...page.matchAll(
          /https:\/\/netrunnerdb\.com\/en\/decklist\/[0-9a-f-]{36}/g,
        ),
      ].map((m) => m[0]),
    ),
  ];
  if (links.length !== NSG_SAMPLE_DECK_COUNT)
    throw new Error(
      `${NSG_SAMPLE_DECKS} links ${links.length} decklists, not ${NSG_SAMPLE_DECK_COUNT}: NSG changed the page; check it by hand`,
    );
  const result: Result = {
    source: `Null Signal Games' sample decklists for new players (${NSG_SAMPLE_DECKS}), in page order; cards from NetrunnerDB`,
    corp: [],
    runner: [],
    dropped: [],
  };
  for (const link of links) {
    const read = await readList("sample_decks", link, NSG_SAMPLE_DECKS);
    if ("problem" in read) {
      result.dropped.push({
        side: read.side ?? "?",
        link,
        reason: read.problem,
      });
      continue;
    }
    result[read.side].push(read.list);
  }
  return result;
}

const today = new Date().toISOString().slice(0, 10);
const cardsTag = (
  JSON.parse(readFileSync(join(ROOT, "data/cards-pin.json"), "utf8")) as {
    tag: string;
  }
).tag;
let file: DecklistsFile;
try {
  file = readDecklists();
} catch {
  file = { _comment: "", cards: cardsTag, formats: {} } as DecklistsFile;
}

file._comment =
  "Generated by scripts/playout-decklists.ts. The decklists the decklist playout formats deal (DECKLIST_FORMATS in tests/playout/harness.ts): card ids and counts only, with each list's NetrunnerDB link and where it was found. No deck names, notes or authors are kept. Tournament lists found through Always Be Running (https://alwaysberunning.net).";
file.cards = cardsTag;

/** Saves after each format, so a site that fails later loses nothing. */
function save(): void {
  if (dryRun) return;
  const order = Object.keys(DECKLIST_FORMATS);
  file.formats = Object.fromEntries(
    Object.entries(file.formats).sort(
      ([a], [b]) => order.indexOf(a) - order.indexOf(b),
    ),
  ) as DecklistsFile["formats"];
  writeFileSync(DECKLISTS_PATH, `${JSON.stringify(file, null, 2)}\n`);
}

console.log("| Format | Side | Fetched | Kept | Dropped |");
console.log("|---|---|---|---|---|");
const drops: string[] = [];
for (const format of formats as DecklistFormat[]) {
  const result =
    format === "sample_decks"
      ? await sampleDecks()
      : await tournamentLists(format);
  for (const side of ["corp", "runner"] as const) {
    const dropped = result.dropped.filter((d) => d.side === side);
    console.log(
      `| ${format} | ${side} | ${result[side].length + dropped.length} | ${result[side].length} | ${dropped.length} |`,
    );
  }
  for (const d of result.dropped)
    drops.push(`- ${format} ${d.side} ${d.link}: ${d.reason}`);
  file.formats[format] = { ...result, fetched: today };
  save();
}
if (drops.length > 0) console.log(`\nDropped:\n${drops.join("\n")}`);
console.error(
  dryRun ? "\n--dry-run: nothing written" : `\nwrote ${DECKLISTS_PATH}`,
);
