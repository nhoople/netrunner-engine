/**
 * Every known failure is owned by a CR audit area that is still to run
 * (TL-known-failures). The lists are the invariants baseline, the two
 * playout seed lists and the skipped tests (tests/known-failures/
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
import { titleAreas } from "./areas.js";
import {
  byArea,
  GENERATED_PATH,
  knownFailures,
  LISTS,
  untagged,
} from "./known-failures.js";

const entries = knownFailures();

describe("known failures by area", () => {
  it("every known-failure entry names an area or cut that is still to run", () => {
    expect(
      untagged(entries),
      "Tag each entry with the area that clears it (tests/known-failures/areas.ts says how)",
    ).toEqual([]);
  });

  it("reads every list (a list may be empty once its areas clear it)", () => {
    const table = JSON.parse(byArea(entries)) as { total: object };
    expect(Object.keys(table.total)).toEqual([...LISTS]);
  });

  it("finds the area in a skipped test's title only after 'filed,'", () => {
    expect(
      titleAreas("Crisium Grid (ruling 1; filed, area 14, CR 6.9.5b: …)"),
    ).toEqual(["area 14"]);
    expect(titleAreas("Labor Rights (filed, cut B)")).toEqual(["cut B"]);
    expect(titleAreas("moved from area 2 to the run (CR 6.2.8b)")).toEqual([]);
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
