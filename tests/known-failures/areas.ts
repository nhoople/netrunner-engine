/**
 * The CR audit areas and paired cuts still to run, in run order, from the
 * plan's "Areas, in run order" table
 * (docs/plans/cr-audit-standardization-program.md in nhoople/netrunner).
 * Every known-failure entry names one of them (tests/known-failures/).
 *
 * An entry is tagged with the area that clears it: `area 14`, or `cut B`
 * for the cleanup that rides with a paired cut. A skipped test carries the
 * tag in its title as `filed, area 14` (the rulings' and second reader's
 * wording); a JSON entry carries it in an `area` field.
 *
 * When an area is done, its session clears its entries and deletes its row
 * here, so the check fails on any entry still tagged with it. A finished
 * area's leftover moves to the next area that touches its code, or to the
 * next paired cut's cleanup (the plan's decision of 2026-12-02).
 */
export const OPEN_AREAS = [
  { tag: "area 14", name: "Run flow" },
  { tag: "area 5", name: "Corp install" },
  { tag: "area 6", name: "Runner install" },
  { tag: "area 7", name: "Rez and derez" },
  { tag: "area 8", name: "Access" },
  { tag: "area 9", name: "Damage and prevention" },
  { tag: "area 16", name: "Game setup and end" },
  { tag: "cut B", name: "Paired cut B, and the cleanup of areas 1–4" },
  { tag: "area 15", name: "Keywords and credits" },
  { tag: "area 12", name: "Counters and advancement" },
  { tag: "area 13", name: "Search, shuffle and deck order" },
  {
    tag: "area 11",
    name: "Turn structure, actions, breaking, scoring, psi and traces",
  },
  { tag: "area 10", name: "Card flags and declarations" },
  { tag: "cut C", name: "Paired cut C, and its cleanup" },
] as const;

export type AreaTag = (typeof OPEN_AREAS)[number]["tag"];

const TAGS = new Set<string>(OPEN_AREAS.map((a) => a.tag));

export function isOpenArea(tag: string): tag is AreaTag {
  return TAGS.has(tag);
}

/** `filed, area 14` or `filed, cut B` in a test title. */
const TITLE_TAG = /\bfiled, (area \d+|cut [A-Z]\d?)\b/g;

/**
 * The area tags a test title names (`filed, area 14`), open or not, so the
 * check can name a tag that is not in OPEN_AREAS.
 */
export function titleAreas(title: string): string[] {
  return [...title.matchAll(TITLE_TAG)].map((m) => m[1]!);
}
