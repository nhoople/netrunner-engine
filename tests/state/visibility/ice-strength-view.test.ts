/**
 * A rezzed ice's strength in every seat's view is its current strength,
 * the one it has when encountered (CR 10.2.3a).
 *
 * CR 10.2.3a: "open information is any information about the game, game
 * state, cards, or abilities that is available to both players." A rezzed
 * ice is faceup, its text and the board its text reads are open, so its
 * current strength is open to the Runner, the Corp and a spectator alike,
 * and a view that shows a strength must show that one, not the printed one.
 *
 * Wraparound (strength 0): "While there are no installed fracter programs,
 * this ice gets +7 strength."
 * Seidr Adaptive Barrier (strength 2): "Seidr Adaptive Barrier has +1
 * strength for each piece of ice protecting this server."
 *
 * Each test also checks the engine's encounter uses the same number: an
 * icebreaker may break a subroutine only while its strength is at least
 * the ice's (Corroder: "1[credit]: +1 strength."; Crypsis likewise).
 */
import { describe, expect, it } from "vitest";
import type { GameState, ServerId } from "../../../src/index.js";
import { legalActions } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const VIEWERS: readonly Viewer[] = ["runner", "corp", "spectator"];

/** The strength each viewer's view shows for `iceId` protecting `server`. */
function viewedStrength(
  s: GameState,
  server: ServerId,
  iceId: string,
): Record<string, number | null | undefined> {
  return Object.fromEntries(
    VIEWERS.map((viewer) => [
      viewer,
      engineIdView(s, viewer)
        .servers.find((x) => x.id === server)
        ?.ice.find((i) => i.id === iceId)?.strength,
    ]),
  );
}

const everyViewer = (n: number) => ({ runner: n, corp: n, spectator: n });

/** Whether `breakerId` may break a subroutine of the ice encountered now. */
function canBreak(s: GameState, breakerId: string): boolean {
  return legalActions(s).some(
    (a) => a.type === "break_subroutine" && a.breakerId === breakerId,
  );
}

/** Use `breakerId`'s strength ability `times` times. */
function pump(
  s: GameState,
  breakerId: string,
  abilityId: string,
  times: number,
): GameState {
  for (let i = 0; i < times; i++) {
    s = act(s, { type: "use_paid_ability", cardId: breakerId, abilityId });
  }
  return s;
}

describe("Wraparound's strength in every view follows its text (CR 10.2.3a)", () => {
  it("with no fracter installed, a rezzed Wraparound shows strength 7 to the Runner, the Corp and a spectator (CR 10.2.3a)", () => {
    let s = newGame({ hq: ["wraparound"], grip: ["crypsis"] });
    s = corpInstall(s, "wraparound-1", { ice: "hq" });
    s = toRunnerAction(s);
    // Credits to install Crypsis and raise its strength to 7: how the
    // Runner came by them is not what this test is about.
    s.runner.credits = 20;
    s = runnerInstall(s, "crypsis-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["wraparound-1"] });
    expect(s.cards["wraparound-1"]?.rezzed).toBe(true);

    expect
      .soft(viewedStrength(s, "hq", "wraparound-1"))
      .toEqual(everyViewer(7));

    // The encounter uses 7: Crypsis (an AI, not a fracter) breaks at 7, not 6.
    s = pump(s, "crypsis-1", "crypsis-pump", 6);
    expect(canBreak(s, "crypsis-1")).toBe(false);
    s = pump(s, "crypsis-1", "crypsis-pump", 1);
    expect(canBreak(s, "crypsis-1")).toBe(true);
  });

  it("control: with Corroder (a fracter) installed, a rezzed Wraparound shows strength 0 in every view (CR 10.2.3a)", () => {
    let s = newGame({ hq: ["wraparound"], grip: ["corroder"] });
    s = corpInstall(s, "wraparound-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["wraparound-1"] });

    expect
      .soft(viewedStrength(s, "hq", "wraparound-1"))
      .toEqual(everyViewer(0));
    // Corroder's strength 2 is at least 0: it breaks without raising it.
    expect(canBreak(s, "corroder-1")).toBe(true);
  });
});

describe("Seidr Adaptive Barrier's strength in every view counts the ice protecting its server (CR 10.2.3a)", () => {
  it("alone on HQ, a rezzed Seidr Adaptive Barrier shows strength 3 in every view (CR 10.2.3a)", () => {
    let s = newGame({ hq: ["seidr-adaptive-barrier"], grip: ["corroder"] });
    s = corpInstall(s, "seidr-adaptive-barrier-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0, {
      rez: ["seidr-adaptive-barrier-1"],
    });

    expect
      .soft(viewedStrength(s, "hq", "seidr-adaptive-barrier-1"))
      .toEqual(everyViewer(3));

    // The encounter uses 3: Corroder breaks at 3, not at its printed 2.
    expect(canBreak(s, "corroder-1")).toBe(false);
    s = pump(s, "corroder-1", "corroder-pump", 1);
    expect(canBreak(s, "corroder-1")).toBe(true);
  });

  it("with Ice Wall also protecting HQ, a rezzed Seidr Adaptive Barrier shows strength 4 in every view (CR 10.2.3a)", () => {
    let s = newGame({
      hq: ["ice-wall", "seidr-adaptive-barrier"],
      grip: ["corroder"],
    });
    // Ice Wall first, so Seidr is installed outermost (CR 8.5.2d).
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "seidr-adaptive-barrier-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0, {
      rez: ["seidr-adaptive-barrier-1"],
    });

    expect
      .soft(viewedStrength(s, "hq", "seidr-adaptive-barrier-1"))
      .toEqual(everyViewer(4));

    // The encounter uses 4: Corroder breaks at 4, not 3.
    s = pump(s, "corroder-1", "corroder-pump", 1);
    expect(canBreak(s, "corroder-1")).toBe(false);
    s = pump(s, "corroder-1", "corroder-pump", 1);
    expect(canBreak(s, "corroder-1")).toBe(true);
  });
  it("an unrezzed IQ shows the Corp its printed strength 0 whatever HQ holds, and the Runner nothing: its ability is inactive (CR 1.8.3c, 3.4.3, 10.2.2a)", () => {
    let s = newGame({ hq: ["iq", "hedge-fund", "hedge-fund"] });
    s = corpInstall(s, "iq-1", { ice: "hq" });
    expect(s.corp.hand.length).toBeGreaterThan(0);
    expect(viewedStrength(s, "hq", "iq-1")).toEqual({
      runner: null,
      corp: 0,
      spectator: null,
    });
  });
  it("an unrezzed Seidr Adaptive Barrier shows the Corp its printed strength 2, not 3, and the Runner nothing: its ability is inactive (CR 1.8.3c, 10.2.2a)", () => {
    let s = newGame({ hq: ["seidr-adaptive-barrier", "hedge-fund"] });
    s = corpInstall(s, "seidr-adaptive-barrier-1", { ice: "hq" });
    expect(viewedStrength(s, "hq", "seidr-adaptive-barrier-1")).toEqual({
      runner: null,
      corp: 2,
      spectator: null,
    });
  });
});
