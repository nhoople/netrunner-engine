/**
 * Reads the engine's known-failure lists and the area each entry is tagged
 * with (tests/known-failures/areas.ts). Not a test file: the check is
 * known-failures.test.ts, and the meta repo's plan-status reads the table it
 * writes, tests/generated/known-failures-by-area.json.
 *
 * The lists, each read by the code that owns it:
 * - invariants: tests/baselines/invariants.json, one entry per test and
 *   problem code, `{ file: { test: { code: area } } }`
 *   (tests/setup/invariants.ts, scripts/update-invariants-baseline.mjs);
 * - playouts (CI): tests/fixtures/playout-seeds.json, and playouts (weekly):
 *   tests/fixtures/playout-seeds-weekly.json, an `area` on each entry
 *   (tests/playout/harness.ts, scripts/playouts.ts);
 * - playouts (full games): tests/fixtures/playout-seeds-full-games.json, the
 *   breaks after step 200 the weekly full-game run already knows, an `area`
 *   on each entry (tests/playout/full-games.ts, scripts/full-games.ts);
 * - skipped tests: every `it()` that does not run as a passing test
 *   (`it.skip`, `it.todo`, `it.fails`, inside a `describe.skip`; the
 *   scanner in tests/cr-citations/cr-citations.ts), tagged `filed, area N` in
 *   its title. The second reader's skipped tests are built from
 *   tests/second-reader/differences.json, so each open difference counts
 *   once, with its `area`;
 * - log-reading tests: tests/baselines/log-reading-tests.json, the test
 *   files that still read the text log, each with the area that converts it
 *   to check the state or the events (TL-events;
 *   tests/known-failures/log-reading-tests.test.ts).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { itCalls, rel, ROOT, testFiles } from "../cr-citations/cr-citations.js";
import {
  readFullGameSeeds,
  readSeeds,
  readWeeklySeeds,
  type SeedEntry,
} from "../playout/harness.js";
import { loadDifferences, OPEN_VERDICTS } from "../second-reader/harness.js";
import { isOpenArea, OPEN_AREAS, titleAreas, type AreaTag } from "./areas.js";

export const LISTS = [
  "invariants",
  "playouts (CI)",
  "playouts (weekly)",
  "playouts (full games)",
  "skipped tests",
  "log-reading tests",
] as const;
type ListName = (typeof LISTS)[number];

export interface KnownFailure {
  list: ListName;
  /** Where the entry is, for a person: file, test and code, or seed. */
  where: string;
  /** The tag it names, or null when it names none. */
  area: string | null;
}

/** The invariants baseline: test file → test name → problem code → area. */
type InvariantsBaseline = Record<
  string,
  Record<string, Record<string, string | null>>
>;

const INVARIANTS_PATH = join(ROOT, "tests/baselines/invariants.json");

function readInvariants(): InvariantsBaseline {
  return JSON.parse(
    readFileSync(INVARIANTS_PATH, "utf8"),
  ) as InvariantsBaseline;
}

function invariantEntries(): KnownFailure[] {
  const out: KnownFailure[] = [];
  for (const [file, tests] of Object.entries(readInvariants()))
    for (const [test, codes] of Object.entries(tests))
      for (const [code, area] of Object.entries(codes))
        out.push({
          list: "invariants",
          where: `${file} > ${test}: ${code}`,
          area: area ?? null,
        });
  return out;
}

function seedEntries(list: ListName, entries: SeedEntry[]): KnownFailure[] {
  return entries.map((e) => ({
    list,
    where: `${e.format} seed ${e.deckSeed}: ${e.code}@${e.step}`,
    area: e.area ?? null,
  }));
}

/** The second reader's file builds its skipped tests from differences.json. */
const SECOND_READER = "tests/second-reader/second-reader.test.ts";

/** `test(…)`, which the scanner does not read: the engine's tests use `it`. */
const TEST_CALL = /^\s*test(?:\.\w+)*\(/m;

function skippedTests(): KnownFailure[] {
  const out: KnownFailure[] = [];
  for (const file of testFiles()) {
    const text = readFileSync(file, "utf8");
    if (TEST_CALL.test(text))
      out.push({
        list: "skipped tests",
        where: `${rel(file)} uses test(…); write it(…), so a skipped one is read`,
        area: null,
      });
    for (const call of itCalls(text)) {
      if (call.runs) continue;
      // The second reader's skips are built from differences.json, below.
      if (rel(file) === SECOND_READER && call.title.includes("${")) continue;
      const tags = titleAreas(call.title);
      const where = `${rel(file)} > ${call.title.replace(/\s+/g, " ")}`;
      // A title with two tags is ambiguous: it counts as no area.
      out.push({
        list: "skipped tests",
        where:
          tags.length > 1 ? `${where} (names ${tags.join(" and ")})` : where,
        area: tags.length === 1 ? tags[0]! : null,
      });
    }
  }
  for (const d of loadDifferences()) {
    if (!OPEN_VERDICTS.has(d.verdict)) continue;
    out.push({
      list: "skipped tests",
      where: `${SECOND_READER} > ${d.batch} ${d.case} (differences.json)`,
      area: d.area ?? null,
    });
  }
  return out;
}

const LOG_READING_PATH = join(ROOT, "tests/baselines/log-reading-tests.json");

/** The log-reading baseline: test file → the area that converts it. */
export function readLogReadingTests(): Record<string, string | null> {
  return (
    JSON.parse(readFileSync(LOG_READING_PATH, "utf8")) as {
      files: Record<string, string | null>;
    }
  ).files;
}

function logReadingEntries(): KnownFailure[] {
  return Object.entries(readLogReadingTests()).map(([file, area]) => ({
    list: "log-reading tests",
    where: file,
    area: area ?? null,
  }));
}

export function knownFailures(): KnownFailure[] {
  return [
    ...invariantEntries(),
    ...seedEntries("playouts (CI)", readSeeds().entries),
    ...seedEntries("playouts (weekly)", readWeeklySeeds().entries),
    ...seedEntries("playouts (full games)", readFullGameSeeds().entries),
    ...skippedTests(),
    ...logReadingEntries(),
  ];
}

/** Entries that name no area, or one not in OPEN_AREAS. */
export function untagged(entries: readonly KnownFailure[]): string[] {
  return entries
    .filter((e) => e.area === null || !isOpenArea(e.area))
    .map(
      (e) =>
        `${e.list}: ${e.where} — ${
          e.area === null
            ? "names no area"
            : `names "${e.area}", which is not an open area in tests/known-failures/areas.ts`
        }`,
    );
}

export const GENERATED_PATH = join(
  ROOT,
  "tests/generated/known-failures-by-area.json",
);

/**
 * The table plan-status reads: for each list, its entry count by area, in
 * run order. Areas with no entries are left out of a list.
 */
export function byArea(entries: readonly KnownFailure[]): string {
  const lists: Record<string, Record<string, number>> = {};
  for (const list of LISTS) {
    const counts: Record<string, number> = {};
    for (const area of [...OPEN_AREAS.map((a) => a.tag), "none"]) {
      const n = entries.filter(
        (e) =>
          e.list === list &&
          (area === "none"
            ? e.area === null || !isOpenArea(e.area)
            : e.area === area),
      ).length;
      if (n > 0) counts[area] = n;
    }
    lists[list] = counts;
  }
  const table = {
    about:
      "Known-failure entries by the CR audit area that clears them. Generated by tests/known-failures/known-failures.test.ts; regenerate with UPDATE_KNOWN_FAILURES=1 npx vitest run tests/known-failures/known-failures.test.ts",
    areas: OPEN_AREAS,
    total: Object.fromEntries(
      LISTS.map((l) => [l, entries.filter((e) => e.list === l).length]),
    ),
    lists,
  };
  return `${JSON.stringify(table, null, 2)}\n`;
}

/**
 * A failure's detail with what changes from seed to seed taken out: card
 * instances (`corp:pulse:35 (Pulse)`), numbers, and server ids. Two
 * failures with the same code and shape are taken to be the same break.
 */
export function failureShape(code: string, detail: string): string {
  const shape = detail
    // A title may hold one level of parentheses: "Masterwork (v37)".
    .replace(
      /\b(?:corp|runner):[a-z0-9-]+:\d+(?: \((?:[^()]|\([^()]*\))*\))?/g,
      "<card>",
    )
    .replace(/\b(?:hq|rd|archives|remote-\d+)\b/g, "<server>")
    .replace(/-?\d+/g, "N");
  return `${code} ${shape}`;
}

/**
 * Shapes no listed entry has yet, tagged the way the CR audit filed them
 * (its findings table, the rows whose source is the TL-full-games run, meta
 * #523). Matched against `failureShape`, first match wins. The listed
 * entries' own tags come first: a rule only tags a shape none of them has.
 */
export const AREA_RULES: readonly {
  shape: RegExp;
  area: AreaTag;
  why: string;
}[] = [
  {
    shape: /^CRASH checkInvariants at run\./,
    area: "area 11",
    why: "the invariant checker crashes reading the run's server. Cut B is done and no game of its 1,800-game full run (cut B5) hit it, so a new one goes to area 11, which runs the run's windows next",
  },
  {
    shape: /^ENCOUNTER_ICE_MISMATCH /,
    area: "area 11",
    why: "the encountered ice is not at the run's position (area 14 findings row 118). Cut B is done and no game of its 1,800-game full run (cut B5) hit it, so a new one goes to area 11, which runs the run's windows next",
  },
  {
    shape: /^NO_LEGAL_ACTION at run\./,
    area: "area 11",
    why: "no legal action inside a run: the legal-move list for a run's windows and breaking is area 11's (area 14 is done)",
  },
  {
    shape:
      /^REFUSED use_paid_ability at run\.encounterPaw: Ability not usable in encounter_paw\./,
    area: "area 11",
    why: "a paid ability offered in the encounter window: the legal-move list is area 11's (area 14 is done)",
  },
  {
    shape: /^NO_LEGAL_ACTION at (?:corp|runner)\.takeAction$/,
    area: "area 11",
    why: "no legal action at the action step",
  },
  {
    shape: /^REFUSED \w+ at runner\.discard: /,
    area: "area 11",
    why: "the discard step",
  },
  {
    shape:
      /^REFUSED \w+ at runner\.takeAction: Insufficient credits for install cost\./,
    area: "area 11",
    why: "a Runner install offered without its cost: the legal-move list is area 11's (area 6 is done)",
  },
  {
    shape:
      /^REFUSED play_operation at corp\.takeAction: No rezzed ice to trash for /,
    area: "area 11",
    why: "Mutate is offered as a legal play with no rezzed ice to trash for its additional cost (the same on v1.148.39): the legal-move list is area 11's (cut B5's full run, eternal 155)",
  },
  {
    shape:
      /^REFUSED choose_option at corp\.\w+: (?:The )?Corp cannot pay N¢(?: \(CR N\.N\.N\))?\.$/,
    area: "area 15",
    why: "an \"unless the Corp pays\" choice offers Pay to a Corp that cannot pay it (419's expose, CR 1.16.11b): credits are area 15's (cut B5's full run, eternal 157)",
  },
  {
    shape: /^REFUSED basic_trash_resource at corp\.takeAction: /,
    area: "area 15",
    why: "the Corp's trash-a-resource action",
  },
];

/**
 * Tags playout failures with the area that clears it: the area every tagged
 * entry of the same shape (failureShape) names, read from the hand-made tags
 * of the two 200-step seed lists and the full-game known list; for a shape no
 * entry has, the first of `AREA_RULES` that matches. The tagger gives null
 * when entries of that shape name different areas (in any of the three
 * lists: a hand tag on the full-game list that differs from a 200-step one
 * turns the shape back to "no area yet"), or when no entry and no rule has
 * it: then a person tags it.
 */
export function areaTagger(
  entries: readonly SeedEntry[] = [
    ...readSeeds().entries,
    ...readWeeklySeeds().entries,
    ...readFullGameSeeds().entries,
  ],
  rules: typeof AREA_RULES = AREA_RULES,
): (code: string, detail: string) => string | null {
  const byShape = new Map<string, Set<string>>();
  for (const e of entries) {
    if (e.area === undefined) continue;
    const shape = failureShape(e.code, e.detail);
    byShape.set(shape, (byShape.get(shape) ?? new Set()).add(e.area));
  }
  return (code, detail) => {
    const shape = failureShape(code, detail);
    const areas = byShape.get(shape);
    if (areas !== undefined) return areas.size === 1 ? [...areas][0]! : null;
    return rules.find((r) => r.shape.test(shape))?.area ?? null;
  };
}

/**
 * Tags a playout failure for the writers that refresh the known lists
 * (`npm run playouts -- --write-weekly`, `npm run playouts:full --
 * --write-known`; TL-playout-list): `areaTagger`'s area for its shape, and
 * for a shape that tagger leaves untagged, the area its kind (code) carries:
 * the open area most tagged entries of that code name in the three playout
 * lists, the earlier in OPEN_AREAS on a tie. Null only for a kind no
 * entry tagged with an open area has: a new kind, which a person files.
 */
export function playoutTagger(
  entries: readonly SeedEntry[] = [
    ...readSeeds().entries,
    ...readWeeklySeeds().entries,
    ...readFullGameSeeds().entries,
  ],
  rules: typeof AREA_RULES = AREA_RULES,
): (code: string, detail: string) => string | null {
  const byShape = areaTagger(entries, rules);
  const byKind = new Map<string, Map<string, number>>();
  for (const e of entries) {
    if (e.area === undefined || !isOpenArea(e.area)) continue;
    const areas = byKind.get(e.code) ?? new Map<string, number>();
    byKind.set(e.code, areas);
    areas.set(e.area, (areas.get(e.area) ?? 0) + 1);
  }
  return (code, detail) => {
    const shaped = byShape(code, detail);
    if (shaped !== null && isOpenArea(shaped)) return shaped;
    const areas = byKind.get(code);
    if (areas === undefined) return null;
    // OPEN_AREAS order, then the stable sort keeps it on a tie.
    return OPEN_AREAS.map((a) => a.tag as string)
      .filter((tag) => areas.has(tag))
      .sort((a, b) => areas.get(b)! - areas.get(a)!)[0]!;
  };
}
