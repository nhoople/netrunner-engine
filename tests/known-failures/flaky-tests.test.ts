/**
 * The flaky-test list (TL-run-checks): tests/baselines/flaky-tests.json
 * names each test that sometimes fails and passes on a rerun, with the
 * slice that owns the fix and a deadline. Kept like the known-failure lists
 * (known-failures.test.ts): an entry with no owner, an owner that is done,
 * or a deadline that has passed fails here.
 */
import { describe, expect, it } from "vitest";
import { flakyProblems, readFlakyTests } from "./flaky-tests.js";
import { OPEN_AREAS } from "./areas.js";

const today = new Date().toISOString().slice(0, 10);

describe("flaky tests", () => {
  it("every flaky test names a test that runs, an open owner, a reason and a deadline not yet passed", () => {
    expect(
      flakyProblems(readFlakyTests(), today),
      "Fix each entry of tests/baselines/flaky-tests.json (tests/known-failures/flaky-tests.ts says what each needs)",
    ).toEqual([]);
  });

  const file = "tests/x.test.ts";
  const text = 'it("times out", () => {});\nit.skip("skipped", () => {});\n';
  const entry = {
    file,
    test: "times out",
    why: "times out at 5 s",
    owner: OPEN_AREAS[0].tag,
    deadline: "2026-12-21",
  };
  const check = (e: object, on = "2026-12-08") =>
    flakyProblems([e], on, (f) => (f === file ? text : null));

  it("the flaky-test check fails on an entry with no owner or no deadline", () => {
    expect(check(entry)).toEqual([]);
    expect(check({ ...entry, owner: undefined })).toEqual([
      "tests/x.test.ts > times out: names no owner",
    ]);
    expect(check({ ...entry, deadline: undefined })).toEqual([
      "tests/x.test.ts > times out: has no deadline",
    ]);
  });

  it("the flaky-test check fails on an owner that is done, or a deadline that has passed or is not a date", () => {
    // Area 1 is done, so it owns nothing.
    expect(check({ ...entry, owner: "area 1" })).toEqual([
      'tests/x.test.ts > times out: owner "area 1" is not an open area or tooling slice in tests/known-failures/areas.ts',
    ]);
    expect(check(entry, "2026-12-22")).toEqual([
      "tests/x.test.ts > times out: deadline 2026-12-21 has passed; fix the test, or set a new deadline with its owner",
    ]);
    expect(check({ ...entry, deadline: "2026-02-30" })).toEqual([
      'tests/x.test.ts > times out: deadline "2026-02-30" is not a YYYY-MM-DD date',
    ]);
  });

  it("the flaky-test check fails on a test that is not in its file, is skipped, or is listed twice", () => {
    expect(check({ ...entry, test: "gone" })).toEqual([
      "tests/x.test.ts > gone: no it() in the file has this title",
    ]);
    expect(check({ ...entry, test: "skipped" })).toEqual([
      "tests/x.test.ts > skipped: the test is skipped; a skipped test goes on the known-failure lists, not here",
    ]);
    expect(check({ ...entry, file: "tests/y.test.ts" })).toEqual([
      "tests/y.test.ts > times out: the file does not exist",
    ]);
    expect(flakyProblems([entry, entry], "2026-12-08", () => text)).toEqual([
      "tests/x.test.ts > times out: is listed twice",
    ]);
  });
});
