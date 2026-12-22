/**
 * Stryker area configs (CR audit tool 1.9). Mutation runs are local only
 * (`npm run mutate:<area>`); this keeps the per-area scope from going stale
 * as files move.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  areas,
  noEngineTests,
  prTestFiles,
  sourceScanTests,
  testFilesFor,
} from "../../stryker/areas.mjs";

type Area = { mutate: string[] };
const areaMap = areas as Record<string, Area>;
const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
  scripts: Record<string, string>;
};

describe("mutation areas", () => {
  it("covers the ten Phase 3 areas, run flow (area 14), game setup and end (area 16), and the RA-1 timing and RA-2 continuous-effects re-audits", () => {
    expect(Object.keys(areaMap)).toHaveLength(14);
    expect(Object.keys(areaMap)).toContain("setup-and-end");
    expect(Object.keys(areaMap)).toContain("run");
    expect(Object.keys(areaMap)).toContain("timing");
    expect(Object.keys(areaMap)).toContain("continuous");
  });

  for (const [name, area] of Object.entries(areaMap)) {
    it(`${name}: mutates files that exist, picks tests, and has a config and script`, () => {
      expect(area.mutate.filter((f) => !existsSync(f))).toEqual([]);
      const tests = testFilesFor(name);
      expect(tests.length).toBeGreaterThan(0);
      expect(tests.filter((t) => sourceScanTests.has(t))).toEqual([]);
      expect(existsSync(`stryker/${name}.config.mjs`)).toBe(true);
      expect(pkg.scripts[`mutate:${name}`]).toBe(
        `stryker run stryker/${name}.config.mjs`,
      );
    });
  }
});

/** Whether a file is in src/ or imports, at any depth, one that is. */
function loadsEngine(file: string, seen = new Set<string>()): boolean {
  if (file.startsWith("src/")) return true;
  if (seen.has(file) || !/\.m?[jt]s$/.test(file)) return false;
  seen.add(file);
  const imports = readFileSync(file, "utf8").matchAll(
    /(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g,
  );
  return [...imports].some(([, path]) => {
    const at = join(dirname(file), path!);
    const found = [
      at.replace(/\.js$/, ".ts"),
      at.replace(/\.mjs$/, ".mts"),
      at,
    ].find((f) => existsSync(f) && statSync(f).isFile());
    return found !== undefined && loadsEngine(found, seen);
  });
}

describe("the tests a mutation run uses", () => {
  it("each load the engine: one that does not goes in noEngineTests", () => {
    expect(prTestFiles().filter((f) => !loadsEngine(f))).toEqual([]);
  });

  it("leave out only tests that exist and do not load it", () => {
    expect(
      [...noEngineTests].filter((f) => !existsSync(f) || loadsEngine(f)),
    ).toEqual([]);
  });
});
