/**
 * A facedown installed Runner card has no subtypes for card abilities to
 * read (area 7, rez; written from the rules and printed text alone).
 *
 * CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 * characteristics (name, card type, faction, cost, subtypes, influence,
 * etc), and their abilities are not active."
 *
 * Apex: Invasive Predator: "When your turn begins, you may install 1 card
 * from your grip facedown." Corroder is a fracter icebreaker; installed
 * that way it is neither a fracter nor an icebreaker while facedown.
 *
 * Wraparound: "While there are no installed fracter programs, this ice gets
 * +7 strength." With Corroder facedown there is no installed fracter, so
 * Wraparound has strength 0 + 7 = 7; with Corroder faceup it has 0.
 *
 * Echelon: "This program gets +1 strength for each installed icebreaker
 * (including this one)." With Corroder facedown Echelon counts only itself
 * (strength 0 + 1 = 1); with Corroder faceup it counts two (strength 2).
 *
 * The strength is read through what it allows. CR 3.9.5g: "The Runner can
 * only use an interface ability on an icebreaker if the icebreaker has
 * strength greater than or equal to the strength of the encountered ice."
 * Mayfly (strength 1, "Interface → 1[credit]: Break 1 subroutine.") may
 * break Wraparound's subroutine at strength 0 and not at 7. Echelon
 * ("Interface → 1[credit]: Break 1 sentry subroutine.") may break a
 * subroutine on Swordsman (a sentry of strength 2) at strength 2 and not
 * at 1.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { atRunnerAction, drive } from "../../rulings/rulings-helpers.js";

const CORRODER = "corroder-1";

/**
 * The Corp installs `ice` protecting HQ and takes credits with its other
 * clicks; play goes on to Apex's choice as the Runner's first turn begins.
 * The Runner then installs Corroder facedown with Apex, or declines and
 * installs it faceup with the install action, installs `breaker` and
 * takes a credit.
 * Returns the encounter with `ice`, rezzed by the Corp on approach.
 */
function encounterWith(
  ice: string,
  breaker: string,
  corroder: "facedown" | "faceup" | "none",
): GameState {
  let s = newGame({
    hq: [ice],
    grip: ["corroder", breaker],
    runnerIdentity: "apex-invasive-predator",
  });
  s = corpInstall(s, `${ice}-1`, { ice: "hq" });
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atRunnerAction);
  expect(s.pendingChoice?.sourceId).toBe("apex-invasive-predator-1");
  if (corroder === "facedown") {
    s = act(s, { type: "choose_option", optionId: "accept" });
    s = act(s, {
      type: "choose_option",
      optionId: s.pendingChoice!.options.find((o) => o.id.endsWith(CORRODER))!
        .id,
    });
  } else {
    s = act(s, { type: "choose_option", optionId: "decline" });
  }
  s = toRunnerAction(s);
  if (corroder === "faceup") s = runnerInstall(s, CORRODER);
  s = runnerInstall(s, `${breaker}-1`);
  if (corroder !== "none") {
    expect(s.runner.installed).toContain(CORRODER);
  }
  // A click for a credit, so the Runner can pay to break (1[credit]).
  s = act(s, { type: "basic_gain_credit" });
  return startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
}

function mayBreakWith(s: GameState, breakerId: string): boolean {
  return legalActions(s).some(
    (a) => a.type === "break_subroutine" && a.breakerId === breakerId,
  );
}

describe("a facedown installed program is not a fracter for Wraparound (CR 8.1.4a)", () => {
  it("Wraparound keeps +7 strength with Corroder installed facedown by Apex, so Mayfly cannot break it", () => {
    const s = encounterWith("wraparound", "mayfly", "facedown");
    expect(mayBreakWith(s, "mayfly-1")).toBe(false);
  });

  it("control: with Corroder installed faceup Wraparound has no +7, so Mayfly can break it", () => {
    const s = encounterWith("wraparound", "mayfly", "faceup");
    expect(mayBreakWith(s, "mayfly-1")).toBe(true);
  });

  it("control: with no fracter installed Wraparound has +7, so Mayfly cannot break it", () => {
    const s = encounterWith("wraparound", "mayfly", "none");
    expect(mayBreakWith(s, "mayfly-1")).toBe(false);
  });
});

describe("a facedown installed program is not an icebreaker for Echelon's count (CR 8.1.4a)", () => {
  it("Echelon does not count Corroder installed facedown by Apex: at strength 1 it cannot break Swordsman (strength 2)", () => {
    const s = encounterWith("swordsman", "echelon", "facedown");
    expect(mayBreakWith(s, "echelon-1")).toBe(false);
  });

  it("control: Echelon counts Corroder installed faceup: at strength 2 it can break Swordsman", () => {
    const s = encounterWith("swordsman", "echelon", "faceup");
    expect(mayBreakWith(s, "echelon-1")).toBe(true);
  });
});
