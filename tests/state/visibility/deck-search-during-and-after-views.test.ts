/**
 * Searching a deck, as each seat sees it: during the search and after it.
 *
 * CR 8.7.1: "If a player is instructed to search a zone for one or more
 * cards, they look at all the cards in that zone for cards matching the
 * criteria of the search." CR 8.7.1a: a player searching a hidden zone is
 * "temporarily allowed to look at those cards until the search is complete,
 * so long as they maintain that zone as hidden or secret as necessary to the
 * other player." CR 1.21.6: a card looked at stays visible until the entire
 * ability is finished resolving or the card moves. CR 8.7.2e: a player
 * searching a deck for cards with specified criteria may fail to find.
 *
 * Fast Track: "Search R&D for an agenda, reveal it, and add it to HQ.
 * Shuffle R&D." Special Order: "Search your stack for an icebreaker, reveal
 * it, and add it to your grip. Shuffle your stack."
 *
 * A view "names" a card when it carries the card's title or its engine id
 * (`engineIdView`).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  endTurn,
  newGame,
  play,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Whether `viewer`'s view carries `text` (a title or a quoted engine id). */
function names(s: GameState, viewer: Viewer, text: string): boolean {
  return JSON.stringify(engineIdView(s, viewer)).includes(text);
}

/** The same, leaving out the lists of past reveals and looks: what a player remembers. */
function namesOutsideRecords(
  s: GameState,
  viewer: Viewer,
  text: string,
): boolean {
  const view = { ...engineIdView(s, viewer), reveals: [], looks: [] };
  return JSON.stringify(view).includes(text);
}

const quoted = (id: string) => `"${id}"`;

const CASES = [
  {
    card: "Fast Track",
    deckName: "R&D",
    searcher: "corp" as const,
    others: ["runner", "spectator"] as const,
    found: { id: "hostile-takeover-1", title: "Hostile Takeover" },
    left: { id: "project-atlas-1", title: "Project Atlas" },
    noMatch: ["Ice Wall", "Hedge Fund"],
    before: () =>
      newGame({
        hq: ["fast-track"],
        rd: [
          // The Corp's mandatory draw takes Enigma (CR 5.6.2).
          "enigma",
          "ice-wall",
          "hostile-takeover",
          "hedge-fund",
          "project-atlas",
        ],
      }),
    search: (s: GameState) => play(s, "fast-track-1"),
    deck: (s: GameState) => s.corp.deck,
    hand: (s: GameState) => s.corp.hand,
  },
  {
    card: "Special Order",
    deckName: "the stack",
    searcher: "runner" as const,
    others: ["corp", "spectator"] as const,
    found: { id: "corroder-1", title: "Corroder" },
    left: { id: "gordian-blade-1", title: "Gordian Blade" },
    noMatch: ["Diesel", "Sure Gamble"],
    before: () =>
      toRunnerAction(
        endTurn(
          newGame({
            grip: ["special-order"],
            stack: ["diesel", "corroder", "sure-gamble", "gordian-blade"],
          }),
        ),
      ),
    search: (s: GameState) => play(s, "special-order-1"),
    deck: (s: GameState) => s.runner.deck,
    hand: (s: GameState) => s.runner.hand,
  },
];

describe.each(CASES)("$card: the $searcher searches $deckName", (c) => {
  const all = [c.found.title, c.left.title, ...c.noMatch];

  /** Find the first card, or, with `null`, none, and finish the ability. */
  function finish(s: GameState, id: string | null): GameState {
    const wanted = s.pendingChoice!.options.find((o) =>
      id === null
        ? !o.id.includes(c.found.id) && !o.id.includes(c.left.id)
        : o.id.includes(id),
    );
    expect(wanted, `an option for ${id ?? "no card"}`).toBeDefined();
    s = act(s, { type: "choose_option", optionId: wanted!.id });
    expect(s.pendingChoice).toBeFalsy();
    return s;
  }

  it("control: before the search, no seat's view names a card in the deck (CR 10.2.2a)", () => {
    const s = c.before();
    for (const viewer of [c.searcher, ...c.others]) {
      for (const title of all) {
        expect(names(s, viewer, title), `${viewer}: ${title}`).toBe(false);
      }
      for (const id of c.deck(s)) {
        expect(names(s, viewer, quoted(id)), `${viewer}: ${id}`).toBe(false);
      }
    }
  });

  it("while the searcher chooses, their own view names both cards they may find (CR 8.7.1, 8.7.1a)", () => {
    const s = c.search(c.before());
    expect(s.pendingChoice?.chooser).toBe(c.searcher);
    for (const card of [c.found, c.left]) {
      expect(c.deck(s)).toContain(card.id);
      expect(names(s, c.searcher, card.title), card.title).toBe(true);
    }
  });

  it("while the searcher chooses, the other player's and a spectator's views name no card in the deck (CR 8.7.1a, 10.2.2a)", () => {
    const s = c.search(c.before());
    expect(s.pendingChoice?.chooser).toBe(c.searcher);
    for (const viewer of c.others) {
      for (const title of all) {
        expect(names(s, viewer, title), `${viewer}: ${title}`).toBe(false);
      }
      for (const id of c.deck(s)) {
        expect(names(s, viewer, quoted(id)), `${viewer}: ${id}`).toBe(false);
      }
    }
  });

  it("once the ability has finished, the card not found is in the deck and no seat's view shows it, the searcher's included (CR 8.7.1a, 1.21.6)", () => {
    const s = finish(c.search(c.before()), c.found.id);
    expect(c.hand(s)).toContain(c.found.id);
    expect(c.deck(s).map((id) => s.cards[id]!.title)).toContain(c.left.title);
    for (const viewer of [c.searcher, ...c.others]) {
      expect(
        namesOutsideRecords(s, viewer, c.left.title),
        `${viewer}: ${c.left.title}`,
      ).toBe(false);
      for (const id of c.deck(s)) {
        expect(names(s, viewer, quoted(id)), `${viewer}: ${id}`).toBe(false);
      }
    }
    // The found card was revealed; the one left was not, so the others
    // never learned it.
    for (const viewer of c.others) {
      expect(names(s, viewer, c.found.title), viewer).toBe(true);
      expect(names(s, viewer, c.left.title), viewer).toBe(false);
    }
  });

  it("when the searcher finds nothing, no seat's view shows either card afterwards and the others never learn them (CR 8.7.2e, 8.7.1a, 1.21.6)", () => {
    const s = finish(c.search(c.before()), null);
    for (const { title } of [c.found, c.left]) {
      expect(c.deck(s).map((id) => s.cards[id]!.title)).toContain(title);
      expect(namesOutsideRecords(s, c.searcher, title), title).toBe(false);
      for (const viewer of c.others) {
        expect(names(s, viewer, title), `${viewer}: ${title}`).toBe(false);
      }
    }
  });
});
