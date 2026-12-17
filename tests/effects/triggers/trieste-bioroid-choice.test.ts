/**
 * Trieste Model Bioroids: the Corp chooses 1 rezzed piece of bioroid ice,
 * written from the CR and the printed text alone.
 *
 * Trieste Model Bioroids: "When you rez this asset, choose 1 rezzed piece
 * of bioroid ice. Runner card abilities cannot break subroutines on the
 * chosen ice."
 *
 * - CR 1.14.5: Trieste is the Corp's asset and "choose" names no player,
 *   so the Corp chooses.
 * - CR 1.15.2b: only a target meeting the instruction's requirements is
 *   valid: rezzed, ice, bioroid. Eli 1.0 (barrier, bioroid) and Viktor 1.0
 *   (code gate, bioroid) qualify; Enigma (code gate) is not a bioroid;
 *   Ichi 1.0 (sentry, bioroid) is not rezzed.
 * - Gordian Blade: "Interface → 1[credit]: Break 1 code gate subroutine.
 *   1[credit]: +1 strength for the remainder of this run." (strength 2;
 *   Viktor 1.0 has strength 3). Corroder: "Interface → 1[credit]: Break 1
 *   barrier subroutine. 1[credit]: +1 strength." (strength 2; Eli 1.0 has
 *   strength 4).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

const BIOROIDS = ["eli-1-0-1", "viktor-1-0-1"];

/**
 * - Corp turn 1: Eli 1.0 protecting HQ, Viktor 1.0 protecting R&D, Enigma
 *   protecting Archives.
 * - Runner turn 1: Gordian Blade and Corroder installed; runs on HQ and
 *   R&D, where the Corp rezzes Eli 1.0 and Viktor 1.0 and each ends the run.
 * - Corp turn 2: Trieste Model Bioroids in a new remote, Ichi 1.0
 *   protecting it (left unrezzed).
 * - Runner turn 2: a run on Archives, where the Corp rezzes Enigma.
 * - Corp turn 3: one click for a credit, then the Corp rezzes Trieste.
 */
function triesteRezzed(): GameState {
  let s = newGame({
    hq: [
      "eli-1-0",
      "viktor-1-0",
      "enigma",
      "trieste-model-bioroids",
      "ichi-1-0",
    ],
    // Cards to lose to Viktor 1.0's core damage.
    grip: [
      "gordian-blade",
      "corroder",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ],
  });
  // Credits for the rez costs and the breakers: how they got there is not
  // under test.
  s.corp.credits = 30;
  s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
  s = corpInstall(s, "viktor-1-0-1", { ice: "rd" });
  s = corpInstall(s, "enigma-1", { ice: "archives" });
  s = endTurn(s);
  s.runner.credits = 30;
  s = runnerInstall(s, "gordian-blade-1");
  s = runnerInstall(s, "corroder-1");
  s = passRun(startRun(s, "hq", "encounter_ice", 0, { rez: ["eli-1-0-1"] }));
  s = passRun(startRun(s, "rd", "encounter_ice", 0, { rez: ["viktor-1-0-1"] }));
  s = toCorpAction(endTurn(toRunnerAction(s)));
  s = corpInstall(s, "trieste-model-bioroids-1", "new");
  s = corpInstall(s, "ichi-1-0-1", {
    ice: serverOf(s, "trieste-model-bioroids-1"),
  });
  s = endTurn(s);
  s = passRun(
    startRun(s, "archives", "encounter_ice", 0, { rez: ["enigma-1"] }),
  );
  s = toCorpAction(endTurn(toRunnerAction(s)));
  expect(
    ["eli-1-0-1", "viktor-1-0-1", "enigma-1", "ichi-1-0-1"].map(
      (id) => s.cards[id]!.rezzed,
    ),
  ).toEqual([true, true, true, false]);
  s = act(s, { type: "basic_gain_credit" });
  return rez(s, "trieste-model-bioroids-1");
}

/** Choose `ice` for Trieste and play on to the Runner's next action. */
function chosen(ice: string): GameState {
  let s = triesteRezzed();
  const option = s.pendingChoice?.options.find((o) => o.id.includes(ice));
  expect(option).toBeDefined();
  s = act(s, { type: "choose_option", optionId: option!.id });
  return toRunnerAction(endTurn(s));
}

/** Encounter the ice protecting `server` and pump `breaker` `times` times. */
function pumpedAt(
  s: GameState,
  server: "hq" | "rd",
  breaker: string,
  times: number,
): GameState {
  s = startRun(s, server, "encounter_ice", 0);
  for (let i = 0; i < times; i++) {
    const pump = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === breaker,
    );
    expect(pump, `${breaker}'s strength ability`).toBeDefined();
    s = act(s, pump!);
  }
  return s;
}

function breaks(s: GameState, breaker: string): Action[] {
  return legalActions(s).filter(
    (a) => a.type === "break_subroutine" && a.breakerId === breaker,
  );
}

describe("Trieste Model Bioroids: the Corp chooses a rezzed bioroid ice (CR 1.14.5, 1.15.2b)", () => {
  it("on rez the Corp chooses, and the options are exactly Eli 1.0 and Viktor 1.0: not Enigma, not unrezzed Ichi 1.0 (CR 1.15.2b)", () => {
    const s = triesteRezzed();
    expect(s.pendingChoice?.chooser).toBe("corp");
    const options = s.pendingChoice?.options ?? [];
    expect(options).toHaveLength(2);
    const named = options.map((o) => BIOROIDS.find((id) => o.id.includes(id)));
    expect(anyOrder(named as string[])).toEqual(anyOrder(BIOROIDS));
  });

  it("with Viktor 1.0 chosen, Gordian Blade at strength 3 cannot break its subroutines (card text)", () => {
    const s = pumpedAt(chosen("viktor-1-0-1"), "rd", "gordian-blade-1", 1);
    expect(s.run?.encounter?.iceId ?? null).toBe("viktor-1-0-1");
    expect(breaks(s, "gordian-blade-1")).toEqual([]);
    for (const subIndex of [0, 1]) {
      const result = applyAction(s, {
        type: "break_subroutine",
        breakerId: "gordian-blade-1",
        subIndex,
      });
      expect(result.ok).toBe(false);
    }
  });

  it("with Viktor 1.0 chosen, Corroder at strength 4 can still break Eli 1.0's subroutines (card text)", () => {
    const s = pumpedAt(chosen("viktor-1-0-1"), "hq", "corroder-1", 2);
    expect(s.run?.encounter?.iceId ?? null).toBe("eli-1-0-1");
    expect(breaks(s, "corroder-1").length).toBeGreaterThan(0);
  });

  it("control: with Eli 1.0 chosen, Gordian Blade at strength 3 can break Viktor 1.0's subroutines (card text)", () => {
    const s = pumpedAt(chosen("eli-1-0-1"), "rd", "gordian-blade-1", 1);
    expect(s.run?.encounter?.iceId ?? null).toBe("viktor-1-0-1");
    expect(breaks(s, "gordian-blade-1").length).toBeGreaterThan(0);
  });
});
