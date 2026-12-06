/**
 * Area 7, slice 7c: a card waiting in the play area to be installed
 * (CR 8.5.16a) is not yet installed, so it is not active (CR 1.8.3a). The
 * readers that look in the Corp's play area for an active card skip it:
 * Better Citizen Program waiting to be installed does not offer its tag.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { onRunnerEventPlayed } from "../../../src/state/cardFlags/cardDeclarations.js";
import { activeInPlayArea } from "../../../src/state/continuous/active.js";
import { placeInPlayArea } from "../../../src/state/install/playArea.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

/** The Runner plays Inside Job, a run event, with Better Citizen Program in HQ. */
function board(): GameState {
  const s = createInitialState();
  for (const c of Object.values(s.cards)) {
    if (c.side === "runner") c.rezzed = false;
  }
  putCard(s, "better-citizen-program", "corp:hq", { id: "bcp-1" });
  putCard(s, "inside-job", "runner:play-area", { id: "ij-1" });
  return s;
}

describe("A card waiting to be installed is not active (CR 8.5.16a, 1.8.3a)", () => {
  it("Better Citizen Program waiting in the play area does not offer its tag", () => {
    const s = board();
    expect(placeInPlayArea(s, "bcp-1", false)).toBe(true);
    expect(s.cards["bcp-1"]!.zone).toBe("corp:play-area");
    expect(activeInPlayArea(s, "bcp-1")).toBe(false);
    onRunnerEventPlayed(s, "ij-1");
    expect(s.turn.betterCitizenFiredThisTurn).toBeFalsy();
    expect(s.pendingChoice ?? null).toBeNull();
  });

  it("the event being played is active in the play area", () => {
    expect(activeInPlayArea(board(), "ij-1")).toBe(true);
  });
});
