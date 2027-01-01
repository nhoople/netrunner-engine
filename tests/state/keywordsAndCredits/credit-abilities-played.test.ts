/**
 * Credits gained and lost by cards no other test plays, each played as
 * printed: Amina, Clean Getaway, Hot Pursuit, Magistrate Revontulet and
 * Theophilius Bagbiter, with a second test where the printed
 * condition is not met. Written from the Comprehensive Rules and the printed
 * cards alone.
 *
 * Set directly: the credit pools, so each amount is the only thing that
 * moves them.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runToAccess,
  runnerInstall,
  score,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { startRunAt } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** An identity that does nothing when the Corp scores an agenda (the game builder's default one does). */
const PLAIN_CORP = "weyland-consortium-building-a-better-world";

describe("Amina: the first time each turn this program fully breaks a piece of ice, the Corp loses 1 credit", () => {
  /** The Runner's turn, with Amina installed and Enigma (two subroutines) rezzed on R&D. */
  function encounterEnigma(): GameState {
    let s = newGame({ hq: ["enigma"], grip: ["amina"] });
    s = endTurn(corpInstall(s, "enigma-1", { ice: "rd" }));
    s.runner.credits = 20;
    s = toRunnerAction(runnerInstall(s, "amina-1"));
    s = startRunAt(s, "rd", "encounter_ice", 0, { rez: ["enigma-1"] });
    s.corp.credits = 9;
    return s;
  }
  const breakSub = (s: GameState, subIndex: number) =>
    act(s, { type: "break_subroutine", breakerId: "amina-1", subIndex });

  it("breaking one of Enigma's two subroutines costs the Corp nothing; breaking the last one costs it 1 credit (CR 6.5.7a, 6.5.7b, 1.10.3b)", () => {
    let s = breakSub(encounterEnigma(), 0);
    expect(s.corp.credits).toBe(9);
    s = breakSub(s, 1);
    expect(s.corp.credits).toBe(8);
  });

  it("the second ice it fully breaks in a turn costs the Corp nothing (CR 6.5.7b)", () => {
    let s = breakSub(breakSub(encounterEnigma(), 0), 1);
    s = toRunnerAction(passRun(s));
    s = startRunAt(s, "rd", "encounter_ice", 0);
    s = breakSub(breakSub(s, 0), 1);
    expect(s.corp.credits).toBe(8);
  });
});

/** The Runner's first turn with 5 credits, and Ice Wall on HQ, unrezzed. */
function runnerWith(event: string): GameState {
  let s = newGame({ hq: ["ice-wall"], grip: [event] });
  s = endTurn(corpInstall(s, "ice-wall-1", { ice: "hq" }));
  s.runner.credits = 5;
  return s;
}

/** Play the run event at HQ; with `rezIceWall`, Ice Wall ends the run. */
function playAtHq(
  s: GameState,
  cardId: string,
  rezIceWall: boolean,
): GameState {
  s = act(s, { type: "play_event", cardId, serverId: "hq" });
  s = walk(s, (x) => !x.run, { rez: rezIceWall ? ["ice-wall-1"] : [] });
  return toRunnerAction(s);
}

describe("Clean Getaway: run any server; if successful, gain 6 credits", () => {
  it("a successful run gains the Runner 6 credits (CR 6.7.4, 1.10.3a)", () => {
    const s = playAtHq(runnerWith("clean-getaway"), "clean-getaway-1", false);
    // 5, less 3 to play it, and 6 gained.
    expect(s.runner.credits).toBe(8);
  });

  it("a run that Ice Wall ends gains nothing (CR 6.7.4, 6.9.6c)", () => {
    const s = playAtHq(runnerWith("clean-getaway"), "clean-getaway-1", true);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(s.runner.credits).toBe(2);
  });
});

describe("Hot Pursuit: run HQ; if successful, gain 9 credits and take 1 tag", () => {
  it("a successful run gains the Runner 9 credits and 1 tag (CR 6.7.4, 1.10.3a, 10.5.1)", () => {
    const s = playAtHq(runnerWith("hot-pursuit"), "hot-pursuit-1", false);
    // 5, less 2 to play it, and 9 gained.
    expect(s.runner.credits).toBe(12);
    expect(s.runner.tags).toBe(1);
  });

  it("a run that Ice Wall ends gains no credits and gives no tag (CR 6.7.4, 6.9.6c)", () => {
    const s = playAtHq(runnerWith("hot-pursuit"), "hot-pursuit-1", true);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(s.runner.credits).toBe(3);
    expect(s.runner.tags).toBe(0);
  });
});

describe("Magistrate Revontulet: whenever the Corp scores an agenda, the Runner loses 3 credits", () => {
  /** The Corp's turn, with Magistrate Revontulet installed (rezzed if `rezzed`) and Hostile Takeover advanced twice. */
  function readyToScore(rezzed: boolean): GameState {
    let s = newGame({
      hq: ["magistrate-revontulet", "hostile-takeover"],
      corpIdentity: PLAIN_CORP,
    });
    s = corpInstall(s, "magistrate-revontulet-1", "new");
    if (rezzed) s = rez(s, "magistrate-revontulet-1");
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = toCorpAction(endTurn(s));
    return advance(advance(s, "hostile-takeover-1"), "hostile-takeover-1");
  }
  /** Score Hostile Takeover while the Runner has `credits`. */
  function runnerCreditsAfterScore(rezzed: boolean, credits: number): number {
    let s = readyToScore(rezzed);
    s.runner.credits = credits;
    s = score(s, "hostile-takeover-1");
    expect(s.corp.scoreArea).toContain("hostile-takeover-1");
    return s.runner.credits;
  }

  it("the Corp scores: a Runner with 8 credits is left with 5 (CR 1.10.3b, 9.6.5a)", () => {
    expect(runnerCreditsAfterScore(true, 8)).toBe(5);
  });

  it("the Corp scores: a Runner with 2 credits loses both (CR 1.10.3b)", () => {
    expect(runnerCreditsAfterScore(true, 2)).toBe(0);
  });

  it("unrezzed, it takes nothing when the Corp scores (CR 9.1.8)", () => {
    expect(runnerCreditsAfterScore(false, 8)).toBe(8);
  });

  it("a stolen agenda is not one the Corp scored: the Runner pays 3 credits to steal it and loses no more (CR 1.17.3, 1.16.10)", () => {
    let s = toRunnerAction(endTurn(readyToScore(true)));
    s = runToAccess(s, serverOf(s, "hostile-takeover-1"), "hostile-takeover-1");
    s.runner.credits = 8;
    s = act(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
    expect(s.runner.credits).toBe(5);
  });
});

describe("Theophilius Bagbiter: when you install it, lose all credits in your credit pool", () => {
  it("the Runner pays 3 credits to install it, then loses the other 7 (CR 1.10.3b, 9.6.5a)", () => {
    let s = endTurn(newGame({ grip: ["theophilius-bagbiter"] }));
    s.runner.credits = 10;
    s = runnerInstall(s, "theophilius-bagbiter-1");
    expect(s.runner.installed).toContain("theophilius-bagbiter-1");
    expect(s.runner.credits).toBe(0);
  });
});
