/**
 * Blanked Hyperbaric, K2CP Turbine and The Personal Touch give an
 * icebreaker no strength (CR 9.12.1d). Each test sets the game up by legal
 * actions (tests/helpers/game.ts), runs into a piece of ice with the card
 * as printed and then blanked (`unblankedThenBlanked`), and checks what the
 * Runner may do: whether the icebreaker may break the ice's subroutine,
 * which takes strength equal to or greater than the ice's (CR 3.9.5g).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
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
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Whether `breakerId` may break the encountered ice's first subroutine now. */
const breaks = (s: GameState, breakerId: string) =>
  legalActions(s).some(
    (a) =>
      a.type === "break_subroutine" &&
      a.breakerId === breakerId &&
      a.subIndex === 0,
  );

/** `ice` protecting HQ, unrezzed, and the Runner at their first action. */
function iceOnHq(ice: string, grip: string[]): GameState {
  let s = newGame({ hq: [ice], grip });
  s = corpInstall(s, `${ice}-1`, { ice: "hq" });
  return endTurn(s);
}

/** Run HQ to the encounter with its one piece of ice, which the Corp rezzes. */
const encounter = (ice: string) => (s: GameState) =>
  startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });

describe("blanked breaker static strength (CR 9.12.1d)", () => {
  it("Hyperbaric: it gets +1 strength for each hosted power counter, and none once it is blank (CR 9.12.1d, 3.9.5g)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = iceOnHq("enigma", ["hyperbaric"]);
        // "When you install this program, place 1 power counter on it."
        s = runnerInstall(s, "hyperbaric-1");
        // "2[credit]: Place 1 power counter on this program."
        s = act(s, {
          type: "use_paid_ability",
          cardId: "hyperbaric-1",
          abilityId: s.cards["hyperbaric-1"]!.paidAbilities!.find(
            (a) => a.creditCost === 2,
          )!.id,
        });
        expect(s.cards["hyperbaric-1"]!.powerCounters).toBe(2);
        // A credit to pay for the break: 5 - 3 - 2 + 1.
        return act(toRunnerAction(s), { type: "basic_gain_credit" });
      },
      "hyperbaric-1",
      // Enigma is a code gate of strength 2; Hyperbaric's printed strength
      // is 0.
      encounter("enigma"),
    );
    expect(breaks(unblanked.after, "hyperbaric-1")).toBe(true);
    // A blank Hyperbaric has neither its strength nor its break ability.
    expect(breaks(blanked.after, "hyperbaric-1")).toBe(false);
  });

  it("K2CP Turbine: each installed non-AI icebreaker gets +2 strength, and none once the Turbine is blank (CR 9.12.1d, 3.9.5g)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = iceOnHq("wall-of-static", ["corroder", "k2cp-turbine"]);
        s = runnerInstall(s, "corroder-1");
        // The Runner clicks for credits to afford the Turbine (4).
        s = toRunnerAction(endTurn(endTurn(s)));
        return runnerInstall(s, "k2cp-turbine-1");
      },
      "k2cp-turbine-1",
      // Wall of Static has strength 3; Corroder's printed strength is 2.
      encounter("wall-of-static"),
    );
    expect(breaks(unblanked.after, "corroder-1")).toBe(true);
    expect(breaks(blanked.after, "corroder-1")).toBe(false);
  });

  it("The Personal Touch: its host icebreaker has +1 strength, and none once The Personal Touch is blank (CR 9.12.1d, 3.9.5g)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = iceOnHq("wall-of-static", ["corroder", "the-personal-touch"]);
        s = runnerInstall(s, "corroder-1");
        return act(s, {
          type: "basic_install",
          cardId: "the-personal-touch-1",
          destination: { kind: "host_card", hostId: "corroder-1" },
        });
      },
      "the-personal-touch-1",
      // Wall of Static has strength 3; Corroder's printed strength is 2.
      encounter("wall-of-static"),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["the-personal-touch-1"]!.hostId).toBe("corroder-1");
    }
    expect(breaks(unblanked.after, "corroder-1")).toBe(true);
    expect(breaks(blanked.after, "corroder-1")).toBe(false);
  });
});
