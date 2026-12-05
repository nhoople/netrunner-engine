/**
 * The test files that read the text log (`state.log`), as a shrink-only list
 * (TL-events). Each is tagged with the CR audit area that converts it to
 * check the state or the events a step returns; a file no area owns is
 * tagged cut C. The list is counted with the known failures
 * (known-failures.test.ts), so an area cannot finish while a file names it,
 * and LOG-remove deletes the log once it is empty.
 *
 * The scan is type-aware (tests/state/log-access.ts): a read of a value of
 * type `GameState`'s `log`. The log's own tests (its switch, its guard and
 * the on-and-off comparison) are not on the list: LOG-remove deletes them
 * with the log.
 */
import { describe, expect, it } from "vitest";
import { scanLogAccess } from "../state/log-access.js";
import { readLogReadingTests } from "./known-failures.js";

/** Tests of the log itself, which LOG-remove deletes with it. */
const LOG_OWN_TESTS = new Set([
  "tests/api/log-switch.test.ts",
  "tests/fixtures/log-access-sample.ts",
  "tests/playout/log-off-and-lean-cards.test.ts",
  "tests/state/visibility/new-remote-log-line.test.ts",
]);

/** The list's size when TL-events wrote it (2026-12-02). It may only fall. */
const CEILING = 120;

/** Test files that read a game state's log, by the scan. */
function logReaders(): string[] {
  const reads = scanLogAccess({ dir: "tests" }).filter(
    (a) => a.kind === "read" && !LOG_OWN_TESTS.has(a.file),
  );
  return [...new Set(reads.map((a) => a.file))].sort();
}

describe("the log-reading baseline (TL-events)", () => {
  const listed = readLogReadingTests();
  const readers = logReaders();

  it("no test file that is not on the list reads the log", () => {
    expect(
      readers.filter((f) => !(f in listed)),
      "check the game state, or the events applyAction returns, instead of the text log",
    ).toEqual([]);
  });

  it("every file on the list still reads the log (remove a converted one)", () => {
    expect(
      Object.keys(listed).filter((f) => !readers.includes(f)),
      "this file no longer reads the log: delete it from tests/baselines/log-reading-tests.json",
    ).toEqual([]);
  });

  it("the log-reading baseline only shrinks", () => {
    expect(Object.keys(listed).length).toBeLessThanOrEqual(CEILING);
  });
}, 60_000);
