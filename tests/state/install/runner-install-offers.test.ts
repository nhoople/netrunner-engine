/**
 * The Runner's install offers match what can legally be installed
 * (CR 1.13.6c, 1.16.4b, 8.5.16, 8.1.4a).
 *
 * Written from the rules and the printed text alone (TL-backfill-3).
 *
 * - CR 1.13.6c: "If a card has an ability stipulating that it can only be
 *   installed hosted onto another card, then during the installation
 *   process a player that wishes to install that card must choose a valid
 *   destination matching the description provided. If no such destination
 *   exists before the installation process begins, the card cannot be
 *   installed." Its example names Egret.
 * - CR 1.16.4b: "If an effect directs a player to install, rez, or play a
 *   card, they must pay the associated cost if able. If they cannot, the
 *   card is not installed, rezzed, or played."
 * - CR 8.5.16d: "Pay the appropriate install cost."
 * - Apex: Invasive Predator: "You cannot install non-virtual resources.
 *   When your turn begins, you may install 1 card from your grip facedown."
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active."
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
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { atRunnerAction, drive } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** The install actions `legalActions` lists for `cardId`. */
function installsOf(s: GameState, cardId: string): Action[] {
  return legalActions(s).filter(
    (a) => a.type === "basic_install" && a.cardId === cardId,
  );
}

/** The cards hosted on `iceId`, as the Runner's seat sees them. */
function hostedOn(s: GameState, iceId: string): string[] {
  for (const server of engineIdView(s, "runner").servers) {
    const ice = server.ice.find((i) => i.id === iceId);
    if (ice) return ice.hostedCards.map((c) => c.id);
  }
  throw new Error(`no ice ${iceId} in the Runner's view`);
}

const EGRET = "egret-1";

/**
 * Ice Wall protecting HQ and another protecting R&D, both installed by the
 * Corp and unrezzed, at the Runner's first action with Egret in the grip.
 */
function egretNoRezzedIce(): GameState {
  let s = newGame({ hq: ["ice-wall", "ice-wall"], grip: ["egret"] });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "ice-wall-2", { ice: "rd" });
  return toRunnerAction(endTurn(s));
}

/**
 * As `egretNoRezzedIce`, after a run on HQ in which the Corp rezzed HQ's
 * Ice Wall on approach and its subroutine ended the run: HQ's Ice Wall is
 * rezzed, R&D's is not.
 */
function egretOneRezzedIce(): GameState {
  let s = egretNoRezzedIce();
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  return toRunnerAction(passRun(s));
}

describe("Egret installs only on a rezzed piece of ice (CR 1.13.6c)", () => {
  it("Egret is not offered, and cannot be installed, while no installed ice is rezzed (CR 1.13.6c)", () => {
    const s = egretNoRezzedIce();
    expect(engineIdView(s, "runner").self.hand).toContain(EGRET);
    expect(installsOf(s, EGRET)).toEqual([]);
    const tries: Action[] = [
      {
        type: "basic_install",
        cardId: EGRET,
        destination: { kind: "installed" },
      },
      ...["ice-wall-1", "ice-wall-2"].map((iceId): Action => ({
        type: "basic_install",
        cardId: EGRET,
        destination: { kind: "host_ice", iceId },
      })),
    ];
    for (const action of tries) {
      expect(applyAction(s, action).ok, JSON.stringify(action)).toBe(false);
    }
  });

  it("control: once a piece of ice is rezzed, Egret is offered with that ice as its only destination (CR 1.13.6c)", () => {
    const s = egretOneRezzedIce();
    expect(installsOf(s, EGRET)).toEqual([
      {
        type: "basic_install",
        cardId: EGRET,
        destination: { kind: "host_ice", iceId: "ice-wall-1" },
      },
    ]);
    expect(
      applyAction(s, {
        type: "basic_install",
        cardId: EGRET,
        destination: { kind: "host_ice", iceId: "ice-wall-2" },
      }).ok,
    ).toBe(false);

    const before = snapshot(s);
    const after = act(s, {
      type: "basic_install",
      cardId: EGRET,
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
    expect(hostedOn(after, "ice-wall-1")).toEqual([EGRET]);
    // Egret's printed install cost is 2 (CR 8.5.16d).
    expectStateDelta(before, after, { "runner.credits": -2 });
  });
});

describe("An install whose cost the Runner cannot pay is not offered (CR 1.16.4b, 8.5.16d)", () => {
  /**
   * The Runner's first action with Mimic (install cost 3) and Gordian
   * Blade (install cost 4) in the grip and the 5 credits a Runner starts
   * the game with.
   */
  function runnerWithMimicAndGordian(): GameState {
    const s = newGame({ grip: ["mimic", "gordian-blade"] });
    return toRunnerAction(endTurn(s));
  }

  it("Gordian Blade (cost 4) is not offered, and cannot be installed, with 2 credits (CR 1.16.4b)", () => {
    let s = runnerWithMimicAndGordian();
    // Installing Mimic spends 3 of the 5 credits, leaving 2.
    s = toRunnerAction(runnerInstall(s, "mimic-1"));
    expect(s.runner.credits).toBe(2);
    expect(s.runner.clicks).toBeGreaterThan(0);
    expect(installsOf(s, "gordian-blade-1")).toEqual([]);

    const result = applyAction(s, {
      type: "basic_install",
      cardId: "gordian-blade-1",
      destination: { kind: "installed" },
    });
    expect(result.ok).toBe(false);
    expect(engineIdView(s, "runner").self.hand).toContain("gordian-blade-1");
  });

  it("control: Gordian Blade is offered with 5 credits and costs 4 (CR 8.5.16d)", () => {
    const s = runnerWithMimicAndGordian();
    expect(s.runner.credits).toBe(5);
    expect(installsOf(s, "gordian-blade-1")).toEqual([
      {
        type: "basic_install",
        cardId: "gordian-blade-1",
        destination: { kind: "installed" },
      },
    ]);
    const before = snapshot(s);
    const after = runnerInstall(s, "gordian-blade-1");
    expect(engineIdView(after, "runner").self.installed).toContain(
      "gordian-blade-1",
    );
    expectStateDelta(before, after, { "runner.credits": -4 });
  });
});

describe("Apex: Invasive Predator cannot install non-virtual resources (Apex; CR 8.1.4a)", () => {
  /**
   * Apex as the Runner's identity, Daily Casts and Kati Jones (resources
   * with no virtual subtype) and Ice Carver (a virtual resource) in the
   * grip, at the Runner's first turn begin with Apex's "you may install 1
   * card from your grip facedown" offered. The Corp spends its three
   * clicks taking credits.
   */
  function apexAtTurnBegin(): GameState {
    let s = newGame({
      grip: ["daily-casts", "kati-jones", "ice-carver"],
      runnerIdentity: "apex-invasive-predator",
    });
    for (let i = 0; i < 3; i++) s = act(s, { type: "basic_gain_credit" });
    s = drive(s, atRunnerAction);
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain("decline");
    return s;
  }

  /** `apexAtTurnBegin` with the facedown install declined, at the Runner's first action. */
  function apexAtAction(): GameState {
    const s = apexAtTurnBegin();
    return toRunnerAction(
      act(s, { type: "choose_option", optionId: "decline" }),
    );
  }

  it("Daily Casts and Kati Jones, non-virtual resources, are not offered and cannot be installed (Apex)", () => {
    const s = apexAtAction();
    // Both cost 3 or less, and the Runner has 5 credits and 4 clicks.
    expect(s.runner.credits).toBe(5);
    expect(s.runner.clicks).toBe(4);
    for (const cardId of ["daily-casts-1", "kati-jones-1"]) {
      expect(installsOf(s, cardId), cardId).toEqual([]);
      expect(
        applyAction(s, {
          type: "basic_install",
          cardId,
          destination: { kind: "installed" },
        }).ok,
        cardId,
      ).toBe(false);
    }
  });

  it("control: Ice Carver, a virtual resource, is offered and installs faceup (Apex)", () => {
    const s = apexAtAction();
    expect(installsOf(s, "ice-carver-1")).toEqual([
      {
        type: "basic_install",
        cardId: "ice-carver-1",
        destination: { kind: "installed" },
      },
    ]);
    const before = snapshot(s);
    const after = runnerInstall(s, "ice-carver-1");
    expect(engineIdView(after, "runner").self.installed).toContain(
      "ice-carver-1",
    );
    expect(after.cards["ice-carver-1"]!.faceup).toBe(true);
    expectStateDelta(before, after, { "runner.credits": -3 });
  });

  it("control: Apex's facedown install may install Daily Casts, which has no card type while facedown (CR 8.1.4a)", () => {
    let s = apexAtTurnBegin();
    s = act(s, { type: "choose_option", optionId: "accept" });
    s = act(s, {
      type: "choose_option",
      optionId: "apex-fd:daily-casts-1",
    });
    expect(engineIdView(s, "runner").self.installed).toContain("daily-casts-1");
    expect(s.cards["daily-casts-1"]!.faceup).toBe(false);
  });
});
