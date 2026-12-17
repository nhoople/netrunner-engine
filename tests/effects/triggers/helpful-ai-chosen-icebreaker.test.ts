/**
 * The Helpful AI: the Runner chooses an icebreaker, written from the CR and
 * the printed text alone.
 *
 * - The Helpful AI: "[trash]: Choose an icebreaker. That icebreaker has +2
 *   strength until the end of the turn."
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction." CR 1.15.2c: only
 *   installed cards are valid targets unless a zone is named.
 * - CR 3.9.5g: "The Runner can only use an interface ability on an
 *   icebreaker if the icebreaker has strength greater than or equal to the
 *   strength of the encountered ice."
 * - Corroder (strength 2): "Interface -> 1[credit]: Break 1 barrier
 *   subroutine. 1[credit]: +1 strength." Gordian Blade (strength 2):
 *   "Interface -> 1[credit]: Break 1 code gate subroutine."
 * - Bastion: barrier, strength 4, "End the run." Viper: code gate,
 *   strength 4, two trace subroutines.
 *
 * An icebreaker's strength is seen here through what it may break: at 4 it
 * breaks a strength-4 ice's subroutine, at 2 it does not.
 */
import { describe, expect, it } from "vitest";
import { legalActions, queryLegality } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

/** The seats `queryLegality` lets answer the open choice. */
function choosers(s: GameState): string[] {
  return [
    ...new Set(
      queryLegality(s)
        .legal.filter((e) => e.action.type === "choose_option")
        .map((e) => e.actor),
    ),
  ];
}

function optionIds(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "choose_option" ? [a.optionId] : [],
  );
}

/** The subroutine indexes `breakerId` may break now. */
function breakable(s: GameState, breakerId: string): number[] {
  return legalActions(s).flatMap((a) =>
    a.type === "break_subroutine" && a.breakerId === breakerId
      ? [a.subIndex]
      : [],
  );
}

const pump = (cardId: string, abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});

const TRASH_AI = pump("the-helpful-ai-1", "the-helpful-ai-boost");

/**
 * Installs `rig` on the Runner's first turn, then plays to the Runner's
 * second turn and takes a credit there, so a paid ability window is open.
 */
function secondTurn(ice: Record<string, string>, rig: string[]): GameState {
  let s = newGame({ hq: Object.keys(ice), grip: rig });
  // Credits for the installs, rezzes and pumps: not under test.
  s.corp.credits = 20;
  for (const [id, server] of Object.entries(ice)) {
    s = corpInstall(s, `${id}-1`, { ice: server as "hq" | "rd" });
  }
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 20;
  for (const id of rig) s = runnerInstall(s, `${id}-1`);
  s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
  return act(s, { type: "basic_gain_credit" });
}

describe("The Helpful AI with one icebreaker installed (CR 1.15.2b)", () => {
  function trashed() {
    let s = secondTurn({ bastion: "hq" }, [
      "the-helpful-ai",
      "corroder",
      "datasucker",
      "akamatsu-mem-chip",
    ]);
    s = act(s, TRASH_AI);
    return s;
  }

  it("Corroder is the only valid target, so no choice is offered and The Helpful AI is trashed (CR 1.15.2b)", () => {
    const s = trashed();
    expect(optionIds(s)).toEqual([]);
    expect(s.runner.discardPile).toEqual(["the-helpful-ai-1"]);
    expect(s.runner.installed).not.toContain("the-helpful-ai-1");
  });

  it("Corroder has +2 strength this turn: at 4 it breaks Bastion (strength 4) without a pump (CR 3.9.5g)", () => {
    let s = trashed();
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bastion-1"] });
    expect(breakable(s, "corroder-1")).toEqual([0]);
  });

  it("next turn Corroder is back to 2: it breaks Bastion only after two pumps (CR 3.9.5g)", () => {
    let s = trashed();
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bastion-1"] });
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = passRun(s);
    s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
    s = startRun(s, "hq", "encounter_ice", 0);
    expect(breakable(s, "corroder-1")).toEqual([]);
    s = act(s, pump("corroder-1", "corroder-pump"));
    expect(breakable(s, "corroder-1")).toEqual([]);
    s = act(s, pump("corroder-1", "corroder-pump"));
    expect(breakable(s, "corroder-1")).toEqual([0]);
  });
});

describe("The Helpful AI with two icebreakers installed (CR 1.15.2b)", () => {
  function trashed() {
    const s = secondTurn({ viper: "hq", bastion: "rd" }, [
      "the-helpful-ai",
      "corroder",
      "gordian-blade",
    ]);
    return act(s, TRASH_AI);
  }

  it("the Runner chooses between exactly Corroder and Gordian Blade (CR 1.14.5, 1.15.2b)", () => {
    const s = trashed();
    expect(choosers(s)).toEqual(["runner"]);
    const named = optionIds(s).map(
      (id) =>
        ["corroder-1", "gordian-blade-1"].find((card) => id.includes(card)) ??
        id,
    );
    expect(anyOrder(named)).toEqual(
      anyOrder(["corroder-1", "gordian-blade-1"]),
    );
  });

  it("choosing Gordian Blade gives it +2 (it breaks Viper, strength 4) and Corroder none (it breaks Bastion, strength 4, only after two pumps) (CR 3.9.5g)", () => {
    let s = trashed();
    const gordian = optionIds(s).find((id) => id.includes("gordian-blade-1"));
    expect(gordian).toBeDefined();
    s = act(s, { type: "choose_option", optionId: gordian! });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["viper-1"] });
    expect(anyOrder(breakable(s, "gordian-blade-1").map(String))).toEqual(
      anyOrder(["0", "1"]),
    );
    s = act(s, {
      type: "break_subroutine",
      breakerId: "gordian-blade-1",
      subIndex: 0,
    });
    s = act(s, {
      type: "break_subroutine",
      breakerId: "gordian-blade-1",
      subIndex: 1,
    });
    s = passRun(s);
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["bastion-1"] });
    expect(breakable(s, "corroder-1")).toEqual([]);
    s = act(s, pump("corroder-1", "corroder-pump"));
    expect(breakable(s, "corroder-1")).toEqual([]);
    s = act(s, pump("corroder-1", "corroder-pump"));
    expect(breakable(s, "corroder-1")).toEqual([0]);
  });
});
