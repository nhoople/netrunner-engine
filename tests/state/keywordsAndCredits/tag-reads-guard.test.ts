import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * "Tagged" and "the number of tags the Runner has" go through
 * `effectiveRunnerTags` and `runnerIsTagged` in
 * `src/state/keywordsAndCredits/tags.ts`: a card can add to what the Runner
 * is considered to have (CR 1.9.4, 9.6.7, 10.5.2). Paparazzi was missed by 12
 * places that read the counters themselves. Only a place that handles the
 * counters may do that: list it here with the reason.
 */
const COUNTERS_THEMSELVES: Record<string, { reads: number; why: string }> = {
  "src/actions/apply.ts": {
    reads: 2,
    why: "log lines: the tags left after one is removed, and the state's summary",
  },
  "src/effects/counters/removeKinds.ts": {
    reads: 3,
    why: "removes X tags: no more than the counters there are (CR 1.2.4)",
  },
  "src/effects/install/corpAbilityInstall.ts": {
    reads: 1,
    why: "offers to remove a tag to advance: a tag that is there (CR 1.16.1)",
  },
  "src/effects/keywordsAndCredits/keywordAndCreditKinds.ts": {
    reads: 2,
    why: "removes up to 2 tags, or any number: no more than there are (CR 1.2.4)",
  },
  "src/effects/run/runKinds.ts": { reads: 1, why: "a log line" },
  "src/state/keywordsAndCredits/payability.ts": {
    reads: 1,
    why: "a cost that removes tags needs the counters (CR 1.16.1)",
  },
  "src/state/triggers/checkpointSnapshot.ts": {
    reads: 1,
    why: "the counters as of the last checkpoint, beside the counted number",
  },
};

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return e.name.endsWith(".ts") ? [path] : [];
  });
}

function rawReads(text: string): number {
  return (text.match(/\brunner!?\s*\.tags\b/g) ?? []).length;
}

describe("the Runner's tags are counted in one place (CR 1.9.4, 10.5.2)", () => {
  it("sees a read of the counters, also over two lines", () => {
    expect(rawReads("if (state.runner.tags > 0) x(next.runner\n .tags);")).toBe(
      2,
    );
    expect(rawReads("effectiveRunnerTags(state); runner.tagsPrevented")).toBe(
      0,
    );
  });

  it("only the listed places read the counters themselves", () => {
    const found = Object.fromEntries(
      sources("src")
        .filter((f) => f !== "src/state/keywordsAndCredits/tags.ts")
        .map((f) => [f, rawReads(readFileSync(f, "utf8"))] as const)
        .filter(([, n]) => n > 0),
    );
    expect(
      found,
      "use effectiveRunnerTags or runnerIsTagged from tags.ts, or list the place with its reason",
    ).toEqual(
      Object.fromEntries(
        Object.entries(COUNTERS_THEMSELVES).map(([f, { reads }]) => [f, reads]),
      ),
    );
  });
});
