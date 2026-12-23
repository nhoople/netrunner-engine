/**
 * Blanked HQ Interface, Docklands Pass, Manuel Lattes de Moura, The Gauntlet
 * and Mwanza City Grid give no additional access and no breach credits
 * (CR 9.12.1d). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), with HQ holding only 1-point agendas, so each
 * card the Runner accesses there is stolen (CR 7.2.3) and shows in their
 * score area.
 * It breaches HQ with the card as printed and then blanked
 * (`unblankedThenBlanked`) and counts the agendas stolen, or the Corp's
 * credits.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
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

/**
 * HQ holds exactly two Hostile Takeovers (1 agenda point each) at the
 * Runner's first action: the Corp installs the Ice Wall it drew on R&D.
 */
function twoAgendasInHq(grip: readonly string[]): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "hostile-takeover"],
    rd: ["ice-wall"],
    grip,
  });
  s = corpInstall(s, "ice-wall-1", { ice: "rd" });
  return endTurn(s);
}

/** Run HQ, breach it, and steal every agenda accessed (CR 7.2.3). */
function breachHq(s: GameState): GameState {
  return passRun(startRun(s, "hq", "breach", null));
}

const stolen = (s: GameState) => s.runner.scoreArea.length;

describe("blanked Runner bonus access (CR 9.12.1d)", () => {
  it("HQ Interface: each HQ breach accesses 1 additional card, and nothing once HQ Interface is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => runnerInstall(twoAgendasInHq(["hq-interface"]), "hq-interface-1"),
      "hq-interface-1",
      breachHq,
    );
    expect(stolen(unblanked.after)).toBe(2);
    expect(stolen(blanked.after)).toBe(1);
  });

  it("Docklands Pass: the first HQ breach each turn accesses 1 additional card, and nothing once Docklands Pass is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () =>
        runnerInstall(twoAgendasInHq(["docklands-pass"]), "docklands-pass-1"),
      "docklands-pass-1",
      breachHq,
    );
    expect(stolen(unblanked.after)).toBe(2);
    expect(stolen(blanked.after)).toBe(1);
  });

  it("Manuel Lattes de Moura: an HQ breach while tagged accesses 1 additional card, and nothing once Manuel is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        const s = runnerInstall(
          twoAgendasInHq(["manuel-lattes-de-moura"]),
          "manuel-lattes-de-moura-1",
        );
        // Set directly: how the Runner came to have a tag is not what the
        // test is about.
        s.runner.tags = 1;
        return s;
      },
      "manuel-lattes-de-moura-1",
      breachHq,
    );
    expect(stolen(unblanked.after)).toBe(2);
    expect(stolen(blanked.after)).toBe(1);
  });

  it("The Gauntlet: an HQ breach accesses 1 additional card for each ice protecting HQ fully broken during the run, and nothing once The Gauntlet is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["hostile-takeover", "hostile-takeover"],
          rd: ["ice-wall"],
          grip: ["the-gauntlet", "corroder"],
        });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        // Set directly: the Runner's credits for The Gauntlet (5) and
        // Corroder (2) are not what the test is about.
        s.runner.credits = 10;
        s = runnerInstall(s, "the-gauntlet-1");
        s = runnerInstall(s, "corroder-1");
        return startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      },
      "the-gauntlet-1",
      // Corroder breaks Ice Wall's one subroutine: Ice Wall is fully broken.
      (s) =>
        passRun(
          act(s, {
            type: "break_subroutine",
            breakerId: "corroder-1",
            subIndex: 0,
          }),
        ),
    );
    expect(stolen(unblanked.after)).toBe(2);
    expect(stolen(blanked.after)).toBe(1);
  });
});

describe("blanked Mwanza City Grid (CR 9.12.1d)", () => {
  /**
   * Mwanza City Grid rezzed in the root of HQ, and five Hostile Takeovers in
   * HQ (four dealt, one drawn), at the Runner's first action.
   */
  const build = () => {
    let s = newGame({
      hq: [
        "mwanza-city-grid",
        "hostile-takeover",
        "hostile-takeover",
        "hostile-takeover",
        "hostile-takeover",
      ],
      rd: ["hostile-takeover"],
    });
    s = corpInstall(s, "mwanza-city-grid-1", { root: "hq" });
    s = rez(s, "mwanza-city-grid-1");
    return toRunnerAction(endTurn(s));
  };

  it("Mwanza City Grid: a breach of its server accesses 3 additional cards, and nothing once Mwanza is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      build,
      "mwanza-city-grid-1",
      breachHq,
    );
    expect(stolen(unblanked.after)).toBe(4);
    expect(stolen(blanked.after)).toBe(1);
  });

  it("Mwanza City Grid: when the breach ends the Corp gains 2 credits for each card accessed, and nothing once Mwanza is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      build,
      "mwanza-city-grid-1",
      breachHq,
    );
    // Four cards from HQ and Mwanza itself in the root: five accesses.
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits + 10,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
  });
});
