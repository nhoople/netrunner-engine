/**
 * The text log's guard (TL-log-off).
 *
 * `log(state, message)` in src/state/setupAndEnd/createGame.ts is the one
 * writer of `state.log`, and it writes nothing when the game's config turns
 * the log off (`config.log === false`). That switch is safe only if no engine
 * code reads the log, so a game plays the same with it on or off: only the
 * command-line tool (src/cli.ts) prints it. No CR rule governs a log.
 *
 * The scan is type-aware (tests/state/log-access.ts says what it sees).
 * `scanLogAccess` with a path checks a fixture instead, so the test shows the
 * scanner sees each kind of access.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, scanLogAccess, type LogAccess } from "./log-access.js";

const where = (a: LogAccess) =>
  `${a.file}:${a.line}${a.inFunction ? ` (in ${a.inFunction})` : ""}`;

const WRITER = (a: LogAccess) =>
  a.file === "src/state/setupAndEnd/createGame.ts" && a.inFunction === "log";

describe("the text log (TL-log-off)", () => {
  const accesses = scanLogAccess();

  it("only log() writes state.log", () => {
    const writes = accesses.filter((a) => a.kind === "write");
    // The one writer exists, so the scan sees writes at all.
    expect(writes.filter(WRITER)).toHaveLength(1);
    expect(
      writes.filter((a) => !WRITER(a)).map(where),
      "write the log through log(state, message) in src/state/setupAndEnd/createGame.ts",
    ).toEqual([]);
  });

  it("no engine code but the command-line tool reads the log", () => {
    const reads = accesses.filter((a) => a.kind === "read");
    // The command-line tool prints it, so the scan sees reads at all.
    expect(reads.some((a) => a.file === "src/cli.ts")).toBe(true);
    expect(
      reads.filter((a) => a.file !== "src/cli.ts").map(where),
      "no rule may read the text log: the playouts and the game host turn it off (config.log)",
    ).toEqual([]);
  });

  // It reads all of src/ (1.4 to 2.6 s on an idle machine, 2026-12-10), so a
  // loaded machine can pass vitest's 5 s default (TL-test-speed).
  it(
    "the scanner sees each way of writing or reading the log",
    { timeout: 30_000 },
    () => {
      const sample = "tests/fixtures/log-access-sample.ts";
      const marked = readFileSync(join(ROOT, sample), "utf8")
        .split("\n")
        .flatMap((text, i) => {
          const kind = /\/\/ (write|read)$/.exec(text)?.[1];
          return kind ? [`${i + 1} ${kind}`] : [];
        });
      expect(marked.length).toBeGreaterThan(0);
      expect(
        scanLogAccess({ path: sample }).map((a) => `${a.line} ${a.kind}`),
        `${sample} marks each line with what it does`,
      ).toEqual(marked);
    },
  );
});
