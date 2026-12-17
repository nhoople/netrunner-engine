/**
 * Playouts played to the end (TL-full-games): the weekly run
 * (.github/workflows/full-games.yml, scripts/full-games.ts) plays every
 * format until the game ends or `FULL_GAME_STEPS`, and reports how many
 * finish, how they were won (CR 1.7) and the rule breaks after step 200 by
 * area. The 200-step runs and their known-failure lists stay as they were.
 *
 * TL-full-games-known: those breaks are kept as a known list
 * (tests/fixtures/playout-seeds-full-games.json), and the report splits
 * each week's breaks into new, already known, and no longer happening.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AREA_RULES,
  areaTagger,
  failureShape,
} from "../known-failures/known-failures.js";
import {
  breaksAfter200,
  FULL_GAME_STEPS,
  fullGameCheck,
  fullGameReport,
  newBreaksMarker,
  winCondition,
  writeKnownList,
} from "./full-games.js";
import {
  FULL_GAME_FORMATS,
  PLAYOUT_STEPS,
  playout,
  readFullGameSeeds,
  readSeeds,
  readWeeklySeeds,
  type PlayoutResult,
  type SeedEntry,
  type SeedsFile,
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

/** A known list at the full-game cap. */
const knownList = (...entries: SeedEntry[]): SeedsFile => ({
  steps: FULL_GAME_STEPS,
  entries,
});

const known = (
  seed: number,
  code: string,
  over: Partial<SeedEntry> = {},
): SeedEntry => ({
  ...entry(code, "known detail", "area 13"),
  deckSeed: seed,
  step: 400,
  recorded: "2026-12-01",
  ...over,
});

const noTag = () => null;

function runScript(script: string, ...args: string[]) {
  return spawnSync(
    process.execPath,
    ["--import", "tsx", `scripts/${script}`, ...args],
    { encoding: "utf8", timeout: 60_000 },
  );
}

describe("playouts played to the end", () => {
  it("a full-game playout stops at the game's end and records how it was won", () => {
    // Learn to play starter seed 9 runs past the 200-step budget and ends
    // with the Runner flatlined at step 474.
    const full = playout("learn_to_play_starter", 9, FULL_GAME_STEPS);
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
      knownList(),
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
    expect(report).toContain("#### New this week (2)");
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
    ).toEqual([...FULL_GAME_FORMATS]);
  });
});

describe("the full-game known list", () => {
  const breakAt = (seed: number, code: string, step = 500) =>
    result(seed, {
      steps: step + 1,
      finished: false,
      winReason: null,
      failures: [{ code, step, detail: `${code} detail` }],
    });

  it("a full-game break already on the known list is not reported as new", () => {
    const results = [breakAt(1, "NO_ZONE"), breakAt(2, "REFUSED")];
    const list = knownList(known(1, "NO_ZONE"));
    const check = fullGameCheck(results, list, FULL_GAME_STEPS, noTag);
    expect(check.known.map((b) => [b.seed, b.code])).toEqual([[1, "NO_ZONE"]]);
    expect(check.fresh.map((b) => [b.seed, b.code])).toEqual([[2, "REFUSED"]]);
    // Matched on format, seed and code: the step may move.
    expect(
      fullGameCheck([breakAt(1, "NO_ZONE", 900)], list, FULL_GAME_STEPS, noTag)
        .fresh,
    ).toEqual([]);
    // The same code in another seed or format is new.
    expect(
      fullGameCheck(
        [breakAt(3, "NO_ZONE"), { ...breakAt(1, "NO_ZONE"), format: "core" }],
        list,
        FULL_GAME_STEPS,
        noTag,
      ).fresh.map((b) => `${b.format} ${b.seed}`),
    ).toEqual(["startup 3", "core 1"]);
    const report = fullGameReport(results, FULL_GAME_STEPS, noTag, list);
    expect(report).toContain("#### New this week (1)");
    expect(report).toContain("#### Already known (1)");
    expect(report).toContain(
      "**New this week: 1 break(s) after step 200 not on the full-game known list**, and 1 already known (the list has 1 entries).",
    );
  });

  it("a known full-game break that no longer happens is listed as gone", () => {
    const list = knownList(
      known(1, "NO_ZONE"),
      known(2, "REFUSED", { area: "area 11" }),
      // Not played this run: not judged.
      known(9, "NO_ZONE"),
    );
    const results = [
      result(1, { steps: 700, winReason: "flatline" }),
      breakAt(2, "REFUSED"),
    ];
    const check = fullGameCheck(results, list, FULL_GAME_STEPS, noTag);
    expect(check.gone.map((e) => `${e.deckSeed} ${e.code}`)).toEqual([
      "1 NO_ZONE",
    ]);
    const report = fullGameReport(results, FULL_GAME_STEPS, noTag, list);
    expect(report).toContain("#### Known but no longer happening (1)");
    expect(report).toContain(
      "| area 13 | startup 1: NO_ZONE | 2026-12-01 | finished at step 700 |",
    );
    // A run at another cap may stop short of a break: it judges none gone.
    expect(fullGameCheck(results, list, 500, noTag).gone).toEqual([]);
    expect(fullGameReport(results, 500, noTag, list)).toContain(
      "Not judged: this run's cap is 500 steps and the known list was recorded at 2000.",
    );
  });

  it("says in one line when nothing is new, and the report's marker names the new breaks for /sync", () => {
    const list = knownList(known(1, "NO_ZONE"));
    const quiet = fullGameReport(
      [breakAt(1, "NO_ZONE")],
      FULL_GAME_STEPS,
      noTag,
      list,
    );
    expect(quiet.split("\n")[0]).toBe("<!-- full-games-known: new= -->");
    expect(quiet).toContain(
      "**Nothing new this week.** 1 break(s) after step 200, all on the full-game known list (1 entries).",
    );
    const loud = fullGameReport(
      [breakAt(1, "NO_ZONE"), breakAt(2, "REFUSED"), breakAt(3, "CRASH")],
      FULL_GAME_STEPS,
      noTag,
      list,
    );
    expect(loud.split("\n")[0]).toBe(
      "<!-- full-games-known: new=startup#2#REFUSED,startup#3#CRASH -->",
    );
    expect(newBreaksMarker([])).toBe("<!-- full-games-known: new= -->");
  });

  it("the known list's writer keeps each entry's date and area, tags a new one, drops a gone one, and leaves seeds it did not play", () => {
    const list = knownList(
      known(1, "NO_ZONE"),
      known(2, "REFUSED", { area: "area 11" }),
      known(9, "NEGATIVE_CREDITS", { area: "area 15" }),
    );
    const written = writeKnownList(
      [
        breakAt(1, "NO_ZONE", 650),
        result(2, { steps: 300 }),
        breakAt(3, "CRASH"),
        breakAt(4, "MULTIPLE_ZONES"),
      ],
      list,
      FULL_GAME_STEPS,
      "2026-12-09",
      (code) => (code === "CRASH" ? "area 14" : null),
    );
    expect(written.steps).toBe(FULL_GAME_STEPS);
    expect(
      written.entries.map((e) => [
        e.deckSeed,
        e.code,
        e.step,
        e.recorded,
        e.area,
      ]),
    ).toEqual([
      // Still happens, at another step: its date and area stay.
      [1, "NO_ZONE", 650, "2026-12-01", "area 13"],
      // Seed 2 played and did not break: dropped.
      [3, "CRASH", 500, "2026-12-09", "area 14"],
      // The tagger knows no area: left for a person (known-failures fails).
      [4, "MULTIPLE_ZONES", 500, "2026-12-09", undefined],
      // Seed 9 not played: kept.
      [9, "NEGATIVE_CREDITS", 400, "2026-12-01", "area 15"],
    ]);
    // A failure before step 200 is the 200-step lists', not this one's.
    expect(
      writeKnownList(
        [breakAt(5, "NO_ZONE", PLAYOUT_STEPS - 1)],
        knownList(),
        FULL_GAME_STEPS,
        "2026-12-09",
        noTag,
      ).entries,
    ).toEqual([]);
    expect(() =>
      writeKnownList([], list, PLAYOUT_STEPS, "2026-12-09", noTag),
    ).toThrow("--write-known records 2000-step full games only");
  });

  it("the known list records full games only, every entry after step 200 and tagged", () => {
    const list = readFullGameSeeds();
    expect(list.steps).toBe(FULL_GAME_STEPS);
    expect(list.entries.filter((e) => e.step < PLAYOUT_STEPS)).toEqual([]);
    const keys = list.entries.map((e) => `${e.format}#${e.deckSeed}#${e.code}`);
    expect(new Set(keys).size).toBe(keys.length);
    // The script refuses a write at another cap before it plays anything.
    const run = runScript(
      "full-games.ts",
      "--steps",
      "200",
      "--write-known",
      "--jobs",
      "0",
    );
    expect(run.status, run.stderr).not.toBe(0);
    expect(run.stderr).toContain(
      "--write-known records 2000-step full games only",
    );
  }, 60_000);

  it("tags the shapes the first full-game run left untagged as the CR audit filed them, less those its fixes removed", () => {
    // Run 47009135101 (issue #1133); the findings rows whose source is the
    // TL-full-games run (meta #523). Only the 200-step lists teach this
    // tagger, so the rules do the tagging, not the full-game list itself.
    const tag = areaTagger([
      ...readSeeds().entries,
      ...readWeeklySeeds().entries,
    ]);
    // The four run shapes were filed to area 14. Area 14 is done, so they
    // moved: the run's position to cut B, the legal-move list to area 11.
    // Cut B is done (cut B5), and its 1,800-game full run hit neither of the
    // run's-position shapes, so a new one goes to area 11.
    // The two "install+rez" refusals were filed to area 5. Slice 5d made
    // that install go through the procedure, so neither message exists
    // any more and area 5 is done: they left this list. The "Ice is
    // already rezzed" refusal of a choose_option (area 7) came from the
    // placeholder ice rez in chooseOption.ts, which slice 7b (#1168) made a
    // real rez_card_resolve; the message is now the rez action's only, and
    // area 7 is done. The three hosting shapes (HOST_NOT_IN_PLAY,
    // OFF_BOARD_HOSTED) were filed to cut B; cut B4 ended hosting on every
    // move and trashes a gone host's cards before priority, so they left.
    const filed: [string, string, string][] = [
      [
        "CRASH",
        "checkInvariants at run.approachPaw: Cannot read properties of undefined (reading 'ice')",
        "area 11",
      ],
      [
        "ENCOUNTER_ICE_MISMATCH",
        "encountering corp:doomscroll:8 but the ice at position 2 of archives is corp:ping:26",
        "area 11",
      ],
      ["NO_LEGAL_ACTION", "at run.resolveSub", "area 11"],
      [
        "REFUSED",
        "use_paid_ability at run.encounterPaw: Ability not usable in encounter_paw.",
        "area 11",
      ],
      [
        "REFUSED",
        "choose_option at runner.takeAction: Insufficient credits for install cost.",
        "area 11",
      ],
      ["NO_LEGAL_ACTION", "at corp.takeAction", "area 11"],
      ["NO_LEGAL_ACTION", "at runner.takeAction", "area 11"],
      [
        "REFUSED",
        "choose_option at runner.discard: Not in discard step.",
        "area 11",
      ],
      [
        "REFUSED",
        "basic_trash_resource at corp.takeAction: Cannot trash this resource while another resource is installed.",
        "area 15",
      ],
      // Cut B5's full run, eternal 157: 419's "expose unless the Corp pays".
      [
        "REFUSED",
        "choose_option at corp.actionPaw: Corp cannot pay 1¢.",
        "area 15",
      ],
    ];
    expect(filed.map(([code, detail]) => tag(code, detail))).toEqual(
      filed.map(([, , area]) => area),
    );
  });

  it("the 200-step lists' tags still decide every shape they hold: no rule overrides a hand-made tag", () => {
    const entries = [...readSeeds().entries, ...readWeeklySeeds().entries];
    const learned = areaTagger(entries, []);
    const withRules = areaTagger(entries);
    for (const e of entries)
      expect(withRules(e.code, e.detail), `${e.format} ${e.deckSeed}`).toBe(
        learned(e.code, e.detail),
      );
    // And no rule disagrees with a hand-made tag on a shape both cover.
    for (const e of entries) {
      if (e.area === undefined) continue;
      const rule = AREA_RULES.find((r) =>
        r.shape.test(failureShape(e.code, e.detail)),
      );
      if (rule)
        expect(rule.area, `${e.format} ${e.deckSeed}: ${rule.why}`).toBe(
          e.area,
        );
    }
  });
});
