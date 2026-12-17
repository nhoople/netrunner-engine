/**
 * Jeitinho: the third assassination agenda wins the game. Expected values
 * come from the printed text and the Comprehensive Rules (v26.03) alone.
 *
 * - Jeitinho: "When your turn ends, if you made a successful run on HQ,
 *   R&D, and Archives this turn, you may add this hardware to your score
 *   area as an assassination agenda worth 0 agenda points. Then, if you
 *   have 3 assassination agendas in your score area, you win the game."
 * - CR 1.2.1: card text wins over the rules on a direct contradiction; here
 *   Jeitinho adds a win condition to the two of CR 1.7.2.
 * - CR 1.7.1: "The game ends when a player meets one of their win
 *   conditions."
 * - CR 10.1.3: a card added to a score area "as an agenda" "loses all its
 *   previous properties and gains only those properties specified in the
 *   effect converting it."
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive } from "../../rulings/rulings-helpers.js";

/**
 * A game where the Corp has no ice and no agenda: HQ and R&D hold only
 * Hedge Fund and PAD Campaign (plus the engine's unnamed filler below them,
 * which no run here reaches), so no central run accesses a card that ends
 * the game. The Runner has 3 copies of Jeitinho in the grip.
 */
function jeitinhoGame(): GameState {
  return newGame({
    grip: ["jeitinho", "jeitinho", "jeitinho"],
    rd: Array.from({ length: 12 }, (_, i) =>
      i % 2 === 0 ? "hedge-fund" : "pad-campaign",
    ),
  });
}

/**
 * One Runner turn: install `jeitinho` (1 click, 1 credit), make a
 * successful run on HQ, R&D and Archives (3 clicks), and play on to the end
 * of the turn, where Jeitinho's offer opens.
 */
function turnOfRuns(s: GameState, jeitinho: string): GameState {
  s = toRunnerAction(s);
  const credits = s.runner.credits;
  s = runnerInstall(s, jeitinho);
  expect(s.runner.credits, "Jeitinho costs 1 credit").toBe(credits - 1);
  for (const serverId of ["hq", "rd", "archives"] as const) {
    s = act(s, { type: "basic_run", serverId });
    s = drive(s, (x) => !x.run);
    expect(s.pendingChoice, `no choice during the ${serverId} run`).toBeNull();
    expect(s.run).toBeNull();
  }
  expect(s.runner.clicks).toBe(0);
  s = drive(s, () => false);
  expect(s.pendingChoice?.chooser).toBe("runner");
  expect(s.pendingChoice?.sourceId).toBe(jeitinho);
  expect(s.pendingChoice?.options).toHaveLength(2);
  return s;
}

/** The option that adds Jeitinho to the score area, or the one that declines. */
function answer(s: GameState, accept: boolean): GameState {
  const option = s.pendingChoice!.options.find((o) =>
    accept ? /score area/i.test(o.label) : /decline/i.test(o.label),
  );
  expect(option, accept ? "the offer" : "declining").toBeDefined();
  return act(s, { type: "choose_option", optionId: option!.id });
}

/** Whether the game is over and who won, as each seat sees it. */
function outcome(s: GameState) {
  const runner = getPublicView(s, "runner");
  const corp = getPublicView(s, "corp");
  return {
    runner: { done: runner.done, winner: runner.winner },
    corp: { done: corp.done, winner: corp.winner },
  };
}

const goesOn = {
  runner: { done: false, winner: null },
  corp: { done: false, winner: null },
};
const runnerWins = {
  runner: { done: true, winner: "runner" },
  corp: { done: true, winner: "runner" },
};

/** The Runner's score area and score, as both seats see them. */
function scored(s: GameState) {
  const runner = engineIdView(s, "runner").self;
  const corp = engineIdView(s, "corp").opponent;
  return {
    runner: { area: anyOrder(runner.scoreArea), points: runner.scorePoints },
    corp: { area: anyOrder(corp.scoreArea), points: corp.scorePoints },
  };
}

const both = (ids: string[]) => ({
  runner: { area: anyOrder(ids), points: 0 },
  corp: { area: anyOrder(ids), points: 0 },
});

describe("Jeitinho: the third assassination agenda wins the game (Jeitinho card text, CR 1.2.1, 1.7.1)", () => {
  it.skip("after turns 1 and 2 the game goes on with 1, then 2 assassination agendas worth 0 points; when the third is added on turn 3 the game ends at once and the Runner wins (CR 1.7.1, 10.1.3, 10.3.1d; filed, area 10)", () => {
    let s = jeitinhoGame();

    s = answer(turnOfRuns(s, "jeitinho-1"), true);
    expect(outcome(s)).toEqual(goesOn);
    expect(scored(s)).toEqual(both(["jeitinho-1"]));

    s = answer(turnOfRuns(s, "jeitinho-2"), true);
    expect(outcome(s)).toEqual(goesOn);
    expect(scored(s)).toEqual(both(["jeitinho-1", "jeitinho-2"]));

    s = answer(turnOfRuns(s, "jeitinho-3"), true);
    expect(outcome(s)).toEqual(runnerWins);
  });

  it.skip("control: the Runner declines the third: the game goes on, the score area holds 2, and the third Jeitinho stays installed (CR 10.1.3, 10.3.1d; filed, area 10)", () => {
    let s = jeitinhoGame();
    s = answer(turnOfRuns(s, "jeitinho-1"), true);
    s = answer(turnOfRuns(s, "jeitinho-2"), true);
    s = answer(turnOfRuns(s, "jeitinho-3"), false);
    expect(outcome(s)).toEqual(goesOn);
    expect(scored(s)).toEqual(both(["jeitinho-1", "jeitinho-2"]));
    expect(engineIdView(s, "runner").self.installed).toContain("jeitinho-3");
  });

  it.skip("a Jeitinho added to the score area is an assassination agenda, no longer hardware or a weapon (CR 10.1.3; filed, area 10)", () => {
    const s = answer(turnOfRuns(jeitinhoGame(), "jeitinho-1"), true);
    const card = s.cards["jeitinho-1"]!;
    expect(card.type).toBe("agenda");
    expect(card.subtypes).toEqual(["assassination"]);
  });
});
