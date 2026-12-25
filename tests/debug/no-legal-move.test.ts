/**
 * The no-legal-move check (src/debug/noLegalMove.ts) reports an answered
 * offer that leaves neither player a legal move (CR 9.2.2, 9.2.4), and
 * nothing else. `tests/setup/invariants.ts` runs it after every action of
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
  runnerInstall,
  toCorpAction,
} from "../helpers/game.js";

beforeAll(() => {
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertCardsPinnedTag("v1.148.10");
});

/** PAD Tap's offer is open: Hedge Fund was the Corp's last click. */
function padTapAsks(): GameState {
  let s = newGame({
    corpIdentity: "the-outfit-family-owned-and-operated",
    hq: ["hedge-fund", "pad-campaign", "pad-campaign"],
    rd: Array<string>(12).fill("ice-wall"),
    grip: ["pad-tap"],
  });
  s = toCorpAction(endTurn(runnerInstall(endTurn(s), "pad-tap-1")));
  s = corpInstall(s, "pad-campaign-1", "new");
  s = corpInstall(toCorpAction(s), "pad-campaign-2", "new");
  s = play(toCorpAction(s), "hedge-fund-1");
  expect(s.pendingChoice?.sourceId).toBe("pad-tap-1");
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
    const asks = padTapAsks();
    expect(noLegalMoveAfterAnswer(asks, stuck(asks))).toEqual({
      code: "NO_LEGAL_MOVE",
      id: "corp",
      message:
        "no player has a legal move at corp.takeAction once the pendingChoice was answered",
      rules: ["9.2.2", "9.2.4"],
    });
  });

  it("names everything the game waited for: a sabotage waits on the Corp's choice of cards too (CR 9.2.2, 10.12.2)", () => {
    const asks = padTapAsks();
    const sabotage = { amount: 1, sourceId: "pad-tap-1" };
    const before = { ...asks, pendingSabotage: sabotage };
    expect(noLegalMoveAfterAnswer(before, stuck(asks))?.message).toBe(
      "no player has a legal move at corp.takeAction once the pendingChoice, pendingSabotage was answered",
    );
  });

  it("reports nothing when the answer lets the game go on", () => {
    const asks = padTapAsks();
    const answered = act(asks, optionFor(asks, "Decline"));
    expect(answered.pendingChoice).toBeNull();
    expect(noLegalMoveAfterAnswer(asks, answered)).toBeNull();
  });

  it("reports nothing once the game is over (CR 1.7.1)", () => {
    const asks = padTapAsks();
    expect(
      noLegalMoveAfterAnswer(asks, { ...stuck(asks), winner: "corp" }),
    ).toBeNull();
    expect(
      noLegalMoveAfterAnswer(asks, { ...stuck(asks), done: true }),
    ).toBeNull();
  });

  it("reports nothing when no answer was due: a board a test built with no clicks is not a stuck game", () => {
    const s = stuck(padTapAsks());
    expect(noLegalMoveAfterAnswer(s, s)).toBeNull();
  });
});
