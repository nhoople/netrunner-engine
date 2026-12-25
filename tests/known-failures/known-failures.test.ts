/**
 * Every known failure is owned by a CR audit area that is still to run
 * (TL-known-failures). The lists are the invariants baseline, the two
 * playout seed lists, the full-game known list (TL-full-games-known) and the
 * skipped tests (tests/known-failures/
 * known-failures.ts reads them); the open areas are in areas.ts.
 *
 * An entry with no area, or with an area that is done or not in the plan,
 * fails here. So when an area finishes and deletes its row from OPEN_AREAS,
 * this fails until its entries are cleared or moved on, as the plan's
 * per-area recipe asks.
 *
 * It also keeps tests/generated/known-failures-by-area.json current, the
 * count by list and area that the meta repo's plan-status reads. Regenerate
 * with
 *   UPDATE_KNOWN_FAILURES=1 npx vitest run tests/known-failures/known-failures.test.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { describe, expect, it } from "vitest";
import {
  readFullGameSeeds,
  readSeeds,
  readWeeklySeeds,
} from "../playout/harness.js";
import { titleAreas } from "./areas.js";
import {
  byArea,
  GENERATED_PATH,
  knownFailures,
  LISTS,
  playoutTagger,
  untagged,
} from "./known-failures.js";

const entries = knownFailures();

describe("tagging a new playout entry (TL-playout-list)", () => {
  const entry = (code: string, detail: string, area?: string) => ({
    format: "startup" as const,
    deckSeed: 1,
    code,
    step: 4,
    recorded: "2026-12-14",
    detail,
    ...(area === undefined ? {} : { area }),
  });

  it("gives a new entry the area its kind carries, the most-tagged open one first", () => {
    const tag = playoutTagger(
      [
        entry("REFUSED", "play_event of corp:a:1", "area 11"),
        entry("REFUSED", "play_event of corp:b:2", "area 11"),
        entry("REFUSED", "rez of corp:c:3", "area 15"),
        // A done area does not count.
        entry("REFUSED", "x", "area 1"),
        entry("REFUSED", "y", "area 1"),
        entry("REFUSED", "z", "area 1"),
      ],
      [],
    );
    expect(tag("REFUSED", "install of runner:d:4 into hq")).toBe("area 11");
  });

  it("breaks a tie by the open areas' order", () => {
    const tag = playoutTagger(
      [entry("NO_ZONE", "a", "area 13"), entry("NO_ZONE", "b", "area 15")],
      [],
    );
    // areas.ts lists area 15 before area 13.
    expect(tag("NO_ZONE", "c")).toBe("area 15");
  });

  it("keeps the area of the entry's own shape over its kind's", () => {
    const tag = playoutTagger(
      [
        entry("NO_ZONE", "card corp:a:1 in no zone", "area 13"),
        entry("NO_ZONE", "x", "area 11"),
        entry("NO_ZONE", "y", "area 11"),
      ],
      [],
    );
    expect(tag("NO_ZONE", "card corp:b:7 in no zone")).toBe("area 13");
    expect(tag("NO_ZONE", "something else")).toBe("area 11");
  });

  it("leaves a kind no list holds untagged, for a person to file", () => {
    const tag = playoutTagger([entry("REFUSED", "a", "area 11")], []);
    expect(tag("BRAND_NEW", "a")).toBeNull();
    // An untagged entry, or one in a done area only, gives its kind no area.
    expect(
      playoutTagger(
        [entry("NO_ZONE", "a"), entry("MULTIPLE_ZONES", "b", "area 1")],
        [],
      )("MULTIPLE_ZONES", "c"),
    ).toBeNull();
  });

  it("tags every kind the playout lists hold today", () => {
    const tag = playoutTagger();
    const kinds = new Set(
      [
        ...readFullGameSeeds().entries,
        ...readWeeklySeeds().entries,
        ...readSeeds().entries,
      ].map((e) => e.code),
    );
    for (const code of kinds)
      expect(tag(code, "a detail no entry has"), code).not.toBeNull();
  });
});

describe("known failures by area", () => {
  it("every known-failure entry names an area or cut that is still to run", () => {
    expect(
      untagged(entries),
      "Tag each entry with the area that clears it (tests/known-failures/areas.ts says how)",
    ).toEqual([]);
  });

  it("counts every full-game known entry, with its area", () => {
    const full = entries.filter((e) => e.list === "playouts (full games)");
    const list = readFullGameSeeds().entries;
    expect(full.length).toBe(list.length);
    expect(full.map((e) => e.area)).toEqual(list.map((e) => e.area ?? null));
  });

  it("the known-failures check fails on an untagged full-game entry, or one naming a done area", () => {
    const full = (area: string | null) => ({
      list: "playouts (full games)" as const,
      where: "eternal seed 87: NO_LEGAL_ACTION@503",
      area,
    });
    expect(untagged([full("area 15")])).toEqual([]);
    expect(untagged([full(null)])).toEqual([
      "playouts (full games): eternal seed 87: NO_LEGAL_ACTION@503 — names no area",
    ]);
    // Area 1 is done: an entry still naming it keeps the check failing.
    expect(untagged([full("area 1")])).toEqual([
      'playouts (full games): eternal seed 87: NO_LEGAL_ACTION@503 — names "area 1", which is not an open area in tests/known-failures/areas.ts',
    ]);
  });

  it("reads every list (a list may be empty once its areas clear it)", () => {
    const table = JSON.parse(byArea(entries)) as { total: object };
    expect(Object.keys(table.total)).toEqual([...LISTS]);
  });

  it("finds the area in a skipped test's title only after 'filed,'", () => {
    expect(
      titleAreas("Crisium Grid (ruling 1; filed, area 14: no breach)"),
    ).toEqual(["area 14"]);
    expect(titleAreas("Labor Rights (filed, cut C)")).toEqual(["cut C"]);
    expect(titleAreas("Jackson Howard (filed, round 2: CR 1.2.3)")).toEqual([
      "round 2",
    ]);
    expect(titleAreas("moved from area 2 to the run")).toEqual([]);
    expect(titleAreas("in round 2 the Corp bids again")).toEqual([]);
  });

  it("round 2 owns an entry no area still to run does", () => {
    const skipped = (area: string) => ({
      list: "skipped tests" as const,
      where: "tests/x.test.ts:1: a finished area's card",
      area,
    });
    expect(untagged([skipped("round 2")])).toEqual([]);
    expect(untagged([skipped("round 3")])).toEqual([
      expect.stringContaining('names "round 3", which is not an open area'),
    ]);
  });

  it("the generated table plan-status reads is current", () => {
    const want = byArea(entries);
    if (process.env.UPDATE_KNOWN_FAILURES) {
      mkdirSync(dirname(GENERATED_PATH), { recursive: true });
      writeFileSync(GENERATED_PATH, want);
    }
    expect(
      readFileSync(GENERATED_PATH, "utf8"),
      "tests/generated/known-failures-by-area.json is stale; regenerate with " +
        "UPDATE_KNOWN_FAILURES=1 npx vitest run tests/known-failures/known-failures.test.ts",
    ).toBe(want);
  });
});
