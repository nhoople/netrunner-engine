/**
 * Nuvem SA: Law of the Land gains only for the first card it trashes from
 * R&D during the Corp's turn.
 *
 * Printed: "Whenever you finish resolving an operation or an action on an
 * expendable card, look at the top card of R&D. You may trash that card.
 * The first time you trash a card from R&D during each of your turns,
 * gain 2[credit]."
 *
 * CR 9.3.7c: a conditional ability's condition is often written "the first
 * time"; CR 9.2.8: it becomes pending when that condition is met. A second
 * R&D trash in the same turn does not meet "the first time".
 */
import { describe, expect, it } from "vitest";
import { act, newGame, play } from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

describe("Nuvem SA gains 2 only for the first R&D trash of the Corp's turn (CR 9.3.7c, 9.2.8)", () => {
  it("trashing the top of R&D after each of two Hedge Funds gains 2 once: 11 after the first, 15 (not 17) after the second", () => {
    // The Corp starts its turn with 3 clicks and 5 credits; the card drawn
    // at the start of the turn is the first R&D card dealt (ice-wall-1).
    let s = newGame({
      corpIdentity: "nuvem-sa-law-of-the-land",
      hq: ["hedge-fund", "hedge-fund"],
      rd: ["ice-wall", "eli-1-0", "pad-campaign", "sansan-city-grid"],
    });
    expect(s.corp.clicks).toBe(3);
    expect(s.corp.credits).toBe(5);
    const firstTop = s.corp.deck[0]!;
    const secondTop = s.corp.deck[1]!;
    expect(firstTop).toBe("eli-1-0-1");
    expect(secondTop).toBe("pad-campaign-1");

    // Click 1: Hedge Fund, 5 - 5 + 9 = 9. Nuvem looks at the top of R&D.
    s = play(s, "hedge-fund-1");
    expect(s.corp.credits).toBe(9);
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["leave-top", "trash-top"]),
    );
    s = act(s, { type: "choose_option", optionId: "trash-top" });
    // The first R&D trash this turn: gain 2.
    expect(s.corp.credits).toBe(11);
    expect(s.corp.discardPile).toContain(firstTop);
    expect(s.corp.deck[0]).toBe(secondTop);

    // Click 2: the second Hedge Fund, 11 - 5 + 9 = 15.
    s = play(s, "hedge-fund-2");
    expect(s.corp.credits).toBe(15);
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["leave-top", "trash-top"]),
    );
    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: "trash-top" });

    // The second R&D trash this turn: no gain.
    expect(s.corp.credits).toBe(15);
    expectStateDelta(before, s, {
      [`cards.${secondTop}.zone`]: { from: "corp:rd", to: "corp:archives" },
    });
    expect(s.corp.deck).not.toContain(firstTop);
    expect(s.corp.deck).not.toContain(secondTop);
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(["hedge-fund-1", "hedge-fund-2", firstTop, secondTop]),
    );
  });
});
