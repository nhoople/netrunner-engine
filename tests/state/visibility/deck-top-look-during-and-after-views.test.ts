/**
 * Looking at the top cards of a deck, as each seat sees it: during the
 * ability and after it.
 *
 * CR 1.21.2: "When a player looks at a card, they are allowed to see the
 * front face of the card even if the front face would not normally be
 * visible to them. A player should look at that card without showing it to
 * the other player if it is not normally visible to that player."
 * CR 1.21.6: a card a resolving ability directs a player to look at "remains
 * visible to the relevant player(s) until the entire ability is finished
 * resolving or the card moves to a different location."
 * CR 10.2.2a: cards in R&D and the stack are hidden information.
 *
 * Precognition: "Look at the top 5 cards of R&D and arrange them in any
 * order." Rolodex: "When you install Rolodex, look at the top 5 cards of
 * your stack and arrange them in any order." Express Delivery: "Look at the
 * top 4 cards of your stack and add 1 of those cards to your grip. Shuffle
 * your stack."
 *
 * A view "names" a card when it carries the card's title or its engine id
 * (`engineIdView`). A view also keeps a list of past looks for the player
 * who looked: what that player remembers, not what the deck shows, so the
 * looker's view after the ability is read without it.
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
  runnerInstall,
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

/** The same, leaving out the lists of past reveals and looks. */
function namesOutsideRecords(
  s: GameState,
  viewer: Viewer,
  text: string,
): boolean {
  const view = { ...engineIdView(s, viewer), reveals: [], looks: [] };
  return JSON.stringify(view).includes(text);
}

const quoted = (id: string) => `"${id}"`;

/** Answer the open choice with the last card offered. */
function chooseOne(s: GameState): GameState {
  const option = s.pendingChoice!.options.at(-1)!;
  return act(s, { type: "choose_option", optionId: option.id });
}

const CASES = [
  {
    card: "Precognition",
    deckName: "R&D",
    looker: "corp" as const,
    others: ["runner", "spectator"] as const,
    looked: [
      "Ice Wall",
      "Hedge Fund",
      "Tollbooth",
      "PAD Campaign",
      "Adonis Campaign",
    ],
    deeper: ["Rototurret", "Neural Katana"],
    // Every looked-at card goes back on top of the deck.
    staying: 5,
    before: () =>
      newGame({
        hq: ["precognition"],
        rd: [
          // The Corp's mandatory draw takes Enigma (CR 5.6.2).
          "enigma",
          "ice-wall",
          "hedge-fund",
          "tollbooth",
          "pad-campaign",
          "adonis-campaign",
          "rototurret",
          "neural-katana",
        ],
      }),
    look: (s: GameState) => play(s, "precognition-1"),
    deck: (s: GameState) => s.corp.deck,
  },
  {
    card: "Express Delivery",
    deckName: "the stack",
    looker: "runner" as const,
    others: ["corp", "spectator"] as const,
    looked: ["Sure Gamble", "Diesel", "Corroder", "Gordian Blade"],
    deeper: ["Ninja", "Mimic"],
    // One of the 4 is added to the grip.
    staying: 3,
    before: () =>
      toRunnerAction(
        endTurn(
          newGame({
            grip: ["express-delivery"],
            stack: [
              "sure-gamble",
              "diesel",
              "corroder",
              "gordian-blade",
              "ninja",
              "mimic",
            ],
          }),
        ),
      ),
    look: (s: GameState) => play(s, "express-delivery-1"),
    deck: (s: GameState) => s.runner.deck,
  },
  {
    card: "Rolodex",
    deckName: "the stack",
    looker: "runner" as const,
    others: ["corp", "spectator"] as const,
    looked: ["Sure Gamble", "Diesel", "Corroder", "Gordian Blade", "Ninja"],
    deeper: ["Mimic", "Yog.0"],
    staying: 5,
    before: () =>
      toRunnerAction(
        endTurn(
          newGame({
            grip: ["rolodex"],
            stack: [
              "sure-gamble",
              "diesel",
              "corroder",
              "gordian-blade",
              "ninja",
              "mimic",
              "yog-0",
            ],
          }),
        ),
      ),
    look: (s: GameState) => runnerInstall(s, "rolodex-1"),
    deck: (s: GameState) => s.runner.deck,
  },
];

describe.each(CASES)(
  "$card: the $looker looks at the top cards of $deckName and chooses among them",
  (c) => {
    const topTitles = (s: GameState, n: number) =>
      c
        .deck(s)
        .slice(0, n)
        .map((id) => s.cards[id]!.title);

    it("control: before the look, no seat's view names a card in the deck (CR 10.2.2a)", () => {
      const s = c.before();
      expect(topTitles(s, c.looked.length + c.deeper.length)).toEqual([
        ...c.looked,
        ...c.deeper,
      ]);
      for (const viewer of [c.looker, ...c.others]) {
        for (const id of c.deck(s)) {
          expect(names(s, viewer, quoted(id)), `${viewer}: ${id}`).toBe(false);
        }
        for (const title of [...c.looked, ...c.deeper]) {
          expect(names(s, viewer, title), `${viewer}: ${title}`).toBe(false);
        }
      }
    });

    it("while the player still has a choice to make about the cards, their own view names every card looked at (CR 1.21.2, 1.21.6)", () => {
      let s = c.look(c.before());
      expect(s.pendingChoice?.chooser).toBe(c.looker);
      for (let stop = 1; s.pendingChoice; s = chooseOne(s), stop++) {
        for (const title of c.looked) {
          expect(names(s, c.looker, title), `stop ${stop}: ${title}`).toBe(
            true,
          );
        }
      }
    });

    it("while the player chooses, the cards deeper in the deck stay unknown to that player too (CR 1.21.2, 10.2.2a)", () => {
      let s = c.look(c.before());
      expect(s.pendingChoice).toBeTruthy();
      for (; s.pendingChoice; s = chooseOne(s)) {
        for (const title of c.deeper) {
          expect(names(s, c.looker, title), title).toBe(false);
        }
        for (const id of c
          .deck(s)
          .filter((x) => c.deeper.includes(s.cards[x]!.title))) {
          expect(names(s, c.looker, quoted(id)), id).toBe(false);
        }
      }
    });

    it("while the player chooses, the other player's and a spectator's views name none of the cards (CR 1.21.2, 10.2.2a)", () => {
      const start = c.before();
      const ids = c.deck(start);
      let s = c.look(start);
      expect(s.pendingChoice).toBeTruthy();
      for (; s.pendingChoice; s = chooseOne(s)) {
        for (const viewer of c.others) {
          for (const title of [...c.looked, ...c.deeper]) {
            expect(names(s, viewer, title), `${viewer}: ${title}`).toBe(false);
          }
          for (const id of ids) {
            expect(names(s, viewer, quoted(id)), `${viewer}: ${id}`).toBe(
              false,
            );
          }
        }
      }
    });

    it("once the ability has finished, no seat's view shows the cards that stayed in the deck, the looker's included (CR 1.21.6, 10.2.2a)", () => {
      let s = c.look(c.before());
      while (s.pendingChoice) s = chooseOne(s);
      const deckTitles = topTitles(s, c.deck(s).length);
      const stayed = c.looked.filter((title) => deckTitles.includes(title));
      expect(stayed).toHaveLength(c.staying);
      for (const viewer of [c.looker, ...c.others]) {
        for (const id of c.deck(s)) {
          expect(names(s, viewer, quoted(id)), `${viewer}: ${id}`).toBe(false);
        }
        for (const title of stayed) {
          expect(
            namesOutsideRecords(s, viewer, title),
            `${viewer}: ${title}`,
          ).toBe(false);
        }
      }
      // The other player and a spectator never learned them, not even in
      // their lists of past looks and reveals (CR 1.21.2).
      for (const viewer of c.others) {
        for (const title of c.looked) {
          expect(names(s, viewer, title), `${viewer}: ${title}`).toBe(false);
        }
      }
    });
  },
);
