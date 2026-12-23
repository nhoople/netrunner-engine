/**
 * The Foundry: Refining the Process searches R&D for another copy of the
 * ice the Corp rezzed. Whether R&D holds one is hidden from the Runner
 * until a copy is found and revealed. Expected values come from the rules
 * and the printed text only:
 *
 * - The Foundry: "The first time you rez a piece of ice each turn, you may
 *   search R&D for another copy of that ice, reveal it, and add it to HQ.
 *   Shuffle R&D."
 * - CR 8.7.1a: the searching player may look at a hidden zone "so long as
 *   they maintain that zone as hidden or secret as necessary to the other
 *   player."
 * - CR 8.7.2e: "If a player is searching a deck for one or more cards with
 *   specified criteria, they may choose to fail to find anything, even if
 *   one or more cards matching the criteria exist in that deck."
 * - CR 1.21.3: "To reveal a card is to show its front face to all players".
 * - CR 10.2.2a: hidden information includes "cards in HQ or R&D". CR
 *   10.2.2b: "A player cannot learn hidden information without the aid of a
 *   game effect, rule, or another player verbally communicating the
 *   information." CR 10.2.3a: a spectator sees open information only.
 *
 * Form: two games that differ only in one R&D card (`rd-x`): another Enigma
 * in one, a Hedge Fund in the other. The Corp installs Enigma protecting
 * HQ and rezzes it as the Runner approaches it (CR 6.9.2b).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  score,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, startRunAt } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const VIEWERS: readonly Viewer[] = ["runner", "spectator"];

/** One host move: the action alone, nothing answered for either player. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

function options(s: GameState): Action[] {
  return legalActions(s).filter((a) => a.type === "choose_option");
}

/**
 * The Foundry is the Corp's identity; `rd-x` (another Enigma, or a Hedge
 * Fund) is third in R&D. Turn 1: Enigma installed protecting HQ. The Runner
 * runs HQ and the Corp rezzes Enigma on approach, its first ice rez this
 * turn. Returns the state the rez leaves.
 */
function rezEnigma(copyInRd: boolean): GameState {
  let s = newGame({
    corpIdentity: "the-foundry-refining-the-process",
    hq: ["enigma"],
  });
  putCard(s, copyInRd ? "enigma" : "hedge-fund", "corp:rd", {
    id: "rd-x",
    index: 2,
  });
  s = corpInstall(s, "enigma-1", { ice: "hq" });
  s = startRunAt(toRunnerAction(s), "hq", "approach_ice", 0);
  return hostStep(s, { type: "rez_ice", cardId: "enigma-1" });
}

/** The Corp takes The Foundry's offer to search (the listed option named "search"). */
function search(s: GameState): GameState {
  const a = options(s).find(
    (x) => x.type === "choose_option" && x.optionId === "search",
  );
  if (!a) throw new Error(`no search offered at ${s.timingKey}`);
  return hostStep(s, a);
}

/** Each listed search option applied, with the state it leaves. */
function eachOutcome(s: GameState): GameState[] {
  return options(s).map((a) => hostStep(s, a));
}

const handCount = (s: GameState) =>
  getPublicView(s, "runner").opponent.handCount;
const deckCount = (s: GameState) =>
  getPublicView(s, "runner").opponent.deckCount;

describe("The Foundry: whether R&D holds another copy of the rezzed ice is hidden from the Runner until a copy is found and revealed (CR 8.7.1a, 10.2.2b)", () => {
  it("when the offer to search opens, the Runner's and the spectator's views are the same whether R&D holds another copy or not (CR 10.2.2b)", () => {
    const a = rezEnigma(true);
    const b = rezEnigma(false);
    expect(a.pendingChoice?.chooser).toBe("corp");
    expect(b.pendingChoice?.chooser).toBe("corp");
    expect(b.timingKey).toBe(a.timingKey);
    for (const viewer of VIEWERS) {
      expect(getPublicView(b, viewer), viewer).toEqual(
        getPublicView(a, viewer),
      );
    }
  });

  it("while the Corp searches, the Runner's and the spectator's views are the same whether R&D holds another copy or not (CR 8.7.1a, 10.2.2b)", () => {
    const a = search(rezEnigma(true));
    const b = search(rezEnigma(false));
    expect(a.pendingChoice?.chooser).toBe("corp");
    expect(b.timingKey).toBe(a.timingKey);
    for (const viewer of VIEWERS) {
      expect(getPublicView(b, viewer), viewer).toEqual(
        getPublicView(a, viewer),
      );
    }
  });

  it("control: the Corp, who searches, sees R&D, so its views of the two games differ during the search (CR 8.7.1a)", () => {
    const a = search(rezEnigma(true));
    const b = search(rezEnigma(false));
    expect(b.timingKey).toBe(a.timingKey);
    expect(getPublicView(b, "corp")).not.toEqual(getPublicView(a, "corp"));
  });

  it("the Corp may find nothing even when R&D holds another copy, and then the Runner's and the spectator's views are the same as when R&D held none (CR 8.7.2e)", () => {
    const withCopy = search(rezEnigma(true));
    const without = search(rezEnigma(false));
    const unchanged = (before: GameState, after: GameState) =>
      handCount(after) === handCount(before) &&
      deckCount(after) === deckCount(before);
    const foundNothing = eachOutcome(withCopy).find((after) =>
      unchanged(withCopy, after),
    );
    expect(foundNothing, "an option that finds nothing").toBeDefined();
    const nothingWithout = eachOutcome(without).find((after) =>
      unchanged(without, after),
    );
    expect(nothingWithout).toBeDefined();
    expect(nothingWithout!.timingKey).toBe(foundNothing!.timingKey);
    for (const viewer of VIEWERS) {
      expect(getPublicView(nothingWithout!, viewer), viewer).toEqual(
        getPublicView(foundNothing!, viewer),
      );
    }
  });

  it("a found copy is revealed: the Runner then sees an Enigma revealed, and HQ grows by 1 (CR 1.21.3)", () => {
    const searching = search(rezEnigma(true));
    const found = eachOutcome(searching).find(
      (after) => handCount(after) === handCount(searching) + 1,
    );
    expect(found, "an option that finds the copy").toBeDefined();
    const before = getPublicView(searching, "runner").reveals;
    const after = getPublicView(found!, "runner").reveals;
    expect(after.length).toBe(before.length + 1);
    expect(after.at(-1)?.cards.map((c) => c.title)).toEqual(["Enigma"]);
    expect(deckCount(found!)).toBe(deckCount(searching) - 1);
  });
});

/**
 * Accelerated Beta Test: "When you score Accelerated Beta Test, you may look
 * at the top 3 cards of R&D. If any of those cards are ice, you may install
 * and rez them, ignoring all costs. Trash the rest of the cards you looked
 * at." The Foundry is the Corp's identity. R&D's top 3 at the score are
 * Ice Wall, then `second` (another Ice Wall, or an Enigma), then Hedge
 * Fund; the two games differ only in `second`, which the Corp alone looked
 * at (CR 1.21.2). Turn 1: the Corp installs the agenda in a new remote and
 * advances it twice; turn 2 (after its draw, `rd-draw`) it advances it once
 * more and scores it, accepts the look, and installs and rezzes the first
 * Ice Wall protecting HQ: its first ice rez this turn, so The Foundry's
 * offer opens. Returns the state at that rez.
 */
function abtRezIceWall(second: "ice-wall" | "enigma"): GameState {
  let s = newGame({
    corpIdentity: "the-foundry-refining-the-process",
    hq: ["accelerated-beta-test"],
  });
  // R&D is a zone the Corp starts the game with cards in (CR 1.6.4); the
  // same ids in both games, so only the looked-at card's title differs.
  putCard(s, "hedge-fund", "corp:rd", { id: "rd-draw", index: 0 });
  putCard(s, "ice-wall", "corp:rd", { id: "look-1", index: 1 });
  putCard(s, second, "corp:rd", { id: "look-2", index: 2 });
  putCard(s, "hedge-fund", "corp:rd", { id: "look-3", index: 3 });
  s = corpInstall(s, "accelerated-beta-test-1", "new");
  s = advance(s, "accelerated-beta-test-1");
  s = advance(s, "accelerated-beta-test-1");
  s = toCorpAction(endTurn(s));
  s = advance(s, "accelerated-beta-test-1");
  s = score(s, "accelerated-beta-test-1");
  s = hostStep(s, { type: "choose_option", optionId: "abt-look" });
  s = hostStep(s, { type: "choose_option", optionId: "abt-install:look-1" });
  return hostStep(s, { type: "choose_option", optionId: "install-dest:hq" });
}

describe("The Foundry after Accelerated Beta Test: whether another card the Corp looked at is a copy of the rezzed ice is hidden from the Runner (CR 1.21.2, 8.7.1a, 10.2.2a, 10.2.2b)", () => {
  it("control: in both games The Foundry's offer to search is open, with the Corp choosing (CR 8.7.1a)", () => {
    for (const s of [abtRezIceWall("ice-wall"), abtRezIceWall("enigma")]) {
      expect(s.pendingChoice?.chooser).toBe("corp");
      expect(
        options(s).map((a) => a.type === "choose_option" && a.optionId),
      ).toContain("search");
    }
  });

  it("when The Foundry's offer opens, the Runner's and the spectator's views are the same whether the other looked-at card is another Ice Wall or an Enigma (CR 1.21.2, 8.7.1a, 10.2.2a, 10.2.2b)", () => {
    const copy = abtRezIceWall("ice-wall");
    const other = abtRezIceWall("enigma");
    expect(other.timingKey).toBe(copy.timingKey);
    for (const viewer of VIEWERS) {
      expect(getPublicView(other, viewer), viewer).toEqual(
        getPublicView(copy, viewer),
      );
    }
  });
});
