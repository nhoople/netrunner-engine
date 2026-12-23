/**
 * Blanked Baba Yaga does not gain the paid abilities of the icebreakers it
 * hosts (CR 9.12.1d). The test sets the game up by legal actions
 * (tests/helpers/game.ts), uses the gained ability with Baba Yaga as
 * printed and then blanked (`unblankedThenBlanked`), and checks what a
 * player sees: credits, Baba Yaga's strength, and whether the ability can
 * be used.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  applyAction,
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
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("blanked paid-ability gain (CR 9.12.1d)", () => {
  // Skipped as a finding: the engine lists Baba Yaga's use of Gordian
  // Blade's +1 strength, then refuses it ("Pump requires an icebreaker");
  // Baba Yaga is an icebreaker.
  it.skip("Baba Yaga: it gains the paid abilities of a hosted icebreaker, so it can use Gordian Blade's +1 strength, and not once Baba Yaga is blank (CR 9.12.1d) (filed, area 11)", () => {
    // Gordian Blade: "1[credit]: +1 strength for the remainder of this run."
    let pumpId = "";
    const babaPumps = () => ({
      type: "use_paid_ability" as const,
      cardId: "baba-yaga-1",
      abilityId: pumpId,
    });
    const listed = (s: GameState) =>
      legalActions(s).some(
        (a) =>
          a.type === "use_paid_ability" &&
          a.cardId === "baba-yaga-1" &&
          a.abilityId === pumpId,
      );
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["enigma"],
          grip: ["baba-yaga", "gordian-blade"],
        });
        s = corpInstall(s, "enigma-1", { ice: "hq" });
        s = endTurn(s);
        // Baba Yaga and Gordian Blade cost 9; how the Runner got the
        // credits is not what this is about.
        s.runner.credits = 15;
        s = runnerInstall(s, "baba-yaga-1");
        // "You may host any number of non-AI icebreaker programs on this
        // program."
        s = act(s, {
          type: "basic_install",
          cardId: "gordian-blade-1",
          destination: { kind: "host_card", hostId: "baba-yaga-1" },
        });
        pumpId = s.cards["gordian-blade-1"]!.paidAbilities![0]!.id;
        return startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
      },
      "baba-yaga-1",
      (s) => {
        const result = applyAction(s, babaPumps());
        return result.ok ? result.state : s;
      },
    );
    expect(listed(unblanked.before)).toBe(true);
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 1,
    );
    expect(unblanked.after.cards["baba-yaga-1"]!.strength).toBe(
      (unblanked.before.cards["baba-yaga-1"]!.strength ?? 0) + 1,
    );
    expect(listed(blanked.before)).toBe(false);
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
    expect(blanked.after.cards["baba-yaga-1"]!.strength).toBe(
      blanked.before.cards["baba-yaga-1"]!.strength,
    );
  });
});
