/**
 * The Stryker plugin that ignores a plain log line's mutants
 * (stryker/log-lines.mjs), run on small sources through Stryker's own
 * instrumenter, which places the mutants. Each source says which of its
 * mutants must stay live, so the plugin can hide nothing but the log line.
 */
import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { Instrumenter } from "@stryker-mutator/instrumenter";
import { afterAll, describe, expect, it, vi } from "vitest";
import { strykerConfig } from "../../stryker/base.mjs";
import { mutantSpans } from "../../stryker/baseline-costs.mjs";
import {
  LOG_LINE_REASON,
  logLines,
  strykerPlugins,
} from "../../stryker/log-lines.mjs";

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

const IMPORTS = `import { log } from "../setupAndEnd/createGame.js";
import { openCardName } from "../visibility/seatVisibility.js";
import { countersOn, placeCounters } from "../counters/counters.js";
`;

/** The mutants Stryker would run in `body`, as `mutator: replacement`, and how many it ignores. */
async function mutants(body: string, imports = IMPORTS) {
  const { mutants: all } = await new Instrumenter(logger as never).instrument(
    [
      {
        name: resolve("src/state/rez/sample.ts"),
        content: `${imports}export function f(state, card, ids, n) {\n${body}\n}\n`,
        mutate: true,
      },
    ],
    {
      plugins: null,
      excludedMutations: [],
      ignorers: [logLines as never],
      noHeader: false,
      legacyDecorators: true,
    },
  );
  const ignored = all.filter((m) => m.status === "Ignored");
  for (const m of ignored) expect(m.statusReason).toBe(LOG_LINE_REASON);
  // Emptying `f` itself, which every sample has.
  const own = (m: (typeof all)[number]) =>
    m.mutatorName === "BlockStatement" &&
    m.location.start.line === imports.split("\n").length - 1;
  return {
    live: all
      .filter((m) => m.status !== "Ignored" && !own(m))
      .map((m) => `${m.mutatorName}: ${m.replacement.replace(/\s+/g, " ")}`),
    ignored: ignored.length,
  };
}

describe("a plain log line", () => {
  it.each([
    ["text alone", 'log(state, "Runner jacks out.");'],
    [
      "text built from the state",
      'log(state, `${card?.title ?? "a card"}: ${n > 1 ? n - 1 : "no"} left`);',
    ],
    ["a line made earlier", "log(state, card.logLine);"],
    [
      "a list",
      'log(state, ids.map((id) => state.cards[id]!.title).join(", "));',
    ],
    ["a seat's name for a card", 'log(state, openCardName(state, n, "corp"));'],
    [
      "how many counters a card hosts",
      'log(state, `${card.title} → ${countersOn(state, card.id, "power")}.`);',
    ],
    [
      "a comment inside the call",
      "log(\n  state,\n  // which card\n  `${card.title} is rezzed`,\n);",
    ],
  ])("has no live mutant: %s", async (_, line) => {
    const { live, ignored } = await mutants(`n = state.x;\n${line}`);
    expect(live).toEqual([]);
    expect(ignored).toBeGreaterThan(0);
  });

  it("is known by what it imports, under any name", async () => {
    const { live } = await mutants(
      'say(state, "text");',
      'import { log as say } from "../setupAndEnd/createGame.js";\n',
    );
    expect(live).toEqual([]);
  });
});

describe("the code around a log line is still mutated", () => {
  it("a branch's condition, though not emptying a block of log lines alone", async () => {
    const block = await mutants('if (n > 1) { log(state, "a"); }');
    const bare = await mutants('if (n > 1) log(state, "a");');
    for (const { live } of [block, bare])
      expect(live).toEqual([
        "ConditionalExpression: true",
        "ConditionalExpression: false",
        "EqualityOperator: n >= 1",
        "EqualityOperator: n <= 1",
      ]);
  });

  it("the other statements of its block, and emptying that block", async () => {
    const { live } = await mutants(
      'if (n) { log(state, "a"); state.credits = n + 1; }',
    );
    expect(live).toContain("BlockStatement: {}");
    expect(live).toContain("ArithmeticOperator: n - 1");
    expect(live.filter((m) => m.startsWith("StringLiteral"))).toEqual([]);
  });

  it("a value worked out before the call", async () => {
    const { live } = await mutants(
      'const line = "a" + n;\nlog(state, line);\nreturn line;',
    );
    expect(live).toContain('StringLiteral: ""');
  });
});

describe("a log line that also does work is still mutated", () => {
  it.each([
    ["an assignment", 'log(state, "a" + (state.credits = n));'],
    ["a count", 'log(state, "a" + state.credits++);'],
    ["a delete", 'log(state, "a" + delete state.run);'],
    ["a new object", 'log(state, "a" + new Thing(n));'],
    ["another engine function", 'log(state, "a" + spend(state, n));'],
    [
      "a function from the same file as the counter count",
      'log(state, "a" + placeCounters(state, n, "power", 1));',
    ],
    ["a function held by a value", 'log(state, "a" + card.spend(n));'],
    ["a method that changes a list", 'log(state, "a" + ids.pop());'],
    ["a method named by a value", 'log(state, "a" + card[n]());'],
    ["a function handed to map", 'log(state, "a" + ids.map(spend));'],
    ["a function handed to replace", 'log(state, "a".replace("a", spend));'],
    [
      "work inside map",
      'log(state, "a" + ids.map((id) => spend(state, id)).join());',
    ],
    [
      "statements inside map",
      'log(state, "a" + ids.map((id) => { return id; }));',
    ],
    ["work in the first argument", 'log(spend(state), "a");'],
  ])("%s", async (_, line) => {
    const { live, ignored } = await mutants(line);
    expect(ignored).toBe(0);
    expect(live).toContain('StringLiteral: ""');
  });

  it("a call whose result is used, or with more arguments", async () => {
    expect((await mutants('return log(state, "a");')).ignored).toBe(0);
    expect((await mutants('log(state, "a", n);')).ignored).toBe(0);
  });
});

describe("another function named log is still mutated", () => {
  it.each([
    ["its own", "const log = (a, b) => a.push(b);\n"],
    ["another file's", 'import { log } from "./createGame.js";\n'],
    [
      "another export of that file",
      'import { newGame as log } from "../setupAndEnd/createGame.js";\n',
    ],
  ])("%s", async (_, imports) => {
    const { live, ignored } = await mutants('log(state, "a");', imports);
    expect(ignored).toBe(0);
    expect(live).toContain('StringLiteral: ""');
  });

  it("a local one that hides the import", async () => {
    const { ignored } = await mutants(
      'const log = state.write;\nlog(state, "a");',
    );
    expect(ignored).toBe(0);
  });
});

describe("the plugin is on", () => {
  // strykerConfig names its run there.
  vi.stubEnv("STRYKER_AREA", process.env.STRYKER_AREA);
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("in the settings every Stryker run shares, by a path and name that load", async () => {
    const { plugins, ignorers } = strykerConfig("pr", []);
    const own = plugins.filter((p) => p.endsWith("/log-lines.mjs"));
    expect(own).toHaveLength(1);
    expect(isAbsolute(own[0]!)).toBe(true);
    const loaded = (await import(own[0]!)) as {
      strykerPlugins: typeof strykerPlugins;
    };
    expect(loaded.strykerPlugins.map(({ kind, name }) => [kind, name])).toEqual(
      ignorers.map((name) => ["Ignore", name]),
    );
  });

  it("in the mutants the cost table prices", async () => {
    const file = "src/state/setupAndEnd/setupGame.ts";
    const lines = readFileSync(file, "utf8").split("\n");
    const logLine = lines.findIndex((l) => /^ *log\(state, .+\);$/.test(l)) + 1;
    expect(logLine).toBeGreaterThan(0);
    const spans = (await mutantSpans([file]))[file]!;
    expect(spans.length).toBeGreaterThan(0);
    expect(
      spans.filter(({ span }) => span[0] === logLine && span[1] === logLine),
    ).toEqual([]);
  });
});
