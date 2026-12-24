/**
 * Stryker plugin that lets a shard test only its own part of a file split
 * across a pull request's shards (prParts in stryker/pr-plan.mjs).
 *
 * Stryker can be given a line range, but it leaves out a mutant that crosses
 * the range's edge (a whole function body, a large object), so no shard
 * would test it. Instead, every shard that has a part of an entry mutates
 * the whole entry, and this checker, which Stryker asks before it runs a
 * mutant, turns away each one that starts in another shard's part.
 *
 * A mutant turned away comes back as CompileError, which is Stryker's word
 * for "a checker refused it" and counts in no score; stryker/pr-run.mjs
 * takes it out of the shard's report (keepOwn). MUTATION_PARTS is the
 * shard's units, a JSON list.
 */
import { ownsMutant, repoPath } from "./pr-plan.mjs";

class PartChecker {
  static inject = [];

  async init() {
    this.own = JSON.parse(process.env.MUTATION_PARTS ?? "null");
    if (!this.own) throw new Error("MUTATION_PARTS is not set");
  }

  async group(mutants) {
    return [mutants.map(({ id }) => id)];
  }

  async check(mutants) {
    return Object.fromEntries(
      mutants.map(({ id, fileName, location }) => [
        id,
        // Stryker's own lines are 0-based; its reports' are 1-based.
        ownsMutant(this.own, repoPath(fileName, "src"), location.start.line + 1)
          ? { status: "passed" }
          : { status: "compileError", reason: "Another shard tests it." },
      ]),
    );
  }
}

export const strykerPlugins = [
  { kind: "Checker", name: "part", injectableClass: PartChecker },
];
