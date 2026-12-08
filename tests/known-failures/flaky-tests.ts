/**
 * Reads the flaky-test list, tests/baselines/flaky-tests.json
 * (TL-run-checks): tests that sometimes fail and pass on a rerun, each with
 * the slice that owns the fix and a deadline. Not a test file: the check is
 * flaky-tests.test.ts. It is kept like the known-failure lists
 * (known-failures.ts): every entry names an owner still to run
 * (areas.ts), so an entry cannot outlive the slice that was to fix it.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { itCalls, ROOT } from "../cr-citations/cr-citations.js";
import { isOpenOwner } from "./areas.js";

const FLAKY_PATH = join(ROOT, "tests/baselines/flaky-tests.json");

export interface FlakyTest {
  /** The test file, from the repository root. */
  file: string;
  /** The `it()` title, as written in the file. */
  test: string;
  /** How it fails and how often, for a person. */
  why: string;
  /** The open area, cut or tooling slice that owns the fix (areas.ts). */
  owner: string;
  /** The date it is to be fixed by, YYYY-MM-DD. */
  deadline: string;
}

export function readFlakyTests(path = FLAKY_PATH): FlakyTest[] {
  return (JSON.parse(readFileSync(path, "utf8")) as { tests: FlakyTest[] })
    .tests;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A YYYY-MM-DD string that names a real day. */
function isDate(text: string): boolean {
  if (!DATE.test(text)) return false;
  const day = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text);
}

/**
 * What is wrong with the list, one line per problem: an entry with no owner,
 * an owner that is not an open area or slice, no deadline or one that is not
 * a date, a deadline before `today` (YYYY-MM-DD), no reason, a test that is
 * not in its file or does not run, or the same test listed twice. Empty when
 * the list is sound.
 */
export function flakyProblems(
  entries: readonly Partial<FlakyTest>[],
  today: string,
  readTest: (file: string) => string | null = readTestFile,
): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    const where = `${e.file ?? "(no file)"} > ${e.test ?? "(no test)"}`;
    if (!e.owner) problems.push(`${where}: names no owner`);
    else if (!isOpenOwner(e.owner))
      problems.push(
        `${where}: owner "${e.owner}" is not an open area or tooling slice in tests/known-failures/areas.ts`,
      );
    if (!e.deadline) problems.push(`${where}: has no deadline`);
    else if (!isDate(e.deadline))
      problems.push(
        `${where}: deadline "${e.deadline}" is not a YYYY-MM-DD date`,
      );
    else if (e.deadline < today)
      problems.push(
        `${where}: deadline ${e.deadline} has passed; fix the test, or set a new deadline with its owner`,
      );
    if (!e.why) problems.push(`${where}: says not why it is flaky`);
    if (!e.file || !e.test) {
      problems.push(`${where}: names no file or no test`);
      continue;
    }
    if (seen.has(where)) problems.push(`${where}: is listed twice`);
    seen.add(where);
    const text = readTest(e.file);
    if (text === null) {
      problems.push(`${where}: the file does not exist`);
      continue;
    }
    const call = itCalls(text).find((c) => c.title === e.test);
    if (!call) problems.push(`${where}: no it() in the file has this title`);
    else if (!call.runs)
      problems.push(
        `${where}: the test is skipped; a skipped test goes on the known-failure lists, not here`,
      );
  }
  return problems;
}

function readTestFile(file: string): string | null {
  const path = join(ROOT, file);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}
