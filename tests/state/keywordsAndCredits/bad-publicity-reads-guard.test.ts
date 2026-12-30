import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * "The bad publicity the Corp has" goes through `badPublicityConsidered` in
 * `src/state/keywordsAndCredits/badPublicity.ts`: Corporate Scandal adds 1 to
 * what the Corp is considered to have (CR 1.9.4), and the bad publicity fund
 * missed it. A place that handles the counters themselves calls
 * `badPublicityCounters`, and is listed here with the reason.
 */
const COUNTERS_THEMSELVES: Record<string, string> = {
  "src/effects/hostingAndTrash/runnerInstalledTrashKinds.ts":
    "The All-Seeing I offers to remove a counter: one that is there (CR 1.9.4)",
  "src/effects/keywordsAndCredits/badPublicityPrimitives.ts":
    "Luana Campos hosts a counter: one that is there (CR 1.9.4)",
  "src/effects/keywordsAndCredits/keywordAndCreditKinds.ts":
    "removes up to X: no more than the counters there are (CR 1.2.4)",
};

const ONE_PLACE = "src/state/keywordsAndCredits/badPublicity.ts";

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return e.name.endsWith(".ts") ? [path] : [];
  });
}

function rawReads(text: string): number {
  return (text.match(/\bcorp!?\s*\.badPublicity\b/g) ?? []).length;
}

function counterCalls(text: string): number {
  return (text.match(/\bbadPublicityCounters\(/g) ?? []).length;
}

const FILES = sources("src")
  .filter((f) => f !== ONE_PLACE)
  .map((f) => [f, readFileSync(f, "utf8")] as const);

describe("the Corp's bad publicity is counted in one place (CR 1.9.4, 10.6.1)", () => {
  it("sees a read of the counters, also over two lines", () => {
    expect(
      rawReads("if (state.corp.badPublicity) x(next.corp\n .badPublicity);"),
    ).toBe(2);
    expect(rawReads("badPublicityConsidered(state)")).toBe(0);
    expect(counterCalls("badPublicityCounters(state) + 1")).toBe(1);
  });

  it("no other file reads the field", () => {
    expect(
      FILES.filter(([, text]) => rawReads(text) > 0).map(([f]) => f),
      "use badPublicityConsidered from badPublicity.ts",
    ).toEqual([]);
  });

  it("only the listed places count the counters without what cards add", () => {
    expect(
      FILES.filter(([, text]) => counterCalls(text) > 0).map(([f]) => f),
      "use badPublicityConsidered, or list the place with its reason",
    ).toEqual(Object.keys(COUNTERS_THEMSELVES));
  });
});
