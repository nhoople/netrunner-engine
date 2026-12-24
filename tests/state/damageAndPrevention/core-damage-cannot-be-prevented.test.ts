/**
 * Core damage that cannot be prevented: Amped Up and Stimhack, with Feedback
 * Filter installed. Written from the rules and the printed text alone:
 *
 * - Amped Up: "Gain [click][click][click] and suffer 1 core damage. This
 *   damage cannot be prevented."
 * - Stimhack: "Place 9[credit] on this event, then run any server. … When
 *   that run ends, suffer 1 core damage. This damage cannot be prevented."
 * - Feedback Filter: "[interrupt] → [trash]: Prevent up to 2 core damage."
 * - Viktor 1.0 (the contrast): "[subroutine] Do 1 core damage."
 * - CR 1.2.1: "If the text of a card directly contradicts these rules, the
 *   text of the card takes precedence."
 * - CR 9.9.3, 9.9.3a, 9.9.4d: an interrupt can be used only while it is
 *   relevant, as when it "could prevent or avoid part or all of the imminent
 *   instruction's expected effects". Feedback Filter could prevent none of
 *   this damage, so it is never relevant to it.
 * - CR 10.4.2b: "For each point of core damage suffered, the player
 *   responsible for the damage trashes 1 randomly-chosen card from the grip,
 *   and the Runner's maximum hand size is permanently reduced by 1."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { step, walk, walkToListed } from "../../helpers/walk.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const FILTER = "feedback-filter-1";

const preventCore: Action = {
  type: "use_paid_ability",
  cardId: FILTER,
  abilityId: "ff-core",
};

/** The listed actions that use Feedback Filter or prevent damage. */
const preventions = (legal: readonly Action[]) =>
  legal.filter(
    (a) =>
      ("cardId" in a && a.cardId === FILTER) || a.type.startsWith("prevent_"),
  );

/** The Runner has no way to prevent damage at `s`, listed or not. */
function expectNoPrevention(s: GameState): void {
  expect(
    preventions(legalActions(s)),
    `a prevention is offered at ${s.timingKey}`,
  ).toEqual([]);
  expect(
    applyAction(s, preventCore).ok,
    `Feedback Filter's core prevention is accepted at ${s.timingKey}`,
  ).toBe(false);
}

/**
 * The Runner's action, with Feedback Filter installed and a grip of `event`,
 * 3 Sure Gambles and the default program. Viktor 1.0 is unrezzed on HQ.
 */
function filterInstalled(event: string): GameState {
  let s = newGame({
    hq: ["viktor-1-0"],
    grip: [
      "feedback-filter",
      event,
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ],
  });
  s = corpInstall(s, "viktor-1-0-1", { ice: "hq" });
  s = runnerInstall(toRunnerAction(s), FILTER);
  s = toRunnerAction(s);
  expect(s.cards[FILTER]?.zone).toBe("runner:installed");
  expect(s.runner.hand).toHaveLength(5);
  expect(s.runner.discardPile).toEqual([]);
  return s;
}

/**
 * Play the event with `action` and play on to the Runner's next action,
 * checking at every point on the way that no prevention is possible. A
 * choice that opens throws, so nobody is asked which card to trash.
 */
function playWithNoPrevention(s: GameState, action: Action): GameState {
  expect(legalActions(s)).toContainEqual(action);
  return walk(
    step(s, action),
    (x) => x.timingKey === "runner.takeAction" && !x.run && !x.pendingChoice,
    { record: expectNoPrevention },
  );
}

/** `eventId` was played and its 1 core damage suffered in full; Feedback Filter was not used. */
function expectOneCoreDamageSuffered(
  before: GameState,
  after: GameState,
  eventId: string,
): void {
  expect(after.done).toBeFalsy();
  expectStateDelta(before, after, {
    "runner.coreDamage": { from: 0, to: 1 },
    "runner.maxHandSize": { from: 5, to: 4 },
    // The event played and the 1 card the damage trashed.
    "runner.hand.length": -2,
    "runner.discardPile.length": 2,
  });
  const held = before.runner.hand.filter((id) => id !== eventId);
  const trashed = after.runner.discardPile.filter((id) => id !== eventId);
  expect(trashed).toHaveLength(1);
  expect(held).toContain(trashed[0]);
  expect(after.runner.hand).toEqual(held.filter((id) => id !== trashed[0]));
  expect(after.cards[FILTER]?.zone).toBe("runner:installed");
}

describe("Core damage that 'cannot be prevented' gives Feedback Filter nothing to prevent (CR 1.2.1, 9.9.3a, 10.4.2b)", () => {
  it("Amped Up: Feedback Filter cannot be used; a random grip card is trashed, maximum hand size falls from 5 to 4, and the Filter stays installed (CR 1.2.1, 9.9.4d, 10.4.2b)", () => {
    const s = filterInstalled("amped-up");
    const before = snapshot(s);
    const after = playWithNoPrevention(s, {
      type: "play_event",
      cardId: "amped-up-1",
    });
    expectOneCoreDamageSuffered(before, after, "amped-up-1");
    // 1 click and 1 credit to play it, then "Gain [click][click][click]".
    expectStateDelta(before, after, {
      "runner.clicks": 2,
      "runner.credits": -1,
    });
  });

  it("Stimhack: when its run ends, Feedback Filter cannot be used; a random grip card is trashed, maximum hand size falls from 5 to 4, and the Filter stays installed (CR 1.2.1, 9.9.4d, 10.4.2b)", () => {
    const s = filterInstalled("stimhack");
    const before = snapshot(s);
    const after = playWithNoPrevention(s, {
      type: "play_event",
      cardId: "stimhack-1",
      serverId: "archives",
    });
    expectOneCoreDamageSuffered(before, after, "stimhack-1");
  });

  it("contrast: Viktor 1.0's 1 core damage does not say so; trashing Feedback Filter prevents it and the Runner suffers none (CR 9.9.4d, 9.9.5, 9.9.6b)", () => {
    const start = startRun(
      filterInstalled("amped-up"),
      "hq",
      "encounter_ice",
      0,
      { rez: ["viktor-1-0-1"] },
    );
    const imminent = walkToListed(start, (legal) => preventions(legal)[0]);
    expect(legalActions(imminent)).toContainEqual(preventCore);
    const before = snapshot(imminent);

    /** Let the damage resolve as it now stands, and play the run out. */
    const resolve = (s: GameState) => {
      if (legalActions(s).some((a) => a.type === "accept_damage")) {
        s = step(s, { type: "accept_damage" });
      }
      return toRunnerAction(s);
    };

    const prevented = resolve(step(imminent, preventCore));
    expect(prevented.runner.hand).toEqual(before.runner.hand);
    expect(prevented.runner.coreDamage).toBe(0);
    expect(prevented.runner.maxHandSize).toBe(5);
    expect(prevented.runner.discardPile).toEqual([FILTER]);
    expectStateDelta(before, prevented, {
      [`cards.${FILTER}.zone`]: { from: "runner:installed", to: "runner:heap" },
    });

    // The same damage with the Filter left unused is suffered.
    expectStateDelta(before, resolve(imminent), {
      "runner.coreDamage": { from: 0, to: 1 },
      "runner.maxHandSize": { from: 5, to: 4 },
      "runner.hand.length": -1,
    });
  });
});
