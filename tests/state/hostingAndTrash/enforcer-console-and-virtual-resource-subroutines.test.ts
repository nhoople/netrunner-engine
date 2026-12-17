/**
 * Enforcer 1.0's last two subroutines: trash 1 installed console, and trash
 * all installed virtual resources together. Written from the CR and the
 * printed text alone.
 *
 * Enforcer 1.0: "As an additional cost to rez this ice, forfeit 1 agenda.
 * Lose [click]: Break 1 subroutine on this ice. Only the Runner can use this
 * ability. [subroutine] Trash 1 installed program. [subroutine] Do 1 core
 * damage. [subroutine] Trash 1 installed console. [subroutine] Trash all
 * installed virtual resources."
 *
 * - CR 1.15.2b: only valid targets: a console (Desperado), not other
 *   hardware (Akamatsu Mem Chip); virtual resources (Data Folding, Fan
 *   Site), not other resources (Daily Casts).
 * - CR 9.12.2a: "If an effect acts on a set of cards for a single purpose,
 *   then the effect acts on all of those cards together simultaneously".
 * - CR 1.19.1: a trashed card goes to its owner's heap.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";

/**
 * The Corp scores Hostile Takeover on turn 1 and installs Enforcer 1.0
 * protecting HQ on turn 2; the Runner installs `rig` over their first two
 * turns (at most 3 on the second) and runs HQ. The Corp rezzes Enforcer,
 * forfeiting Hostile Takeover; returns at the encounter. The Runner's
 * credits are set: what they paid with is not what these tests are about.
 */
function encounterEnforcer(rig: readonly string[]): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "enforcer-1-0"],
    grip: rig.map((id) => id.replace(/-1$/, "")),
  });
  s = installAndScore(s, "hostile-takeover-1");
  // Haas-Bioroid: Precision Design's offer when an agenda is scored.
  s = act(s, { type: "choose_option", optionId: "decline" });
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 20;
  const first = rig.slice(0, 4);
  for (const id of first) s = runnerInstall(s, id);
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, "enforcer-1-0-1", { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  for (const id of rig.slice(4)) s = runnerInstall(s, id);
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = drive(s, (x) =>
    legalActions(x).some(
      (a) => a.type === "rez_ice" && a.cardId === "enforcer-1-0-1",
    ),
  );
  s = rez(s, "enforcer-1-0-1");
  return drive(s, (x) => x.run?.phase === "encounter_ice");
}

/** The Runner breaks the first two subroutines and lets the last two resolve. */
function letLastTwoFire(s: GameState): GameState {
  s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
  s = act(s, { type: "break_bioroid_subroutine", subIndex: 1 });
  return act(s, { type: "pass_window" });
}

// Four turns of play each; the first test also pays the file's warm-up, which
// ran past the 5 s default on a loaded machine.
describe(
  "Enforcer 1.0 trashes 1 console and all virtual resources (CR 9.12.2a, 1.15.2b)",
  { timeout: 30_000 },
  () => {
    it("Desperado (the console) is trashed and Akamatsu Mem Chip stays; Data Folding and Fan Site are trashed together and Daily Casts stays (CR 9.12.2a, 1.19.1)", () => {
      let s = encounterEnforcer([
        "desperado-1",
        "akamatsu-mem-chip-1",
        "data-folding-1",
        "fan-site-1",
        "daily-casts-1",
      ]);
      expect(s.cards["enforcer-1-0-1"]!.rezzed).toBe(true);
      expect(s.corp.scoreArea).toEqual([]);
      expect(s.cards["hostile-takeover-1"]!.zone).toBe("removed-from-game");
      const clicks = s.runner.clicks;
      s = letLastTwoFire(s);

      expect(s.pendingChoice).toBeNull();
      expect(s.runner.clicks).toBe(clicks - 2);
      expect(anyOrder(s.runner.discardPile)).toEqual(
        anyOrder(["desperado-1", "data-folding-1", "fan-site-1"]),
      );
      expect(anyOrder(s.runner.installed)).toEqual(
        anyOrder(["akamatsu-mem-chip-1", "daily-casts-1"]),
      );
    });

    it("control: with no console and no virtual resource installed, the same two subroutines trash nothing (CR 1.15.2b)", () => {
      let s = encounterEnforcer(["akamatsu-mem-chip-1", "daily-casts-1"]);
      s = letLastTwoFire(s);

      expect(s.pendingChoice).toBeNull();
      expect(s.runner.discardPile).toEqual([]);
      expect(anyOrder(s.runner.installed)).toEqual(
        anyOrder(["akamatsu-mem-chip-1", "daily-casts-1"]),
      );
    });
  },
);
