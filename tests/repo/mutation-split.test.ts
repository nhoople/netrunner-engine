/**
 * One file's mutants split across a pull request's mutation shards
 * (prParts in stryker/pr-plan.mjs, stryker/part-checker.mjs): every mutant
 * is tested in exactly one shard, also one that crosses a cut.
 */
import { describe, expect, it } from "vitest";
import { mutantSpans } from "../../stryker/baseline-costs.mjs";
import {
  keepOwn,
  ownsMutant,
  partEntry,
  prParts,
  prShard,
} from "../../stryker/pr-plan.mjs";
import { strykerPlugins } from "../../stryker/part-checker.mjs";

const COUNT = 4;
const breach = "src/timing/graph/breachSteps.ts";
const encounter = "src/timing/graph/encounterIceSteps.ts";

/** Each shard's units for a scope, and the mutants it tests as `file key`. */
async function split(scope: string[]) {
  const minutes = await prParts(scope, COUNT);
  const units = [...minutes.keys()];
  const files = [...new Set(scope.map((e) => e.replace(/:\d+-\d+$/, "")))];
  const spans = await mutantSpans(files);
  const inEntry = (file: string, [from, to]: [number, number]) =>
    scope.some((entry) => {
      const m = /^(.+?)(?::(\d+)-(\d+))?$/.exec(entry)!;
      return m[1] === file && (!m[2] || (from >= +m[2] && to <= +m[3]!));
    });
  const all = files.flatMap((file) =>
    spans[file]!.filter(({ span }) => inEntry(file, span)).map((m) => ({
      ...m,
      file,
    })),
  );
  const shards = Array.from({ length: COUNT }, (_, i) =>
    prShard(units, i + 1, COUNT, (unit) => minutes.get(unit)!),
  );
  const tested = shards.map((own) =>
    all
      .filter(({ file, span }) => ownsMutant(own, file, span[0]))
      .map(({ file, key }) => `${file} ${key}`),
  );
  return {
    minutes,
    shards,
    tested,
    all: all.map(({ file, key }) => `${file} ${key}`),
  };
}

describe("splitting a large file across the shards", () => {
  it("tests every mutant of a whole file in exactly one shard, and gives each shard some", async () => {
    for (const file of [breach, encounter]) {
      const { tested, all, shards } = await split([file]);
      expect(tested.flat().sort()).toEqual(all.sort());
      expect(tested.map((t) => t.length > 0)).toEqual([true, true, true, true]);
      // Every shard mutates the same lines, so a mutant that crosses a cut
      // is still inside them; the part says which are its own.
      expect(new Set(shards.flat().map(partEntry))).toEqual(new Set([file]));
    }
  });

  it("tests every mutant once when the scope has ranges of the file and other files", async () => {
    const scope = [
      `${breach}:1-200`,
      `${breach}:230-330`,
      "src/state/rez/rez.ts:1-120",
    ];
    const { tested, all, shards } = await split(scope);
    expect(tested.flat().sort()).toEqual(all.sort());
    for (const unit of shards.flat()) expect(scope).toContain(partEntry(unit));
  });

  it("leaves no shard with more than about its share of the minutes", async () => {
    const { minutes, shards } = await split([breach, "src/state/rez/rez.ts"]);
    const total = [...minutes.values()].reduce((t, m) => t + m, 0);
    for (const own of shards)
      expect(own.reduce((t, unit) => t + minutes.get(unit)!, 0)).toBeLessThan(
        (total / COUNT) * 1.5,
      );
  });

  it("does not split an entry within a shard's share, or one of a few minutes", async () => {
    const two = ["src/a.ts:1-9", "src/b.ts"];
    // Not files here, so neither has mutants to split by.
    expect([...(await prParts(two, COUNT, () => 50)).keys()]).toEqual(two);
    expect([...(await prParts([breach], COUNT, () => 9)).keys()]).toEqual([
      breach,
    ]);
    expect([...(await prParts([breach], 1, () => 90)).keys()]).toEqual([
      breach,
    ]);
  });
});

describe("a shard's own mutants", () => {
  const own = ["src/a.ts:1-90@31-60", "src/b.ts", "src/c.ts:5-9"];

  it("are those that start in its part of an entry, or anywhere in an entry it has whole", () => {
    expect(ownsMutant(own, "src/a.ts", 30)).toBe(false);
    expect(ownsMutant(own, "src/a.ts", 31)).toBe(true);
    expect(ownsMutant(own, "src/a.ts", 60)).toBe(true);
    expect(ownsMutant(own, "src/a.ts", 61)).toBe(false);
    expect(ownsMutant(own, "src/b.ts", 999)).toBe(true);
    expect(ownsMutant(own, "src/c.ts", 5)).toBe(true);
    expect(ownsMutant(own, "src/c.ts", 10)).toBe(false);
    expect(ownsMutant(own, "src/d.ts", 1)).toBe(false);
    expect(partEntry(own[0]!)).toBe("src/a.ts:1-90");
    expect(partEntry(own[1]!)).toBe("src/b.ts");
  });

  it("are the only ones Stryker tests, and the only ones left in the shard's report", async () => {
    const was = process.env.MUTATION_PARTS;
    try {
      process.env.MUTATION_PARTS = JSON.stringify(own);
      const checker = new strykerPlugins[0]!.injectableClass();
      await checker.init();
      // Stryker gives a checker 0-based lines and a path in its sandbox.
      const mutants = [29, 30, 59, 60].map((line) => ({
        id: String(line),
        fileName: "/w/.stryker-tmp/sandbox-1/src/a.ts",
        location: { start: { line, column: 0 } },
      }));
      expect(await checker.group(mutants)).toEqual([["29", "30", "59", "60"]]);
      const checked = await checker.check(mutants);
      expect(
        Object.entries(checked).map(([id, { status }]) => [id, status]),
      ).toEqual([
        ["29", "compileError"],
        ["30", "passed"],
        ["59", "passed"],
        ["60", "compileError"],
      ]);
    } finally {
      if (was === undefined) delete process.env.MUTATION_PARTS;
      else process.env.MUTATION_PARTS = was;
    }
    const at = (line: number, status: string) => ({
      status,
      location: { start: { line } },
    });
    const report = keepOwn(
      {
        files: {
          "src/a.ts": {
            language: "ts",
            // A static mutant is Ignored before any checker sees it.
            mutants: [
              at(30, "Ignored"),
              at(31, "Killed"),
              at(61, "CompileError"),
            ],
          },
        },
        schemaVersion: "1",
      },
      own,
    );
    expect(report).toEqual({
      files: {
        "src/a.ts": { language: "ts", mutants: [at(31, "Killed")] },
      },
      schemaVersion: "1",
    });
  });
});
