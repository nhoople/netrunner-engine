/**
 * Jinteki Biotech: Life Imagined: the [click][click][click] flip turns the
 * copy chosen before the first turn faceup, and only that copy's back side
 * is active. Expected values come from the printed text and the
 * Comprehensive Rules (v26.03) alone.
 *
 * - Jinteki Biotech: "Before taking your first turn, you may switch this
 *   identity with any copy of Jinteki Biotech. [click][click][click]: Flip
 *   this identity."
 * - CR 1.5.2a: "After completing game setup, that player may choose any copy
 *   they own to be their active identity for the duration of the game."
 * - CR 3.1.1a: "Only the side of a double-sided identity that is currently
 *   faceup is active at any given time."
 *
 * The back sides' text is not in the lookup's printed text; what each copy
 * does when it flips (The Brewery: 2 net damage; Warehouse: no net damage;
 * Agriculture Division: shuffle Archives into R&D) and the subtypes
 * (division on the front, department on the back) are taken from the case
 * description this file was written from. tl-rulings-g1-setup.test.ts
 * already checks The Brewery's 2 net damage and Warehouse's none; this file
 * adds who resolves the flip, the subtype after it, and Agriculture
 * Division.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
  setupGame,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { act, endTurn } from "../../helpers/game.js";
import { atCorpAction, drive } from "../../rulings/rulings-helpers.js";

/** `n` copies of one card, ids `<prefix>-<i>`. */
function deck(prefix: string, defId: string, n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i}`, defId }));
}

/** Take a listed action and return the new state. */
function step(s: GameState, action: Action): GameState {
  expect(legalActions(s)).toContainEqual(action);
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * A game set up from two decks (CR 1.6) with Jinteki Biotech as the Corp's
 * identity, both starting hands kept, each window passed until Jinteki
 * Biotech's copy choice opens; the Corp chooses `face` and play goes on to
 * its first action.
 */
function withCopy(face: string): GameState {
  let s = setupGame({
    corp: {
      identityId: "jinteki-biotech-life-imagined",
      cards: deck("c", "hedge-fund", 45),
    },
    runner: {
      identityId: "the-catalyst-convention-breaker",
      cards: deck("r", "sure-gamble", 45),
    },
    random: () => 0.5,
  });
  s = step(s, { type: "keep_starting_hand" });
  s = step(s, { type: "keep_starting_hand" });
  s = drive(s, () => false);
  expect(s.pendingChoice?.chooser, "the Corp chooses the copy").toBe("corp");
  s = step(s, { type: "choose_option", optionId: `jb-face:${face}` });
  s = drive(s, atCorpAction);
  expect(s.timingKey).toBe("corp.takeAction");
  return s;
}

/**
 * The Corp spends [click][click][click] on the flip; the Corp, not the
 * Runner, resolves it.
 */
function flip(s: GameState): GameState {
  expect(s.corp.clicks).toBe(3);
  s = act(s, {
    type: "use_identity_ability",
    abilityId: "jinteki-biotech-flip",
  });
  for (let i = 0; i < 5 && s.pendingChoice; i++) {
    expect(s.pendingChoice.chooser, "the Corp resolves the flip").toBe("corp");
    expect(s.pendingChoice.options).toHaveLength(1);
    s = act(s, {
      type: "choose_option",
      optionId: s.pendingChoice.options[0]!.id,
    });
  }
  expect(s.pendingChoice).toBeNull();
  expect(s.corp.clicks).toBe(0);
  return s;
}

/** The grip and heap sizes, as the Runner sees them. */
function runnerCards(s: GameState) {
  const runner = getPublicView(s, "runner").self;
  return { grip: runner.handCount, heap: runner.discardPile.length };
}

const subtypesOf = (s: GameState) => s.cards[s.corp.identityId]!.subtypes;

describe("Jinteki Biotech: the flip turns the chosen copy faceup (card text, CR 1.5.2a, 3.1.1a)", () => {
  it("with The Brewery chosen, the Corp resolves the flip, the Runner takes 2 net damage (grip -2, heap +2) and the identity's subtype is department, no longer division", () => {
    const before = withCopy("brewery");
    expect(subtypesOf(before)).toEqual(["division"]);
    const after = flip(before);
    expect(runnerCards(after)).toEqual({
      grip: runnerCards(before).grip - 2,
      heap: runnerCards(before).heap + 2,
    });
    expect(subtypesOf(after)).toEqual(["department"]);
  });

  it("control A: with Warehouse chosen, the flip does no net damage and the identity's subtype is department", () => {
    const before = withCopy("warehouse");
    expect(subtypesOf(before)).toEqual(["division"]);
    const after = flip(before);
    expect(runnerCards(after)).toEqual(runnerCards(before));
    expect(subtypesOf(after)).toEqual(["department"]);
  });

  it("control B: with Agriculture Division chosen and a card in Archives, the flip does no net damage and shuffles Archives into R&D (Archives empty, R&D grows by that many)", () => {
    let s = withCopy("agriculture");
    // Turn 1 ends with the Corp discarding to hand size (CR 5.5.4c), so
    // Archives holds a card; the flip is on turn 2.
    s = endTurn(s);
    for (let click = 0; click < 4; click++) {
      s = act(s, { type: "basic_gain_credit" });
    }
    s = drive(s, atCorpAction);
    // The engine opens a one-option "continue" choice for the Corp as its
    // turn 2 begins (sourced from the Hedge Fund in Archives); no printed
    // ability here asks a question, so it is taken and play goes on.
    if (s.pendingChoice) {
      expect(s.pendingChoice.options.map((o) => o.id)).toEqual(["continue"]);
      s = act(s, { type: "choose_option", optionId: "continue" });
    }
    s = drive(s, atCorpAction);
    expect(s.timingKey).toBe("corp.takeAction");
    const corpBefore = getPublicView(s, "corp").self;
    const inArchives = corpBefore.discardPile.length;
    expect(inArchives, "Archives holds a card").toBeGreaterThan(0);
    const runnerBefore = runnerCards(s);

    s = flip(s);
    const corpAfter = getPublicView(s, "corp").self;
    expect(corpAfter.discardPile).toHaveLength(0);
    expect(corpAfter.deckCount).toBe(corpBefore.deckCount + inArchives);
    expect(corpAfter.handCount).toBe(corpBefore.handCount);
    expect(runnerCards(s)).toEqual(runnerBefore);
    expect(subtypesOf(s)).toEqual(["department"]);
  });
});
