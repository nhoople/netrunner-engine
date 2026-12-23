/**
 * A blanked Tyr's Hand can neither be rezzed nor trashed as an interrupt to
 * a subroutine being broken, and a blanked Mumbad Virtual Tour no longer
 * forces the Runner to trash it on access (CR 9.12.1d). Each test sets the
 * game up by legal actions (tests/helpers/game.ts), fires the card's
 * situation with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks what a player sees: cards and
 * zones, credits, whether an action is legal.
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
import type { Action, GameState, ServerId } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
  startRun,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Take `action` if the engine accepts it; otherwise the state is unchanged. */
function attempt(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  return result.ok ? result.state : s;
}

/**
 * Eli 1.0, bioroid ice, protecting HQ, and Tyr's Hand in the root of HQ
 * (rezzed on the Corp's turn when `rezzed`), with the Runner encountering
 * Eli 1.0, rezzed as they approached it.
 */
function encounterEli(rezzed: boolean): GameState {
  let s = newGame({ hq: ["eli-1-0", "tyrs-hand"] });
  s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
  s = corpInstall(s, "tyrs-hand-1", { root: "hq" });
  if (rezzed) s = rez(s, "tyrs-hand-1");
  s = endTurn(s);
  return startRun(s, "hq", "encounter_ice", 0, { rez: ["eli-1-0-1"] });
}

/**
 * Eli 1.0: "Lose [click]: Break 1 subroutine on this ice." The Runner
 * breaks its first subroutine and passes priority; then the Corp has it
 * (CR 9.2).
 */
function breakEliFirstSubroutine(s: GameState): GameState {
  s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
  return attempt(s, { type: "pass_window" });
}

describe("blanked Tyr's Hand (CR 9.12.1d)", () => {
  it("Tyr's Hand: when a subroutine would be broken on bioroid ice protecting its server, the Corp may rez it, and not once Tyr's Hand is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => encounterEli(false),
      "tyrs-hand-1",
      (s) =>
        attempt(breakEliFirstSubroutine(s), {
          type: "rez_asset",
          cardId: "tyrs-hand-1",
        }),
    );
    // Tyr's Hand costs 1 to rez.
    expect(unblanked.after.cards["tyrs-hand-1"]!.rezzed).toBe(true);
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits - 1,
    );
    expect(blanked.after.cards["tyrs-hand-1"]!.rezzed).toBe(false);
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
  });

  it("Tyr's Hand: trashing it prevents a subroutine on bioroid ice protecting its server from being broken, and it cannot once Tyr's Hand is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => encounterEli(true),
      "tyrs-hand-1",
      (s) =>
        attempt(breakEliFirstSubroutine(s), {
          type: "use_paid_ability",
          cardId: "tyrs-hand-1",
          abilityId: "tyrs-hand-prevent",
        }),
    );
    expect(unblanked.after.corp.discardPile).toContain("tyrs-hand-1");
    // The first subroutine was not broken: the Runner may break it again.
    expect(
      legalActions(unblanked.after).some(
        (a) => a.type === "break_bioroid_subroutine" && a.subIndex === 0,
      ),
    ).toBe(true);
    expect(blanked.after.cards["tyrs-hand-1"]!.zone).toBe("server:hq:root");
  });
});

describe("blanked Mumbad Virtual Tour (CR 9.12.1d)", () => {
  it("Mumbad Virtual Tour: the Runner accessing it while installed must trash it if able, and need not once it is blank (CR 9.12.1d)", () => {
    let server: ServerId = "hq";
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["mumbad-virtual-tour"] });
        s = corpInstall(s, "mumbad-virtual-tour-1", "new");
        server = serverOf(s, "mumbad-virtual-tour-1");
        // The Runner has 5 credits, its trash cost.
        return startRun(endTurn(s), server, "breach", null);
      },
      "mumbad-virtual-tour-1",
      (s) => act(s, { type: "access_card", cardId: "mumbad-virtual-tour-1" }),
    );
    expect(unblanked.after.corp.discardPile).toContain("mumbad-virtual-tour-1");
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 5,
    );
    // Blank, it is accessed like any card: the Runner may decline to trash it.
    expect(
      legalActions(blanked.after).some((a) => a.type === "finish_access"),
    ).toBe(true);
    expect(blanked.after.cards["mumbad-virtual-tour-1"]!.zone).toBe(
      `server:${server}:root`,
    );
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });
});
