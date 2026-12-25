/**
 * The order vitest runs test files in under Stryker
 * (stryker/vitest.config.mjs): the ones a test failed in on an earlier
 * mutant, then the ones MUTATION_LIKELY names (a JSON list, set by
 * stryker/base.mjs from stryker/likely-tests.mjs), then the rest in vitest's
 * own order.
 *
 * Mutants run in source order, so the test that caught one often catches the
 * next. Vitest's own order starts with the failed files for that reason, and
 * drops one once the test that failed passes again. Without them first, CI
 * run 51673692697 spent 205 minutes on mutants that run 51633145382 tested
 * in 97.
 *
 * It is also where vitest gets each file's own pattern of a mutant's tests,
 * in place of Stryker's one pattern (stryker/by-file-runner.mjs): the last point
 * before vitest passes the files to its workers.
 */
import { relative } from "node:path";
import { BaseSequencer } from "vitest/node";
import { rankFirst } from "./likely-tests.mjs";

const NO_TEST = /(?!)/;

export default class LikelyFirst extends BaseSequencer {
  async sort(files) {
    const patterns = this.ctx.mutantPatterns;
    for (const file of files)
      file.testNamePattern =
        patterns &&
        (patterns.get(relative(process.cwd(), file.moduleId)) ?? NO_TEST);
    if (patterns)
      for (const { config } of this.ctx.projects)
        config.testNamePattern = undefined;
    return rankFirst(
      await super.sort(files),
      JSON.parse(process.env.MUTATION_LIKELY ?? "[]"),
      (file) =>
        this.ctx.cache.getTestSpecificationResult(file)?.failed === true,
    );
  }
}
