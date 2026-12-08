/**
 * Made-up test cards are allowed only on the list (TL-test-quality).
 *
 * Tests use real cards by default, and a check enforces it (Nathaniel,
 * 2026-12-08). A made-up card, built with `testCard`, is allowed only when
 * no printed card exercises the rule. Each one is on
 * tests/baselines/test-cards.json with a one-line reason and the open area
 * whose rules it tests, so that area can swap in a real card where one
 * exists. The list may only shrink, like the known-failure lists: a card no
 * test makes any more fails until its entry is removed, and a new entry
 * needs his go.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createInitialState } from "../../src/index.js";
import { testCard } from "../helpers/setup.js";
import { isOpenArea } from "../known-failures/areas.js";
import {
  ROOT,
  scanTestCards,
  testCardProblems,
  type AllowedTestCard,
} from "./test-cards.js";

const LIST = "tests/baselines/test-cards.json";
const SAMPLE = "tests/fixtures/test-cards-sample.ts";

function allowList(): AllowedTestCard[] {
  return (
    JSON.parse(readFileSync(join(ROOT, LIST), "utf8")) as {
      cards: AllowedTestCard[];
    }
  ).cards;
}

describe(
  "made-up test cards (Nathaniel, 2026-12-08)",
  { timeout: 60_000 },
  () => {
    it("every made-up card in the tests is on the allow list, with a reason and an open area, and every entry is still used", () => {
      expect(
        testCardProblems(scanTestCards(), allowList(), isOpenArea),
      ).toEqual([]);
    });

    it("testCard refuses a made-up card that is not on the allow list when a test makes it, an id passed along by a helper included", () => {
      // Passed through a variable, so the scan above cannot read it: the
      // runtime check in testCard is what catches it.
      const id = "test-not-listed";
      expect(() =>
        testCard(createInitialState(), "hedge-fund", "corp:hq", {
          id,
          title: "Test card: not on the list",
        }),
      ).toThrow(/test-not-listed is not on the allow list/);
    });

    it("a made-up card not on the list and an entry no test names each fail the check; an id a helper passes along is checked by testCard when the test runs", () => {
      const listed: AllowedTestCard = {
        id: "test-listed",
        file: SAMPLE,
        area: "area 10",
        reason: "sample",
      };
      const stale: AllowedTestCard = {
        id: "test-gone",
        file: SAMPLE,
        area: "area 10",
        reason: "sample",
      };
      const done: AllowedTestCard = {
        id: "test-listed",
        file: "tests/x.test.ts",
        area: "area 4",
        reason: "",
      };
      const uses = scanTestCards(SAMPLE);
      expect(uses.map((u) => [u.line, u.id])).toEqual([
        [10, "test-listed"],
        [15, "test-unlisted"],
        [20, null],
      ]);
      expect(testCardProblems(uses, [listed, stale, done], isOpenArea)).toEqual(
        [
          expect.stringMatching(
            /^tests\/fixtures\/test-cards-sample\.ts:15: made-up card test-unlisted is not on the allow list/,
          ),
          `${SAMPLE}: test-gone is on the allow list but no test makes it: remove it (the list only shrinks)`,
          "tests/x.test.ts: test-listed is on the allow list but no test makes it: remove it (the list only shrinks)",
          "tests/x.test.ts: test-listed has no reason",
          "tests/x.test.ts: test-listed names area 4, not an open area (tests/known-failures/areas.ts)",
        ],
      );
    });
  },
);
