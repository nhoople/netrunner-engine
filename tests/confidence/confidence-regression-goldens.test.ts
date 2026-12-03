/**
 * Regression goldens: freeze full-run transcripts (setup → access/score or
 * clear failure → end). Diff game state + window IDs.
 *
 * Refresh fixtures:
 *   REFRESH_GOLDENS=1 npx vitest run tests/confidence/confidence-regression-goldens.test.ts
 *
 * See tests/fixtures/goldens/README.md.
 */
import { playRunToEnd } from "../helpers/setup.js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, beforeAll } from "vitest";
import {
  applyAction,
  assertPinnedTag,
  createGame,
  createInitialState,
  CR,
  goldenTranscript,
  crDataPresent,
  getStep,
  instantiateCard,
  runIceBreakSlice,
  runIceEtrSlice,
  runVerticalSlice,
} from "../../src/index.js";
import type { Action } from "../../src/state/types/actions.js";
import type { GameState } from "../../src/state/types/game.js";
import { passIdle } from "../../src/demo/passIdle.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  assertPinnedTag("v26.03");
});

const ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  "../fixtures/goldens",
);
const REFRESH = process.env.REFRESH_GOLDENS === "1";

type GoldenSnapshot = {
  name: string;
  timingKey: string;
  stepId: string;
  stepNumber: string;
  done: boolean;
  run: null | {
    phase: string;
    successful: boolean | null;
    endedTheRun: boolean;
  };
  corp: { credits: number; clicks: number; scoreLen: number };
  runner: {
    credits: number;
    clicks: number;
    tags: number;
    installedLen: number;
  };
  /** Ordered unique appendix / rule numbers seen in the log. */
  windowAndCiteNumbers: string[];
  logMarkers: string[];
};

function windowAndCiteNumbers(log: string[]): string[] {
  const found = new Set<string>();
  for (const line of log) {
    for (const m of line.matchAll(
      /\b(\d+\.\d+(?:\.\d+[a-z]?)?(?:_\d+[a-z_]*)*)\b/g,
    )) {
      found.add(m[1]!);
    }
  }
  return [...found].sort();
}

function snapshot(
  name: string,
  s: GameState,
  markers: string[],
): GoldenSnapshot {
  const step = getStep(s);
  return {
    name,
    timingKey: s.timingKey,
    stepId: step.stepId,
    stepNumber: step.stepNumber,
    done: s.done,
    run: s.run
      ? {
          phase: s.run.phase,
          successful: s.run.successful,
          endedTheRun: s.run.endedTheRun,
        }
      : null,
    corp: {
      credits: s.corp.credits,
      clicks: s.corp.clicks,
      scoreLen: s.corp.scoreArea.length,
    },
    runner: {
      credits: s.runner.credits,
      clicks: s.runner.clicks,
      tags: s.runner.tags,
      installedLen: s.runner.installed.length,
    },
    windowAndCiteNumbers: windowAndCiteNumbers(s.log),
    logMarkers: markers.filter((m) => s.log.some((l) => l.includes(m))),
  };
}

function assertGolden(name: string, actual: GoldenSnapshot): void {
  const path = join(ROOT, `${name}.json`);
  if (REFRESH) {
    mkdirSync(ROOT, { recursive: true });
    writeFileSync(path, `${JSON.stringify(actual, null, 2)}\n`);
  } else if (!existsSync(path)) {
    // A missing golden fails: writing it here would let a wrong path pass.
    throw new Error(
      `No golden at ${path}. Write it with REFRESH_GOLDENS=1, then review and commit it.`,
    );
  }
  const expected = JSON.parse(readFileSync(path, "utf8")) as GoldenSnapshot;
  expect(actual).toEqual(expected);
}

function must(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.cites)}`);
  return passIdle(r.state);
}

describe("regression goldens — full-run transcripts", () => {
  it("replays each golden transcript onto its frozen board", () => {
    const runs = [
      ["vertical-slice-decline-rez", runVerticalSlice],
      ["ice-break-success", runIceBreakSlice],
      ["ice-etr-failure", runIceEtrSlice],
    ] as const;
    for (const [name, run] of runs) {
      const steps = goldenTranscript(name);
      let state = createGame({ stopAfterFirstCycle: true });
      for (const intent of steps) state = must(state, intent);
      const markers =
        name === "vertical-slice-decline-rez"
          ? [
              CR.corpBasicInstall.number,
              CR.successfulRun.number,
              "No access candidates",
            ]
          : name === "ice-break-success"
            ? [CR.rezInPaw.number, CR.successfulRun.number]
            : [CR.endTheRun.number, CR.unsuccessfulRun.number];
      expect(snapshot(name, state, markers)).toEqual(
        snapshot(name, run(), markers),
      );
      expect(steps.length).toBeGreaterThan(0);
    }
  });

  it("vertical slice (decline rez → empty breach → end)", () => {
    const s = runVerticalSlice();
    assertGolden(
      "vertical-slice-decline-rez",
      snapshot("vertical-slice-decline-rez", s, [
        CR.corpBasicInstall.number,
        "11.4_2_b",
        "11.4_2_c_ii",
        "11.4_4_c",
        CR.successfulRun.number,
        "No access candidates",
      ]),
    );
  });

  it("ice break slice (rez → break → success)", () => {
    const s = runIceBreakSlice();
    assertGolden(
      "ice-break-success",
      snapshot("ice-break-success", s, [
        CR.rezInPaw.number,
        CR.encounterBreakPaw.number,
        CR.successfulRun.number,
      ]),
    );
  });

  it("ice ETR slice (clear failure → run ends)", () => {
    const s = runIceEtrSlice();
    assertGolden(
      "ice-etr-failure",
      snapshot("ice-etr-failure", s, [
        CR.endTheRun.number,
        CR.unsuccessfulRun.number,
      ]),
    );
  });

  it("Crisium archives run (ternary end — neither successful nor unsuccessful)", () => {
    let s = createInitialState();
    s = structuredClone(s);
    const up = instantiateCard("crisium-grid", "up-1", "server:archives:root");
    up.rezzed = true;
    up.faceup = true;
    s.cards["up-1"] = up;
    s.servers.archives.root = ["up-1"];
    s.servers.archives.ice = [];
    s.activeSide = "runner";
    s.timingKey = "runner.takeAction";
    s.runner.clicks = 4;
    s = must(s, { type: "basic_run", serverId: "archives" });
    // The Runner does not jack out (CR 6.9.4c), and still breaches
    // Archives (CR 6.9.5b).
    s = playRunToEnd(must(s, { type: "continue_run" }));
    assertGolden(
      "crisium-archives-ternary",
      snapshot("crisium-archives-ternary", s, [
        CR.notUnsuccessfulWhenReachedSuccessPhase.number,
        "neither successful nor unsuccessful",
      ]),
    );
  });
});
