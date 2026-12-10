/**
 * Core damage that leaves the Runner's maximum hand size below 0 flatlines
 * the Runner at the beginning of their discard step (CR 1.7.2b, 5.5.3b,
 * 5.5.4a).
 *
 * Written from the rules and the printed text alone (TL-backfill-sample,
 * behavior 21). CR 5.5.3a: "Players begin the game with a maximum hand size
 * of five cards." CR 5.5.3b: "Each point of core damage the Runner suffers
 * permanently reduces their maximum hand size by 1 card." CR 1.7.2b: "The
 * Runner is flatlined immediately if they suffer more damage than they have
 * cards in their grip. ... The Runner is also flatlined if, at the
 * beginning of their discard step, their maximum hand size is less than 0."
 * CR 5.5.4a: "Before the Runner discards cards in their discard step, they
 * must check for a flatline."
 *
 * The damage comes from Amped Up: "Gain [click][click][click] and suffer 1
 * core damage. This damage cannot be prevented." (play cost 1). The grip
 * holds only Amped Ups and the Runner's one default card, and each copy
 * played takes itself and one random card out of the grip, so the grip
 * always holds a card when the damage comes (no flatline from damage) and
 * is empty after the last copy.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  play,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";

/**
 * At the Runner's first action, with `copies` Amped Ups and the default
 * card in the grip, play `plays` Amped Ups. Returns the state after the
 * last one, in the Runner's turn.
 */
function playAmpedUps(copies: number, plays: number): GameState {
  let s = newGame({ grip: Array<string>(copies).fill("amped-up") });
  s = toRunnerAction(endTurn(s));
  expect(s.runner.hand).toHaveLength(copies + 1);
  // Credits for the play costs; how they were gained is not what this test
  // is about.
  s.runner.credits = 20;
  for (let i = 0; i < plays; i++) {
    const copy = s.runner.hand.find((id) => id.startsWith("amped-up-"));
    if (!copy) throw new Error(`no Amped Up left to play after ${i}`);
    s = toRunnerAction(play(s, copy));
  }
  return s;
}

/**
 * Spend the Runner's clicks on credits, then play on passively to the
 * Corp's first action or the end of the game.
 */
function finishRunnerTurn(s: GameState): GameState {
  while (s.runner.clicks > 0 && !s.done) {
    s = act(s, { type: "basic_gain_credit" });
  }
  return drive(s, (x) => x.done || x.timingKey === "corp.takeAction");
}

describe("A maximum hand size below 0 flatlines the Runner at the beginning of their discard step (CR 1.7.2b, 5.5.4a)", () => {
  it("6 core damage from Amped Up leaves maximum hand size -1 and an empty grip; the game goes on during the Runner's turn (CR 1.7.2b)", () => {
    const s = playAmpedUps(11, 6);
    const view = getPublicView(s, "runner");
    expect(view.self.coreDamage).toBe(6);
    expect(view.self.maxHandSize).toBe(-1);
    expect(view.self.handCount).toBe(0);
    expect(view.done).toBe(false);
  });

  it("at the Runner's discard step with maximum hand size -1 and an empty grip, the Runner is flatlined and the Corp wins (CR 1.7.2b, 5.5.4a)", () => {
    let s = playAmpedUps(11, 6);
    const turn = s.turnNumber;
    s = finishRunnerTurn(s);
    const view = getPublicView(s, "corp");
    expect(view.done).toBe(true);
    expect(view.winner).toBe("corp");
    expect(view.winReason).toBe("flatline");
    // In the Runner's discard step: the Corp's turn has not begun.
    expect(view.activeSide).toBe("runner");
    expect(view.turnNumber).toBe(turn);
  });

  it("control: maximum hand size exactly 0 with an empty grip does not end the game at the discard step (CR 1.7.2b)", () => {
    let s = playAmpedUps(9, 5);
    let view = getPublicView(s, "runner");
    expect(view.self.coreDamage).toBe(5);
    expect(view.self.maxHandSize).toBe(0);
    expect(view.self.handCount).toBe(0);
    s = finishRunnerTurn(s);
    view = getPublicView(s, "corp");
    expect(view.done).toBe(false);
    expect(view.activeSide).toBe("corp");
  });
});
