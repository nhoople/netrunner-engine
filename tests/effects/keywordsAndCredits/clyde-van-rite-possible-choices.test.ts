/**
 * Clyde Van Rite offers the Runner only what they can do in full, written
 * from the CR and the printed text alone.
 *
 * - Clyde Van Rite (asset): "When your turn begins, the Runner must pay
 *   1[credit] or trash the top card of the stack."
 * - CR 9.12.3c: "If the 'must' ability presents a player with a choice
 *   between two or more effects, that player must choose an effect that can
 *   be fully resolved. If none of the choices can be fully resolved, then
 *   the 'must' ability does nothing."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  optionFor,
  rez,
  takeOffer,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

const CLYDE = "clyde-van-rite-1";
const TOP = "sure-gamble-1";

const atCorpAction = (s: GameState): boolean =>
  s.timingKey === "corp.takeAction" && s.activeSide === "corp";

/**
 * Clyde Van Rite is rezzed on the Corp's turn 1, and the Corp's turn 2
 * begins with `credits` in the Runner's pool and a stack that is empty or
 * has Sure Gamble on top. Returns the Runner's choice, or the Corp's first
 * action when nothing is asked.
 */
function turnBegins(credits: number, stack: "empty" | "cards"): GameState {
  let s = newGame({ hq: ["clyde-van-rite"], stack: ["sure-gamble"] });
  // The Runner's deck as the game starts: no card is drawn from it here.
  if (stack === "empty") setZone(s, "runner:stack", []);
  s = rez(corpInstall(s, CLYDE, "new"), CLYDE);
  s = endTurn(s);
  for (let i = 0; i < 3; i++) s = act(s, { type: "basic_gain_credit" });
  // The pool is what the test is given, not what it is about.
  s.runner.credits = credits;
  // The last click gains no credit: a run on an empty Archives.
  s = act(s, { type: "basic_run", serverId: "archives" });
  s = walk(s, (x) => x.pendingChoice?.sourceId === CLYDE || atCorpAction(x));
  expect(s.runner.credits).toBe(credits);
  expect(s.activeSide).toBe("corp");
  return s;
}

/** What Clyde Van Rite asks the Runner, by label; none when it asks nothing. */
function asked(s: GameState): string[] {
  if (s.pendingChoice?.sourceId !== CLYDE) return [];
  const choice = engineIdView(s, "runner").pendingChoice!;
  expect(choice.chooser).toBe("runner");
  return choice.options.map((o) => o.label);
}

/** The Corp's turn goes on to its first action, with its 3 clicks. */
function expectTurnGoesOn(s: GameState): GameState {
  s = walk(s, atCorpAction);
  expect(s.corp.clicks).toBe(3);
  return s;
}

describe("Clyde Van Rite: the Runner chooses among the effects that can be fully resolved (card text; CR 9.12.3c)", () => {
  it("with 3 credits and an empty stack, trashing the top card is not offered and the Runner pays 1", () => {
    let s = turnBegins(3, "empty");
    expect(asked(s).filter((label) => /trash/i.test(label))).toEqual([]);
    if (s.pendingChoice) s = takeOffer(s, "Pay 1");
    s = expectTurnGoesOn(s);
    expect(s.runner.credits).toBe(2);
    expect(s.runner.discardPile).toEqual([]);
  });

  it("with no credits and an empty stack, nothing is asked, nothing happens and the Corp's turn goes on", () => {
    let s = turnBegins(0, "empty");
    expect(asked(s)).toEqual([]);
    s = expectTurnGoesOn(s);
    expect(s.runner.credits).toBe(0);
    expect(s.runner.discardPile).toEqual([]);
  });

  it("control: with no credits and cards in the stack, paying is not offered and the top card is trashed", () => {
    let s = turnBegins(0, "cards");
    expect(asked(s).filter((label) => /pay/i.test(label))).toEqual([]);
    const { deck } = s.runner;
    if (s.pendingChoice) s = takeOffer(s, "Trash the top card");
    s = expectTurnGoesOn(s);
    expect(s.runner.credits).toBe(0);
    // Trashed as the turn began, whether or not the Runner had to say so.
    expect(s.runner.discardPile).toEqual([TOP]);
    expect(s.runner.deck).toEqual(deck.filter((id) => id !== TOP));
  });

  describe("control: with 3 credits and cards in the stack, the Runner decides", () => {
    const labels = ["Pay 1¢", "Trash the top card of the stack"];

    it("paying costs 1 credit and leaves the stack", () => {
      let s = turnBegins(3, "cards");
      expect(anyOrder(asked(s))).toEqual(anyOrder(labels));
      const { deck } = s.runner;
      s = expectTurnGoesOn(act(s, optionFor(s, labels[0]!)));
      expect(s.runner.credits).toBe(2);
      expect(s.runner.deck).toEqual(deck);
      expect(s.runner.discardPile).toEqual([]);
    });

    it("trashing trashes the top card and costs nothing", () => {
      let s = turnBegins(3, "cards");
      const { deck } = s.runner;
      s = expectTurnGoesOn(act(s, optionFor(s, labels[1]!)));
      expect(s.runner.credits).toBe(3);
      expect(s.runner.deck).toEqual(deck.slice(1));
      expect(s.runner.discardPile).toEqual([TOP]);
    });
  });
});
