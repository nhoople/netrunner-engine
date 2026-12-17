/**
 * Sorocaban Blade trashes at most 1 installed Runner card in each
 * encounter, written from the CR and the printed text alone.
 *
 * Sorocaban Blade: "You cannot trash more than 1 installed Runner card with
 * this ice during each encounter. [subroutine] Trash 1 installed resource.
 * [subroutine] Trash 1 installed piece of hardware. [subroutine] Trash 1
 * installed program."
 *
 * - CR 1.2.1: "If the text of a card directly contradicts these rules, the
 *   text of the card takes precedence." The cap on the card stops the
 *   later subroutines of an encounter once one card is trashed.
 * - CR 1.19.1: "Trashing is the act of moving an object to its owner's
 *   discard pile."
 *
 * The Runner has no icebreaker that can break a sentry (Corroder breaks
 * barriers), so every subroutine fires in each encounter.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";

const BLADE = "sorocaban-blade-1";
const CASTS = "daily-casts-1";
const CHIP = "akamatsu-mem-chip-1";
const CORRODER = "corroder-1";

/**
 * Corp turn 1: Sorocaban Blade protecting HQ. Runner turn 1: Daily Casts,
 * Akamatsu Mem Chip and Corroder installed, at the Runner's last click.
 */
function board(): GameState {
  let s = newGame({
    hq: ["sorocaban-blade"],
    grip: ["daily-casts", "akamatsu-mem-chip", "corroder"],
  });
  s = corpInstall(s, BLADE, { ice: "hq" });
  s = endTurn(s);
  // Credits for the three installs (3 + 1 + 2): how the Runner got them is
  // not under test.
  s.runner.credits = 6;
  s = runnerInstall(s, CASTS);
  s = runnerInstall(s, CHIP);
  s = runnerInstall(s, CORRODER);
  return s;
}

/**
 * Run HQ, let every subroutine of Sorocaban Blade fire (rezzing it on the
 * first approach), and play the run to its end. No choice opens: each
 * subroutine has at most 1 valid target.
 */
function runHq(s: GameState, rezFirst: boolean): GameState {
  s = startRun(s, "hq", "encounter_ice", 0, rezFirst ? { rez: [BLADE] } : {});
  expect(s.cards[BLADE]!.rezzed).toBe(true);
  s = passRun(s);
  expect(s.pendingChoice).toBeNull();
  expect(s.run).toBeNull();
  return s;
}

const zoneOf = (s: GameState, id: string) => s.cards[id]!.zone;

describe("Sorocaban Blade: no more than 1 installed Runner card trashed in each encounter (CR 1.2.1, 1.19.1)", () => {
  it("first encounter: the resource subroutine trashes Daily Casts, and the hardware and program subroutines then trash nothing", () => {
    const s = runHq(board(), true);
    expect(zoneOf(s, CASTS)).toBe("runner:heap");
    expect(s.runner.discardPile).toEqual([CASTS]);
    // Control: both would be valid targets for the later subroutines.
    expect(zoneOf(s, CHIP)).toBe("runner:installed");
    expect(zoneOf(s, CORRODER)).toBe("runner:installed");
  });

  it("second encounter, a turn later, no resource installed: the hardware subroutine trashes Akamatsu Mem Chip, and the program subroutine then trashes nothing", () => {
    let s = runHq(board(), true);
    s = endTurn(toCorpAction(endTurn(s)));
    s = runHq(s, false);
    expect(zoneOf(s, CHIP)).toBe("runner:heap");
    expect(s.runner.discardPile).toEqual([CASTS, CHIP]);
    // Control: Corroder was a valid target for the program subroutine.
    expect(zoneOf(s, CORRODER)).toBe("runner:installed");
  });

  it("third encounter, only Corroder installed: the program subroutine trashes it", () => {
    let s = runHq(board(), true);
    s = endTurn(toCorpAction(endTurn(s)));
    s = runHq(s, false);
    s = endTurn(toCorpAction(endTurn(s)));
    s = runHq(s, false);
    expect(zoneOf(s, CORRODER)).toBe("runner:heap");
    expect(s.runner.discardPile).toEqual([CASTS, CHIP, CORRODER]);
  });
});
