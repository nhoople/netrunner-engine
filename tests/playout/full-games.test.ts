/**
 * Playouts played to the end (TL-full-games): the weekly run
 * (.github/workflows/full-games.yml, scripts/full-games.ts) plays every
 * format until the game ends or `FULL_GAME_STEPS`, and reports how many
 * finish, how they were won (CR 1.7) and the rule breaks after step 200 by
 * area. The 200-step runs and their known-failure lists stay as they were.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { areaTagger, failureShape } from "../known-failures/known-failures.js";
import {
  breaksAfter200,
  FULL_GAME_STEPS,
  fullGameReport,
  winCondition,
} from "./full-games.js";
import {
  FORMATS,
  PLAYOUT_STEPS,
  playout,
  readWeeklySeeds,
  type PlayoutResult,
  type SeedEntry,
} from "./harness.js";

const result = (
  seed: number,
  over: Partial<PlayoutResult> = {},
): PlayoutResult => ({
  format: "startup",
  seed,
  steps: 300,
  finished: true,
  winReason: "runner_agenda",
  failures: [],
  ...over,
});

const entry = (code: string, detail: string, area?: string): SeedEntry => ({
  format: "startup",
  deckSeed: 1,
  step: 10,
  code,
  recorded: "2026-12-02",
  detail,
  ...(area === undefined ? {} : { area }),
});

function runScript(script: string, ...args: string[]) {
  return spawnSync(
    process.execPath,
    ["--import", "tsx", `scripts/${script}`, ...args],
    { encoding: "utf8", timeout: 60_000 },
  );
}

describe("playouts played to the end", () => {
  it("a full-game playout stops at the game's end and records how it was won", () => {
    // Learn to play starter seed 6 runs past the 200-step budget and ends
    // with the Runner flatlined at step 225.
    const full = playout("learn_to_play_starter", 6, FULL_GAME_STEPS);
    const moved =
      "this seed's game changed with the engine: pick a Learn to play seed that ends after step 200 (npm run playouts:full -- --formats learn_to_play_starter --seeds 10)";
    expect(full.steps, moved).toBeGreaterThan(PLAYOUT_STEPS);
    expect(full.steps).toBeLessThan(FULL_GAME_STEPS);
    expect(full.finished).toBe(true);
    expect(full.winReason, moved).toBe("flatline");
    expect(winCondition(full.winReason)).toBe("flatline");
  }, 120_000);

  it("groups each win reason the engine records under its CR 1.7 win condition", () => {
    expect(winCondition("corp_agenda")).toBe("agenda points");
    expect(winCondition("runner_agenda")).toBe("agenda points");
    expect(winCondition("flatline")).toBe("flatline");
    expect(winCondition("empty_rd")).toBe("empty R&D");
    expect(winCondition("corp_alternate")).toBe("other");
    expect(winCondition("runner_alternate")).toBe("other");
    expect(winCondition("draw")).toBe("other");
    expect(winCondition(null)).toBeNull();
  });

  it("counts only failures at step 200 or later as breaks after step 200, each with its area", () => {
    const breaks = breaksAfter200(
      [
        result(1, {
          failures: [
            { code: "NO_ZONE", step: PLAYOUT_STEPS - 1, detail: "before" },
            { code: "NEGATIVE_CREDITS", step: PLAYOUT_STEPS, detail: "at" },
            { code: "REFUSED", step: 900, detail: "after" },
          ],
        }),
      ],
      (code) => (code === "REFUSED" ? "area 11" : null),
    );
    expect(breaks.map((b) => [b.code, b.step, b.area])).toEqual([
      ["NEGATIVE_CREDITS", PLAYOUT_STEPS, null],
      ["REFUSED", 900, "area 11"],
    ]);
  });

  it("tags a break with the area of a known failure of the same shape, and with none when unknown or ambiguous", () => {
    const known = [
      entry(
        "NO_ZONE",
        "runner:carmen:15 (Carmen) is in runner:stack and in no zone list",
        "area 13",
      ),
      entry(
        "NO_ZONE",
        "runner:all-nighter:0 (All-nighter) is in runner:installed and in no zone list",
        "area 6",
      ),
      entry("NEGATIVE_CREDITS", "runner has -1 credits", "area 15"),
      entry("NEGATIVE_CREDITS", "corp has -2 credits", "area 9"),
      entry("NEGATIVE_CREDITS", "corp has -5 credits", "area 15"),
    ];
    const tag = areaTagger(known);
    // Another card, one level of parentheses in its title: still area 13.
    expect(
      tag(
        "NO_ZONE",
        "runner:masterwork-v37:17 (Masterwork (v37)) is in runner:stack and in no zone list",
      ),
    ).toBe("area 13");
    expect(
      tag(
        "NO_ZONE",
        "runner:dmz:3 (DMZ) is in runner:installed and in no zone list",
      ),
    ).toBe("area 6");
    expect(tag("NEGATIVE_CREDITS", "runner has -4 credits")).toBe("area 15");
    // Two areas for one shape: a person decides.
    expect(tag("NEGATIVE_CREDITS", "corp has -1 credits")).toBeNull();
    expect(tag("CRASH", "something new")).toBeNull();
    expect(
      failureShape(
        "ENCOUNTER_ICE_MISMATCH",
        "encountering corp:mind-game:18 but the ice at position null of remote-2 is none",
      ),
    ).toBe(
      "ENCOUNTER_ICE_MISMATCH encountering <card> but the ice at position null of <server> is none",
    );
  });

  it("reports the finish rate, the win conditions and the breaks after step 200 by area", () => {
    const report = fullGameReport(
      [
        result(1, { steps: 250, winReason: "flatline" }),
        result(2, { steps: 450, winReason: "corp_agenda" }),
        result(3, {
          steps: FULL_GAME_STEPS,
          finished: false,
          winReason: null,
          failures: [{ code: "NO_ZONE", step: 700, detail: "x" }],
        }),
        result(4, {
          steps: 812,
          finished: false,
          winReason: null,
          failures: [{ code: "REFUSED", step: 811, detail: "y" }],
        }),
        result(1, { format: "core", winReason: "empty_rd" }),
        result(2, { format: "core", winReason: null }),
      ],
      FULL_GAME_STEPS,
      (code) => (code === "REFUSED" ? "area 11" : null),
    );
    expect(report).toContain(
      "6 playouts played to the end, with a safety cap of 2000 steps: 4 finished (67%).",
    );
    // startup: 4 played, 2 finished, median of 250 and 450, one stopped by
    // a REFUSED, one reached the cap.
    expect(report).toContain("| startup | 4 | 2 | 50% | 350 | 450 | 1 | 1 |");
    expect(report).toContain("| core | 2 | 2 | 100% | 300 | 300 | 0 | 0 |");
    // agenda points | flatline | empty R&D | other
    expect(report).toContain("| startup | 1 | 1 | 0 | 0 |");
    expect(report).toContain("| core | 0 | 0 | 1 | 0 |");
    expect(report).toContain(
      "1 finished game(s) have no win reason recorded, so no column counts them: core 2.",
    );
    expect(report).toContain(
      "| area 11 | `REFUSED y` | 1 | startup 4: REFUSED@811 |",
    );
    expect(report).toContain(
      "| no area yet | `NO_ZONE x` | 1 | startup 3: NO_ZONE@700 |",
    );
    // Run order: area 11 before the untagged row.
    expect(report.indexOf("| area 11 |")).toBeLessThan(
      report.indexOf("| no area yet |"),
    );
  });

  it("the weekly known-failure list still records 200-step playouts only", () => {
    const weekly = readWeeklySeeds();
    expect(weekly.steps).toBe(PLAYOUT_STEPS);
    expect(weekly.entries.filter((e) => e.step >= PLAYOUT_STEPS)).toEqual([]);
    // Neither writer takes a longer playout, and the full-game script
    // writes no fixture at all. `--jobs 0` makes a script that let the flag
    // through stop before it plays or writes anything.
    for (const flag of ["--write-weekly", "--write"]) {
      const run = runScript(
        "playouts.ts",
        "--steps",
        "2000",
        flag,
        "--jobs",
        "0",
      );
      expect(run.status, run.stderr).not.toBe(0);
      expect(run.stderr).toContain(
        `${flag} records ${PLAYOUT_STEPS}-step playouts only`,
      );
      const full = runScript("full-games.ts", flag, "--jobs", "0");
      expect(full.status, full.stderr).not.toBe(0);
      expect(full.stderr).toContain(`${flag} is for the 200-step runs`);
    }
  }, 120_000);

  it("plays every format in the full-game workflow's matrix", () => {
    const yml = readFileSync(".github/workflows/full-games.yml", "utf8");
    const matrix = /format:\n((?:\s+- \S+\n)+)/.exec(yml)?.[1] ?? "";
    expect(
      matrix
        .split("\n")
        .filter(Boolean)
        .map((l) => l.trim().slice(2)),
    ).toEqual([...FORMATS]);
  });
});
