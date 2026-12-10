/**
 * Parasite: "Install only on a rezzed piece of ice." (CR 1.13.6c)
 *
 * Written from the rules and the printed text alone (TL-backfill-sample,
 * behavior 16). CR 1.13.6c: "If a card has an ability stipulating that it
 * can only be installed hosted onto another card, then during the
 * installation process a player that wishes to install that card must
 * choose a valid destination matching the description provided. If no such
 * destination exists before the installation process begins, the card
 * cannot be installed."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const PARASITE = "parasite-1";

/** Parasite install actions `legalActions` lists. */
function parasiteInstalls(s: GameState): Action[] {
  return legalActions(s).filter(
    (a) => a.type === "basic_install" && a.cardId === PARASITE,
  );
}

/** `iceId` as the Runner's seat sees it. */
function iceView(s: GameState, iceId: string) {
  for (const server of engineIdView(s, "runner").servers) {
    const ice = server.ice.find((i) => i.id === iceId);
    if (ice) return ice;
  }
  throw new Error(`no ice ${iceId} in the Runner's view`);
}

/** The cards hosted on `iceId` as the Runner's seat sees them. */
function hostedOn(s: GameState, iceId: string): string[] {
  return iceView(s, iceId).hostedCards.map((c) => c.id);
}

/**
 * Ice Wall protecting HQ and another protecting R&D, both unrezzed, at the
 * Runner's first action with Parasite in the grip.
 */
function twoUnrezzedIce(): GameState {
  let s = newGame({ hq: ["ice-wall", "ice-wall"], grip: ["parasite"] });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "ice-wall-2", { ice: "rd" });
  return toRunnerAction(endTurn(s));
}

/**
 * As `twoUnrezzedIce`, after a run on HQ in which the Corp rezzed Ice Wall
 * on approach (CR 6.9.2b) and its subroutine ended the run: HQ's Ice Wall
 * is rezzed, R&D's is not, and the Runner has clicks left.
 */
function oneRezzedOneUnrezzed(): GameState {
  let s = twoUnrezzedIce();
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = passRun(s);
  return toRunnerAction(s);
}

describe("Parasite installs only on a rezzed piece of ice (CR 1.13.6c)", () => {
  it("Parasite cannot be installed while every installed piece of ice is unrezzed (CR 1.13.6c)", () => {
    const s = twoUnrezzedIce();
    expect(iceView(s, "ice-wall-1").rezzed).toBe(false);
    expect(parasiteInstalls(s)).toEqual([]);
    for (const iceId of ["ice-wall-1", "ice-wall-2"]) {
      const result = applyAction(s, {
        type: "basic_install",
        cardId: PARASITE,
        destination: { kind: "host_ice", iceId },
      });
      expect(result.ok, `Parasite onto unrezzed ${iceId}`).toBe(false);
    }
    const intoRig = applyAction(s, {
      type: "basic_install",
      cardId: PARASITE,
      destination: { kind: "installed" },
    });
    expect(intoRig.ok, "Parasite into the rig, on no ice").toBe(false);
  });

  it("Parasite onto an unrezzed piece of ice is not listed and is refused, while a rezzed one is installed (CR 1.13.6c)", () => {
    const s = oneRezzedOneUnrezzed();
    expect(iceView(s, "ice-wall-2").rezzed).toBe(false);
    const ontoUnrezzed = parasiteInstalls(s).filter(
      (a) =>
        a.type === "basic_install" &&
        a.destination.kind === "host_ice" &&
        a.destination.iceId === "ice-wall-2",
    );
    expect(ontoUnrezzed).toEqual([]);
    const result = applyAction(s, {
      type: "basic_install",
      cardId: PARASITE,
      destination: { kind: "host_ice", iceId: "ice-wall-2" },
    });
    expect(result.ok).toBe(false);
    expect(s.runner.hand).toContain(PARASITE);
  });

  it("control: Parasite installs onto a rezzed piece of ice (CR 1.13.6c)", () => {
    let s = oneRezzedOneUnrezzed();
    expect(iceView(s, "ice-wall-1").rezzed).toBe(true);
    expect(parasiteInstalls(s)).toContainEqual({
      type: "basic_install",
      cardId: PARASITE,
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
    s = act(s, {
      type: "basic_install",
      cardId: PARASITE,
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
    expect(s.runner.hand).not.toContain(PARASITE);
    expect(hostedOn(s, "ice-wall-1")).toEqual([PARASITE]);
  });
});
