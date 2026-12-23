/**
 * Ending the game (CR 1.7): one win check, `src/state/setupAndEnd/gameEnd.ts`.
 * Every winner is written by `endGame`, the first win condition met ends the
 * game, and each ending records an `end_game` event.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  instantiateCard,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  checkWinConditions,
  endGame,
  flatlineAtDiscardStep,
  flatlineRunner,
} from "../../../src/state/setupAndEnd/gameEnd.js";
import { checkpointAfterInstruction } from "../../../src/legality/checkpoints.js";
import { moveCard } from "../../../src/state/zones.js";
import { eventsOf } from "../../helpers/events.js";
import {
  drive,
  fresh,
  installRoot,
  must,
  put,
  runnerTurn,
  serverOf,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run `npm run fetch-cr` before tests.");
  if (!cardsDataPresent()) throw new Error("Run `npm run fetch-cards`.");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * Put agendas worth `points` in `side`'s score area: Priority Requisitions
 * (3 each), then Hostile Takeovers (1 each).
 */
function score(s: GameState, side: "corp" | "runner", points: number): void {
  let n = 0;
  while (points > 0) {
    const id = `${side}-ag-${n++}`;
    const defId = points >= 3 ? "priority-requisition" : "hostile-takeover";
    const card = instantiateCard(defId, id, `${side}:score`);
    card.faceup = true;
    points -= card.agendaPoints!;
    s.cards[id] = card;
    moveCard(s, id, `${side}:score`);
  }
  eventsOf(s);
}

describe("one win check (CR 1.7, gameEnd.ts)", () => {
  it("a player at 7 agenda points wins at the checkpoint, not before (CR 10.3.1c, 1.7.2a)", () => {
    const s = fresh();
    s.config.agendaPointsToWin = 7;
    score(s, "runner", 7);
    expect(s.winner).toBeNull();
    checkpointAfterInstruction(s, "test");
    expect(s.winner).toBe("runner");
    expect(s.winReason).toBe("runner_agenda");
    expect(s.done).toBe(true);
    expect(eventsOf(s)).toContainEqual({
      kind: "end_game",
      winner: "runner",
      reason: "runner_agenda",
    });
  });

  it("both players at 7 at one checkpoint is a draw (CR 1.7.1a, 10.3.1c)", () => {
    const s = fresh();
    s.config.agendaPointsToWin = 7;
    score(s, "corp", 7);
    score(s, "runner", 7);
    checkpointAfterInstruction(s, "test");
    expect(s.winner).toBe("draw");
    expect(s.winReason).toBe("draw");
    expect(eventsOf(s)).toContainEqual({
      kind: "end_game",
      winner: "draw",
      reason: "draw",
    });
  });

  it("the first win stands: a flatline after the Runner has won does not change the winner (CR 1.7.1)", () => {
    const s = fresh();
    s.config.agendaPointsToWin = 7;
    score(s, "runner", 7);
    checkWinConditions(s);
    expect(s.winner).toBe("runner");
    eventsOf(s);
    expect(flatlineRunner(s, "late damage")).toBe(false);
    expect(s.winner).toBe("runner");
    expect(s.winReason).toBe("runner_agenda");
    expect(eventsOf(s)).toEqual([]);
  });

  it("a stolen seventh point ends the game before a pending net damage resolves, so the Runner with an empty grip wins (CR 1.7.1)", () => {
    let s = runnerTurn(fresh());
    s.config.agendaPointsToWin = 7;
    // 6 points, and Hostile Takeover is worth 1.
    score(s, "runner", 6);
    put(s, "jinteki-personal-evolution", s.corp.identityId, "corp:identity");
    installRoot(s, "hostile-takeover", "ht-1", false);
    s = must(s, { type: "basic_run", serverId: serverOf(s, "ht-1") });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "steal_agenda"));
    const r = applyAction(s, { type: "steal_agenda", cardId: "ht-1" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.events.filter((e) => e.kind === "end_game")).toEqual([
      { kind: "end_game", winner: "runner", reason: "runner_agenda" },
    ]);
    expect(r.events.some((e) => e.kind === "suffer_damage")).toBe(false);
    expect(r.state.runner.hand).toEqual([]);
    expect(r.state.winner).toBe("runner");
  });

  it("the Runner flatlined by more damage than their grip holds is a Corp win with an end_game event (CR 1.7.2b)", () => {
    const s = fresh();
    expect(flatlineRunner(s, "test")).toBe(true);
    expect(s.winner).toBe("corp");
    expect(s.winReason).toBe("flatline");
    expect(eventsOf(s)).toEqual([
      { kind: "end_game", winner: "corp", reason: "flatline" },
    ]);
  });

  it("a maximum hand size below 0 flatlines the Runner at the beginning of their discard step, not before (CR 1.7.2b)", () => {
    const s = fresh();
    s.runner.maxHandSize = 0;
    expect(flatlineAtDiscardStep(s)).toBe(false);
    expect(s.winner).toBeNull();
    s.runner.maxHandSize = -1;
    expect(flatlineAtDiscardStep(s)).toBe(true);
    expect(s.winner).toBe("corp");
    expect(s.winReason).toBe("flatline");
  });

  it("the Corp's mandatory draw from an empty R&D is a Runner win, with an end_game event (CR 1.7.2c)", () => {
    let s = createInitialState();
    s = must(s, { type: "keep_starting_hand" });
    s = must(s, { type: "keep_starting_hand" });
    s = must(s, { type: "pass_window" });
    s = must(s, { type: "pass_window" });
    expect(s.timingKey).toBe("corp.mandatoryDraw");
    for (const id of [...s.corp.deck]) moveCard(s, id, "corp:archives");
    eventsOf(s);
    const r = applyAction(s, { type: "pass_window" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.winner).toBe("runner");
    expect(r.state.winReason).toBe("empty_rd");
    expect(r.events).toContainEqual({
      kind: "end_game",
      winner: "runner",
      reason: "empty_rd",
    });
  });

  it("The Black File stops every Corp win but a flatline, Superdeep Borehole's included, only while installed (CR 1.2.1)", () => {
    const s = fresh();
    const bf = instantiateCard("the-black-file", "tbf-1", "runner:grip");
    s.cards["tbf-1"] = bf;
    moveCard(s, "tbf-1", "runner:grip");
    // In the grip it is not active: the Corp's agenda win stands.
    const held = structuredClone(s);
    score(held, "corp", 7);
    checkWinConditions(held);
    expect(held.winner).toBe("corp");
    // Installed, it stops the agenda win and the Borehole win.
    moveCard(s, "tbf-1", "runner:installed");
    score(s, "corp", 7);
    checkWinConditions(s);
    expect(s.winner).toBeNull();
    expect(endGame(s, "corp", "corp_alternate", "Borehole")).toBe(false);
    expect(s.winner).toBeNull();
    expect(flatlineRunner(s, "flatline")).toBe(true);
    expect(s.winner).toBe("corp");
  });

  it("an identity that lowers the Corp's total is counted at the checkpoint (CR 10.3.1c)", () => {
    const s = fresh();
    s.config.agendaPointsToWin = 7;
    const id = s.cards[s.corp.identityId]!;
    id.agendaPointsToWinReductionPerPowerCounter = 1;
    id.powerCounters = 2;
    score(s, "corp", 5);
    checkpointAfterInstruction(s, "test");
    expect(s.winner).toBe("corp");
    expect(s.winReason).toBe("corp_agenda");
  });
});
