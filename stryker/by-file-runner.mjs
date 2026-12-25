/**
 * Stryker's vitest runner, told each test file's own tests (stryker/base.mjs
 * turns it on for every run).
 *
 * Stryker names a mutant's tests to vitest as one pattern that joins every
 * test's full name. Vitest hands that pattern to each test file's worker,
 * which compiles it again. For a mutant 9,174 tests reach the pattern is
 * 1.8 MB and takes about a second a file, over 888 files, on top of the tests
 * themselves. The first test run has no pattern, so the time limit Stryker
 * takes from it was too short for such a mutant, however harmless: in nightly
 * run 51273871632 chunk 12 had 28 of them, all stopped by the clock.
 *
 * Here each test file gets a pattern of its own tests instead
 * (stryker/likely-first.mjs passes it on), matched the way Stryker matches:
 * the end of the full name, with any spaces after it, since an id has them
 * trimmed. Every test Stryker asked for still runs.
 */
import { strykerPlugins as vitestPlugins } from "@stryker-mutator/vitest-runner";

/** `<test file>#<full test name>` ids as each file's pattern. */
export function patternsByFile(testIds) {
  const files = new Map();
  for (const id of testIds) {
    const cut = id.indexOf("#");
    const file = id.slice(0, cut);
    const names = files.get(file) ?? [];
    files.set(file, names);
    names.push(RegExp.escape(id.slice(cut + 1)));
  }
  return new Map(
    [...files].map(([file, names]) => [
      file,
      new RegExp(`(?:${names.join("|")})\\s*$`),
    ]),
  );
}

const { factory } = vitestPlugins.find((p) => p.name === "vitest");

function byFileRunner(injector) {
  const runner = injector.injectFunction(factory);
  const mutantRun = runner.mutantRun.bind(runner);
  runner.mutantRun = (options) => {
    // Read by stryker/likely-first.mjs, which vitest gives the same object.
    // Without a filter (a static mutant) every test runs.
    runner.ctx.mutantPatterns = options.testFilter?.length
      ? patternsByFile(options.testFilter)
      : undefined;
    return mutantRun(options);
  };
  return runner;
}
byFileRunner.inject = ["$injector"];

// As in stryker/log-lines.mjs: what `declareFactoryPlugin` returns.
export const strykerPlugins = [
  { kind: "TestRunner", name: "vitest-by-file", factory: byFileRunner },
];
