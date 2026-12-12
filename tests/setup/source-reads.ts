/**
 * Fails a test file that reads src/ as text unless Stryker leaves it out
 * (strykerSkipsTest in stryker/areas.mjs). Stryker rewrites the files it
 * mutates, so a test that reads src/ fails Stryker's dry run and stops a
 * mutation run or a baseline chunk before it starts (TL-mutation-baseline).
 *
 * It watches the fs calls that read a file's text or list a folder:
 * readFileSync, readFile, createReadStream, readdirSync, readdir,
 * opendirSync, opendir and their fs/promises forms. existsSync and statSync
 * are left alone: Stryker keeps every file where it is.
 *
 * Only vitest.config.ts loads this file; stryker/vitest.config.mjs does not.
 */
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect } from "vitest";
import { strykerSkipsTest } from "../../stryker/areas.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SRC = join(ROOT, "src") + sep;

/** What the patched fs calls share across the test files of one worker. */
interface Watch {
  /** The src/ paths read since the current test file's setup ran, repo-relative. */
  reads: Set<string>;
}

const KEY = Symbol.for("netrunner.tests.sourceReads");
const store = globalThis as typeof globalThis & { [KEY]?: Watch };

/** The repo-relative src/ path `target` names, or undefined if it is outside src/. */
function srcPath(target: unknown): string | undefined {
  let path: string;
  if (typeof target === "string") path = target;
  else if (target instanceof URL && target.protocol === "file:")
    path = fileURLToPath(target);
  else if (Buffer.isBuffer(target)) path = target.toString();
  else return undefined;
  const abs = resolve(path);
  if (!(abs + sep).startsWith(SRC)) return undefined;
  return relative(ROOT, abs).split(sep).join("/");
}

function install(): Watch {
  const watch: Watch = { reads: new Set() };
  const wrap = (owner: object, name: string) => {
    const target = owner as Record<string, unknown>;
    const original = target[name];
    if (typeof original !== "function") return;
    target[name] = function (this: unknown, path: unknown, ...rest: unknown[]) {
      const rel = srcPath(path);
      if (rel) watch.reads.add(rel);
      return (original as (...a: unknown[]) => unknown).call(
        this,
        path,
        ...rest,
      );
    };
  };
  for (const name of [
    "readFileSync",
    "readFile",
    "createReadStream",
    "readdirSync",
    "readdir",
    "opendirSync",
    "opendir",
  ])
    wrap(fs, name);
  for (const name of ["readFile", "readdir", "opendir"])
    wrap(fs.promises, name);
  // `import { readFileSync } from "node:fs"` binds the ES module export,
  // which this copies from the patched CommonJS object.
  syncBuiltinESMExports();
  return watch;
}

/**
 * Why the test file `testFile` (repo-relative) may not read the src/ paths
 * `reads`, or undefined if it may.
 */
export function sourceReadProblem(
  testFile: string,
  reads: Iterable<string>,
): string | undefined {
  const paths = [...reads].sort();
  if (paths.length === 0 || strykerSkipsTest(testFile)) return undefined;
  const shown =
    paths.slice(0, 3).join(", ") + (paths.length > 3 ? ", ..." : "");
  return (
    `${testFile} reads src/ as text (${shown}). Stryker rewrites src/, so this ` +
    `file would fail every mutation run: add it to sourceScanTests in ` +
    `stryker/areas.mjs, or test the engine's behaviour instead.`
  );
}

const watch = (store[KEY] ??= install());
// Setup files run before each test file is imported, so this clears the
// reads of the file before it in the same worker.
watch.reads.clear();

afterAll(() => {
  const testPath = expect.getState().testPath;
  if (!testPath) return;
  const problem = sourceReadProblem(
    relative(ROOT, testPath).split(sep).join("/"),
    watch.reads,
  );
  if (problem) throw new Error(problem);
});
