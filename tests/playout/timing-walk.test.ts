/**
 * The timing walk (CR audit tool 1.15): what it catches, on made-up walks
 * and a played run. What is checked is in tests/playout/timing-walk.ts.
 *
 * The walk over every seeded playout is split by format so CI's test shards
 * share it: tests/playout/timing-walk-<group>.test.ts, with the baseline
 * `tests/baselines/timing-walk.json` handled in tests/playout/timing-walk-suite.ts.
 * This file checks that the groups cover every format once and that every
 * baseline entry names its formats and has a dated reason.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  queryLegality,
} from "../../src/index.js";
import { createInitialState } from "../../src/state/setupAndEnd/createGame.js";
import type { Action } from "../../src/state/types/actions.js";
import type { GameState } from "../../src/state/types/game.js";
import { enterStep } from "../../src/timing/machine.js";
import type { StepRecord } from "../../src/debug/stepHook.js";
import { ROOT } from "../cr-citations/cr-citations.js";
import { FORMATS } from "./harness.js";
import { newRemote, putCard } from "../helpers/setup.js";
import {
  drive,
  fresh,
  installIce,
  runnerTurn,
  toHand,
} from "../rulings/rulings-helpers.js";
import {
  WalkRecorder,
  Walker,
  bodyRule,
  buildChartModel,
  type ChartModel,
} from "./timing-walk.js";
import {
  TIMING_WALK_GROUPS,
  readTimingWalkBaseline,
} from "./timing-walk-suite.js";

let model: ChartModel;

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
  model = buildChartModel();
});

describe("the timing walk's split by format and its baseline (CR audit tool 1.15)", () => {
  it("walks every format in exactly one tests/playout/timing-walk-<group>.test.ts", () => {
    const formats = Object.values(TIMING_WALK_GROUPS).flat();
    expect([...formats].sort()).toEqual([...FORMATS].sort());
    for (const group of Object.keys(TIMING_WALK_GROUPS))
      expect(
        existsSync(join(ROOT, `tests/playout/timing-walk-${group}.test.ts`)),
        group,
      ).toBe(true);
  });

  it("records each baseline failure with the formats that show it and a dated reason, and unwalked lines and jumps for every format", () => {
    const baseline = readTimingWalkBaseline();
    const errors: string[] = [];
    for (const lines of Object.values(baseline.areas)) {
      for (const entries of Object.values(lines)) {
        for (const [key, entry] of Object.entries(entries)) {
          if (
            entry.formats.length === 0 ||
            !entry.formats.every((f) =>
              (FORMATS as readonly string[]).includes(f),
            )
          )
            errors.push(`${key} needs the formats that show it`);
          if (
            !entry.reason.trim() ||
            !/^\d{4}-\d{2}-\d{2}$/.test(entry.recorded)
          )
            errors.push(`${key} needs a dated reason`);
        }
      }
    }
    expect(errors).toEqual([]);
    expect(Object.keys(baseline.unwalked).sort()).toEqual([...FORMATS].sort());
    // `jumps`: the moves off the chart that the end of the run (CR 6.1.4,
    // 6.1.5) or an ability (CR 6.1.3) made, which each format's file checks.
    expect(Object.keys(baseline.jumps).sort()).toEqual([...FORMATS].sort());
  });
});

// ---------------------------------------------------------------- the checks

function record(key: string, previousKey: string, inRun = false): StepRecord {
  return { token: 1, key, previousKey, inRun, endedTheRun: false };
}

/** Walks `keys` in order, with a stop at each key in `stops`. */
function walk(keys: string[], stops: string[] = keys): string[] {
  const walker = new Walker(model);
  if (!keys[0]!.startsWith("corp.gainClicks")) walker.resumeAt(keys[0]!);
  let previous = keys[0]!;
  for (const key of keys) {
    walker.enter(
      record(
        key,
        previous,
        key.startsWith("run.") || key.startsWith("breach."),
      ),
      { type: "pass_window" },
    );
    if (stops.includes(key)) {
      // A stop with a priority window open on the step.
      walker.stop({
        timingKey: key,
        pendingChoice: null,
        priorityStack: [{ stepKey: key }],
      } as unknown as GameState);
    }
    previous = key;
  }
  walker.finish();
  return [...walker.failures.keys()];
}

/** A Corp turn parked on `key` with its priority window open. */
function parked(key: string, arrange: (state: GameState) => void): GameState {
  const state = createInitialState();
  state.activeSide = "corp";
  state.corp.clicks = 0;
  state.priorityStack = [];
  arrange(state);
  enterStep(state, key);
  return state;
}

describe("what the timing walk catches", () => {
  it("maps each chart line to the rule in chapters 5 to 7 it restates", () => {
    expect(bodyRule("11.2_2_b_ii")).toBe("5.6.2b");
    expect(bodyRule("11.3_1_e")).toBe("5.7.1e");
    expect(bodyRule("11.4_4_g")).toBe("6.9.4g");
    expect(bodyRule("11.5_4_a")).toBe("7.3.4");
    expect(bodyRule("11.6_3")).toBe("7.2.3");
  });

  it("passes the Corp's draw phase in chart order (CR 5.6.1)", () => {
    expect(
      walk([
        "corp.gainClicks",
        "corp.drawPaw",
        "corp.recurring",
        "corp.turnBegins",
        "corp.mandatoryDraw",
        "corp.actionPaw",
      ]),
    ).toEqual([]);
  });

  it("fails a skipped paid ability window (CR 5.6.1b)", () => {
    expect(
      walk(["corp.gainClicks", "corp.recurring", "corp.turnBegins"]),
    ).toEqual([
      "11.2_1_c entered from 11.2_1_a by pass_window; the chart goes to 11.2_1_b",
    ]);
  });

  it("fails a paid ability window the engine leaves without giving a player priority (CR 9.2.7a)", () => {
    expect(
      walk(
        ["corp.gainClicks", "corp.drawPaw", "corp.recurring"],
        ["corp.gainClicks"],
      ),
    ).toEqual(["11.2_1_b left corp.drawPaw with no player given priority"]);
  });

  it("lets a run with no ice go from the Initiation Phase to the Movement Phase's paid ability window (CR 6.9.1f, 6.9.4a)", () => {
    expect(
      walk([
        "runner.takeAction",
        "run.announce",
        "run.fillBpFund",
        "run.begin",
        "run.initiatePaw",
        "run.checkIce",
        "run.passIcePaw",
        "run.jackOutWindow",
      ]),
    ).toEqual([]);
  });

  it("fails a breach that begins outside the Success Phase (CR 6.9.5b)", () => {
    expect(
      walk([
        "runner.takeAction",
        "run.announce",
        "run.fillBpFund",
        "run.begin",
        "run.initiatePaw",
        "run.checkIce",
        "run.passIcePaw",
        "breach.begin",
      ]),
    ).toEqual(["11.5_1 11.5 began at 11.4_4_b, not at 11.4_5_b"]);
  });

  it("fails a run that starts its Run Ends Phase again after the run is complete (CR 6.9.6d)", () => {
    expect(
      walk([
        "runner.takeAction",
        "run.announce",
        "run.fillBpFund",
        "run.begin",
        "run.initiatePaw",
        "run.checkIce",
        "run.passIcePaw",
        "run.jackOutWindow",
        "run.moveInward",
        "run.afterMovePaw",
        "run.afterMove",
        "run.approachServer",
        "run.success",
        "run.breachLink",
        "breach.begin",
        "breach.choose",
        "breach.complete",
        "run.closePriorityWindows",
        "run.emptyBpFund",
        "run.declareUnsuccessful",
        "run.ends",
        "run.closePriorityWindows",
      ]),
    ).toEqual([
      "11.4_6_a entered from 11.4_6_d by pass_window; the chart goes to END",
    ]);
  });

  it("fails an asset the Corp can pay for but is not offered to rez at (R) (CR 9.2.7c)", () => {
    const state = parked("corp.actionPaw", (s) => {
      // Launch Campaign: an asset that prints a rez cost of 1.
      const card = putCard(
        s,
        "launch-campaign",
        `server:${newRemote(s)}:root`,
        {
          id: "asset-1",
        },
      );
      expect(card.rezCost).toBe(1);
      s.corp.credits = 5;
    });
    const walker = new Walker(model);
    walker.observe(state, []);
    expect([...walker.failures.keys()]).toEqual([
      `11.2_2_a rez of ${state.cards["asset-1"]!.defId} not offered`,
    ]);
    const fine = new Walker(model);
    fine.observe(state, [{ action: { type: "rez_asset", cardId: "asset-1" } }]);
    expect([...fine.failures.keys()]).toEqual([]);
  });

  it("fails an agenda with enough advancement counters that is not offered to score at (S), and a score offered without (S) (CR 9.2.7d)", () => {
    const arrange = (s: GameState) => {
      // Accelerated Beta Test: an agenda that prints an advancement
      // requirement of 3.
      const card = putCard(
        s,
        "accelerated-beta-test",
        `server:${newRemote(s)}:root`,
        { id: "agenda-1" },
      );
      expect(card.advancementRequirement).toBe(3);
      card.advancementCounters = 3;
    };
    const atS = parked("corp.actionPaw", arrange);
    const walker = new Walker(model);
    walker.observe(atS, []);
    expect([...walker.failures.keys()]).toEqual([
      `11.2_2_a score of ${atS.cards["agenda-1"]!.defId} not offered`,
    ]);
    const notS = parked("corp.discardPaw", arrange);
    const other = new Walker(model);
    other.observe(notS, [
      { action: { type: "score_agenda", cardId: "agenda-1" } },
    ]);
    expect([...other.failures.keys()]).toEqual(["11.2_3_b score offered"]);
  });
});

describe("the timing walk on a played run", () => {
  /** Plays `s` with the recorder on, passing and continuing, until the run is over. */
  function playRun(s: GameState): string[] {
    const walker = new Walker(model);
    walker.resumeAt(s.timingKey);
    const recorder = new WalkRecorder(walker);
    recorder.start(s);
    try {
      for (let i = 0; i < 100 && (s.run || i === 0); i++) {
        const legal = queryLegality(s).legal;
        recorder.observe(s, legal);
        const next =
          s.timingKey === "runner.takeAction" && !s.run
            ? ({ type: "basic_run", serverId: "hq" } as Action)
            : ([
                "pass_window",
                "continue_run",
                "access_card",
                "finish_access",
                "finish_breach",
                "choose_option",
              ]
                .map(
                  (type) => legal.find((l) => l.action.type === type)?.action,
                )
                .find(Boolean) ?? legal[0]!.action);
        const result = applyAction(s, next);
        if (!result.ok) throw new Error(`${next.type}: ${result.error}`);
        recorder.applied(result.state, next);
        s = result.state;
      }
    } finally {
      recorder.finish();
    }
    return [...walker.failures.keys()];
  }

  it("offers Mamba's power counter ability in every paid ability window of the run, as 'Use this ability only during a run' prints (CR 9.2.7b; fixed in PF-S3c)", () => {
    let s = runnerTurn(fresh());
    installIce(s, "mamba", "mamba-1", "hq").powerCounters = 2;
    s.corp.credits = 5;
    for (const n of [1, 2, 3, 4, 5])
      toHand(s, "runner", "sure-gamble", `g-${n}`);
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    // Every paid ability window of the run (CR 6.9.1e, 6.9.2b, 6.9.3b,
    // 6.9.4b, 6.9.4e).
    expect(playRun(s)).toEqual([]);
  });
});
