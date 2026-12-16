/**
 * TL-rulings batch d, item 2: when in the Corp's action phase the Corp may
 * rez and score.
 *
 * CR 5.6.2a: "A paid ability window occurs, in which players may use paid
 * abilities, the Corp may rez non-ice cards, and the Corp may score
 * agendas." CR 5.6.2b: "If the Corp has any unspent [click], the Corp takes
 * an action." CR 5.6.2c: "Return to (a)." Rezzing and scoring are not
 * actions: they belong to the window of step (a), not to step (b).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  toCorpAction,
} from "../helpers/game.js";
import { must } from "../rulings/rulings-helpers.js";

const listed = (s: GameState, type: Action["type"], cardId: string) =>
  legalActions(s).some(
    (a) => a.type === type && "cardId" in a && a.cardId === cardId,
  );

/** Pass the paid ability window until the Corp's next action (CR 5.6.2c). */
function passToAction(s: GameState): GameState {
  for (let i = 0; i < 10 && s.timingKey !== "corp.takeAction"; i++) {
    s = must(s, { type: "pass_window" });
  }
  expect(s.timingKey).toBe("corp.takeAction");
  return s;
}

describe("the Corp rezzes and scores in the paid ability window of its action phase, not as its action (CR 5.6.2a, 5.6.2b)", () => {
  it("an installed asset may be rezzed in the window after the Corp's action, and not at the action itself", () => {
    let s = newGame({ hq: ["pad-campaign"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    // Step (a) after the install action: the window offers the rez.
    expect(s.pendingChoice).toBeFalsy();
    expect(listed(s, "rez_asset", "pad-campaign-1")).toBe(true);
    // Step (b), the action itself: no rez among the Corp's choices, and
    // the engine refuses one.
    s = passToAction(s);
    expect(listed(s, "rez_asset", "pad-campaign-1")).toBe(false);
    expect(
      applyAction(s, { type: "rez_asset", cardId: "pad-campaign-1" }).ok,
    ).toBe(false);
  });

  it("an agenda advanced to its requirement may be scored in the window after the Corp's action, and not at the action itself", () => {
    // Hostile Takeover: advancement requirement 2.
    let s = newGame({ hq: ["hostile-takeover"] });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = advance(s, "hostile-takeover-1");
    s = toCorpAction(endTurn(s));
    s = advance(s, "hostile-takeover-1");
    // Step (a) after the advance: the window offers the score.
    expect(s.pendingChoice).toBeFalsy();
    expect(listed(s, "score_agenda", "hostile-takeover-1")).toBe(true);
    // Step (b), the Corp's next action: no score among its choices.
    s = passToAction(s);
    expect(s.corp.clicks).toBeGreaterThan(0);
    expect(listed(s, "score_agenda", "hostile-takeover-1")).toBe(false);
    expect(
      applyAction(s, { type: "score_agenda", cardId: "hostile-takeover-1" }).ok,
    ).toBe(false);
    // After that action, step (a) comes round again and offers it (CR 5.6.2c).
    s = act(s, { type: "basic_gain_credit" });
    expect(listed(s, "score_agenda", "hostile-takeover-1")).toBe(true);
  });
});
