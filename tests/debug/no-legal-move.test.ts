/**
 * The no-legal-move check (src/debug/noLegalMove.ts) reports a position
 * where the game waits, or has just had its answer, and neither player has a
 * legal move (CR 9.2.2, 9.2.4), and nothing else. `tests/setup/invariants.ts` runs it after every action of
 * every test, so a stuck game fails the test that played it.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  cardsDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { noLegalMoveAfterAnswer } from "../../src/debug/noLegalMove.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  optionFor,
  play,
  startRun,
  toCorpAction,
} from "../helpers/game.js";
import { accessFromHq } from "../helpers/setup.js";

beforeAll(() => {
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertCardsPinnedTag("v1.148.10");
});

/** Lateral Growth's "you may install a card" is open: it was the last click. */
function lateralGrowthAsks(): GameState {
  let s = newGame({
    corpIdentity: "the-outfit-family-owned-and-operated",
    hq: ["lateral-growth", "pad-campaign", "pad-campaign"],
    rd: Array<string>(12).fill("ice-wall"),
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = corpInstall(toCorpAction(s), "pad-campaign-2", "new");
  s = play(toCorpAction(s), "lateral-growth-1");
  expect(s.pendingChoice?.sourceId).toBe("lateral-growth-1");
  expect(s.corp.clicks).toBe(0);
  return s;
}

/** The same position with the offer gone and nothing done to go on. */
function stuck(asks: GameState): GameState {
  const s = structuredClone(asks);
  s.pendingChoice = null;
  expect(legalActions(s)).toEqual([]);
  return s;
}

describe("noLegalMoveAfterAnswer", () => {
  it("reports an answered offer after which neither player has a legal move (CR 9.2.2, 9.2.4)", () => {
    const asks = lateralGrowthAsks();
    expect(noLegalMoveAfterAnswer(asks, stuck(asks))).toEqual({
      code: "NO_LEGAL_MOVE",
      id: "corp",
      message:
        "no player has a legal move at corp.takeAction once the pendingChoice was answered",
      rules: ["9.2.2", "9.2.4"],
    });
  });

  it("names everything the game waited for: a sabotage waits on the Corp's choice of cards too (CR 9.2.2, 10.12.2)", () => {
    const asks = lateralGrowthAsks();
    const sabotage = { amount: 1, sourceId: "lateral-growth-1" };
    const before = { ...asks, pendingSabotage: sabotage };
    expect(noLegalMoveAfterAnswer(before, stuck(asks))?.message).toBe(
      "no player has a legal move at corp.takeAction once the pendingChoice, pendingSabotage was answered",
    );
  });

  it("reports a question nobody can answer while it is still open (CR 9.2.2)", () => {
    const asks = lateralGrowthAsks();
    const s = structuredClone(asks);
    s.pendingChoice!.options = [];
    expect(noLegalMoveAfterAnswer(stuck(asks), s)).toEqual({
      code: "NO_LEGAL_MOVE",
      id: "corp",
      message:
        "no player has a legal move at corp.takeAction while the pendingChoice waits for an answer",
      rules: ["9.2.2", "9.2.4"],
    });
  });

  it("reports a question whose moves name no player, since neither seat is offered them (CR 9.2.9c, 1.14.5)", () => {
    const asks = lateralGrowthAsks();
    const s = structuredClone(asks);
    expect(noLegalMoveAfterAnswer(asks, s)).toBeNull();
    s.pendingChoice!.chooser = undefined as never;
    expect(legalActions(s).length).toBeGreaterThan(0);
    expect(noLegalMoveAfterAnswer(asks, s)).toEqual({
      code: "MOVE_WITHOUT_PLAYER",
      id: "corp",
      message: "no player is offered choose_option at corp.takeAction",
      rules: ["9.2.9c", "1.14.5"],
    });
  });

  it("names everything the game still waits for (CR 9.2.2)", () => {
    const asks = lateralGrowthAsks();
    const s = structuredClone(asks);
    s.pendingChoice!.options = [];
    s.pendingTrashProgram = {
      candidates: [],
      sourceId: "pad-campaign-1",
    };
    expect(noLegalMoveAfterAnswer(asks, s)?.message).toBe(
      "no player has a legal move at corp.takeAction while the pendingChoice, pendingTrashProgram waits for an answer",
    );
  });

  it("names an access, where the Runner decides about the accessed card (CR 7.2, 9.2.2)", () => {
    const turn = endTurn(newGame({ hq: ["pad-campaign"] }));
    const before = accessFromHq(
      startRun(turn, "hq", "breach", null),
      "pad-campaign-1",
    );
    expect(before.run?.accessingCardId).toBe("pad-campaign-1");
    const after = stuck(lateralGrowthAsks());
    expect(noLegalMoveAfterAnswer(before, after)?.message).toBe(
      "no player has a legal move at corp.takeAction once the access was answered",
    );
  });

  it("reports nothing when the answer lets the game go on", () => {
    const asks = lateralGrowthAsks();
    const answered = act(asks, optionFor(asks, "None"));
    expect(answered.pendingChoice).toBeNull();
    expect(noLegalMoveAfterAnswer(asks, answered)).toBeNull();
  });

  it("reports nothing once the game is over (CR 1.7.1)", () => {
    const asks = lateralGrowthAsks();
    expect(
      noLegalMoveAfterAnswer(asks, { ...stuck(asks), winner: "corp" }),
    ).toBeNull();
    expect(
      noLegalMoveAfterAnswer(asks, { ...stuck(asks), done: true }),
    ).toBeNull();
  });

  it("reports nothing when no answer was due: a board a test built with no clicks is not a stuck game", () => {
    const s = stuck(lateralGrowthAsks());
    expect(noLegalMoveAfterAnswer(s, s)).toBeNull();
  });
});
