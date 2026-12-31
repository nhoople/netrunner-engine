/**
 * When Fully Operational counts the servers it repeats for, written from the
 * printed text and the ruling alone.
 *
 * - Fully Operational (operation): "Gain 2[credit] or draw 2 cards. Repeat
 *   this process for each remote server that has a card in its root and is
 *   protected by ice."
 * - Ruling (NISEI Downfall Release Notes, 2019-04-27): the Corp can raise
 *   the number of repetitions, for example by drawing ice and installing it
 *   with Jinja City Grid, "only if this happens during the initial
 *   resolution. When the instruction to 'Repeat this process' would resolve,
 *   it then counts your servers, and that number of repetitions is locked
 *   in." With one such server the process resolves twice.
 * - Jinja City Grid (upgrade): "Whenever you draw a piece of ice, you may
 *   reveal it and install it protecting this server, paying 4[credit] less."
 * - CR 9.6.5a: conditional abilities met by one instruction resolve before
 *   the next instruction does, so the ice is installed before the count.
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
  play,
  rez,
  serverOf,
  takeListed,
  takeOffer,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const FULLY_OPERATIONAL = "fully-operational-1";
const JINJA = "jinja-city-grid-1";
const PAD = "pad-campaign-1";
const ICE_WALL = "ice-wall-1";
/** The ice on top of R&D when Fully Operational is played. */
const DRAWN = "enigma-1";

const GAIN = "Gain 2¢";
const DRAW = "Draw 2 cards";

/**
 * The Corp's turn 2, with Fully Operational in HQ and Enigma then Hedge Fund
 * on top of R&D. Jinja City Grid is rezzed alone in a remote with no ice;
 * with `matching`, PAD Campaign is in another remote that Ice Wall protects.
 */
function board(matching: boolean, top = "enigma"): GameState {
  let s = newGame({
    hq: ["jinja-city-grid", "fully-operational", "pad-campaign", "ice-wall"],
    // Drawn as turns 1 and 2 begin, then by Fully Operational.
    rd: ["hedge-fund", "hedge-fund", top, "hedge-fund"],
  });
  s = rez(corpInstall(s, JINJA, "new"), JINJA);
  if (matching) {
    s = corpInstall(s, PAD, "new");
    s = corpInstall(s, ICE_WALL, { ice: serverOf(s, PAD) });
  }
  s = toCorpAction(endTurn(s));
  expect(s.corp.deck[0]).toBe(`${top}-${top === "enigma" ? 1 : 3}`);
  return s;
}

/**
 * Play Fully Operational and answer each time the process is carried out:
 * `answers` in order, then gaining credits for any more. The Corp installs
 * drawn ice with Jinja City Grid. Returns how often the process was asked.
 */
function resolve(s: GameState, answers: readonly string[]) {
  s = play(s, FULLY_OPERATIONAL);
  let times = 0;
  for (let i = 0; i < 20 && s.pendingChoice; i++) {
    const choice = engineIdView(s, "corp").pendingChoice!;
    expect(choice.chooser).toBe("corp");
    if (choice.sourceId === FULLY_OPERATIONAL) {
      expect(anyOrder(choice.options.map((o) => o.label))).toEqual(
        anyOrder([GAIN, DRAW]),
      );
      s = takeListed(s, optionFor(s, answers[times] ?? GAIN)).state;
      times++;
    } else {
      expect(choice.sourceId).toBe(JINJA);
      s = takeOffer(s);
    }
  }
  expect(s.pendingChoice).toBeNull();
  return { s: toCorpAction(s), times };
}

/** Enigma protects Jinja City Grid's server. */
const expectIceInstalled = (s: GameState): void =>
  expect(s.servers[serverOf(s, JINJA)]!.ice).toEqual([DRAWN]);

describe("Fully Operational counts matching remotes after the first time through, then locks the number (card text; ruling 2019-04-27; CR 9.6.5a)", () => {
  it("no remote matches, and the first draw's ice is installed on Jinja City Grid's server: the process is repeated once", () => {
    const start = board(false);
    const { s, times } = resolve(start, [DRAW, GAIN]);
    expectIceInstalled(s);
    expect(times).toBe(2);
    // 1 to play, 2 gained by the repetition.
    expect(s.corp.credits).toBe(start.corp.credits - 1 + 2);
  });

  it("one remote matches, and the first draw's ice makes a second one match: the process is repeated twice", () => {
    const start = board(true);
    const { s, times } = resolve(start, [DRAW, GAIN, GAIN]);
    expectIceInstalled(s);
    expect(times).toBe(3);
    expect(s.corp.credits).toBe(start.corp.credits - 1 + 4);
  });

  it("each time asks the same two things in the same order", () => {
    const asked: { id: string; label: string }[][] = [];
    let s = play(board(true), FULLY_OPERATIONAL);
    while (s.pendingChoice?.sourceId === FULLY_OPERATIONAL) {
      asked.push(
        s.pendingChoice.options.map(({ id, label }) => ({ id, label })),
      );
      s = act(s, optionFor(s, GAIN));
    }
    const time = (name: string) => [
      { id: `fo-gain:${name}`, label: GAIN },
      { id: `fo-draw:${name}`, label: DRAW },
    ];
    expect(asked).toEqual([time("first"), time("1")]);
  });

  it("control: no remote matches and the first draw finds no ice: nothing is repeated", () => {
    const start = board(false, "hedge-fund");
    const { s, times } = resolve(start, [DRAW]);
    expect(times).toBe(1);
    expect(s.corp.credits).toBe(start.corp.credits - 1);
  });

  it("control: one remote matches: the process is carried out twice", () => {
    const start = board(true);
    const { s, times } = resolve(start, [GAIN, GAIN]);
    expect(times).toBe(2);
    expect(s.corp.credits).toBe(start.corp.credits - 1 + 4);
  });

  it("control: ice installed during the repetition adds no more: the number was locked in after the first time", () => {
    const start = board(true);
    const { s, times } = resolve(start, [GAIN, DRAW]);
    expectIceInstalled(s);
    expect(times).toBe(2);
    expect(s.corp.credits).toBe(start.corp.credits - 1 + 2);
  });
});
