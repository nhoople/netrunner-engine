/**
 * TL-rulings batch f: Feedback Filter's net damage prevention, seen in
 * TL-backfill-6 (engine #1229, #1230) and not tested. Expected values come
 * from the CR (v26.03) and the printed card text only.
 */
import { describe, expect, it } from "vitest";
import {
  corpInstall,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

const ffNet: Action = {
  type: "use_paid_ability",
  cardId: "feedback-filter-1",
  abilityId: "ff-net",
};

const ffNetListed = (s: GameState) =>
  legalActions(s).some(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === "feedback-filter-1" &&
      a.abilityId === "ff-net",
  );

/**
 * Feedback Filter installed with 7 credits; Data Mine rezzed on HQ fires
 * its subroutine ("Do 1 net damage"), up to the interrupt window for it.
 */
function dataMineDamageImminent(): GameState {
  let s = newGame({
    hq: ["data-mine"],
    grip: ["feedback-filter", "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, "data-mine-1", { ice: "hq" });
  s = toRunnerAction(s);
  s = runnerInstall(s, "feedback-filter-1");
  s.runner.credits = 7; // pool for two uses of the 3-credit ability
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["data-mine-1"] });
  for (let i = 0; i < 4 && !ffNetListed(s); i++) {
    s = take(s, { type: "pass_window" });
  }
  return s;
}

describe("Feedback Filter: '3[credit]: Prevent 1 net damage' can be used only as many times as it could apply (CR 9.5.2b)", () => {
  it("control: with 1 net damage imminent, the ability is offered and using it costs 3 credits and prevents the damage", () => {
    let s = dataMineDamageImminent();
    expect(ffNetListed(s)).toBe(true);
    const credits = s.runner.credits;
    const grip = s.runner.hand.length;
    s = take(s, ffNet);
    expect(s.runner.credits).toBe(credits - 3);
    for (
      let i = 0;
      i < 6 && legalActions(s).some((a) => a.type === "accept_damage");
      i++
    ) {
      s = take(s, { type: "accept_damage" });
    }
    expect(s.runner.hand).toHaveLength(grip);
  });

  // TL-rulings finding: after Feedback Filter has prevented Data Mine's only net damage, its 3-credit prevent ability stays offered and can be paid again with nothing left to prevent, CR 9.5.2b (filed, area 11)
  it.skip("once the 1 net damage is prevented, the ability is no longer offered and a second use is refused (CR 9.5.2b; filed, area 11)", () => {
    const s = take(dataMineDamageImminent(), ffNet);
    expect(ffNetListed(s), "ff-net still listed").toBe(false);
    expect(applyAction(s, ffNet).ok, "second use accepted").toBe(false);
  });
});
