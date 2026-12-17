/**
 * Read-Write Share: its limit of 4 hosted cards, and an empty grip or
 * stack, written from the CR and the printed text alone.
 *
 * - Read-Write Share (program, install 0): "Limit 4 hosted cards. When you
 *   install this program and when your turn begins, you may host 1 card
 *   from your grip facedown on this program to draw 1 card."
 * - CR 1.2.4: as much of an instruction as possible is carried out; the
 *   parts that are not possible are ignored.
 */
import { describe, expect, it } from "vitest";
import { legalActions, queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { atRunnerAction, drive } from "../../rulings/rulings-helpers.js";

const RWS = "read-write-share-1";

/** The seats `queryLegality` lets answer the open choice. */
function choosers(s: GameState): string[] {
  return [
    ...new Set(
      queryLegality(s)
        .legal.filter((e) => e.action.type === "choose_option")
        .map((e) => e.actor),
    ),
  ];
}

const hostedCount = (s: GameState) => s.cards[RWS]!.hostedCardIds?.length ?? 0;

/** Host the first grip card the open Read-Write Share offer names. */
function hostOne(s: GameState): GameState {
  expect(s.pendingChoice?.sourceId).toBe(RWS);
  const option = s.pendingChoice!.options.find((o) =>
    s.runner.hand.some((id) => o.label.includes(s.cards[id]!.title)),
  )!;
  return act(s, { type: "choose_option", optionId: option.id });
}

/**
 * From the Runner's action, end the Runner's turn, play the Corp's turn
 * (each click takes a credit), and stop when the Runner's next turn begins:
 * at the first choice, or at the Runner's first action.
 */
function toRunnerTurnBegins(s: GameState): GameState {
  s = endTurn(s);
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return drive(s, (x) => Boolean(x.pendingChoice) || atRunnerAction(x));
}

describe("Read-Write Share hosts at most 4 cards (card text: Limit 4 hosted cards)", () => {
  /**
   * Read-Write Share installed with a grip of 2 (Sure Gamble, Easy Mark),
   * hosting 1 card on install and 1 at each turn begin, until the turn
   * begins with `hosted` cards on it.
   */
  function turnBeginsWith(hosted: number): GameState {
    let s = newGame({
      grip: ["read-write-share", "sure-gamble", "easy-mark"],
      stack: ["diesel", "diesel", "diesel", "diesel", "diesel", "diesel"],
      // The Corp draws each turn: enough cards for the turns played.
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
    });
    setZone(s, "runner:grip", [RWS, "sure-gamble-1", "easy-mark-1"]);
    s = endTurn(s);
    s = hostOne(runnerInstall(s, RWS));
    for (let turn = 0; hostedCount(s) < hosted && turn < 6; turn++) {
      s = toRunnerTurnBegins(s);
      s = hostOne(s);
      s = toRunnerAction(s);
    }
    expect(hostedCount(s)).toBe(hosted);
    return toRunnerTurnBegins(s);
  }

  it("with 3 cards hosted, the Runner's turn begins with the offer, made to the Runner", () => {
    const s = turnBeginsWith(3);
    expect(s.runner.hand).toHaveLength(2);
    expect(s.pendingChoice?.sourceId).toBe(RWS);
    expect(choosers(s)).toEqual(["runner"]);
    // One option per grip card, and the decline ("you may").
    expect(s.pendingChoice!.options).toHaveLength(3);
    for (const id of s.runner.hand) {
      expect(
        s.pendingChoice!.options.filter((o) =>
          o.label.includes(s.cards[id]!.title),
        ).length,
      ).toBeGreaterThan(0);
    }
  });

  it("with 4 cards hosted, the Runner's turn begins with no offer to host", () => {
    const s = turnBeginsWith(4);
    expect(s.runner.hand).toHaveLength(2);
    expect(s.pendingChoice).toBeNull();
    expect(atRunnerAction(s)).toBe(true);
    expect(s.activeSide).toBe("runner");
    expect(hostedCount(s)).toBe(4);
  });
});

describe("Read-Write Share with an empty grip or stack (CR 1.2.4)", () => {
  it("with an empty grip, installing it opens no choice: the Runner has 3 clicks and takes their next action", () => {
    let s = newGame({ grip: ["read-write-share"] });
    setZone(s, "runner:grip", [RWS]);
    s = endTurn(s);
    const deck = [...s.runner.deck];
    s = runnerInstall(s, RWS);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toContain(RWS);
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(3);
    expect(s.activeSide).toBe("runner");
    expect(legalActions(s).some((a) => a.type === "basic_gain_credit")).toBe(
      true,
    );
    expect(hostedCount(s)).toBe(0);
    expect(s.runner.deck).toEqual(deck);
    expect(s.runner.hand).toEqual([]);
  });

  it("with an empty stack, hosting Sure Gamble hosts it facedown and draws nothing", () => {
    let s = newGame({ grip: ["read-write-share", "sure-gamble"] });
    setZone(s, "runner:grip", [RWS, "sure-gamble-1"]);
    // The Runner starts the game with no stack (CR 1.6.5).
    setZone(s, "runner:stack", []);
    s = endTurn(s);
    s = runnerInstall(s, RWS);
    const option = s.pendingChoice?.options.find((o) =>
      o.label.includes("Sure Gamble"),
    );
    expect(option).toBeDefined();
    s = act(s, { type: "choose_option", optionId: option!.id });
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["sure-gamble-1"]!.zone).toBe(`hosted:${RWS}`);
    expect(s.cards["sure-gamble-1"]!.faceup).toBe(false);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.deck).toEqual([]);
    expect(s.done).toBe(false);
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(3);
  });
});
