/**
 * Synchrocyclotron: "The first double operation you play each turn costs
 * [click] less to play." Two doubles it has to see:
 *
 * - Reuse: "As an additional cost to play this operation, spend [click]."
 *   The additional cost is paid with the click of the basic action
 *   (CR 1.16.10), and the discount lowers what is paid (CR 1.16.2a).
 * - A double played by Bryan Stinson's ability: "[click]: Play a transaction
 *   operation from Archives, ignoring all costs." It follows every step of
 *   being played (CR 8.6.3, 8.6.7d), so it is a double played this turn.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, Effect, GameState } from "../../../src/index.js";
import { copyOptionalCardFields } from "../../../src/cards/copyOptionalCardFields.js";
import { getCardDef } from "../../../src/cards/load.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  takeListed,
  toCorpAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

const SYNCHRO = "synchrocyclotron-1";
const BRYAN = "bryan-stinson-1";
const REUSE = "reuse-1";
/** A double and a transaction: "Gain 5[credit] and draw 2 cards." */
const BLUE = "blue-level-clearance-1";
/** A transaction that is not a double: "Gain 9[credit]." */
const HEDGE = "hedge-fund-1";
/** A double with a play cost of 0. */
const SHUFFLE = "corporate-shuffle-1";
/** The first card the Corp draws, on turn 1. */
const DRAWN = "ice-wall-1";

const playing = (cardId: string): Action => ({
  type: "play_operation",
  cardId,
});

/** The clicks the Corp spends to play `cardId` by the basic action now. */
function clicksToPlay(s: GameState, cardId: string): number {
  const { before, state } = takeListed(s, playing(cardId));
  return before.corp.clicks - state.corp.clicks;
}

function expectCannotPlay(s: GameState, cardId: string): void {
  expect(legalActions(s)).not.toContainEqual(playing(cardId));
  expect(applyAction(s, playing(cardId)).ok).toBe(false);
}

/** The Corp takes credits with their clicks until 1 click is left. */
function downToOneClick(s: GameState): GameState {
  while (s.corp.clicks > 1) {
    s = toCorpAction(act(s, { type: "basic_gain_credit" }));
  }
  expect(s.corp.clicks).toBe(1);
  return s;
}

/** Reuse played, trashing only the Ice Wall drawn on turn 1. */
function playReuse(s: GameState): GameState {
  s = play(s, REUSE);
  s = act(s, { type: "choose_option", optionId: `reuse-trash:${DRAWN}` });
  return toCorpAction(
    act(s, { type: "choose_option", optionId: "reuse-done" }),
  );
}

describe("Reuse and Synchrocyclotron (CR 1.16.2a, 1.16.10)", () => {
  /**
   * The Corp's first action of turn 2 (3 clicks), with Synchrocyclotron
   * installed on turn 1, and rezzed then or not.
   */
  function turnTwo(rezzed: boolean): GameState {
    let s = newGame({
      hq: [
        "synchrocyclotron",
        "reuse",
        "blue-level-clearance",
        "corporate-shuffle",
      ],
      rd: Array<string>(20).fill("ice-wall"),
    });
    setZone(s, "corp:hq", [SYNCHRO, REUSE, BLUE, SHUFFLE, DRAWN]);
    // How the Corp came to have this many credits does not matter here.
    s.corp.credits = 20;
    s = corpInstall(s, SYNCHRO, "new");
    if (rezzed) s = rez(s, SYNCHRO);
    s = toCorpAction(endTurn(toCorpAction(s)));
    expect(s.corp.clicks).toBe(3);
    return s;
  }

  it("Reuse played as the first double of the turn costs 1 click in all", () => {
    expect(clicksToPlay(turnTwo(true), REUSE)).toBe(1);
  });

  it("Reuse can be played as the first double of the turn with exactly 1 click left", () => {
    const s = downToOneClick(turnTwo(true));
    expect(legalActions(s)).toContainEqual(playing(REUSE));
    expect(applyAction(s, playing(REUSE)).ok).toBe(true);
    const before = snapshot(s);
    let after = play(s, REUSE);
    after = act(after, {
      type: "choose_option",
      optionId: `reuse-trash:${DRAWN}`,
    });
    after = act(after, { type: "choose_option", optionId: "reuse-done" });
    // Its play cost is 0, and it gains 2[credit] for the one card trashed.
    expectStateDelta(before, after, {
      "corp.clicks": -1,
      "corp.credits": 2,
      [`cards.${DRAWN}.zone`]: { from: "corp:hq", to: "corp:archives" },
      [`cards.${REUSE}.zone`]: { from: "corp:hq", to: "corp:archives" },
    });
  });

  it("control: with Synchrocyclotron not rezzed, Reuse costs 2 clicks", () => {
    expect(clicksToPlay(turnTwo(false), REUSE)).toBe(2);
  });

  it("control: with Synchrocyclotron not rezzed, playing Reuse with 1 click left is refused", () => {
    const s = downToOneClick(turnTwo(false));
    expect(applyAction(s, playing(REUSE)).ok).toBe(false);
  });

  it("with Synchrocyclotron not rezzed, Reuse is not offered with 1 click left", () => {
    const s = downToOneClick(turnTwo(false));
    expect(legalActions(s)).not.toContainEqual(playing(REUSE));
  });

  it("control: Reuse played as the second double of the turn costs 2 clicks", () => {
    const s = toCorpAction(play(turnTwo(true), BLUE));
    expect(clicksToPlay(s, REUSE)).toBe(2);
  });

  /** Reuse played as the first double of a turn, with clicks left after it. */
  function afterReuse(): GameState {
    const s = turnTwo(true);
    // Enough clicks for both doubles at full price; how the Corp came to
    // have them does not matter here.
    s.corp.clicks = 4;
    return playReuse(s);
  }

  it("after Reuse was the first double of the turn, the next double costs its full 2 clicks", () => {
    expect(clicksToPlay(afterReuse(), SHUFFLE)).toBe(2);
  });

  it("after Reuse was the first double of the turn, the next double cannot be played with 1 click left", () => {
    expectCannotPlay(downToOneClick(afterReuse()), SHUFFLE);
  });

  it("control: with no double played yet this turn, that same double costs 1 click", () => {
    expect(clicksToPlay(turnTwo(true), SHUFFLE)).toBe(1);
  });
});

describe("a double played by Bryan Stinson's ability and Synchrocyclotron (CR 8.6.3, 8.6.7d)", () => {
  /**
   * The Corp's first action of turn 3 (3 clicks). Synchrocyclotron and Bryan
   * Stinson were installed and rezzed on turn 1; Blue Level Clearance and
   * Hedge Fund were played on turn 2, so both are in Archives.
   */
  function turnThree(): GameState {
    let s = newGame({
      hq: [
        "synchrocyclotron",
        "bryan-stinson",
        "blue-level-clearance",
        "hedge-fund",
        "corporate-shuffle",
      ],
      rd: Array<string>(20).fill("ice-wall"),
    });
    setZone(s, "corp:hq", [SYNCHRO, BRYAN, BLUE, HEDGE, SHUFFLE]);
    // How the Corp came to have this many credits does not matter here.
    s.corp.credits = 20;
    s = rez(corpInstall(s, SYNCHRO, "new"), SYNCHRO);
    s = rez(corpInstall(s, BRYAN, "new"), BRYAN);
    s = toCorpAction(endTurn(s));
    s = toCorpAction(play(s, BLUE));
    s = toCorpAction(play(s, HEDGE));
    s = toCorpAction(endTurn(s));
    // Fewer than 6 credits, Bryan Stinson's condition; how the Runner spent
    // down does not matter here.
    s.runner.credits = 5;
    expect(s.corp.clicks).toBe(3);
    expect(s.corp.discardPile).toEqual([BLUE, HEDGE]);
    return s;
  }

  /** `cardId` played from Archives by Bryan Stinson's ability, for 1 click. */
  function playByBryan(cardId: string, gained: number): GameState {
    const s = turnThree();
    const before = snapshot(s);
    let after = act(s, {
      type: "use_paid_ability",
      cardId: BRYAN,
      abilityId: "bryan-stinson-play-tx",
    });
    after = act(after, {
      type: "choose_option",
      optionId: `bryan-tx:${cardId}`,
    });
    after = toCorpAction(after);
    // It resolved, its own costs were ignored, and it left the game.
    expectStateDelta(before, after, {
      "corp.clicks": -1,
      "corp.credits": gained,
      [`cards.${cardId}.zone`]: {
        from: "corp:archives",
        to: "removed-from-game",
      },
    });
    return after;
  }

  it("after a double was played by the ability, the next double that turn costs its full 2 clicks", () => {
    expect(clicksToPlay(playByBryan(BLUE, 5), SHUFFLE)).toBe(2);
  });

  it("after a double was played by the ability, the next double that turn cannot be played with 1 click left", () => {
    expectCannotPlay(downToOneClick(playByBryan(BLUE, 5)), SHUFFLE);
  });

  it("control: after Hedge Fund, not a double, was played by the ability, the next double costs 1 click", () => {
    expect(clicksToPlay(playByBryan(HEDGE, 9), SHUFFLE)).toBe(1);
  });

  it("control: after Hedge Fund was played by the ability, the next double can be played with 1 click left", () => {
    const s = downToOneClick(playByBryan(HEDGE, 9));
    expect(legalActions(s)).toContainEqual(playing(SHUFFLE));
    expect(clicksToPlay(s, SHUFFLE)).toBe(1);
  });
});

describe("How a printed additional cost to play is read from the card data (CR 1.16.10b)", () => {
  const readFrom = (playAdditionalCost: Effect) => {
    const card = structuredClone(
      newGame({ hq: ["mutate"] }).cards["mutate-1"]!,
    );
    delete card.playAdditionalCost;
    copyOptionalCardFields(card, {
      ...getCardDef("mutate"),
      playAdditionalCost,
    });
    return card;
  };
  const click: Effect = {
    op: "do",
    action: { kind: "spend_click_additional_cost" },
  };

  it("only a lone [click] becomes the additional [click] every double has; a cost of several parts is kept whole", () => {
    expect(readFrom(click)).toMatchObject({ playAdditionalClick: true });
    expect(readFrom(click).playAdditionalCost).toBeUndefined();

    const several: Effect = { op: "seq", effects: [click, click] };
    expect(readFrom(several).playAdditionalCost).toEqual(several);
    expect(readFrom(several).playAdditionalClick).toBeUndefined();
  });
});
