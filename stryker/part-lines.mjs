/**
 * Stryker plugin that keeps a shard to its own part of a file split across a
 * pull request's shards (prParts in stryker/pr-plan.mjs).
 *
 * Stryker can be given line ranges, but it leaves out a mutant that crosses
 * a range's edge (a whole function body, a large object), so no shard would
 * test it. Instead, a shard mutates from each of its pieces' first line to
 * the last line of any mutant that starts in the piece (partRanges), and this
 * plugin has Stryker ignore the code there that is another shard's. A shard is
 * also given the lines of the file's `// Stryker disable` and `restore`
 * comments, so that they hold in every part as they do in the whole file.
 *
 * Ignoring a piece of code ignores all of the code inside it, so only a
 * piece that touches none of the shard's lines is ignored. That holds every
 * mutant of the shard's own. Two kinds of extra mutant remain, few because
 * the cuts are made where few mutants cross them (cutFile):
 *
 * - One that starts on another shard's lines, ends on this one's, and lies
 *   inside a larger mutant of this shard's.
 * - Stryker drops the mutant that deletes a call when there are others
 *   inside that call. Where the cut runs through the call and those others
 *   are all another shard's, this one tests the deletion too.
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
  shouldIgnore(path) {
    const { node, hub } = path;
    const file = repoPath(hub.file.opts.filename, "src");
    const touches = (from, to) => touchesOwn(units, file, from, to);
    if (!node.loc || touches(node.loc.start.line, node.loc.end.line)) {
      return undefined;
    }
    // Stryker removes a whole call statement only when nothing in it can be
    // changed. That mutant belongs to the shard with the statement's first
    // line, so that shard keeps all of the statement's code.
    const statement = path.getStatementParent()?.node;
    const first = statement?.loc?.start.line;
    return statement?.expression && touches(first, first)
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
