/**
 * TL-rulings batch d, item 7: Synapse Global's first-time limit.
 *
 * Synapse Global: Faster than Thought: "The first time each turn a tag is
 * removed, you may reveal and install 1 card from HQ, ignoring all costs.
 * [click], remove 1 tag: Gain 2[credit]."
 *
 * CR 9.3.2b: "A trigger condition describes a change in game state that must
 * occur for an effect to apply. Trigger conditions often begin with words
 * such as 'if', 'when', 'whenever', or 'after', or with ordinal phrases such
 * as 'the first time'." So only the first removal each turn meets the
 * condition, whether or not the Corp used it, and any tag removal counts,
 * whoever removes it.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { must, optionIds } from "../../rulings/rulings-helpers.js";

function synapseGame(): GameState {
  const s = newGame({
    hq: ["pad-campaign", "hostile-takeover"],
    corpIdentity: "synapse-global-faster-than-thought",
  });
  // The Runner's tags; how they were taken is not the point.
  s.runner.tags = 3;
  return s;
}

const untag = (s: GameState) =>
  act(s, { type: "use_identity_ability", abilityId: "synapse-untag" });

/** Decline Synapse Global's offer to install. */
function declineInstall(s: GameState): GameState {
  const id = optionIds(s).find(
    (o) => o === "decline" || o === "choose-cards-done",
  );
  return must(s, { type: "choose_option", optionId: id! });
}

describe("Synapse Global offers an install only the first time each turn a tag is removed (CR 9.3.2b)", () => {
  it("the first tag removal this turn offers an install from HQ", () => {
    const s = untag(synapseGame());
    expect(s.runner.tags).toBe(2);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toEqual(
      expect.arrayContaining(["choose-card:pad-campaign-1"]),
    );
  });

  it("after the Corp declines the first, a second removal the same turn offers nothing", () => {
    let s = untag(synapseGame());
    s = declineInstall(s);
    s = untag(s);
    expect(s.runner.tags).toBe(1);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.servers["remote-1"]).toBeUndefined();
  });

  it("control: the first removal of the Corp's next turn offers an install again", () => {
    let s = untag(synapseGame());
    s = declineInstall(s);
    s = toCorpAction(endTurn(s));
    s = untag(s);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toEqual(
      expect.arrayContaining(["choose-card:pad-campaign-1"]),
    );
  });

  // TL-rulings finding: the Runner's basic action to remove a tag does not meet Synapse Global's "the first time each turn a tag is removed"; the Corp is offered no install, CR 9.3.2b. Owner: area 11 (the basic action).
  it.skip("a tag the Runner removes with their basic action also offers the Corp an install (filed, area 11)", () => {
    let s = toRunnerAction(endTurn(synapseGame()));
    // Enough credits for the basic action; how they got there is not the point.
    s.runner.credits = 5;
    s = must(s, { type: "basic_remove_tag" });
    expect(s.runner.tags).toBe(2);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toEqual(
      expect.arrayContaining(["choose-card:pad-campaign-1"]),
    );
  });
});
