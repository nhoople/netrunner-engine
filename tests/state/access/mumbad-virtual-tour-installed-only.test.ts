/**
 * Mumbad Virtual Tour: "When the Runner accesses this upgrade while it is
 * installed, they must trash it, if able." (CR 7.1.5c). Accessed from HQ
 * or R&D it is not installed, so the Runner may leave it where it is.
 * Accessed in a remote server, installed, the Runner must trash it when
 * they can pay. Every test sets the game up by legal actions
 * (tests/helpers/game.ts).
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
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const MVT = "mumbad-virtual-tour-1";

describe("Mumbad Virtual Tour must be trashed only while installed (CR 7.1.5c)", () => {
  it("accessed from HQ, the Runner may leave Mumbad Virtual Tour in HQ without paying (CR 7.1.5c)", () => {
    let s = newGame({ hq: ["mumbad-virtual-tour"] });
    s = endTurn(s);
    // The Runner starts with 5 credits: enough for its trash cost of 5.
    expect(s.runner.credits).toBeGreaterThanOrEqual(5);
    const credits = s.runner.credits;
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, MVT);
    expect(legalActions(s)).toContainEqual({ type: "finish_access" });
    const left = applyAction(s, { type: "finish_access" });
    expect(left.ok).toBe(true);
    if (!left.ok) return;
    expect(left.state.cards[MVT]!.zone).toBe("corp:hq");
    expect(left.state.runner.credits).toBe(credits);
  });

  it("accessed from R&D, the Runner may leave Mumbad Virtual Tour in R&D without paying (CR 7.1.5c)", () => {
    // Hedge Fund is drawn at the Corp's first turn; Mumbad stays on top.
    let s = newGame({ rd: ["hedge-fund", "mumbad-virtual-tour"] });
    s = endTurn(s);
    expect(s.runner.credits).toBeGreaterThanOrEqual(5);
    const credits = s.runner.credits;
    s = startRun(s, "rd", "breach", null);
    s = act(s, { type: "access_card", cardId: MVT });
    expect(legalActions(s)).toContainEqual({ type: "finish_access" });
    const left = applyAction(s, { type: "finish_access" });
    expect(left.ok).toBe(true);
    if (!left.ok) return;
    expect(left.state.cards[MVT]!.zone).toBe("corp:rd");
    expect(left.state.runner.credits).toBe(credits);
  });

  it("control: accessed while installed in a remote server, the Runner who can pay must trash Mumbad Virtual Tour (CR 7.1.5c)", () => {
    let s = newGame({ hq: ["mumbad-virtual-tour"] });
    s = corpInstall(s, MVT, "new");
    s = rez(s, MVT);
    const server = serverOf(s, MVT);
    s = endTurn(s);
    expect(s.runner.credits).toBe(5);
    s = startRun(s, server, "breach", null);
    s = act(s, { type: "access_card", cardId: MVT });
    // Either the access is still open and leaving the card is not allowed,
    // or it has been trashed already: in both cases it cannot stay.
    if (s.cards[MVT]!.zone !== "corp:archives") {
      expect(legalActions(s)).not.toContainEqual({ type: "finish_access" });
      s = act(s, { type: "trash_accessed", cardId: MVT });
    }
    expect(s.cards[MVT]!.zone).toBe("corp:archives");
    expect(s.runner.credits).toBe(0);
  });
});
