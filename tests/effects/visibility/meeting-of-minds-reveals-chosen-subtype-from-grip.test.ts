/**
 * Meeting of Minds: the Runner reveals any number of grip cards with the
 * chosen subtype and gains 1 for each (written from the rules and the
 * printed text alone).
 *
 * Meeting of Minds (play cost 4): "Choose connection or virtual. You may
 * search your stack for 1 resource with the chosen subtype and reveal it.
 * Add that card to your grip. Reveal any number of cards with the chosen
 * subtype in your grip. Gain 1[credit] for each card revealed this way."
 *
 * CR 1.15.2b: "The player resolving the instruction can only choose
 * targets that are valid for that instruction." CR 1.21.3: "To reveal a
 * card is to show its front face to all players". CR 1.2.4: what cannot be
 * carried out is ignored.
 *
 * Kati Jones and Professional Contacts are connection resources; Sure
 * Gamble is an event. The stack holds no resource, so the search finds
 * nothing.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  play,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/**
 * The Runner's turn 1, with `grip` (Meeting of Minds and the cards named)
 * and a stack of Easy Mark and Sure Gamble: play Meeting of Minds, choose
 * connection, search the stack and find nothing.
 */
function playAndSearch(grip: readonly string[]): {
  before: GameState;
  s: GameState;
} {
  let s = newGame({
    grip: [
      "meeting-of-minds",
      "kati-jones",
      "professional-contacts",
      "sure-gamble",
    ],
    stack: ["easy-mark", "sure-gamble"],
  });
  // The grip and stack are exactly the cards the case needs.
  setZone(s, "runner:grip", ["meeting-of-minds-1", ...grip]);
  setZone(s, "runner:stack", ["easy-mark-1", "sure-gamble-2"]);
  s = toRunnerAction(endTurn(s));
  const before = snapshot(s);
  s = play(s, "meeting-of-minds-1");
  expect(s.pendingChoice?.chooser).toBe("runner");
  const connection = s.pendingChoice?.options.find((o) =>
    /connection/i.test(o.label),
  );
  s = act(s, { type: "choose_option", optionId: connection!.id });
  // Search the stack: no connection resource is there, so nothing is found.
  const search = s.pendingChoice?.options.find((o) => /^search/i.test(o.label));
  s = act(s, { type: "choose_option", optionId: search!.id });
  expect(s.pendingChoice?.options).toHaveLength(1);
  s = act(s, {
    type: "choose_option",
    optionId: s.pendingChoice!.options[0]!.id,
  });
  return { before, s };
}

const CARD_OPTION = /^choose-card:/;

describe("Meeting of Minds offers only grip cards of the chosen subtype to reveal, 1 credit each (Meeting of Minds, CR 1.15.2b, 1.21.3)", () => {
  it("connection: the Runner is offered Kati Jones and Professional Contacts only; revealing both shows them to both seats and the Runner gains 2", () => {
    const grip = ["kati-jones-1", "professional-contacts-1", "sure-gamble-1"];
    const played = playAndSearch(grip);
    const before = played.before;
    let s = played.s;

    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.prompt).toContain(
      "reveal from the grip (connection)",
    );
    const cardOptions = (s.pendingChoice?.options ?? []).filter((o) =>
      CARD_OPTION.test(o.id),
    );
    expect(anyOrder(cardOptions.map((o) => o.label))).toEqual(
      anyOrder(["Kati Jones", "Professional Contacts"]),
    );

    for (const title of ["Kati Jones", "Professional Contacts"]) {
      const option = s.pendingChoice?.options.find((o) => o.label === title);
      if (!option) throw new Error(`${title} is not offered`);
      s = act(s, { type: "choose_option", optionId: option.id });
    }
    // The Runner may reveal up to the grip's size, so how many cards have
    // the subtype stays hidden from the Corp: they say when they are done
    // (CR 10.2.2b).
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "choose-cards-done",
    ]);
    s = act(s, { type: "choose_option", optionId: "choose-cards-done" });
    expect(s.pendingChoice).toBeNull();

    for (const seat of ["corp", "runner"] as const) {
      const cards = getPublicView(s, seat)
        .reveals.filter((r) => r.sourceTitle === "Meeting of Minds")
        .flatMap((r) => r.cards.map((c) => c.title));
      expect(anyOrder(cards)).toEqual(
        anyOrder(["Kati Jones", "Professional Contacts"]),
      );
    }
    // Play cost 4, then 1 for each of the 2 cards revealed.
    expectStateDelta(before, s, { "runner.credits": -4 + 2 });
    expect(anyOrder(s.runner.hand)).toEqual(anyOrder(grip));
    expect(s.runner.discardPile).toEqual(["meeting-of-minds-1"]);
  });

  it("a grip of Sure Gamble only: the Runner is asked, can only reveal none, and gains nothing beyond paying the play cost (CR 1.2.4, 10.2.2b)", () => {
    const played = playAndSearch(["sure-gamble-1"]);
    const before = played.before;
    let s = played.s;
    // Asked all the same, so the Corp does not learn the grip holds no
    // connection (CR 10.2.2b); "None" is the only option.
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "choose-cards-done",
    ]);
    s = act(s, { type: "choose_option", optionId: "choose-cards-done" });
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, { "runner.credits": -4 });
    expect(s.runner.hand).toEqual(["sure-gamble-1"]);
    for (const seat of ["corp", "runner"] as const) {
      expect(
        getPublicView(s, seat).reveals.filter(
          (r) => r.sourceTitle === "Meeting of Minds",
        ),
      ).toEqual([]);
    }
  });
});
