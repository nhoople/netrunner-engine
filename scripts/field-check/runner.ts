/**
 * Vitest runner for the field check (scripts/field-check.ts). It runs each
 * test as it is, noting the choices that open, then runs its body again once
 * for each change to one setting of one of those choices. A change is caught
 * when the test then fails, or finds a state invariant problem it did not
 * find before, and a run with nothing changed right after still passes.
 */
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { performance } from "node:perf_hooks";
import {
  TestRunner,
  type RunnerTask,
  type RunnerTestCase,
  type RunnerTestFile,
  type RunnerTestSuite,
} from "vitest";
import { changesTo } from "./changes.js";

interface Settings {
  out: string;
  /** Site ids to check, or null for every one. */
  sites: string[] | null;
  /** Changes to check, or null for every one. */
  only: string[] | null;
  /** The longest one test is run again for, in milliseconds. */
  budget: number;
}

/** One line of what a test file reports. */
export type Line =
  | { file: string; test: string; seen: string[] }
  | { file: string; untried: string[] }
  /** The file ran to its end, with these tests failing. */
  | { file: string; failed: string[] };

const { out, sites, only, budget }: Settings = JSON.parse(
  readFileSync(process.env.FIELD_CHECK!, "utf8"),
);
const wanted = sites && new Set(sites);
const wantedChanges = only && new Set(only);
/** More openings of one choice than this in one test is a game that never ends. */
const MAX_OPENINGS = 2000;

let reached: Set<string> | null = null;
/** Site → the changes to a choice handed to an opener that has not returned. */
const opening = new Map<string, string[]>();
let active: { site: string; name: string; openings: number } | null = null;

const globals = globalThis as Record<string, unknown>;
globals.__fieldCheck = (
  state: Parameters<typeof changesTo>[0],
  site: string,
  choice: Parameters<typeof changesTo>[1],
) => {
  if (active) {
    if (++active.openings > MAX_OPENINGS)
      throw new Error("field check: the choices never end");
    if (active.site !== site) return choice;
    return changesTo(state, choice).get(active.name)?.() ?? choice;
  }
  if (reached && (!wanted || wanted.has(site))) {
    const names = [...changesTo(state, choice).keys()];
    // An opener may refuse, so its choice counts once it returns.
    if (Array.isArray(choice.options)) opening.set(site, names);
    else for (const name of names) reached.add(`${site} — ${name}`);
  }
  return choice;
};
/** Notes the choice an opener was handed, unless it returned false: it opened none. */
globals.__fieldOpened = (site: string, result: unknown) => {
  if (result !== false)
    for (const name of opening.get(site) ?? [])
      reached?.add(`${site} — ${name}`);
  opening.delete(site);
  return result;
};

/** A file whose name is the change, made once a test has caught it. */
const caughtFile = (dir: string, change: string) =>
  join(dir, "caught", encodeURIComponent(change).replace(/%/g, "_"));

const report = (line: Line) =>
  appendFileSync(
    join(out, "lines", `${process.pid}.jsonl`),
    JSON.stringify(line) + "\n",
  );
const pathOf = (test: RunnerTask) =>
  relative(process.cwd(), test.file.filepath);

/** The tests and hooks that failed in `task`, by name. */
function failuresIn(task: RunnerTask): string[] {
  const inside = "tasks" in task ? task.tasks.flatMap(failuresIn) : [];
  return inside.length === 0 && task.result?.state === "fail"
    ? [nameOf(task)]
    : inside;
}
/** The name of `task` after its suites' names and its file's path. */
function nameOf(task: RunnerTask): string {
  if (task === (task.file as RunnerTask)) return pathOf(task);
  return `${nameOf(task.suite ?? task.file)} > ${task.name}`;
}

export default class FieldCheckRunner extends TestRunner {
  override onAfterRunFiles(files: RunnerTestFile[]): void {
    super.onAfterRunFiles(files);
    for (const file of files)
      report({ file: pathOf(file), failed: failuresIn(file) });
  }

  async runTask(test: RunnerTestCase): Promise<void> {
    const fn = TestRunner.getTestFn(test) as () => unknown;
    const file = pathOf(test);
    const problems = globals.__fieldProblems as Set<string>;
    /** Runs the test's body: null if it passes, or why not. */
    const run = async (): Promise<Set<string> | null> => {
      problems.clear();
      const result = { ...test.result! };
      try {
        await beforeEach(test);
        await fn();
        return failed() ? null : new Set(problems);
      } catch {
        return null;
      } finally {
        test.result = result;
      }
    };
    /** A failed `expect.soft` marks the test and throws nothing. */
    const failed = () => test.result?.state === "fail";

    reached = new Set();
    problems.clear();
    let changes: string[];
    try {
      await fn();
    } finally {
      changes = [...reached].filter(
        (c) => !wantedChanges || wantedChanges.has(c),
      );
      reached = null;
      if (changes.length > 0 && !test.fails)
        report({ file, test: nameOf(test), seen: changes });
    }
    const before = new Set(problems);
    if (changes.length === 0 || test.fails || failed()) return;
    const open = changes.filter((c) => !existsSync(caughtFile(out, c)));
    if (open.length === 0) return;

    const same = async () => {
      const found = await run();
      return found !== null && [...found].every((p) => before.has(p));
    };
    if (!(await same())) {
      report({ untried: open, file });
      return;
    }
    const end = performance.now() + budget;
    for (const [i, change] of open.entries()) {
      if (existsSync(caughtFile(out, change))) continue;
      if (performance.now() > end) {
        report({ untried: open.slice(i), file });
        return;
      }
      const at = change.indexOf(" — ");
      active = {
        site: change.slice(0, at),
        name: change.slice(at + 3),
        openings: 0,
      };
      const found = await run();
      active = null;
      if (found !== null && [...found].every((p) => before.has(p))) continue;
      if (!(await same())) {
        // The test keeps state between runs: what it says now proves nothing.
        report({ untried: open.slice(i), file });
        return;
      }
      writeFileSync(caughtFile(out, change), `${file}\n${test.name}\n`);
    }
  }
}

/** Runs the test's `beforeEach` hooks, outermost first. */
async function beforeEach(test: RunnerTestCase): Promise<void> {
  const suites: RunnerTestSuite[] = [];
  for (
    let s = test.suite ?? test.file;
    s;
    s = s.suite ?? (s === s.file ? undefined! : s.file)
  )
    suites.unshift(s);
  for (const suite of suites)
    for (const hook of TestRunner.getSuiteHooks(suite)?.beforeEach ?? [])
      await hook(test.context, suite);
}
