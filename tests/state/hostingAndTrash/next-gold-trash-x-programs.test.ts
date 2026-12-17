/**
 * NEXT Gold trashes X programs, X the number of rezzed NEXT ice, written
 * from the CR and the printed text alone.
 *
 * NEXT Gold: "X is the number of rezzed NEXT ice. [subroutine] Do X net
 * damage. [subroutine] Trash X programs."
 * NEXT Bronze is NEXT ice ("[subroutine] End the run.").
 *
 * - CR 9.12.2e: X is a value an ability defines.
 * - CR 1.15.2e: "each object ... can only be chosen as a target once for
 *   each announcement. If there are not enough valid targets available,
 *   then that player chooses as many distinct targets as possible and the
 *   remaining targets are not announced."
 * - CR 1.15.2c: with no zone named, only installed programs are valid.
 * - CR 1.19.1: trashing moves a card to its owner's discard pile.
 *
 * The Runner has no icebreaker that can break a sentry, so both
 * subroutines fire; 4 cards in the grip absorb the net damage.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { must } from "../../rulings/rulings-helpers.js";

const PROGRAMS = ["corroder-1", "datasucker-1", "gordian-blade-1"];

/**
 * Corp turn 1: NEXT Gold protecting HQ and NEXT Bronze protecting R&D.
 * Runner turn 1: `programs` installed; with `bronzeRezzed`, a run on R&D
 * where the Corp rezzes NEXT Bronze and it ends the run, then on the
 * Runner's next turn a run on HQ. The Corp rezzes NEXT Gold on approach
 * and both subroutines fire; returns at the first choice or the run's end.
 */
function goldFires(
  programs: readonly string[],
  bronzeRezzed: boolean,
): GameState {
  let s = newGame({
    hq: ["next-gold", "next-bronze"],
    grip: [...programs, "sure-gamble", "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, "next-gold-1", { ice: "hq" });
  s = corpInstall(s, "next-bronze-1", { ice: "rd" });
  s = endTurn(s);
  // Credits for the installs and the rez costs (8 + 2): how the players
  // got them is not under test.
  s.runner.credits = 10;
  s.corp.credits = 15;
  for (const p of programs) s = runnerInstall(s, `${p}-1`);
  if (bronzeRezzed) {
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["next-bronze-1"] });
    s = passRun(s);
    expect(s.cards["next-bronze-1"]!.rezzed).toBe(true);
    s = toRunnerAction(endTurn(toRunnerAction(s)));
  }
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["next-gold-1"] });
  return passRun(s);
}

/** The installed programs each option of the open choice names. */
function offered(s: GameState, programs: readonly string[]): string[] {
  const options = s.pendingChoice?.options ?? [];
  expect(options).toHaveLength(
    programs.filter((p) => options.some((o) => o.id.includes(p))).length,
  );
  return programs.filter((p) => options.some((o) => o.id.includes(p)));
}

function pickProgram(s: GameState, program: string): GameState {
  const option = s.pendingChoice!.options.find((o) => o.id.includes(program));
  if (!option) throw new Error(`no option for ${program}`);
  return must(s, { type: "choose_option", optionId: option.id });
}

const installed = (s: GameState) =>
  PROGRAMS.filter((p) => s.cards[p]?.zone === "runner:installed");
const trashed = (s: GameState) =>
  PROGRAMS.filter((p) => s.cards[p]?.zone === "runner:heap");

describe("NEXT Gold: Trash X programs, X the number of rezzed NEXT ice (CR 9.12.2e, 1.15.2e)", () => {
  it("X = 2 (NEXT Gold and NEXT Bronze rezzed), 3 programs: the Corp picks one of 3, then a second of the other 2; exactly those 2 are trashed and the third stays", () => {
    let s = goldFires(["corroder", "datasucker", "gordian-blade"], true);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(offered(s, PROGRAMS))).toEqual(anyOrder(PROGRAMS));
    s = pickProgram(s, "corroder-1");

    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(offered(s, PROGRAMS))).toEqual(
      anyOrder(["datasucker-1", "gordian-blade-1"]),
    );
    s = pickProgram(s, "gordian-blade-1");

    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(trashed(s))).toEqual(
      anyOrder(["corroder-1", "gordian-blade-1"]),
    );
    expect(installed(s)).toEqual(["datasucker-1"]);
  });

  it("X = 1 (only NEXT Gold rezzed), 3 programs: the Corp picks one, and only that one is trashed", () => {
    let s = goldFires(["corroder", "datasucker", "gordian-blade"], false);
    expect(s.cards["next-bronze-1"]!.rezzed).toBe(false);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(offered(s, PROGRAMS))).toEqual(anyOrder(PROGRAMS));
    s = pickProgram(s, "datasucker-1");
    // No second pick: the run goes on.
    expect(
      s.pendingChoice?.options.some((o) => /next-gold/.test(o.id)),
    ).not.toBe(true);
    expect(trashed(s)).toEqual(["datasucker-1"]);
    expect(anyOrder(installed(s))).toEqual(
      anyOrder(["corroder-1", "gordian-blade-1"]),
    );
  });

  it("X = 2 with only Corroder installed: Corroder is trashed and no second program is asked for", () => {
    let s = goldFires(["corroder"], true);
    if (s.pendingChoice) {
      // A pick with Corroder the only option is the Corp's to make.
      expect(s.pendingChoice.chooser).toBe("corp");
      expect(offered(s, PROGRAMS)).toEqual(["corroder-1"]);
      s = pickProgram(s, "corroder-1");
    }
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["corroder-1"]!.zone).toBe("runner:heap");
  });
});
