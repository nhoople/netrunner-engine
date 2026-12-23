/**
 * The Future is Now: the Corp searches R&D, and only the Corp sees what R&D
 * holds. Expected values come from the rules and the printed text only:
 *
 * - The Future is Now: "When you score The Future is Now, search R&D for a
 *   card and add it to HQ. Shuffle R&D."
 * - CR 8.7.1a: "If a player is instructed to search a hidden or secret zone,
 *   they are temporarily allowed to look at those cards until the search is
 *   complete, so long as they maintain that zone as hidden or secret as
 *   necessary to the other player."
 * - CR 8.7.2c: "The searching player is not required to reveal any found
 *   cards unless instructed to do so by the ability that initiated the
 *   search."
 * - CR 10.2.2a: hidden information includes "cards in HQ or R&D". CR
 *   10.2.2b: "A player cannot learn hidden information without the aid of a
 *   game effect, rule, or another player verbally communicating the
 *   information." CR 10.2.3a: the number of cards in HQ and R&D is open; a
 *   spectator sees open information only.
 *
 * Form: two games whose R&D differs only in the titles of six cards (the
 * same ids, `rd-0` to `rd-5`): all Hedge Fund in one, six titles in the
 * other, at the same R&D size. The Runner's and the spectator's views are
 * compared while the Corp searches and after.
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
import { installAndScore, newGame } from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** `rd-0` is drawn on turn 2, before the score; it is the same in both. */
const ONE_TITLE = [
  "hedge-fund",
  "hedge-fund",
  "hedge-fund",
  "hedge-fund",
  "hedge-fund",
  "hedge-fund",
] as const;
const MANY_TITLES = [
  "hedge-fund",
  "ice-wall",
  "enigma",
  "pad-campaign",
  "hostile-takeover",
  "prisec",
] as const;

const VIEWERS: readonly Viewer[] = ["runner", "spectator"];

/** One host move: the action alone, nothing answered for either player. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * The Corp installs The Future is Now in a new remote, advances it over
 * turns 1 and 2 and scores it; R&D's top cards are `deck` (ids `rd-0` on).
 * Returns the state the score leaves.
 */
function scoreIt(deck: readonly string[]): GameState {
  const s = newGame({ hq: ["the-future-is-now"] });
  deck.forEach((defId, index) => {
    putCard(s, defId, "corp:rd", { id: `rd-${index}`, index });
  });
  return installAndScore(s, "the-future-is-now-1");
}

/** The Corp finds `cardId` with its search (the listed option naming it). */
function find(s: GameState, cardId: string): GameState {
  const a = legalActions(s).find(
    (x) => x.type === "choose_option" && x.optionId.includes(cardId),
  );
  if (!a) throw new Error(`the search does not list ${cardId}`);
  return hostStep(s, a);
}

describe("The Future is Now: while the Corp searches R&D, the Runner and a spectator do not see what R&D holds (CR 8.7.1a, 10.2.2b)", () => {
  it("while the Corp searches, the Runner's and the spectator's views are the same whether R&D holds one title or several (CR 8.7.1a, 10.2.2a)", () => {
    const a = scoreIt(ONE_TITLE);
    const b = scoreIt(MANY_TITLES);
    expect(a.pendingChoice?.chooser).toBe("corp");
    expect(b.pendingChoice?.chooser).toBe("corp");
    expect(b.timingKey).toBe(a.timingKey);
    for (const viewer of VIEWERS) {
      expect(getPublicView(b, viewer), viewer).toEqual(
        getPublicView(a, viewer),
      );
    }
  });

  it("control: the Corp, who searches, sees R&D, so its views of the two games differ during the search (CR 8.7.1a)", () => {
    const a = scoreIt(ONE_TITLE);
    const b = scoreIt(MANY_TITLES);
    expect(b.timingKey).toBe(a.timingKey);
    expect(getPublicView(b, "corp")).not.toEqual(getPublicView(a, "corp"));
  });

  it("after the Corp finds a card and adds it to HQ, the found card is in HQ unrevealed, and the Runner's and the spectator's views are the same whatever it was (CR 8.7.2c, 8.7.3)", () => {
    const states = [ONE_TITLE, MANY_TITLES].map((deck) => {
      const searching = scoreIt(deck);
      return { searching, after: find(searching, "rd-3") };
    });
    const [a, b] = states as [(typeof states)[0], (typeof states)[0]];
    expect(b.after.timingKey).toBe(a.after.timingKey);
    expect(a.after.pendingChoice).toBeNull();
    for (const viewer of VIEWERS) {
      expect(getPublicView(b.after, viewer), viewer).toEqual(
        getPublicView(a.after, viewer),
      );
    }
    for (const { searching, after } of states) {
      expect(engineIdView(after, "corp").self.hand).toContain("rd-3");
      const before = engineIdView(searching, "runner");
      const now = engineIdView(after, "runner");
      expect(now.opponent.handCount).toBe(before.opponent.handCount + 1);
      expect(now.opponent.deckCount).toBe(before.opponent.deckCount - 1);
      expect(now.reveals).toEqual(before.reveals);
    }
  });
});
