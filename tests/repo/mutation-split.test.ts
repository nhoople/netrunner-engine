/**
 * One file's mutants split across a pull request's mutation shards
 * (prParts in stryker/pr-plan.mjs, stryker/part-lines.mjs): every mutant
 * is tested in exactly one shard, also one that crosses a cut. Stryker's own
 * instrumenter places the mutants, so what a shard is said to test here is
 * what Stryker would run for it.
 */
import { readFileSync } from "node:fs";
import { Instrumenter } from "@stryker-mutator/instrumenter";
import { describe, expect, it } from "vitest";
import { mutantKey, mutantSpans } from "../../stryker/baseline-costs.mjs";
import { logLines } from "../../stryker/log-lines.mjs";
import { partLines } from "../../stryker/part-lines.mjs";
import {
  keepOwn,
  ownsMutant,
  partEntry,
  partRanges,
  prParts,
  prShard,
  prShards,
} from "../../stryker/pr-plan.mjs";

const COUNT = 4;
const breach = "src/timing/graph/breachSteps.ts";
const encounter = "src/timing/graph/encounterIceSteps.ts";

const quiet = () => false;
const silent = () => {};
const logger = {
  isTraceEnabled: quiet,
  isDebugEnabled: quiet,
  isInfoEnabled: quiet,
  isWarnEnabled: quiet,
  isErrorEnabled: quiet,
  isFatalEnabled: quiet,
  trace: silent,
  debug: silent,
  info: silent,
  warn: silent,
  error: silent,
  fatal: silent,
};

/**
 * The mutants Stryker runs for a shard with these units, as `file key`: the
 * shard's `own`, which its report keeps (keepOwn), and any `extra`.
 */
async function live(units: string[]) {
  const ranges = new Map<string, object[]>();
  for (const range of (await Promise.all(units.map(partRanges))).flat()) {
    const m = /^(.+?)(?::(\d+)-(\d+))?$/.exec(range)!;
    // As Stryker reads a range: 0-based lines, whole.
    ranges.set(m[1]!, [
      ...(ranges.get(m[1]!) ?? []),
      {
        start: { line: Number(m[2] ?? 1) - 1, column: 0 },
        end: { line: Number(m[3] ?? 999999) - 1, column: 999999 },
      },
    ]);
  }
  const { mutants } = await new Instrumenter(logger as never).instrument(
    [...ranges].map(([name, mutate]) => ({
      name,
      content: readFileSync(name, "utf8"),
      mutate: mutate as never,
    })),
    {
      plugins: null,
      excludedMutations: [],
      ignorers: [logLines as never, partLines(units) as never],
      noHeader: false,
      legacyDecorators: true,
    },
  );
  const oneBased = (p: { line: number; column: number }) => ({
    line: p.line + 1,
    column: p.column + 1,
  });
  const own: string[] = [];
  const extra: string[] = [];
  for (const m of mutants) {
    if (m.status === "Ignored") continue;
    const location = {
      start: oneBased(m.location.start),
      end: oneBased(m.location.end),
    };
    (ownsMutant(units, m.fileName, location.start.line) ? own : extra).push(
      `${m.fileName} ${mutantKey({ ...m, location })}`,
    );
  }
  return { own, extra };
}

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
  const runs = await Promise.all(shards.map(live));
  return {
    minutes,
    shards,
    tested: runs.map(({ own }) => own),
    extra: runs.flatMap(({ extra }) => extra),
    all: all.map(({ file, key }) => `${file} ${key}`),
  };
}

// Stryker's instrumenter reads whole source files here (1.6 s on an idle
// machine, 2026-12-26), so the whole suite beside it can pass vitest's 5 s
// default, as in tests/state/procedure-write-guard.test.ts.
describe(
  "splitting a large file across the shards",
  { timeout: 30_000 },
  () => {
    it("tests every mutant of a whole file in exactly one shard, and gives each shard some", async () => {
      for (const file of [breach, encounter]) {
        const { tested, extra, all, shards } = await split([file]);
        expect(tested.flat().sort()).toEqual(all.sort());
        expect(tested.map((t) => t.length > 0)).toEqual([
          true,
          true,
          true,
          true,
        ]);
        expect(new Set(shards.flat().map(partEntry))).toEqual(new Set([file]));
        // Tested in a second shard too, and left out of its report.
        expect(extra.length).toBeLessThan(all.length / 10);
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
      for (const unit of shards.flat())
        expect(scope).toContain(partEntry(unit));
    });

    it("tests a mutant that crosses a cut, in the shard its first line is in", async () => {
      const { minutes, tested } = await split([encounter]);
      const cuts = [...minutes.keys()]
        .flatMap((unit) => partEntry(unit) !== unit && unit.split("@")[1]!)
        .flatMap((lines) => (lines || "").split(","))
        .map((lines) => Number.parseInt(lines));
      const spans = (await mutantSpans([encounter]))[encounter]!;
      const crossing = spans.filter(({ span }) =>
        cuts.some((cut) => span[0] < cut && span[1] >= cut),
      );
      expect(crossing.length).toBeGreaterThan(0);
      for (const { key } of crossing)
        expect(
          tested.flat().filter((t) => t === `${encounter} ${key}`),
        ).toEqual([`${encounter} ${key}`]);
    });

    it("leaves out in every shard what a Stryker comment turns off from there on, as the whole file does", async () => {
      const file = "src/effects/access/accessKinds.ts";
      const { tested, all, shards } = await split([file]);
      const lines = readFileSync(file, "utf8").split("\n");
      const off = lines.findIndex((l) =>
        /Stryker disable (?!next-line)/.test(l),
      );
      expect(off).toBeGreaterThan(0);
      // The comment is in one shard's lines only.
      expect(
        shards.flat().filter((u) => ownsMutant([u], file, off + 1)),
      ).toEqual([expect.stringContaining("@")]);
      expect(tested.flat().sort()).toEqual(all.sort());
    });

    it("never gives a shard two parts of one entry", () => {
      const minutes: Record<string, number> = {
        "src/a.ts@1-9": 30,
        "src/a.ts@10-Infinity": 30,
        "src/b.ts": 90,
        "src/c.ts": 100,
      };
      const shards = [1, 2, 3].map((n) =>
        prShard(Object.keys(minutes), n, 3, (unit) => minutes[unit]!),
      );
      // The third shard has the fewest minutes after the first part.
      expect(shards).toEqual([
        ["src/c.ts"],
        ["src/a.ts@10-Infinity", "src/b.ts"],
        ["src/a.ts@1-9"],
      ]);
    });

    it("leaves no shard with more than about its share of the minutes", async () => {
      const { minutes, shards } = await split([breach, "src/state/rez/rez.ts"]);
      const total = [...minutes.values()].reduce((t, m) => t + m, 0);
      for (const own of shards)
        expect(own.reduce((t, unit) => t + minutes.get(unit)!, 0)).toBeLessThan(
          (total / COUNT) * 1.5,
        );
    });

    it("shares out the code that runs when the module loads, which the cost table has at nothing", async () => {
      const spans = (await mutantSpans([breach]))[breach]!;
      const atLoad = spans.filter((m) => m.atLoad);
      // The text and tables of the step list; not the code of its functions.
      expect(atLoad.length).toBeGreaterThan(COUNT);
      expect(atLoad.length).toBeLessThan(spans.length);
      const { shards } = await split([breach]);
      const each = shards.map(
        (own) =>
          atLoad.filter(({ span }) => ownsMutant(own, breach, span[0])).length,
      );
      // Without their price, one shard had 49 of 78 and ran out of time.
      expect(Math.max(...each)).toBeLessThan(atLoad.length / 2);
    });

    it("deals neighbouring lines to different shards, so a cluster no test catches is not one shard's", async () => {
      const spans = (await mutantSpans([breach]))[breach]!;
      // Any 13 load-time mutants in a row: CI run 51733686392 had one shard
      // with 13 that all survived, and stopped it at 180 minutes.
      const lines = spans
        .filter((m) => m.atLoad)
        .map(({ span }) => span[0])
        .sort((a, b) => a - b);
      const units = [...(await prParts([breach], 8)).keys()];
      expect(units).toHaveLength(8);
      const most = lines.slice(12).map((_, i) => {
        const row = lines.slice(i, i + 13);
        return Math.max(
          ...units.map(
            (unit) =>
              row.filter((line) => ownsMutant([unit], breach, line)).length,
          ),
        );
      });
      expect(Math.max(...most)).toBeLessThanOrEqual(7);
    });

    it("gives a scope more shards when its mutants would take one past 45 minutes, up to the runners there are", async () => {
      const many = Array.from({ length: 10 }, (_, i) => `src/none-${i}.ts`);
      const shards = (minutes: number, most?: number) =>
        prShards(many, most, () => minutes / many.length);
      expect(await shards(0)).toBe(4);
      expect(await shards(180)).toBe(4);
      expect(await shards(181)).toBe(5);
      expect(await shards(1000)).toBe(8);
      expect(await shards(1000, 1)).toBe(1);
      // By the cost table, and its code that runs at load: CI run 51705978587
      // stopped two of its 4 shards at 180 minutes.
      expect(await prShards([breach])).toBe(8);
    });

    it("does not split an entry within a shard's share, or one of a few minutes", async () => {
      const two = ["src/a.ts:1-9", "src/b.ts"];
      // Not files here, so neither has mutants to split by.
      expect([...(await prParts(two, COUNT, () => 50)).keys()]).toEqual(two);
      expect([...(await prParts([breach], COUNT, () => 9, 0)).keys()]).toEqual([
        breach,
      ]);
      expect([...(await prParts([breach], 1, () => 90)).keys()]).toEqual([
        breach,
      ]);
    });
  },
);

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

  it("are those that start in any piece of a part", () => {
    const unit = "src/a.ts:1-90@5-9,31-60,81-Infinity";
    expect(partEntry(unit)).toBe("src/a.ts:1-90");
    const owned = [4, 5, 9, 10, 30, 31, 60, 61, 80, 81, 90, 91].filter((line) =>
      ownsMutant([unit], "src/a.ts", line),
    );
    expect(owned).toEqual([5, 9, 31, 60, 81, 90]);
  });

  it("are given to Stryker from each piece's first line to the last line of a mutant that starts in it", async () => {
    expect(await partRanges("src/b.ts")).toEqual(["src/b.ts"]);
    expect(await partRanges("src/c.ts:5-9")).toEqual(["src/c.ts:5-9"]);
    const spans = (await mutantSpans([breach]))[breach]!;
    const end = (from: number, to: number, last = Infinity) =>
      Math.max(
        ...spans
          .filter((m) => m.span[0] >= from && m.span[0] <= to)
          .map((m) => m.span[1])
          .filter((line) => line <= last),
      );
    // A body that starts in 160-170 ends after it.
    expect(end(160, 170)).toBeGreaterThan(170);
    expect(await partRanges(`${breach}@160-170,234-Infinity`)).toEqual([
      `${breach}:160-${end(160, 170)}`,
      `${breach}:234-${end(234, Infinity)}`,
    ]);
    // Never past the entry's own last line.
    expect(await partRanges(`${breach}:1-171@160-170`)).toEqual([
      `${breach}:160-${end(160, 170, 171)}`,
    ]);
  });

  it("are the only ones left in the shard's report", () => {
    const at = (line: number, status: string) => ({
      status,
      location: { start: { line } },
    });
    const report = keepOwn(
      {
        files: {
          "src/a.ts": {
            language: "ts",
            mutants: [at(30, "Killed"), at(31, "Killed"), at(61, "Ignored")],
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
