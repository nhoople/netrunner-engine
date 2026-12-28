/**
 * Synchrocyclotron: "The first double operation you play each turn costs
 * [click] less to play." It counts the doubles the Corp has played this turn,
 * by any route, whether or not it was rezzed then and whether or not the
 * discount was of use (CR 1.2.1, 1.16.5a, 8.6.3, 9.4.1). Triple is another
 * subtype, not a double (CR 2.16.7e).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  effectiveOperationExtraClicks,
  evalEffect,
  legalActions,
} from "../../../src/index.js";
import type { Action, Effect, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  play,
  rez,
  takeListed,
  toCorpAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

const SYNCHRO = "synchrocyclotron-1";
const AD = "accelerated-diagnostics-1";
/** A triple: "As an additional cost to play this operation, spend [click][click]." */
const TRIPLE = "ultraviolet-clearance-1";
/** Two copies of a double: "As an additional cost [...], spend [click]." */
const FIRST = "blue-level-clearance-1";
const SECOND = "blue-level-clearance-2";

/**
 * The Corp's first action of turn 2 (3 clicks), with Synchrocyclotron
 * installed on turn 1, and rezzed then or not. `top` is on top of R&D as the
 * game begins; the Corp draws one card of it on each turn.
 */
function turnTwo(rezzed: boolean, top: string[] = []): GameState {
  let s = newGame({
    hq: [
      "synchrocyclotron",
      "accelerated-diagnostics",
      "ultraviolet-clearance",
      "blue-level-clearance",
      "blue-level-clearance",
    ],
    rd: [...top, ...Array<string>(24).fill("ice-wall")],
  });
  setZone(s, "corp:hq", [SYNCHRO, AD, TRIPLE, FIRST, SECOND]);
  // How the Corp came to have this many credits does not matter here.
  s.corp.credits = 20;
  s = corpInstall(s, SYNCHRO, "new");
  if (rezzed) s = rez(s, SYNCHRO);
  s = toCorpAction(endTurn(toCorpAction(s)));
  expect(s.corp.clicks).toBe(3);
  return s;
}

/**
 * The first action of the Corp's next turn. Their discard to hand size puts
 * a card facedown in Archives, so that turn begins with a stop to continue.
 */
function nextTurn(s: GameState): GameState {
  s = toTurnBeginChoice(endTurn(s), "corp");
  s = toCorpAction(act(s, { type: "choose_option", optionId: "continue" }));
  expect(s.corp.clicks).toBe(3);
  return s;
}

const playing = (cardId: string): Action => ({
  type: "play_operation",
  cardId,
});

/** The clicks the Corp spends to play `cardId` by the basic action now. */
function clicksToPlay(s: GameState, cardId: string): number {
  const { before, state } = takeListed(s, playing(cardId));
  return before.corp.clicks - state.corp.clicks;
}

/** `cardId` is neither listed nor accepted as the Corp's next action. */
function expectCannotPlay(s: GameState, cardId: string): void {
  expect(legalActions(s)).not.toContainEqual(playing(cardId));
  expect(applyAction(s, playing(cardId)).ok).toBe(false);
}

/**
 * Accelerated Diagnostics resolving, and through it only the operation
 * `title` played. Its effect and the Corp's answers are run directly: a card
 * being looked at is in no zone list, which area 13 fixes. So the Corp does
 * not spend the click or the 1[credit] for Accelerated Diagnostics itself.
 */
function playThroughDiagnostics(state: GameState, title: string): GameState {
  const s = structuredClone(state);
  const run = (effect: Effect) => {
    s.pendingChoice = null;
    const result = evalEffect({ state: s, sourceId: AD }, effect);
    if (!result.ok) throw new Error(result.error);
  };
  const answer = (label: string) => {
    const options = s.pendingChoice?.options ?? [];
    const option = options.find((o) => o.label.startsWith(label));
    if (!option) {
      throw new Error(`no ${label} in ${options.map((o) => o.label).join()}`);
    }
    run(option.effect);
  };
  run({ op: "do", action: { kind: "accelerated_diagnostics" } });
  answer(`Play ${title}`);
  if (s.pendingChoice) answer("Play no more of them");
  expect(s.pendingChoice ?? null).toBeNull();
  // Its additional cost of a click is ignored (CR 1.16.5a).
  expect(s.corp.clicks).toBe(state.corp.clicks);
  return s;
}

describe("Synchrocyclotron rezzed all turn (CR 2.16.7e, 9.4.1)", () => {
  it("control: the first double costs 1 click and the second costs 2", () => {
    let s = turnTwo(true);
    expect(clicksToPlay(s, FIRST)).toBe(1);
    s = toCorpAction(play(s, FIRST));
    expect(clicksToPlay(s, SECOND)).toBe(2);
  });

  /** Enough clicks for a triple and then a double, each at full price. */
  function fiveClicks(): GameState {
    const s = turnTwo(true);
    // How the Corp came to have this many clicks does not matter here.
    s.corp.clicks = 5;
    return s;
  }

  it("a triple is not a double, so it costs its full 3 clicks", () => {
    expect(clicksToPlay(fiveClicks(), TRIPLE)).toBe(3);
  });

  it("a triple played first is not the first double of the turn, so the double played after it costs 1 click", () => {
    const s = toCorpAction(declineOffer(play(fiveClicks(), TRIPLE)));
    expect(clicksToPlay(s, FIRST)).toBe(1);
  });
});

describe("Synchrocyclotron rezzed after the first double of the turn was played (CR 1.2.1, 9.4.1)", () => {
  /** A double played for 2 clicks of `clicks`, then Synchrocyclotron rezzed. */
  function rezzedLate(clicks: number): GameState {
    let s = turnTwo(false);
    // How the Corp came to have this many clicks does not matter here.
    s.corp.clicks = clicks;
    expect(clicksToPlay(s, FIRST)).toBe(2);
    s = toCorpAction(rez(play(s, FIRST), SYNCHRO));
    expect(s.corp.clicks).toBe(clicks - 2);
    return s;
  }

  it("the next double is the second played this turn, so it costs 2 clicks", () => {
    expect(clicksToPlay(rezzedLate(4), SECOND)).toBe(2);
  });

  it("with 1 click left the next double cannot be played", () => {
    expectCannotPlay(rezzedLate(3), SECOND);
  });

  it("control: on the Corp's next turn the first double costs 1 click", () => {
    const s = nextTurn(rezzedLate(3));
    expect(clicksToPlay(s, SECOND)).toBe(1);
  });
});

describe("Synchrocyclotron and a double played through Accelerated Diagnostics (CR 1.2.1, 8.6.3)", () => {
  /** `id` on top of R&D on turn 2, under the cards drawn on turns 1 and 2. */
  const under = (id: string) => ["ice-wall", "ice-wall", id];

  const afterDouble = (): GameState =>
    playThroughDiagnostics(
      turnTwo(true, under("blue-level-clearance")),
      "Blue Level Clearance",
    );

  it("a later double is the second played this turn, so it costs 2 clicks", () => {
    expect(clicksToPlay(afterDouble(), FIRST)).toBe(2);
  });

  it("with 1 click left a later double cannot be played", () => {
    let s = afterDouble();
    for (const clicksLeft of [2, 1]) {
      s = toCorpAction(act(s, { type: "basic_gain_credit" }));
      expect(s.corp.clicks).toBe(clicksLeft);
    }
    expectCannotPlay(s, FIRST);
  });

  it("control: on the Corp's next turn the first double costs 1 click", () => {
    const s = nextTurn(afterDouble());
    expect(clicksToPlay(s, FIRST)).toBe(1);
  });

  it("control: after only Hedge Fund, not a double, was played through it, the next double costs 1 click", () => {
    const s = playThroughDiagnostics(
      turnTwo(true, under("hedge-fund")),
      "Hedge Fund",
    );
    expect(clicksToPlay(s, FIRST)).toBe(1);
  });
});

describe("Synchrocyclotron lowers only a double (CR 2.16.7e)", () => {
  // Every printed operation with an extra click is a double or a triple, so
  // the price function is asked directly, as the game host asks it.
  it("an operation with an extra click and no subtypes still costs that click", () => {
    const s = turnTwo(true);
    const double = s.cards[FIRST]!;
    expect(effectiveOperationExtraClicks(s, double)).toBe(0);
    const { subtypes: _double, ...plain } = double;
    expect(effectiveOperationExtraClicks(s, plain)).toBe(1);
  });
});
