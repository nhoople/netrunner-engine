/**
 * Blanked ice loses its own static strength abilities and keeps its printed
 * strength (CR 9.12.1d): Wraparound's +7 and Ice Wall's +1 per advancement
 * counter. Hush blanks its host ice the same way. Each test sets the game up
 * by legal actions (tests/helpers/game.ts), has the Runner encounter the ice
 * with the card as printed and then blanked (`unblankedThenBlanked`), and
 * checks whether a breaker of known strength may break its subroutine:
 * "The Runner can only use an interface ability on an icebreaker if the
 * icebreaker has strength greater than or equal to the strength of the
 * encountered ice" (CR 3.9.5g).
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
  advance,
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

/** Whether `breakerId` may break the first subroutine of the ice encountered. */
function mayBreak(s: GameState, breakerId: string): boolean {
  return legalActions(s).some(
    (a) =>
      a.type === "break_subroutine" &&
      a.breakerId === breakerId &&
      a.subIndex === 0,
  );
}

/**
 * Wraparound protecting HQ, Mayfly installed (an AI breaker of strength 1,
 * not a fracter), and the Runner encountering the rezzed Wraparound.
 */
function encounterWraparound(extra: readonly string[] = []): GameState {
  let s = newGame({ hq: ["wraparound"], grip: ["mayfly", ...extra] });
  s = corpInstall(s, "wraparound-1", { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "mayfly-1");
  return s;
}

describe("blanked ice static strength (CR 9.12.1d)", () => {
  it("Wraparound: with no fracter installed it gets +7 strength, and keeps only its printed 0 once Wraparound is blank (CR 9.12.1d, 3.9.5g)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => encounterWraparound(),
      "wraparound-1",
      (s) => startRun(s, "hq", "encounter_ice", 0, { rez: ["wraparound-1"] }),
    );
    // Mayfly has strength 1: it cannot break a strength 7 Wraparound.
    expect(mayBreak(unblanked.after, "mayfly-1")).toBe(false);
    expect(mayBreak(blanked.after, "mayfly-1")).toBe(true);
  });

  it("Ice Wall: it gets +1 strength for each hosted advancement counter, and keeps only its printed 1 once Ice Wall is blank (CR 9.12.1d, 3.9.5g)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["ice-wall"], grip: ["corroder"] });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        // "You can advance this ice."
        s = advance(s, "ice-wall-1");
        s = advance(s, "ice-wall-1");
        s = endTurn(s);
        return runnerInstall(s, "corroder-1");
      },
      "ice-wall-1",
      (s) => startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] }),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["ice-wall-1"]!.advancementCounters).toBe(2);
    }
    // Corroder has strength 2: Ice Wall with 2 counters has strength 3.
    expect(mayBreak(unblanked.after, "corroder-1")).toBe(false);
    expect(mayBreak(blanked.after, "corroder-1")).toBe(true);
  });

  it("Hush: its host ice loses all abilities but its printed subroutines, so Wraparound loses its +7, and Wraparound keeps it once Hush is blank (CR 9.12.1d, 3.9.5g)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        const s = encounterWraparound(["hush"]);
        // "Install only on a piece of ice."
        return act(s, {
          type: "basic_install",
          cardId: "hush-1",
          destination: { kind: "host_ice", iceId: "wraparound-1" },
        });
      },
      "hush-1",
      (s) => startRun(s, "hq", "encounter_ice", 0, { rez: ["wraparound-1"] }),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["hush-1"]!.hostId).toBe("wraparound-1");
    }
    expect(mayBreak(unblanked.after, "mayfly-1")).toBe(true);
    expect(mayBreak(blanked.after, "mayfly-1")).toBe(false);
  });
});
