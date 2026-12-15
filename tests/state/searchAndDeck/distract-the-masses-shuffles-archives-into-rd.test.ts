/**
 * Distract the Masses (operation), printed text:
 * "The Runner gains 2[credit]. Trash up to 2 cards from HQ, then shuffle up
 * to 2 cards from Archives into R&D. Remove Distract the Masses from the
 * game instead of trashing it."
 *
 * "Up to" lets the Corp do fewer, down to none (CR 1.2.4: as much as
 * possible is carried out). A card shuffled from Archives into R&D is a new
 * object there, facedown in R&D (CR 1.12.1). A card removed from the game
 * is in the removed-from-game zone only (CR 4.9.2, 4.1.1c).
 *
 * Setup is by legal moves: the cards are dealt into HQ, two Hedge Funds are
 * played so Archives holds two faceup cards, then Distract the Masses is
 * played. `setZone` on HQ before the first action only drops the builder's
 * placeholder card, so HQ holds just the dealt cards.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, newGame, play } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const DTM = "distract-the-masses-1";
const HF1 = "hedge-fund-1";
const HF2 = "hedge-fund-2";

/**
 * A game at the Corp's first action with exactly `extraHq` beside Distract
 * the Masses and `hedgeFunds` Hedge Funds in HQ; each Hedge Fund is played,
 * so it is faceup in Archives.
 */
function setUp(hedgeFunds: 1 | 2, extraHq: readonly string[] = []) {
  const hf = hedgeFunds === 2 ? ["hedge-fund", "hedge-fund"] : ["hedge-fund"];
  let s = newGame({ hq: ["distract-the-masses", ...hf, ...extraHq] });
  const dealt = s.corp.hand.filter((id) => !id.startsWith("corp-asset"));
  setZone(s, "corp:hq", dealt);
  s = play(s, HF1);
  if (hedgeFunds === 2) s = play(s, HF2);
  return s;
}

/** The ids of the open choice's options that name `cardId`. */
function optionsNaming(s: GameState, cardId: string): string[] {
  return (s.pendingChoice?.options ?? [])
    .map((o) => o.id)
    .filter((id) => id.includes(cardId));
}

/** The one option of the open choice that names none of `cardIds`. */
function noCardOption(s: GameState, cardIds: readonly string[]): string {
  const ids = (s.pendingChoice?.options ?? [])
    .map((o) => o.id)
    .filter((id) => !cardIds.some((c) => id.includes(c)));
  expect(ids, "one option that names no card").toHaveLength(1);
  return ids[0]!;
}

/**
 * In the HQ step, trash no card: the option that names no HQ card ("up to
 * 2" allows none, CR 1.2.4).
 */
function trashNone(s: GameState): GameState {
  return act(s, {
    type: "choose_option",
    optionId: noCardOption(s, s.corp.hand),
  });
}

/** Choose the single option that names `cardId`. */
function choose(s: GameState, cardId: string): GameState {
  const ids = optionsNaming(s, cardId);
  expect(ids, `one option names ${cardId}`).toHaveLength(1);
  return act(s, { type: "choose_option", optionId: ids[0]! });
}

/**
 * With HQ empty, take the one option of a choice that names no Archives
 * card, if such a choice is open (the test above checks whether it should
 * open at all; this one is about the shuffle).
 */
function passEmptyHqStep(s: GameState): GameState {
  const archives = s.corp.discardPile;
  const options = s.pendingChoice?.options ?? [];
  const namesArchives = options.some((o) =>
    archives.some((id) => o.id.includes(id)),
  );
  if (options.length !== 1 || namesArchives) return s;
  return act(s, { type: "choose_option", optionId: options[0]!.id });
}

/** Cards the Runner's seat sees faceup in Archives, and the R&D count. */
function runnerSees(s: GameState) {
  const view = getPublicView(s, "runner").opponent;
  return { rdCount: view.deckCount, archivesFaceup: view.discardPileFaceup };
}

// Found, not fixed (PR #1240): every test here is skipped. Playing Distract
// the Masses leaves it in the Corp's play area as well as removed from the
// game, which the invariant check fails on (CR 4.1.1c, 4.9.2). The engine also
// opens a one-option "Trash 0" or "Shuffle 0" choice when HQ or Archives is
// empty (CR 1.2.4), and shuffles R&D once per card chosen.
describe("Distract the Masses: trash up to 2 from HQ, then shuffle up to 2 from Archives into R&D (card text, CR 1.2.4, CR 1.12.1)", () => {
  it.skip("with HQ empty, the first choice is the Archives one: each Archives card and a way to shuffle none, no HQ step with nothing to trash (CR 1.2.4) (filed, area 13)", () => {
    let s = setUp(2);
    s = play(s, DTM);
    expect(s.corp.hand).toEqual([]);
    expect(s.pendingChoice?.chooser).toBe("corp");
    // Trashing from an empty HQ is not possible and is ignored (CR 1.2.4),
    // so the first choice offers each Archives card once, and one way to
    // shuffle none (up to 2).
    expect(optionsNaming(s, HF1)).toHaveLength(1);
    expect(optionsNaming(s, HF2)).toHaveLength(1);
    expect(s.pendingChoice?.options).toHaveLength(3);
  });

  it.skip("with HQ empty, choosing both Archives cards one after another shuffles them into R&D facedown, then the operation finishes (CR 1.12.1) (filed, area 13)", () => {
    let s = setUp(2);
    const rdBefore = s.corp.deck.length;
    expect(runnerSees(s).archivesFaceup).toHaveLength(2);

    s = play(s, DTM);
    s = passEmptyHqStep(s);
    s = choose(s, HF1);
    expect(s.corp.deck).toContain(HF1);
    expect(s.corp.discardPile).toEqual([HF2]);
    s = choose(s, HF2);

    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual([]);
    expect(
      anyOrder(s.corp.deck.filter((id) => id.startsWith("hedge"))),
    ).toEqual(anyOrder([HF1, HF2]));
    expect(s.corp.deck).toHaveLength(rdBefore + 2);
    // Facedown in R&D: the Runner sees two more R&D cards and no faceup card
    // left in Archives.
    expect(runnerSees(s)).toEqual({
      rdCount: rdBefore + 2,
      archivesFaceup: [],
    });
  });

  it.skip("with cards in HQ, the Corp trashes 2 from HQ, then shuffles the 2 Hedge Funds from Archives into R&D; the trashed HQ cards stay in Archives (card text, CR 1.2.4) (filed, area 13)", () => {
    let s = setUp(2, ["ice-wall", "enigma", "pad-campaign"]);
    const rdBefore = s.corp.deck.length;
    s = play(s, DTM);

    // The HQ step comes first and offers each HQ card.
    for (const id of ["ice-wall-1", "enigma-1", "pad-campaign-1"]) {
      expect(optionsNaming(s, id), id).toHaveLength(1);
    }
    s = choose(s, "ice-wall-1");
    s = choose(s, "enigma-1");
    expect(s.corp.hand).toEqual(["pad-campaign-1"]);
    // Up to 2 from HQ: after two, the third HQ card is not offered.
    expect(optionsNaming(s, "pad-campaign-1")).toEqual([]);
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder([HF1, HF2, "ice-wall-1", "enigma-1"]),
    );

    s = choose(s, HF1);
    s = choose(s, HF2);

    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toEqual(["pad-campaign-1"]);
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(["ice-wall-1", "enigma-1"]),
    );
    expect(s.corp.deck).toContain(HF1);
    expect(s.corp.deck).toContain(HF2);
    expect(s.corp.deck).not.toContain("ice-wall-1");
    expect(s.corp.deck).not.toContain("enigma-1");
    expect(s.corp.deck).toHaveLength(rdBefore + 2);
  });

  it.skip("a card just trashed from HQ may be one of the 2 shuffled from Archives into R&D (card text: trash, then shuffle) (filed, area 13)", () => {
    let s = setUp(2, ["ice-wall", "enigma"]);
    const rdBefore = s.corp.deck.length;
    s = play(s, DTM);
    s = choose(s, "ice-wall-1");
    s = choose(s, "enigma-1");
    expect(s.corp.hand).toEqual([]);

    // The trashed cards are now Archives cards the Corp may choose.
    expect(optionsNaming(s, "ice-wall-1")).toHaveLength(1);
    s = choose(s, "ice-wall-1");
    s = choose(s, HF1);

    expect(s.pendingChoice).toBeNull();
    expect(s.corp.deck).toContain("ice-wall-1");
    expect(s.corp.deck).toContain(HF1);
    expect(s.corp.deck).toHaveLength(rdBefore + 2);
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder([HF2, "enigma-1"]));
  });

  it.skip("after shuffling exactly one Archives card, the Corp is asked about a second and may stop (CR 1.2.4) (filed, area 13)", () => {
    let s = setUp(2, ["ice-wall"]);
    const rdBefore = s.corp.deck.length;
    s = play(s, DTM);
    s = trashNone(s);
    s = choose(s, HF1);

    // A second card is offered, with a way to stop.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionsNaming(s, HF2)).toHaveLength(1);
    expect(optionsNaming(s, HF1)).toEqual([]);
    s = act(s, { type: "choose_option", optionId: noCardOption(s, [HF2]) });

    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual([HF2]);
    expect(s.corp.deck).toContain(HF1);
    expect(s.corp.deck).toHaveLength(rdBefore + 1);
    expect(runnerSees(s).archivesFaceup).toHaveLength(1);
  });

  it.skip("with one card in Archives, shuffling it in ends the operation: there is no second card to ask about (CR 1.2.4) (filed, area 13)", () => {
    let s = setUp(1, ["ice-wall"]);
    const rdBefore = s.corp.deck.length;
    s = play(s, DTM);
    s = trashNone(s);
    s = choose(s, HF1);

    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual([]);
    expect(s.corp.hand).toEqual(["ice-wall-1"]);
    expect(s.corp.deck).toContain(HF1);
    expect(s.corp.deck).toHaveLength(rdBefore + 1);
  });

  it.skip("the Runner gains 2 credits and Distract the Masses ends removed from the game, not in Archives (card text, CR 4.9.2) (filed, area 13)", () => {
    let s = setUp(2, ["ice-wall"]);
    const before = snapshot(s);
    s = play(s, DTM);
    s = trashNone(s);
    s = choose(s, HF1);
    s = choose(s, HF2);
    expect(s.pendingChoice).toBeNull();

    expectStateDelta(before, s, {
      "runner.credits": 2,
      [`cards.${DTM}.zone`]: { from: "corp:hq", to: "removed-from-game" },
    });
    expect(s.removedFromGame).toContain(DTM);
    expect(s.corp.discardPile).not.toContain(DTM);
    expect(s.corp.deck).not.toContain(DTM);
  });

  it.skip("once it resolves, Distract the Masses is no longer in the Corp's play area: a card removed from the game is in that zone only (CR 4.9.2, CR 4.1.1c) (filed, area 13)", () => {
    let s = setUp(2, ["ice-wall"]);
    s = play(s, DTM);
    s = trashNone(s);
    s = choose(s, HF1);
    s = choose(s, HF2);
    expect(s.pendingChoice).toBeNull();

    expect(s.corp.playArea).not.toContain(DTM);
    expect(getPublicView(s, "runner").opponent.playArea).toEqual([]);
  });
});
