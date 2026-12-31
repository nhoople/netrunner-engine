/**
 * Khusyuk: the Runner may choose any install cost greater than 0, one that
 * no installed card has included, written from the CR and the printed text
 * alone.
 *
 * Khusyuk (event): "Run R&D. If successful, instead of breaching R&D,
 * choose an install cost greater than 0[credit]. The Corp sets aside the
 * top X cards of R&D faceup, where X is equal to the number of your
 * installed cards with that printed install cost, up to 6. Access 1 of the
 * set-aside cards. The Corp shuffles the set-aside cards into R&D."
 *
 * - CR 1.15.1b: a number an instruction asks for is chosen as the
 *   instruction resolves. The only limit printed is "greater than
 *   0[credit]": no word asks for the cost of an installed card.
 * - CR 1.2.4: as much of an instruction as possible is carried out. With
 *   X = 0 there is no card to set aside or access.
 * - CR 6.7.4b: the breach is replaced whatever the Runner chooses.
 *
 * The rules set no upper limit. These tests ask for 1 to 9 always, for a
 * higher one when an installed card has it (Blackguard, 11), and for one
 * above every installed card's.
 */
import { describe, expect, it } from "vitest";
import { applyAction } from "../../../src/index.js";
import type { GameEvent, GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import { ofKind } from "../../helpers/events.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { playRunToEnd } from "../../helpers/setup.js";

const ONE_TO_NINE = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/**
 * On the Runner's first turn: install `rig`, play Khusyuk, and pass the run
 * on R&D (no ice) to its success. R&D holds operations only, so an accessed
 * card is neither stolen nor trashed.
 */
function khusyukSuccessful(rig: readonly string[]): GameState {
  let s = newGame({
    rd: [
      "hedge-fund",
      "beanstalk-royalties",
      "ipo",
      "restructure",
      "green-level-clearance",
      "sea-source",
    ],
    grip: [...rig, "khusyuk"],
  });
  s = endTurn(s);
  // Credits for the installs and Khusyuk: not what is under test.
  s.runner.credits = 20;
  for (const defId of rig) s = runnerInstall(s, `${defId}-1`);
  s = act(s, { type: "play_event", cardId: "khusyuk-1", serverId: "rd" });
  return passRun(s);
}

/** The Runner's open choice as they see it: each option's install cost, read from its label. */
function offered(s: GameState): { id: string; cost: number }[] {
  const choice = engineIdView(s, "runner").pendingChoice;
  expect(choice, "the Runner is asked for an install cost").not.toBeNull();
  expect(choice!.chooser).toBe("runner");
  return choice!.options.map((o) => {
    expect(o.label).toMatch(/install cost.*\d+/i);
    return { id: o.id, cost: Number(/\d+/.exec(o.label)![0]) };
  });
}

/** Choose `cost`, keeping the events. */
function chooseCost(
  s: GameState,
  cost: number,
): { s: GameState; events: GameEvent[] } {
  const option = offered(s).find((o) => o.cost === cost);
  expect(option, `install cost ${cost} is offered`).toBeDefined();
  const result = applyAction(s, {
    type: "choose_option",
    optionId: option!.id,
  });
  if (!result.ok) throw new Error(result.error);
  return { s: result.state, events: [...result.events] };
}

/** Each rig, and what its install costs are. */
const RIGS: [string, string[]][] = [
  ["Corroder (2) and Datasucker (1) installed", ["corroder", "datasucker"]],
  ["only Fall Guy (0) installed", ["fall-guy"]],
  ["nothing installed", []],
];

describe("Khusyuk: any install cost greater than 0 may be chosen (card text; CR 1.2.1, 1.15.1b)", () => {
  for (const [what, rig] of RIGS) {
    it(`with ${what}, the Runner is offered every install cost from 1 to 9 once each, and never 0`, () => {
      const costs = offered(khusyukSuccessful(rig)).map((o) => o.cost);
      expect(costs).toEqual(expect.arrayContaining(ONE_TO_NINE));
      expect(costs).not.toContain(0);
      expect(new Set(costs).size).toBe(costs.length);
    });
  }

  for (const [what, rig, cost] of [
    [RIGS[0]![0], RIGS[0]![1], 5],
    [RIGS[1]![0], RIGS[1]![1], 1],
    [RIGS[2]![0], RIGS[2]![1], 3],
  ] as const) {
    it(`with ${what}, choosing ${cost} makes X = 0: no card is set aside or accessed, R&D is not breached, and the run ends successful (CR 1.2.4, 6.7.4b)`, () => {
      const ready = khusyukSuccessful(rig);
      const rdBefore = [...ready.corp.deck];
      const chosen = chooseCost(ready, cost);
      let s = chosen.s;
      const events = chosen.events;
      expect(s.pendingChoice).toBeNull();
      for (const seat of ["corp", "runner"] as const) {
        expect(engineIdView(s, seat).setAside).toEqual([]);
      }
      expect(s.corp.deck).toHaveLength(rdBefore.length);

      if (s.run) s = playRunToEnd(s, (e) => events.push(...e));
      expect(ofKind(events, "access_card")).toEqual([]);
      expect(ofKind(events, "breach_server")).toEqual([]);
      expect(ofKind(events, "end_run").map((e) => e.outcome)).toEqual([
        "successful",
      ]);
      expect(anyOrder(s.corp.deck)).toEqual(anyOrder(rdBefore));
      // Play goes on to the Runner's next action.
      expect(toRunnerAction(s).activeSide).toBe("runner");
    });
  }
});

describe("Khusyuk: a cost that installed cards have sets aside that many cards (card text; CR 1.2.1)", () => {
  it("with Blackguard (11) installed, 12 is offered too, so the Runner can always choose a cost that no installed card has (CR 1.15.1b)", () => {
    const ready = khusyukSuccessful(["blackguard"]);
    const events: GameEvent[] = [];
    const chosen = chooseCost(ready, 12);
    events.push(...chosen.events);
    expect(engineIdView(chosen.s, "runner").setAside).toEqual([]);
    if (chosen.s.run) playRunToEnd(chosen.s, (e) => events.push(...e));
    expect(ofKind(events, "access_card")).toEqual([]);
  });

  for (const [title, defId, cost] of [
    ["Corroder", "corroder", 2],
    ["Blackguard", "blackguard", 11],
  ] as const) {
    it(`control: with ${title} installed, choosing ${cost} sets aside the top card of R&D faceup and the Runner accesses it`, () => {
      const ready = khusyukSuccessful([defId]);
      const top = ready.corp.deck[0]!;
      const chosen = chooseCost(ready, cost);
      const events = chosen.events;
      let s = chosen.s;
      const setAside = engineIdView(s, "runner").setAside;
      expect(setAside.map((c) => [c.id, c.faceup])).toEqual([[top, true]]);
      expect(s.pendingChoice?.chooser).toBe("runner");
      expect(s.pendingChoice?.options).toHaveLength(1);
      const result = applyAction(s, {
        type: "choose_option",
        optionId: s.pendingChoice!.options[0]!.id,
      });
      if (!result.ok) throw new Error(result.error);
      events.push(...result.events);
      s = playRunToEnd(result.state, (e) => events.push(...e));
      expect(ofKind(events, "access_card").map((e) => e.card)).toEqual([top]);
      expect(anyOrder(s.corp.deck)).toEqual(anyOrder(ready.corp.deck));
    });
  }
});
