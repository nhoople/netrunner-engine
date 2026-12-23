/**
 * Paired cut A2 (CR audit program): card flags whose engine reader built an
 * area 1–4 kind become declared conditional abilities in card JSON (CR
 * 9.3.7c), and the reader is deleted. Behaviour does not change, so each test
 * states the printed ability in plain words and passes on the old and new
 * cards pins.
 *
 * Brahman: "Whenever an encounter ends, if you used this program to break a
 * subroutine during that encounter, add 1 installed non-virus program to the
 * top of your stack." Cards v1.148.5 declares it on the `encounter_end_if_broke`
 * trigger, the one Faerie uses, in place of the
 * `addInstalledNonVirusProgramToStackTopOnEncounterEndIfBroke` flag.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import type { Action } from "../../src/state/types/actions.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { suppressAbilities } from "../../src/state/continuous/lingeringEffects.js";
import {
  drive,
  fresh,
  installIce,
  installRunner,
  must,
  optionIds,
  pick,
  runnerTurn,
} from "../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const runIs = (step: string) => (s: GameState) => s.timingKey === step;

/** Break every subroutine `breakerId` can break on the encountered ice. */
function breakAllWith(s: GameState, breakerId: string): GameState {
  for (let i = 0; i < 4; i++) {
    const brk = legalActions(s).find(
      (a): a is Extract<Action, { type: "break_subroutine" }> =>
        a.type === "break_subroutine" && a.breakerId === breakerId,
    );
    if (!brk) break;
    s = must(s, brk);
  }
  return s;
}

/** A run on HQ through a rezzed Rototurret, with Brahman and Corroder installed. */
function encounterRototurret(): GameState {
  let s = runnerTurn(fresh());
  installRunner(s, "brahman", "bra-1");
  installRunner(s, "corroder", "cor-1");
  installIce(s, "rototurret", "rt-1", "hq" as ServerId, true);
  s = must(s, { type: "basic_run", serverId: "hq" });
  return drive(s, runIs("run.encounterPaw"));
}

describe("Brahman", () => {
  it("adds an installed non-virus program of the Runner's choice to the top of the stack when an encounter in which it broke a subroutine ends (CR 9.6.5c, 9.8.4c, 1.2.1)", () => {
    let s = breakAllWith(encounterRototurret(), "bra-1");
    s = drive(s, (x) => !x.run);
    // Both installed programs are non-virus, so both are offered.
    expect(optionIds(s)).toEqual(
      expect.arrayContaining(["brahman:bra-1", "brahman:cor-1"]),
    );
    s = pick(s, "brahman:cor-1");
    expect(s.runner.installed).not.toContain("cor-1");
    expect(s.runner.deck[0]).toBe("cor-1");
    expect(s.runner.installed).toContain("bra-1");
  });

  it("also adds a program when it broke a subroutine and the run then ends during that encounter, because the encounter ends with the run (CR 6.1.4, 9.6.5c)", () => {
    let s = encounterRototurret();
    // Break "Trash 1 program" only; "End the run" resolves.
    const brk = legalActions(s).find(
      (a): a is Extract<Action, { type: "break_subroutine" }> =>
        a.type === "break_subroutine" &&
        a.breakerId === "bra-1" &&
        a.subIndex === 0,
    );
    expect(brk).toBeDefined();
    s = must(s, brk!);
    s = drive(s, (x) => !x.run);
    s = pick(s, "brahman:cor-1");
    expect(s.run).toBeNull();
    expect(s.runner.deck[0]).toBe("cor-1");
  });

  it("does nothing once Brahman has lost its abilities, because an inactive ability does not become pending (CR 9.6.5b, 9.1.9a)", () => {
    let s = breakAllWith(encounterRototurret(), "bra-1");
    // Brahman loses its abilities after breaking, before the encounter ends.
    suppressAbilities(s, "bra-1");
    s = drive(s, (x) => !x.run || x.timingKey === "run.jackOutWindow");
    expect(optionIds(s).some((id) => id.startsWith("brahman:"))).toBe(false);
    expect(s.runner.installed).toContain("cor-1");
  });

  it("does nothing when another program broke the subroutines in that encounter (CR 1.2.1)", () => {
    let s = encounterRototurret();
    installRunner(s, "mimic", "mim-1");
    s = breakAllWith(s, "mim-1");
    s = drive(s, (x) => !x.run || x.timingKey === "run.jackOutWindow");
    expect(optionIds(s).some((id) => id.startsWith("brahman:"))).toBe(false);
    expect(s.runner.installed).toEqual(
      expect.arrayContaining(["bra-1", "cor-1", "mim-1"]),
    );
  });
});
