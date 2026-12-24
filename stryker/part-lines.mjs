/**
 * Stryker plugin that keeps a shard to its own part of a file split across a
 * pull request's shards (prParts in stryker/pr-plan.mjs).
 *
 * Stryker can be given a line range, but it leaves out a mutant that crosses
 * the range's edge (a whole function body, a large object), so no shard
 * would test it. Instead, a shard mutates from its part's first line to the
 * end of the whole entry (partRange), which holds every mutant that starts
 * in its part, and this plugin has Stryker ignore the code after the part.
 *
 * Ignoring a piece of code ignores all of the code inside it, so only a
 * piece that touches none of the shard's lines is ignored. That leaves no
 * other shard's mutant in: one that starts before the part is outside the
 * range, and one that starts after it lies wholly after it. It holds because
 * no shard has two parts of one entry (prShard).
 *
 * One kind of extra mutant remains. Stryker drops the mutant that deletes a
 * call when there are others inside that call. Where the cut runs through
 * the call and those others all come after it, the first part's shard tests
 * the deletion too: 2 more mutants when every file in src/ is cut in four.
 *
 * An ignored mutant is never put in the code or tested; stryker/pr-run.mjs
 * takes it out of the shard's report (keepOwn). MUTATION_PARTS is the
 * shard's units, a JSON list.
 *
 * Not a Stryker checker, which could refuse each mutant by its first line:
 * Stryker sends a checker every mutant in one message, each with the names of
 * all the tests that cover it. In CI run 51661846623 that was over 200 MB
 * for 99 mutants of createGame.ts, and Node ran out of memory writing it.
 */
import { repoPath, touchesOwn } from "./pr-plan.mjs";

export const PART_REASON =
  "Another shard tests this part of the file (stryker/part-lines.mjs)";

/** The ignorer for a shard that has these units. */
export const partLines = (units) => ({
  shouldIgnore({ node, hub }) {
    const file = repoPath(hub.file.opts.filename, "src");
    return !node.loc ||
      touchesOwn(units, file, node.loc.start.line, node.loc.end.line)
      ? undefined
      : PART_REASON;
  },
});

export const strykerPlugins = [
  {
    kind: "Ignore",
    name: "part-lines",
    value: partLines(JSON.parse(process.env.MUTATION_PARTS ?? "[]")),
  },
];
