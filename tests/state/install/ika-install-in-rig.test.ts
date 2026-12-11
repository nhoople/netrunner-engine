/**
 * Ika installs in the rig, then hosts itself on ice with its own ability
 * (CR 1.13.6, 1.13.6c). Expected values come from the rules and the printed
 * text only:
 *
 * - Ika: "2[credit]: Host this program on a piece of ice." It prints no
 *   "Install only on" limit, so CR 1.13.6c does not restrict where it is
 *   installed.
 * - CR 1.13.6: "a host relationship can only be created or permitted by a
 *   card ability." No card here permits Ika to be installed onto ice, so the
 *   install action puts it in the rig; its paid ability hosts it.
 * - Ika's install cost is 0[credit].
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const installsOf = (s: GameState, cardId: string) =>
  legalActions(s).filter(
    (a): a is Extract<Action, { type: "basic_install" }> =>
      a.type === "basic_install" && a.cardId === cardId,
  );

/** The Runner's first action, with Ice Wall protecting HQ when `ice`. */
function runnerTurn(ice: boolean): GameState {
  let s = newGame({ hq: ice ? ["ice-wall"] : [], grip: ["ika"] });
  if (ice) s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = toRunnerAction(s);
  // Credits for the host ability: not what the test is about.
  s.runner.credits = 10;
  return s;
}

describe("Ika installs in the rig (CR 1.13.6c)", () => {
  it("with no ice installed, the basic install action installs Ika in the rig (CR 1.13.6c)", () => {
    let s = runnerTurn(false);
    expect(installsOf(s, "ika-1").map((a) => a.destination)).toContainEqual({
      kind: "installed",
    });
    s = runnerInstall(s, "ika-1");
    expect(s.cards["ika-1"]?.zone).toBe("runner:installed");
    expect(s.cards["ika-1"]?.hostId).toBeUndefined();
  });

  it("with ice installed, the basic install action offers Ika only the rig, not the ice (CR 1.13.6)", () => {
    const s = runnerTurn(true);
    expect(installsOf(s, "ika-1").map((a) => a.destination.kind)).toEqual([
      "installed",
    ]);
  });

  it("once in the rig, Ika's 2[credit] ability hosts it on a piece of ice", () => {
    let s = runnerTurn(true);
    // The paid ability window after the install action (CR 5.7.1e).
    s = runnerInstall(s, "ika-1");
    expect(s.cards["ika-1"]?.hostId).toBeUndefined();
    const before = snapshot(s);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "ika-1",
      abilityId: "ika-host",
    });
    // Ice Wall is the only piece of ice; pick it if the engine asks.
    const iceOption = s.pendingChoice?.options.find((o) =>
      o.id.includes("ice-wall-1"),
    );
    if (iceOption)
      s = act(s, { type: "choose_option", optionId: iceOption.id });
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "cards.ika-1.hostId": { to: "ice-wall-1" },
    });
  });
});
