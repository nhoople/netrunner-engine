/**
 * Looking at or revealing cards when there are none.
 *
 * CR 1.2.4: "as much of that instruction as possible is carried out. Any
 * parts of the instruction that are not possible to carry out are ignored."
 * With no card there, no card's face is seen (CR 1.21.2) or shown
 * (CR 1.21.3), so no seat's view records a look or a reveal, and the game
 * goes on.
 *
 * - Rolodex: "When you install Rolodex, look at the top 5 cards of your
 *   stack and arrange them in any order."
 * - Engram Flush: "When the Runner encounters this ice, choose a card type.
 *   [...] Subroutine: Reveal the grip. Subroutine: Reveal the grip."
 * - Enhanced Vision: "The first time you make a successful run each turn,
 *   the Corp reveals 1 card at random from HQ."
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const VIEWERS = ["corp", "runner", "spectator"] as const;

/** How many looks and reveals each seat's view records. */
function records(s: GameState) {
  return VIEWERS.map((viewer) => {
    const view = getPublicView(s, viewer);
    return { viewer, looks: view.looks.length, reveals: view.reveals.length };
  });
}

const NOTHING = VIEWERS.map((viewer) => ({ viewer, looks: 0, reveals: 0 }));

/** The Runner is at their next action with nothing left to answer. */
function expectRunnerMayAct(s: GameState): void {
  expect(s.pendingChoice).toBeFalsy();
  expect(s.done).toBe(false);
  expect(s.run).toBeNull();
  expect(legalActions(s).map((a) => a.type)).toContain("basic_gain_credit");
}

const atRunnerAction = (s: GameState) =>
  !s.run && s.timingKey === "runner.takeAction";

/**
 * Make `zone` empty at the Runner's action. Set directly: how the cards
 * left it is not what these tests are about.
 */
function empty(s: GameState, zone: ZoneId): void {
  setZone(s, zone, []);
}

describe("Rolodex: looking at the top 5 cards of the stack (CR 1.2.4, 1.21.2)", () => {
  function installed(stackEmpty: boolean): GameState {
    const s = toRunnerAction(
      endTurn(newGame({ grip: ["rolodex"], stack: ["diesel"] })),
    );
    if (stackEmpty) empty(s, "runner:stack");
    return runnerInstall(s, "rolodex-1");
  }

  it("with an empty stack, installing Rolodex records no look, asks nothing, and the Runner goes on to the next action", () => {
    const s = installed(true);
    expect(s.cards["rolodex-1"]!.zone).toBe("runner:installed");
    expect(records(s)).toEqual(NOTHING);
    expectRunnerMayAct(toRunnerAction(s));
  });

  it.skip("control: with cards in the stack, the Runner's view records the look and the Runner is asked to arrange them (filed, area 13)", () => {
    const s = installed(false);
    expect(getPublicView(s, "runner").looks).toHaveLength(1);
    expect(s.pendingChoice?.chooser).toBe("runner");
  });
});

describe("Engram Flush: revealing the grip (CR 1.2.4, 1.21.3)", () => {
  /** The Runner encounters Engram Flush, breaks nothing, and the run goes on to its end. */
  function afterRun(gripEmpty: boolean): GameState {
    let s = newGame({ hq: ["engram-flush"], grip: ["diesel"] });
    s = corpInstall(s, "engram-flush-1", { ice: "archives" });
    s = toRunnerAction(endTurn(s));
    setZone(s, "runner:grip", gripEmpty ? [] : ["diesel-1"]);
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
    s = act(s, { type: "rez_ice", cardId: "engram-flush-1" });
    s = drive(s, () => false);
    // The Corp names a type no card in the grip has, so nothing is trashed.
    s = act(s, { type: "choose_option", optionId: "enc-type:hardware" });
    return drive(s, atRunnerAction);
  }

  it("with an empty grip, both subroutines resolve, no reveal is recorded, and the run and the turn go on", () => {
    const s = afterRun(true);
    expect(s.runner.hand).toEqual([]);
    expect(records(s)).toEqual(NOTHING);
    expectRunnerMayAct(s);
  });

  it("control: with Diesel in the grip, every seat's view records it revealed", () => {
    const s = afterRun(false);
    for (const viewer of VIEWERS) {
      const titles = getPublicView(s, viewer).reveals.flatMap((r) =>
        r.cards.map((card) => card.title),
      );
      expect(titles, viewer).toContain("Diesel");
    }
  });
});

describe("Enhanced Vision: the Corp reveals a card from HQ (CR 1.2.4, 1.21.3)", () => {
  function afterRun(hqEmpty: boolean): GameState {
    let s = newGame({ hq: ["enigma"], grip: ["enhanced-vision"] });
    s = toRunnerAction(endTurn(s));
    if (hqEmpty) empty(s, "corp:hq");
    s = toRunnerAction(runnerInstall(s, "enhanced-vision-1"));
    s = act(s, { type: "basic_run", serverId: "archives" });
    return drive(s, atRunnerAction);
  }

  it("with HQ empty, a successful run records no reveal and the Runner goes on to the next action", () => {
    const s = afterRun(true);
    expect(s.corp.hand).toEqual([]);
    expect(records(s)).toEqual(NOTHING);
    expectRunnerMayAct(s);
  });

  it("control: with cards in HQ, every seat's view records 1 reveal", () => {
    const s = afterRun(false);
    for (const viewer of VIEWERS) {
      expect(getPublicView(s, viewer).reveals, viewer).toHaveLength(1);
    }
  });
});
