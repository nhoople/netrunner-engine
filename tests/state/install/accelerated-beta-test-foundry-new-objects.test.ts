/**
 * Accelerated Beta Test with The Foundry (R20).
 *
 * Accelerated Beta Test: "When you score Accelerated Beta Test, you may look
 * at the top 3 cards of R&D. If any of those cards are ice, you may install
 * and rez them, ignoring all costs. Trash the rest of the cards you looked
 * at."
 *
 * The Foundry: Refining the Process: "The first time you rez a piece of ice
 * each turn, you may search R&D for another copy of that ice, reveal it, and
 * add it to HQ. Shuffle R&D."
 *
 * CR 1.12.3: "A card that moves from its location to a hidden or secret
 * location becomes a new object". Its example is this case: after The
 * Foundry shuffles R&D, "the other cards currently being looked at by
 * Accelerated Beta Test are shuffled along with the rest of R&D. Since the
 * cards were moved to an unknown location in R&D, Accelerated Beta Test can
 * no longer act on them, so those cards can no longer be looked at and will
 * not be installed or trashed."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  score,
  toCorpAction,
} from "../../helpers/game.js";
import { must, optionIds } from "../../rulings/rulings-helpers.js";

const choose = (s: GameState, optionId: string): GameState => {
  expect(optionIds(s), `option ${optionId}`).toContain(optionId);
  return must(s, { type: "choose_option", optionId });
};

/**
 * A game at the Corp's second turn with Accelerated Beta Test scored, its
 * "look at the top 3" taken and Ice Wall installed protecting HQ. The top 3
 * cards of R&D are Ice Wall, Enigma and Hedge Fund; another Ice Wall is
 * below them. With `foundry`, the Corp's identity is The Foundry; else the
 * engine's default identity.
 */
function scoredAndLooked(foundry: boolean): GameState {
  let s = newGame({
    ...(foundry ? { corpIdentity: "the-foundry-refining-the-process" } : {}),
    hq: ["accelerated-beta-test"],
    // The first two are drawn at the start of the Corp's turns 1 and 2.
    rd: [
      "hedge-fund",
      "hedge-fund",
      "ice-wall",
      "enigma",
      "hedge-fund",
      "ice-wall",
    ],
  });
  s = corpInstall(s, "accelerated-beta-test-1", "new");
  s = advance(s, "accelerated-beta-test-1");
  s = advance(s, "accelerated-beta-test-1");
  s = toCorpAction(endTurn(s));
  expect(s.corp.deck.slice(0, 3)).toEqual([
    "ice-wall-1",
    "enigma-1",
    "hedge-fund-3",
  ]);
  s = advance(s, "accelerated-beta-test-1");
  s = score(s, "accelerated-beta-test-1");
  s = choose(s, "abt-look");
  s = choose(s, "abt-install:ice-wall-1");
  s = choose(s, "install-dest:hq");
  return s;
}

describe("Accelerated Beta Test with The Foundry: cards shuffled back into R&D are new objects (CR 1.12.3)", () => {
  it("after The Foundry shuffles R&D, the other looked-at cards are neither installed nor trashed (CR 1.12.3 example)", () => {
    let s = scoredAndLooked(true);
    const credits = s.corp.credits;
    // Ice Wall is the first ice rezzed this turn: The Foundry searches R&D
    // for the other Ice Wall and shuffles R&D.
    s = choose(s, "search");
    s = choose(s, "choose-card:ice-wall-2");
    // Nothing left to act on: Enigma is not offered for install.
    expect(s.pendingChoice).toBeFalsy();
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(s.servers.hq!.ice).toEqual(["ice-wall-1"]);
    expect(s.corp.hand).toContain("ice-wall-2");
    // Enigma and Hedge Fund are in R&D, not installed and not in Archives.
    expect(s.corp.deck).toEqual(
      expect.arrayContaining(["enigma-1", "hedge-fund-3"]),
    );
    expect(s.corp.discardPile).toEqual([]);
    // Ignoring all costs: no credits spent (CR 1.16.5c).
    expect(s.corp.credits).toBe(credits);
  });

  it("control: without The Foundry, Enigma is installed and rezzed ignoring all costs and Hedge Fund is trashed (CR 8.5.15a, 1.16.5c)", () => {
    let s = scoredAndLooked(false);
    const credits = s.corp.credits;
    s = choose(s, "abt-install:enigma-1");
    s = choose(s, "install-dest:hq");
    // Hedge Fund is not ice: the engine asks only to go on.
    s = choose(s, "abt-skip:hedge-fund-3");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    // Each installed outermost in turn (CR 8.5.2d), ignoring the install
    // cost of 1 for Enigma behind Ice Wall (CR 1.16.5c).
    expect(s.servers.hq!.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expect(s.corp.discardPile).toEqual(["hedge-fund-3"]);
    expect(s.corp.credits).toBe(credits);
  });
});
