/**
 * Blanked Sundew, Awakening Center, LLDS Processor and Cybertrooper Talut
 * do nothing (CR 9.12.1d): no credits on the Runner's first click, no free
 * hosted install, no strength for a newly installed icebreaker. Each test
 * sets the game up by legal actions (tests/helpers/game.ts), fires the
 * card's real trigger with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks what a player sees: credits, zones,
 * or whether an action is legal.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  startRun,
  toCorpAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * Whether Corroder may break Wall of Static's subroutine now, without
 * raising its strength: "The Runner can only use an interface ability on an
 * icebreaker if the icebreaker has strength greater than or equal to the
 * strength of the encountered ice" (CR 3.9.5g). Corroder's printed strength
 * is 2 and Wall of Static's 3.
 */
const corroderBreaks = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "break_subroutine" && a.breakerId === "corroder-1",
  );

/** Wall of Static protecting HQ, unrezzed, and the Runner at their first action. */
function wallOfStatic(grip: string[]): GameState {
  let s = newGame({ hq: ["wall-of-static"], grip });
  s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
  return endTurn(s);
}

/** Install Corroder and run HQ to the encounter with Wall of Static, rezzed. */
function installCorroderAndEncounter(s: GameState): GameState {
  s = runnerInstall(s, "corroder-1");
  return startRun(s, "hq", "encounter_ice", 0, { rez: ["wall-of-static-1"] });
}

describe("blanked Corp credit and install abilities (CR 9.12.1d)", () => {
  it("Sundew: the first time the Runner spends a click in their turn the Corp gains 2 credits, and nothing once Sundew is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["sundew"] });
        s = corpInstall(s, "sundew-1", "new");
        s = rez(s, "sundew-1");
        return endTurn(s);
      },
      "sundew-1",
      (s) => act(s, { type: "basic_gain_credit" }),
    );
    for (const { before, after } of [unblanked, blanked]) {
      expect(after.runner.clicks).toBe(before.runner.clicks - 1);
    }
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits + 2,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
  });

  it("Awakening Center: the Corp can install bioroid ice onto it at no install cost, and cannot once it is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["awakening-center", "ichi-1-0"] });
        s = corpInstall(s, "awakening-center-1", "new");
        s = rez(s, "awakening-center-1");
        return toCorpAction(s);
      },
      "awakening-center-1",
      // Ichi 1.0 is bioroid ice.
      (s) => {
        const result = applyAction(s, {
          type: "basic_install",
          cardId: "ichi-1-0-1",
          destination: { kind: "host_upgrade", hostId: "awakening-center-1" },
        });
        return result.ok ? result.state : s;
      },
    );
    expect(unblanked.after.cards["ichi-1-0-1"]!.zone).toBe(
      "hosted:awakening-center-1",
    );
    expect(unblanked.after.corp.credits).toBe(unblanked.before.corp.credits);
    expect(blanked.after.corp.hand).toContain("ichi-1-0-1");
  });
});

describe("blanked icebreaker install strength (CR 9.12.1d)", () => {
  it("LLDS Processor: an icebreaker installed this turn has +1 strength, and not once LLDS is blank (CR 9.12.1d, 3.9.5g)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () =>
        runnerInstall(
          wallOfStatic(["llds-processor", "corroder"]),
          "llds-processor-1",
        ),
      "llds-processor-1",
      installCorroderAndEncounter,
    );
    // Corroder 2 + 1 meets Wall of Static's 3.
    expect(corroderBreaks(unblanked.after)).toBe(true);
    expect(corroderBreaks(blanked.after)).toBe(false);
  });

  it("Cybertrooper Talut: a non-AI icebreaker installed this turn has +2 strength, and not once Talut is blank (CR 9.12.1d, 3.9.5g)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () =>
        runnerInstall(
          wallOfStatic(["cybertrooper-talut", "corroder"]),
          "cybertrooper-talut-1",
        ),
      "cybertrooper-talut-1",
      installCorroderAndEncounter,
    );
    // Corroder 2 + 2 is past Wall of Static's 3.
    expect(corroderBreaks(unblanked.after)).toBe(true);
    expect(corroderBreaks(blanked.after)).toBe(false);
  });
});
