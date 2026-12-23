/**
 * Edward Kim: Humanity's Hammer: "Trash the first operation you access each
 * turn at no cost."
 *
 * The ability names no cost, so it trashes the operation whatever its trash
 * cost and whatever the Runner can pay (CR 1.16, 7.1.5a: Hedge Fund has no
 * trash cost, so the basic trash ability could never trash it). Its
 * instruction is not a "may", so the Runner does not choose to leave the
 * operation. Only the first operation each turn: a second one accessed the
 * same turn is not trashed by it.
 *
 * Set up by legal moves (tests/helpers/game.ts): two Hedge Funds on top of
 * R&D, accessed by two runs on R&D in the Runner's first turn.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  endTurn,
  newGame,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** At the Runner's first action with 0 credits, Hedge Fund 1 and 2 on top of R&D. */
function edwardKimBroke(): GameState {
  // The first R&D card is drawn at the Corp's first turn (CR 5.6.2).
  let s = newGame({
    rd: ["pad-campaign", "hedge-fund", "hedge-fund"],
    runnerIdentity: "edward-kim-humanitys-hammer",
  });
  s = toRunnerAction(endTurn(s));
  // Set directly: the Runner cannot pay any cost; how they spent their
  // credits is not what this test is about.
  s.runner.credits = 0;
  expect(s.corp.deck.slice(0, 2)).toEqual(["hedge-fund-1", "hedge-fund-2"]);
  return s;
}

/** Run on R&D and access its top card, then end the access as the Runner may. */
function accessRdTop(s: GameState, top: string): GameState {
  s = startRun(s, "rd", "breach", null);
  const accessed = applyAction(s, { type: "access_card", cardId: top });
  if (!accessed.ok) throw new Error(accessed.error);
  s = accessed.state;
  return s;
}

describe("Edward Kim trashes the first operation the Runner accesses each turn at no cost (CR 1.16, 7.1.5a)", () => {
  it("the first Hedge Fund accessed from R&D goes to Archives though the Runner has no credits and it has no trash cost (CR 7.1.5a, 1.19.1)", () => {
    const start = edwardKimBroke();
    const before = snapshot(start);
    const s = accessRdTop(start, "hedge-fund-1");
    // The Runner is not offered to leave it: the trash is not a "may".
    if (s.cards["hedge-fund-1"]!.zone !== "corp:archives") {
      expect(legalActions(s)).not.toContainEqual({ type: "finish_access" });
    }
    expectStateDelta(before, s, {
      "cards.hedge-fund-1.zone": { from: "corp:rd", to: "corp:archives" },
    });
    expect(s.corp.discardPile).toContain("hedge-fund-1");
    expect(s.runner.credits).toBe(0);
  });

  it("control: a second Hedge Fund accessed from R&D the same turn is not trashed (CR 7.1.5a, 'the first operation each turn')", () => {
    let s = accessRdTop(edwardKimBroke(), "hedge-fund-1");
    s = toRunnerAction(s);
    expect(s.cards["hedge-fund-1"]!.zone).toBe("corp:archives");
    expect(s.corp.deck[0]).toBe("hedge-fund-2");
    s = accessRdTop(s, "hedge-fund-2");
    s = toRunnerAction(s);
    expect(s.cards["hedge-fund-2"]!.zone).toBe("corp:rd");
    expect(s.corp.discardPile).not.toContain("hedge-fund-2");
  });
});
