/**
 * Stealing the seventh agenda point against Jinteki: Personal Evolution
 * with an empty grip: the Runner wins (CR 1.7.1, 1.7.2a, 10.3.1c, 10.3.2).
 *
 * Written from the rules and the printed text alone (TL-backfill-sample,
 * behavior 20). Jinteki: Personal Evolution: "Whenever an agenda is scored
 * or stolen, do 1 net damage." That is a conditional ability: it becomes
 * pending in the checkpoint after the steal (CR 10.3.1a) and resolves in the
 * reaction window that opens after that checkpoint (CR 10.3.2). In the same
 * checkpoint, CR 10.3.1c: "If the agendas in either player's score area
 * total 7 or more agenda points, that player wins the game." CR 1.7.1: "The
 * game ends when a player meets one of their win conditions." So the game
 * is over before the net damage could flatline the Runner (CR 1.7.2b). The
 * official ruling on Jinteki: Personal Evolution (2022-04-24) says the same.
 *
 * Printed agenda points: Vanity Project 4, Priority Requisition 3, Nisei
 * MK II 2.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  endTurn,
  newGame,
  passRun,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive, must } from "../../rulings/rulings-helpers.js";

/**
 * The Runner's first turn against Jinteki: Personal Evolution, after a run
 * on R&D that stole Vanity Project (4 points). Its net damage discarded the
 * Runner's one grip card, so the grip is empty. `second` is now the top card
 * of R&D (a filler was drawn by the Corp's mandatory draw).
 */
function afterFirstSteal(second: string): GameState {
  let s = newGame({
    corpIdentity: "jinteki-personal-evolution",
    rd: ["hedge-fund", "vanity-project", second],
  });
  s = toRunnerAction(endTurn(s));
  expect(s.runner.hand).toHaveLength(1);
  s = passRun(startRun(s, "rd", "breach", null));
  s = toRunnerAction(s);
  const view = getPublicView(s, "runner");
  expect(view.self.scorePoints).toBe(4);
  expect(view.self.handCount).toBe(0);
  expect(view.done).toBe(false);
  return s;
}

/** Run R&D, access its top card `agendaId` and steal it, then play on until the game ends or the Runner's next action. */
function stealFromRd(s: GameState, agendaId: string): GameState {
  s = startRun(s, "rd", "breach", null);
  s = must(s, { type: "access_card", cardId: agendaId });
  s = must(s, { type: "steal_agenda", cardId: agendaId });
  return drive(
    s,
    (x) => x.done || (x.timingKey === "runner.takeAction" && !x.run),
  );
}

describe("The Runner wins on stealing their seventh agenda point before Jinteki: Personal Evolution's net damage resolves (CR 1.7.1, 10.3.1c)", () => {
  it("stealing Priority Requisition to reach 7 points with an empty grip ends the game with the Runner the winner (CR 1.7.2a, 10.3.1c)", () => {
    const s = stealFromRd(
      afterFirstSteal("priority-requisition"),
      "priority-requisition-1",
    );
    const view = getPublicView(s, "corp");
    expect(view.opponent.scorePoints).toBe(7);
    expect(view.done).toBe(true);
    expect(view.winner).toBe("runner");
    expect(view.winReason).toBe("runner_agenda");
  });

  it("control: stealing Nisei MK II to reach 6 points with an empty grip flatlines the Runner, and the Corp wins (CR 1.7.2b)", () => {
    const s = stealFromRd(afterFirstSteal("nisei-mk-ii"), "nisei-mk-ii-1");
    const view = getPublicView(s, "corp");
    expect(view.opponent.scorePoints).toBe(6);
    expect(view.done).toBe(true);
    expect(view.winner).toBe("corp");
    expect(view.winReason).toBe("flatline");
  });
});
