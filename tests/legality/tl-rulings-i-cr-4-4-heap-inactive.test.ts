/**
 * TL-rulings batch i: a card in a discard pile is inactive (CR 4.4.4), from
 * the gap-finder report cr-4.4.md, situation 8.
 *
 * CR 4.4.4: "Cards in a discard pile are inactive." CR 1.8.6: "Most
 * abilities are active if and only if the card they appear on is active."
 * Professional Contacts: "[click]: Gain 1[credit] and draw 1 card."
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function contactsAbility(s: GameState): Action | undefined {
  return legalActions(s).find(
    (a) =>
      a.type === "use_paid_ability" && a.cardId === "professional-contacts-1",
  );
}

/** The Runner installs Professional Contacts and is at their next action with it installed. */
function contactsInstalled(): GameState {
  let s = newGame({ grip: ["professional-contacts"] });
  s = toRunnerAction(endTurn(s));
  s = runnerInstall(s, "professional-contacts-1");
  return toRunnerAction(s);
}

describe("A resource in the heap cannot use its ability (CR 4.4.4, 1.8.6) [4.4 situation 8]", () => {
  it("control: installed Professional Contacts' ability is a legal action", () => {
    const s = contactsInstalled();
    expect(contactsAbility(s)).toBeDefined();
  });

  it("after the Corp trashes it, Professional Contacts' ability is not listed and is refused, and the Runner's credits and grip do not change", () => {
    let s = contactsInstalled();
    const ability = contactsAbility(s)!;
    expect(ability).toBeDefined();
    s = endTurn(s);
    // Set directly: the Runner is tagged, so the Corp may trash a resource
    // (CR 5.2.6g); how the tag came is not what this tests.
    s.runner.tags = 1;
    s = act(s, {
      type: "basic_trash_resource",
      cardId: "professional-contacts-1",
    });
    s = toRunnerAction(s);
    expect(s.cards["professional-contacts-1"]!.zone).toBe("runner:heap");
    expect(contactsAbility(s)).toBeUndefined();
    const credits = s.runner.credits;
    const grip = [...s.runner.hand];
    const r = applyAction(s, ability);
    expect(r.ok).toBe(false);
    expect(s.runner.credits).toBe(credits);
    expect(s.runner.hand).toEqual(grip);
  });
});
