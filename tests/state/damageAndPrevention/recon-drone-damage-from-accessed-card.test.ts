/**
 * Recon Drone: "[interrupt] → X[credit], [trash]: Prevent X damage from a
 * card you are accessing."
 *
 * A paid ability interrupt may be used in the interrupt window of an
 * imminent instruction it is relevant to (CR 9.9.3a, 9.9.4d). Recon Drone is
 * relevant only to damage whose source is a card the Runner is accessing
 * (Snare!), not to an ice subroutine's damage (Neural Katana) or an
 * operation's (Neural EMP).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const key = (a: Action) =>
  JSON.stringify(Object.entries(a).sort(([x], [y]) => x.localeCompare(y)));

/** Take `action`, which must be one `legalActions` lists now. */
function step(s: GameState, action: Action): GameState {
  const listed = legalActions(s).some((a) => key(a) === key(action));
  expect(listed, `${JSON.stringify(action)} is listed at ${s.timingKey}`).toBe(
    true,
  );
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

const offered = (s: GameState, cardId: string) =>
  legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );

describe("Recon Drone prevents X damage only from a card the Runner is accessing (CR 9.9.3a, 9.9.4d)", () => {
  it("control: on Snare!'s 3 net damage, paying 2 and trashing Recon Drone prevents 2 of it", () => {
    let s = newGame({
      // Snare! is on top of R&D once the Corp's first draw takes Hedge Fund.
      rd: ["hedge-fund", "snare"],
      grip: ["recon-drone", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "recon-drone-1");
    s = startRun(s, "rd", "breach", null);
    s = step(s, { type: "access_card", cardId: "snare-1" });
    s = step(s, { type: "choose_option", optionId: "pay" });
    expect(offered(s, "recon-drone-1")).toBe(true);
    const before = snapshot(s);
    const use = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "recon-drone-1",
    )!;
    // The listed use, with X chosen as 2 (the `costX` field, paid with the
    // rest of the cost: CR 1.16.1, 9.1.6a).
    const paid = applyAction(s, { ...use, costX: 2 } as Action);
    if (!paid.ok) throw new Error(paid.error);
    s = paid.state;
    if (legalActions(s).some((a) => a.type === "accept_damage")) {
      s = step(s, { type: "accept_damage" });
    }
    // 3 net damage, 2 prevented: 1 card from the grip to the heap, beside
    // Recon Drone.
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "runner.hand.length": -1,
      "runner.discardPile.length": 2,
    });
    expect(s.runner.discardPile).toContain("recon-drone-1");
  });

  it("is not offered for net damage from an ice subroutine (Neural Katana)", () => {
    let s = newGame({
      hq: ["neural-katana"],
      grip: [
        "recon-drone",
        "feedback-filter",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = corpInstall(s, "neural-katana-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "recon-drone-1");
    s = runnerInstall(s, "feedback-filter-1");
    // Set directly: enough credits for Feedback Filter's 3[credit] ability,
    // so its offer shows the net damage's interrupt window is open.
    s.runner.credits = 10;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["neural-katana-1"] });
    // No subroutine is broken: pass until the subroutine's net damage is
    // imminent.
    for (let i = 0; i < 5 && !offered(s, "feedback-filter-1"); i++) {
      s = step(s, { type: "pass_window" });
    }
    expect(offered(s, "feedback-filter-1")).toBe(true);
    expect(offered(s, "recon-drone-1")).toBe(false);
  });

  it("is not offered for net damage from an operation (Neural EMP)", () => {
    let s = newGame({
      hq: ["neural-emp"],
      grip: ["recon-drone", "feedback-filter", "sure-gamble", "sure-gamble"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "recon-drone-1");
    s = runnerInstall(s, "feedback-filter-1");
    // Neural EMP: "Play only if the Runner made a run during their last turn."
    s = passRun(startRun(s, "archives", "initiation", null));
    s = endTurn(s);
    // Set directly: enough credits for Feedback Filter's 3[credit] ability,
    // so its offer shows the net damage's interrupt window is open.
    s.runner.credits = 10;
    s = play(s, "neural-emp-1");
    expect(offered(s, "feedback-filter-1")).toBe(true);
    expect(offered(s, "recon-drone-1")).toBe(false);
  });
});
