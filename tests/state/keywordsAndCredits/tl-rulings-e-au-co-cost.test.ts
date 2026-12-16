/**
 * TL-rulings batch e: AU Co.'s turn-begin ability costs 2 hosted power
 * counters. Expected values come from the rules and the printed text only:
 *
 * - AU Co.: The Gold Standard in Clones: "Whenever you do damage or trash 1
 *   or more cards from HQ, place 1 power counter on this identity. When
 *   your turn begins, you may remove 2 hosted power counters to look at the
 *   top 3 cards of R&D. Trash 1 of those cards and add the rest to HQ."
 * - CR 1.16.1: "If a player cannot pay the full cost of an action or
 *   ability all at once... they cannot use the effect associated with that
 *   cost."
 * - Hansei Review: "Gain 10[credit]. If there are any cards in HQ, trash 1
 *   of them." (how the counters get there).
 *
 * `newGame` throws when a choice opens on the way to the Corp's first
 * action, and this test is about such a choice, so the game is started with
 * `createInitialState` and the starting hands are kept by the listed
 * action, as `newGame` does.
 */
import { describe, expect, it } from "vitest";
import { createInitialState, getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, endTurn, play } from "../../helpers/game.js";
import { putCard, replaceIdentity } from "../../helpers/setup.js";
import { atCorpAction, drive, must } from "../../rulings/rulings-helpers.js";

const AU_CO = "au-co-the-gold-standard-in-clones";

/** A game with AU Co. as the Corp's identity, played to the start of the Corp's turn 1. */
function auCoGame(): GameState {
  let s = createInitialState();
  s.config.stopAfterFirstCycle = false;
  for (const defId of [
    "hansei-review",
    "hansei-review",
    "hedge-fund",
    "hedge-fund",
  ])
    putCard(s, defId, "corp:hq");
  for (const defId of ["ice-wall", "enigma", "pad-campaign", "hedge-fund"])
    putCard(s, defId, "corp:rd");
  replaceIdentity(s, "corp", putCard(s, AU_CO, "corp:identity").id);
  s = must(s, { type: "keep_starting_hand" });
  s = must(s, { type: "keep_starting_hand" });
  return drive(s, atCorpAction);
}

function offersLook(s: GameState): boolean {
  return (
    s.pendingChoice?.sourceId === `${AU_CO}-1` &&
    s.pendingChoice.options.some((o) => o.id === "look")
  );
}

/**
 * From turn 1 (declining AU Co.'s offer if the engine makes one), the Corp
 * plays two Hansei Reviews, each trashing a Hedge Fund from HQ, and ends
 * its turn; the Runner takes credits. Returns the start of the Corp's turn 2.
 */
function toTurnTwo(): GameState {
  let s = auCoGame();
  if (offersLook(s)) s = act(s, { type: "choose_option", optionId: "decline" });
  s = drive(s, atCorpAction);
  for (const [hansei, fodder] of [
    ["hansei-review-1", "hedge-fund-1"],
    ["hansei-review-2", "hedge-fund-2"],
  ]) {
    s = play(s, hansei!);
    s = act(s, { type: "choose_option", optionId: `choose-card:${fodder}` });
  }
  s = endTurn(s);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atCorpAction);
  // When another turn-begin ability is pending too, the Corp orders them
  // (CR 9.2.8d): it takes AU Co.'s first.
  const auCo = s.pendingChoice?.options.find((o) =>
    o.label?.startsWith("AU Co."),
  );
  if (auCo && !offersLook(s))
    s = act(s, { type: "choose_option", optionId: auCo.id });
  return s;
}

describe("AU Co. offers its look only when it can remove 2 hosted power counters (CR 1.16.1)", () => {
  it("control: after two Hansei Reviews trash from HQ, AU Co. hosts 2 power counters and its look is offered when the Corp's turn begins (AU Co.'s printed text)", () => {
    const s = toTurnTwo();
    expect(s.cards[`${AU_CO}-1`]!.powerCounters).toBe(2);
    expect(offersLook(s)).toBe(true);
  });

  it("control: taking the look removes both counters; of the 3 cards, 1 goes to Archives and 2 to HQ (AU Co.'s printed text)", () => {
    let s = toTurnTwo();
    const hq = s.corp.hand.length;
    const archives = s.corp.discardPile.length;
    s = act(s, { type: "choose_option", optionId: "look" });
    const trash = s.pendingChoice?.options[0]?.id;
    if (!trash) throw new Error("no card offered to trash");
    s = act(s, { type: "choose_option", optionId: trash });
    expect(s.cards[`${AU_CO}-1`]!.powerCounters ?? 0).toBe(0);
    expect(s.corp.discardPile).toHaveLength(archives + 1);
    expect(s.corp.hand).toHaveLength(hq + 2);
  });

  // TL-rulings finding: with no power counters on AU Co., the Corp is still
  // offered "Remove 2 power counters: look at top 3 of R&D" when its turn
  // begins; filed, area 11, CR 1.16.1
  it.skip("with 0 power counters on AU Co., the Corp's turn 1 begins with no AU Co. offer, in any seat's view (CR 1.16.1; filed, area 11)", () => {
    const s = auCoGame();
    expect(s.cards[`${AU_CO}-1`]!.powerCounters ?? 0).toBe(0);
    expect(offersLook(s)).toBe(false);
    for (const viewer of ["corp", "runner", "spectator"] as const)
      expect(getPublicView(s, viewer).pendingChoice).toBeNull();
  });
});
