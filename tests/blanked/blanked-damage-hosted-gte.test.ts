/**
 * Blanked Sentinel Defense Program, Respirocytes and Side Hustle do nothing
 * (CR 9.12.1d). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), fires the card's real trigger (core damage, an
 * empty grip, a run beginning) with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks what a player sees: cards in the
 * grip and heap, counters, and credits.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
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
  installAndScore,
  newGame,
  play,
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

/** Start a run on `server` with the basic run action, at the Runner's action. */
function beginRun(s: GameState, server: "archives" | "hq"): GameState {
  const result = applyAction(toRunnerAction(s), {
    type: "basic_run",
    serverId: server,
  });
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

/** A run on Archives, played to its end. */
function runArchives(s: GameState): GameState {
  return toRunnerAction(beginRun(s, "archives"));
}

describe("blanked damage and hosted-credit triggers (CR 9.12.1d)", () => {
  it("Sentinel Defense Program: when the Runner suffers core damage the Corp does 1 net damage, and none once it is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["viktor-1-0", "sentinel-defense-program"],
          grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
        });
        // Advancing and rezzing cost credits; how the Corp got them is not
        // what this test is about.
        s.corp.credits = 20;
        s = corpInstall(s, "viktor-1-0-1", { ice: "hq" });
        s = installAndScore(s, "sentinel-defense-program-1");
        if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
          s = act(s, { type: "choose_option", optionId: "decline" });
        }
        expect(s.corp.scoreArea).toContain("sentinel-defense-program-1");
        return startRun(s, "hq", "encounter_ice", 0, {
          rez: ["viktor-1-0-1"],
        });
      },
      "sentinel-defense-program-1",
      // The Runner breaks nothing: Viktor 1.0's "Do 1 core damage" resolves,
      // then its "End the run".
      (s) => toRunnerAction(s),
    );
    expect(unblanked.after.runner.hand.length).toBe(
      unblanked.before.runner.hand.length - 2,
    );
    expect(unblanked.after.runner.discardPile.length).toBe(
      unblanked.before.runner.discardPile.length + 2,
    );
    expect(blanked.after.runner.hand.length).toBe(
      blanked.before.runner.hand.length - 1,
    );
    expect(blanked.after.runner.discardPile.length).toBe(
      blanked.before.runner.discardPile.length + 1,
    );
  });

  it("Respirocytes: the first time each turn the grip is empty the Runner draws 1 card and places 1 power counter on it, and nothing once it is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(
          newGame({
            grip: ["respirocytes", "easy-mark", "easy-mark"],
            stack: ["sure-gamble"],
          }),
        );
        // "When you install this hardware, suffer 1 meat damage": one of the
        // three other cards in the grip is trashed at random.
        s = runnerInstall(s, "respirocytes-1");
        expect(s.runner.hand.length).toBe(2);
        return s;
      },
      "respirocytes-1",
      // Empty the grip by playing or installing what is left in it.
      (s) => {
        for (const id of [...s.runner.hand]) {
          s =
            s.cards[id]!.type === "event" ? play(s, id) : runnerInstall(s, id);
        }
        return toRunnerAction(s);
      },
    );
    expect(unblanked.after.cards["respirocytes-1"]!.powerCounters ?? 0).toBe(1);
    expect(unblanked.after.runner.hand).toEqual(["sure-gamble-1"]);
    expect(blanked.after.cards["respirocytes-1"]!.powerCounters ?? 0).toBe(0);
    expect(blanked.after.runner.hand).toEqual([]);
  });

  it("Side Hustle: whenever a run begins it places 1 credit on itself, and none once it is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        const s = endTurn(newGame({ grip: ["side-hustle"] }));
        // "When you install this resource ... place 1[credit] on this resource."
        return runnerInstall(s, "side-hustle-1");
      },
      "side-hustle-1",
      (s) => beginRun(s, "archives"),
    );
    expect(unblanked.before.cards["side-hustle-1"]!.hostedCredits).toBe(1);
    expect(unblanked.after.cards["side-hustle-1"]!.hostedCredits).toBe(2);
    expect(blanked.after.cards["side-hustle-1"]!.hostedCredits).toBe(1);
  });

  it("Side Hustle: at 6 hosted credits the Runner takes them all, trashes it and draws 1 card, and nothing once it is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(
          newGame({ grip: ["side-hustle"], stack: ["easy-mark"] }),
        );
        s = runnerInstall(s, "side-hustle-1");
        // Each run begun places 1 more credit: 1 + 4 runs = 5.
        for (let run = 0; run < 4; run++) s = runArchives(s);
        s = toRunnerAction(s);
        expect(s.cards["side-hustle-1"]!.hostedCredits).toBe(5);
        return s;
      },
      "side-hustle-1",
      // A fifth run begins: the sixth credit.
      (s) => runArchives(s),
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits + 6,
    );
    expect(unblanked.after.runner.discardPile).toContain("side-hustle-1");
    expect(unblanked.after.runner.hand).toContain("easy-mark-1");
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
    expect(blanked.after.runner.discardPile).not.toContain("side-hustle-1");
    expect(blanked.after.runner.hand).not.toContain("easy-mark-1");
  });
});
