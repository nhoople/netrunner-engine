/**
 * Bloop's additional rez cost derezzes another harmonic ice (area 7, rez
 * and derez; written from the rules and printed text alone).
 *
 * Bloop: "As an additional cost to rez this ice, derez another piece of
 * harmonic ice." Rez cost 3. Echo is a piece of harmonic ice (barrier,
 * harmonic), rez cost 2.
 *
 * CR 8.1.3: "To derez a rezzed card is to turn it facedown." Only a rezzed
 * card can be derezzed, so paying the cost leaves the other harmonic ice
 * unrezzed. CR 1.16.4c: when an additional cost is not paid, "the card is
 * not installed, rezzed, or played"; and a cost that cannot be paid cannot
 * be paid (CR 1.16.4b). With no other rezzed harmonic ice, Bloop cannot be
 * rezzed.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  startRun,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const ECHO = "echo-1";
const BLOOP = "bloop-1";

/** Echo installed protecting HQ and Bloop protecting R&D, at the Runner's turn. */
function iceInstalled(): GameState {
  let s = newGame({ hq: ["echo", "bloop"] });
  setZone(s, "corp:hq", [ECHO, BLOOP]);
  s = corpInstall(s, ECHO, { ice: "hq" });
  s = corpInstall(s, BLOOP, { ice: "rd" });
  return s;
}

/** The Runner passes priority in the approach window, giving the Corp its chance to rez (CR 9.2). */
function runnerPasses(s: GameState): GameState {
  const passed = applyAction(s, { type: "pass_window" });
  if (!passed.ok) throw new Error(passed.error);
  return passed.state;
}

const bloopRezListed = (s: GameState) =>
  legalActions(s).some((a) => a.type === "rez_ice" && a.cardId === BLOOP);

describe("Bloop: rezzing it derezzes another harmonic ice, and it cannot be rezzed without one (CR 8.1.3, 1.16.4b, 1.16.4c)", () => {
  it("with Echo rezzed, rezzing Bloop as the Runner approaches it leaves Echo unrezzed and spends 3 credits (CR 8.1.3)", () => {
    let s = iceInstalled();
    // A run on HQ, where the Corp rezzes Echo as the Runner approaches it.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [ECHO] });
    s = passRun(s);
    expect(s.cards[ECHO]?.rezzed).toBe(true);
    s = startRun(s, "rd", "approach_ice", 0);
    const before = snapshot(s);
    s = runnerPasses(s);
    const listed = legalActions(s).find(
      (a) => a.type === "rez_ice" && a.cardId === BLOOP,
    );
    expect(listed, "the Corp may rez Bloop").toBeDefined();
    const rezzed = applyAction(s, listed!);
    expect(rezzed.ok).toBe(true);
    if (rezzed.ok) s = rezzed.state;
    const derez = s.pendingChoice?.options.find((o) => o.id.includes(ECHO));
    if (derez) s = act(s, { type: "choose_option", optionId: derez.id });
    expect(s.cards[BLOOP]?.rezzed).toBe(true);
    expect(s.cards[ECHO]?.rezzed).toBe(false);
    expect(s.cards[ECHO]?.zone).toBe("server:hq:ice");
    expectStateDelta(before, s, { "corp.credits": -3 });
  });

  it("with Echo installed but unrezzed, the Corp cannot rez Bloop as the Runner approaches it (CR 1.16.4b, 1.16.4c)", () => {
    let s = iceInstalled();
    s = startRun(s, "rd", "approach_ice", 0);
    // Credits enough for the rez cost: only the derez is missing.
    s.corp.credits = 10;
    expect(s.cards[ECHO]?.rezzed).toBe(false);
    expect(bloopRezListed(s)).toBe(false);
    // The Runner passes priority, so the Corp may rez now if anything can be.
    s = runnerPasses(s);
    expect(bloopRezListed(s)).toBe(false);
    const tried = applyAction(s, { type: "rez_ice", cardId: BLOOP });
    expect(tried.ok).toBe(false);
    expect(s.cards[BLOOP]?.rezzed).toBe(false);
  });
});
