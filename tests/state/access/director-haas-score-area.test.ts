/**
 * Director Haas, written from the rules alone (TL-backfill-6): "When this
 * asset is trashed from anywhere while being accessed, add it to the
 * Runner's score area as an agenda worth 2 agenda points."
 *
 * The card becomes an agenda worth 2 points in the Runner's score area
 * (CR 10.1.3), which counts toward the Runner's score (CR 1.17.1, 3.2.2b),
 * and it is not stolen (CR 1.17.3f).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import {
  corpInstall,
  newGame,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

function step(
  s: GameState,
  action: Action,
): { s: GameState; events: GameEvent[] } {
  expect(legalActions(s)).toContainEqual(action);
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return { s: result.state, events: result.events };
}

/** The Runner is accessing Director Haas, installed alone in a remote. */
function accessingHaas(): GameState {
  let s = newGame({ hq: ["director-haas"] });
  s = corpInstall(s, "director-haas-1", "new");
  const server = serverOf(s, "director-haas-1");
  // The Runner starts their turn with 5 credits (CR 1.6.4), its trash cost.
  s = startRun(s, server, "breach", null);
  s = step(s, { type: "access_card", cardId: "director-haas-1" }).s;
  return s;
}

describe("Director Haas trashed while accessed goes to the Runner's score area as a 2-point agenda (CR 10.1.3, 1.17.1)", () => {
  it("is in the Runner's score area worth 2 points as both seats see it, with its trash and move recorded and no steal (CR 1.17.3f)", () => {
    const before = accessingHaas();
    expect(engineIdView(before, "runner").self.scorePoints).toBe(0);
    expect(before.runner.credits).toBe(5);

    const trash = step(before, {
      type: "trash_accessed",
      cardId: "director-haas-1",
    });
    const s = trash.s;

    // The trash cost was paid (CR 7.2.3).
    expect(s.runner.credits).toBe(0);

    const runner = engineIdView(s, "runner");
    const corp = engineIdView(s, "corp");
    expect(runner.self.scoreArea).toContain("director-haas-1");
    expect(runner.self.scorePoints).toBe(2);
    expect(corp.opponent.scoreArea).toContain("director-haas-1");
    expect(corp.opponent.scorePoints).toBe(2);
    expect(corp.self.scorePoints).toBe(0);
    expect(corp.self.discardPile).not.toContain("director-haas-1");
    expect(
      runner.servers.flatMap((v) => v.root).map((c) => c.id),
    ).not.toContain("director-haas-1");

    // The trash and the move into the score area each record an event.
    expect(trash.events).toContainEqual(
      expect.objectContaining({ kind: "trash_card", card: "director-haas-1" }),
    );
    expect(trash.events).toContainEqual(
      expect.objectContaining({
        kind: "move_card",
        card: "director-haas-1",
        to: "runner:score",
      }),
    );
    // Added "as an agenda", it is not stolen (CR 1.17.3f).
    expect(trash.events.filter((e) => e.kind === "steal_agenda")).toEqual([]);
  });

  it("control: Director Haas accessed and not trashed stays installed, and the Runner scores nothing", () => {
    const before = accessingHaas();
    const s = step(before, { type: "finish_access" }).s;
    const runner = engineIdView(s, "runner");
    expect(runner.self.scoreArea).toEqual([]);
    expect(runner.self.scorePoints).toBe(0);
    expect(runner.servers.flatMap((v) => v.root).map((c) => c.id)).toContain(
      "director-haas-1",
    );
    expect(s.runner.credits).toBe(5);
  });
});
