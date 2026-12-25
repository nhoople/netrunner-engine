/**
 * The CR audit areas and paired cuts still to run, in run order, from the
 * plan's "Areas, in run order" table
 * (docs/plans/cr-audit-standardization-program.md in nhoople/netrunner).
 * Every known-failure entry names one of them (tests/known-failures/).
 *
 * An entry is tagged with the area that clears it: `area 14`, `cut B` for
 * the cleanup that rides with a paired cut, or `round 2` for a problem no
 * area still to run owns, such as one in a finished area's code (the plan's
 * "Rounds" section). A skipped test carries the tag in its title as
 * `filed, area 14` (the rulings' and second reader's wording); a JSON entry
 * carries it in an `area` field.
 *
 * When an area is done, its session clears its entries and deletes its row
 * here, so the check fails on any entry still tagged with it. A finished
 * area's leftover moves to an area still to run that owns the procedure, or
 * to `round 2`.
 */
export const OPEN_AREAS = [
  { tag: "area 15", name: "Keywords and credits" },
  { tag: "area 12", name: "Counters and advancement" },
  { tag: "area 13", name: "Search, shuffle and deck order" },
  {
    tag: "area 11",
    name: "Turn structure, actions, breaking, scoring, psi and traces",
  },
  { tag: "area 10", name: "Card flags and declarations" },
  { tag: "cut C", name: "Paired cut C, and its cleanup" },
  { tag: "round 2", name: "Round 2: what round 1 filed" },
] as const;

export type AreaTag = (typeof OPEN_AREAS)[number]["tag"];

/**
 * The plan's tooling slices still to run (the TL rows of its Slices table).
 * They own what no CR audit area does: a flaky test's fix
 * (tests/baselines/flaky-tests.json). When one is done, its session clears
 * its entries and deletes its row here, as for OPEN_AREAS.
 */
const OPEN_TOOLING_SLICES: readonly { tag: string; name: string }[] = [];

const TOOLING = new Set<string>(OPEN_TOOLING_SLICES.map((s) => s.tag));

/** An open area, cut or tooling slice: an owner of a flaky test. */
export function isOpenOwner(tag: string): boolean {
  return TAGS.has(tag) || TOOLING.has(tag);
}

const TAGS = new Set<string>(OPEN_AREAS.map((a) => a.tag));

export function isOpenArea(tag: string): tag is AreaTag {
  return TAGS.has(tag);
}

/** `filed, area 14`, `filed, cut B` or `filed, round 2` in a test title. */
const TITLE_TAG = /\bfiled, (area \d+|cut [A-Z]\d?|round \d+)\b/g;

/**
 * The area tags a test title names (`filed, area 14`), open or not, so the
 * check can name a tag that is not in OPEN_AREAS.
 */
export function titleAreas(title: string): string[] {
  return [...title.matchAll(TITLE_TAG)].map((m) => m[1]!);
}
