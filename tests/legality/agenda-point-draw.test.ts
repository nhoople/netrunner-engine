/**
 * Both score areas already at the agenda-point total is a draw (CR 10.3.1c,
 * 1.7.1a), checked on state and the `end_game` event.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  CR,
  createInitialState,
  crDataPresent,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { occurCheckpoint } from "../../src/legality/checkpoints.js";
import { eventsOf } from "../helpers/events.js";
import { putCard } from "../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

function scoreAgenda(
  state: GameState,
  id: string,
  side: "corp" | "runner",
  points: number,
): void {
  const card = putCard(state, "hostile-takeover", `${side}:score`, { id });
  card.agendaPoints = points;
  card.faceup = true;
}

describe("agenda-point draw (CR 10.3.1c)", () => {
  it("ends in a draw when both score areas are already at 7", () => {
    const s = createInitialState();
    scoreAgenda(s, "c-ag", "corp", 7);
    scoreAgenda(s, "r-ag", "runner", 7);
    eventsOf(s);
    occurCheckpoint(
      s,
      "timing",
      "Agenda points",
      [CR.checkpointAgendaPoints],
      "test",
    );
    expect(s.winner).toBe("draw");
    expect(s.winReason).toBe("draw");
    expect(s.done).toBe(true);
    // One ending, the draw: neither side's win is recorded as well.
    expect(eventsOf(s).filter((e) => e.kind === "end_game")).toEqual([
      { kind: "end_game", winner: "draw", reason: "draw" },
    ]);
  });
});
