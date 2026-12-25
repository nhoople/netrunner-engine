/**
 * The test runner every Stryker config uses (stryker/by-file-runner.mjs):
 * a mutant's tests, and only those, run, and no test worker is handed one
 * pattern of every test's name.
 */
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** Drives the runner as Stryker's worker process does; prints what it did. */
const DRIVER = `
const { strykerConfig } = await import(process.env.BASE);
const config = strykerConfig("pr", []);
const plugins = [];
for (const p of config.plugins) plugins.push(...(await import(p)).strykerPlugins);
const { factory } = plugins.find(
  (p) => p.kind === "TestRunner" && p.name === config.testRunner,
);
const injector = (values) => ({
  provideValue: (key, value) => injector({ ...values, [key]: value }),
  injectClass: (C) => new C(...C.inject.map((key) => values[key])),
  injectFunction: (f) =>
    f(...f.inject.map((k) => (k === "$injector" ? injector(values) : values[k]))),
});
const runner = injector({
  options: { vitest: { configFile: "vitest.config.mjs", related: false, pool: "threads" } },
  logger: { isDebugEnabled: () => false, warn() {}, debug() {} },
}).injectFunction(factory);
await runner.init();
const { readFileSync, writeFileSync } = await import("node:fs");
const results = [];
for (const testFilter of JSON.parse(process.env.FILTERS)) {
  writeFileSync("ran.txt", "");
  const { status } = await runner.mutantRun({
    testFilter: testFilter ?? undefined,
    activeMutant: { id: "1" },
    sandboxFileName: "src/x.ts",
    mutantActivation: "runtime",
  });
  results.push({
    status,
    ran: readFileSync("ran.txt", "utf8").split("\\n").filter(Boolean).sort(),
    pattern: String(runner.ctx.config.testNamePattern),
  });
}
await runner.dispose();
writeFileSync("out.json", JSON.stringify(results));
process.exit(0);
`;

/** What the runner did for each filter, on a project of two test files. */
function drive(filters: (string[] | undefined)[]) {
  const dir = mkdtempSync(join(tmpdir(), "by-file-"));
  mkdirSync(join(dir, "tests"));
  symlinkSync(resolve("node_modules"), join(dir, "node_modules"));
  const testFile = (name: string, titles: string[]) =>
    writeFileSync(
      join(dir, `tests/${name}.test.js`),
      `import { appendFileSync } from "node:fs";
describe("suite", () => {
  for (const title of ${JSON.stringify(titles)})
    it(title, () => {
      appendFileSync("ran.txt", "${name}: " + title + "|\\n");
      expect(title).not.toBe("fails");
    });
});
`,
    );
  testFile("a", ["shared", "shared too", "ends in a space ", "a (b|c)* #1"]);
  testFile("b", ["shared", "other", "fails"]);
  writeFileSync(
    join(dir, "vitest.config.mjs"),
    `import LikelyFirst from ${JSON.stringify(resolve("stryker/likely-first.mjs"))};
export default { test: { globals: true, sequence: { sequencer: LikelyFirst } } };
`,
  );
  writeFileSync(join(dir, "driver.mjs"), DRIVER);
  const run = spawnSync("node", ["driver.mjs"], {
    cwd: dir,
    env: {
      ...process.env,
      BASE: resolve("stryker/base.mjs"),
      FILTERS: JSON.stringify(filters.map((f) => f ?? null)),
    },
    encoding: "utf8",
  });
  expect(run.status, run.stdout + run.stderr).toBe(0);
  return JSON.parse(readFileSync(join(dir, "out.json"), "utf8")) as {
    status: string;
    ran: string[];
    pattern: string;
  }[];
}

describe("the mutation runs' test runner", () => {
  it("runs a mutant's own tests in each file, and every test for a mutant without a list", () => {
    const [some, failing, every] = drive([
      [
        "tests/a.test.js#suite > shared",
        // Stryker trims the name.
        "tests/a.test.js#suite > ends in a space",
        "tests/a.test.js#suite > a (b|c)* #1",
        "tests/b.test.js#suite > other",
      ],
      ["tests/b.test.js#suite > fails"],
      undefined,
    ]);
    // Not b's "shared", which has the name of a test asked for in a, nor
    // a's "shared too", which starts with one.
    expect(some).toEqual({
      status: "survived",
      ran: [
        "a: a (b|c)* #1|",
        "a: ends in a space |",
        "a: shared|",
        "b: other|",
      ],
      // The one pattern of every name, which each worker would compile.
      pattern: "undefined",
    });
    expect(failing).toMatchObject({ status: "killed", ran: ["b: fails|"] });
    // b is first, as it just failed, and its failure ends the run.
    expect(every).toMatchObject({
      status: "killed",
      ran: ["b: fails|", "b: other|", "b: shared|"],
    });
  }, 60_000);
});
