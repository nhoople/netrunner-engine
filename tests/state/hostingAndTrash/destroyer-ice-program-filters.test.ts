/**
 * Destroyer ice that trashes only programs of a kind, written from the CR
 * and the printed text alone.
 *
 * Swordsman: "[subroutine] Trash 1 installed AI program. [subroutine] Do 1
 * net damage."
 * Hagen: "[subroutine] Trash 1 installed program that is not a decoder,
 * fracter, or killer. [subroutine] End the run."
 * Bumi 1.0: "When you rez this ice during a run against this server, you
 * may trash 1 installed trojan program."
 *
 * Mayfly is an AI icebreaker; Corroder is a fracter icebreaker; Datasucker
 * is a virus program; Slap Vandal is an AI trojan icebreaker installed on a
 * piece of ice.
 *
 * - CR 1.2.1: card text takes precedence over the rules.
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction. A target is valid for an
 *   instruction if it meets any specified requirements of that
 *   instruction". With 1 valid target there is nothing to choose.
 * - CR 1.19.1: trashing moves a card to its owner's discard pile.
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
} from "../../helpers/game.js";
import { must } from "../../rulings/rulings-helpers.js";

const zoneOf = (s: GameState, id: string) => s.cards[id]!.zone;

/**
 * From the encounter with the ice at `position`, pass until every
 * subroutine has fired: the encounter is over or a choice is open.
 */
function letSubsFire(s: GameState, position: number): GameState {
  for (let i = 0; i < 20; i++) {
    if (
      s.pendingChoice ||
      !s.run ||
      s.run.phase !== "encounter_ice" ||
      s.run.position !== position
    ) {
      return s;
    }
    s = must(s, { type: "pass_window" });
  }
  throw new Error("letSubsFire: the encounter did not end");
}

/** Runner turn 1 with `programs` installed and 2 Sure Gambles in the grip. */
function swordsmanBoard(programs: readonly string[]): GameState {
  let s = newGame({
    hq: ["swordsman"],
    grip: [...programs, "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, "swordsman-1", { ice: "hq" });
  s = endTurn(s);
  // Credits for the installs: how the Runner got them is not under test.
  s.runner.credits = 10;
  for (const p of programs) s = runnerInstall(s, `${p}-1`);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["swordsman-1"] });
  return letSubsFire(s, 0);
}

describe("Swordsman trashes only an installed AI program (CR 1.2.1, 1.15.2b)", () => {
  it("with Mayfly, Corroder and Datasucker installed, Mayfly is trashed with no choice offered; Corroder and Datasucker stay", () => {
    const s = swordsmanBoard(["mayfly", "corroder", "datasucker"]);
    // Mayfly is in the heap while the run goes on, so its own "When this
    // run ends, trash this program" did not do it.
    expect(s.run).not.toBeNull();
    expect(s.pendingChoice).toBeNull();
    expect(zoneOf(s, "mayfly-1")).toBe("runner:heap");
    expect(zoneOf(s, "corroder-1")).toBe("runner:installed");
    expect(zoneOf(s, "datasucker-1")).toBe("runner:installed");
  });

  it("control: with only Corroder and Datasucker installed, no program is trashed", () => {
    const s = swordsmanBoard(["corroder", "datasucker"]);
    expect(s.run).not.toBeNull();
    expect(s.pendingChoice).toBeNull();
    expect(zoneOf(s, "corroder-1")).toBe("runner:installed");
    expect(zoneOf(s, "datasucker-1")).toBe("runner:installed");
    // Only the net damage subroutine's card left the grip.
    expect(s.runner.discardPile).toHaveLength(1);
    expect(s.runner.discardPile).not.toContain("corroder-1");
    expect(s.runner.discardPile).not.toContain("datasucker-1");
  });
});

describe("Hagen trashes only a program that is not a decoder, fracter, or killer (CR 1.2.1, 1.15.2b)", () => {
  it("with Corroder (fracter) and Datasucker installed, Datasucker is trashed with no choice offered and Corroder stays", () => {
    let s = newGame({
      hq: ["hagen"],
      grip: ["corroder", "datasucker", "sure-gamble"],
    });
    s = corpInstall(s, "hagen-1", { ice: "hq" });
    s = endTurn(s);
    // Credits for the installs: how the Runner got them is not under test.
    s.runner.credits = 10;
    s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, "datasucker-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["hagen-1"] });
    s = letSubsFire(s, 0);
    expect(s.pendingChoice).toBeNull();
    expect(zoneOf(s, "datasucker-1")).toBe("runner:heap");
    expect(s.runner.discardPile).toEqual(["datasucker-1"]);
    expect(zoneOf(s, "corroder-1")).toBe("runner:installed");
  });
});

describe("Bumi 1.0, rezzed during a run on its server, may trash only an installed trojan program (CR 1.2.1, 1.15.2b)", () => {
  /**
   * Corp turn 1: Bumi 1.0 then Ice Wall protecting HQ (Ice Wall
   * outermost). Runner turn 1: Slap Vandal installed on Ice Wall, Corroder
   * installed, a run on HQ at the approach to Bumi 1.0, where the Corp
   * rezzes it.
   */
  function bumiRezzed(): GameState {
    let s = newGame({
      hq: ["bumi-1-0", "ice-wall"],
      grip: ["slap-vandal", "corroder", "sure-gamble"],
    });
    s = corpInstall(s, "bumi-1-0-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    expect(s.servers.hq.ice).toEqual(["ice-wall-1", "bumi-1-0-1"]);
    // Credits for the installs: how the Runner got them is not under test.
    s.runner.credits = 10;
    s = act(s, {
      type: "basic_install",
      cardId: "slap-vandal-1",
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "approach_ice", 1);
    for (
      let i = 0;
      i < 5 &&
      !legalActions(s).some(
        (a) => a.type === "rez_ice" && a.cardId === "bumi-1-0-1",
      );
      i++
    ) {
      s = must(s, { type: "pass_window" });
    }
    const rezzed = applyAction(s, { type: "rez_ice", cardId: "bumi-1-0-1" });
    if (!rezzed.ok) throw new Error(rezzed.error);
    return rezzed.state;
  }

  it("the Corp may trash or decline; trashing takes Slap Vandal with no choice of program, and Corroder stays", () => {
    let s = bumiRezzed();
    expect(s.pendingChoice?.chooser).toBe("corp");
    const options = s.pendingChoice!.options;
    expect(options).toHaveLength(2);
    const decline = options.find((o) => /decline/i.test(o.label));
    const trash = options.find((o) => o !== decline)!;
    expect(decline).toBeDefined();

    s = must(s, { type: "choose_option", optionId: trash.id });
    expect(s.pendingChoice).toBeNull();
    expect(zoneOf(s, "slap-vandal-1")).toBe("runner:heap");
    expect(s.runner.discardPile).toEqual(["slap-vandal-1"]);
    expect(zoneOf(s, "corroder-1")).toBe("runner:installed");
  });
});
