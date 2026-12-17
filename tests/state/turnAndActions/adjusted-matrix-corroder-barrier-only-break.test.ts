/**
 * Adjusted Matrix gives Corroder only a "Lose [click]" break: Corroder's own
 * 1[credit] break still breaks only barrier subroutines, written from the
 * CR and the printed text alone.
 *
 * - Adjusted Matrix: "Host icebreaker gains AI and "Interface → Lose
 *   [click]: Break 1 subroutine."" Nothing in it changes the host's other
 *   abilities.
 * - Corroder (fracter, strength 2): "Interface → 1[credit]: Break 1
 *   barrier subroutine."
 * - Enigma (code gate, strength 2): its subroutines are not barrier
 *   subroutines. Ice Wall (barrier, strength 1).
 * - CR 1.2.1: card text takes precedence over the rules.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";

const CORRODER = "corroder-1";
const MATRIX = "adjusted-matrix-1";
const ENIGMA = "enigma-1";
const WALL = "ice-wall-1";

/** Corroder's credit breaks the Runner may use now. */
const corroderBreaks = (s: GameState) =>
  legalActions(s).filter(
    (a) => a.type === "break_subroutine" && a.breakerId === CORRODER,
  );

/**
 * Enigma protecting HQ and Ice Wall protecting R&D; on the Runner's turn 1,
 * Corroder installed and, when `matrix`, Adjusted Matrix installed on it.
 * Then the Runner has 3 credits and runs `server`, encountering its ice,
 * rezzed on approach.
 */
function encounter(server: "hq" | "rd", matrix: boolean): GameState {
  let s = newGame({
    hq: ["enigma", "ice-wall"],
    grip: ["corroder", "adjusted-matrix"],
  });
  s = corpInstall(s, ENIGMA, { ice: "hq" });
  s = corpInstall(s, WALL, { ice: "rd" });
  s = endTurn(s);
  s = runnerInstall(s, CORRODER);
  if (matrix) {
    s = toRunnerAction(s);
    // Adjusted Matrix's install cost: how the Runner got it is not under test.
    s.runner.credits = 5;
    s = act(s, {
      type: "basic_install",
      cardId: MATRIX,
      destination: { kind: "host_card", hostId: CORRODER },
    });
    expect(s.cards[MATRIX]!.hostId).toBe(CORRODER);
  }
  s = toRunnerAction(s);
  // Enough credits for any credit break: not under test.
  s.runner.credits = 3;
  const ice = server === "hq" ? ENIGMA : WALL;
  return startRun(s, server, "encounter_ice", 0, { rez: [ice] });
}

describe("with Adjusted Matrix, Corroder's 1[credit] break still breaks only barrier subroutines (card text; CR 1.2.1)", () => {
  it.skip("on Enigma (code gate), Corroder's credit break is not offered and is refused (CR 3.9.5h; filed, area 11)", () => {
    const s = encounter("hq", true);
    expect(corroderBreaks(s)).toEqual([]);
    const r = applyAction(s, {
      type: "break_subroutine",
      breakerId: CORRODER,
      subIndex: 1,
    });
    expect(r.ok).toBe(false);
  });

  it("control: on Ice Wall (barrier), Corroder's credit break is offered", () => {
    const s = encounter("rd", true);
    expect(corroderBreaks(s)).toEqual([
      { type: "break_subroutine", breakerId: CORRODER, subIndex: 0 },
    ]);
  });

  it("control: without Adjusted Matrix, Corroder's credit break is not offered on Enigma", () => {
    const s = encounter("hq", false);
    expect(corroderBreaks(s)).toEqual([]);
  });
});
