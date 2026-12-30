/**
 * Frame Job: the Runner chooses which scored agenda to forfeit, written
 * from the CR and the printed text alone.
 *
 * Frame Job: "As an additional cost to play this event, spend [click].
 * Forfeit 1 agenda. If you do, give the Corp 1 bad publicity."
 *
 * - CR 1.14.5: "Unless otherwise noted, the controller of an ability
 *   carries out its effects and makes any choices required." Frame Job is
 *   the Runner's event, so the Runner chooses.
 * - CR 1.16.1: the additional cost (a click) is paid with the play cost.
 * - CR 8.2.5: "To forfeit an agenda is to move it from a player's score
 *   area to the removed-from-game zone. When a player forfeits an agenda,
 *   its agenda points no longer contribute to that player's score".
 *   CR 4.9.3: "Forfeiting an agenda removes it from the game."
 * - CR 1.2.4: with no agenda to forfeit, as much as possible is done, and
 *   "If you do" is not met.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

const AGENDAS = ["hostile-takeover-1", "priority-requisition-1"];

/** The Runner's agenda points as the Runner's seat sees them. */
function runnerPoints(s: GameState): number {
  return engineIdView(s, "runner").self.scorePoints;
}

/**
 * Corp turn 1 installs Hostile Takeover (1 point) and Priority
 * Requisition (3 points) in two remotes; the Runner steals both on turn 1,
 * leaving 2 clicks for Frame Job.
 */
function bothStolen(): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "priority-requisition"],
    grip: ["frame-job"],
  });
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = corpInstall(s, "priority-requisition-1", "new");
  s = toRunnerAction(endTurn(s));
  for (const agenda of AGENDAS) {
    s = act(s, { type: "basic_run", serverId: serverOf(s, agenda) });
    s = passRun(s);
  }
  return s;
}

describe("Frame Job: the Runner forfeits 1 agenda of their choice (CR 1.14.5, 8.2.5)", () => {
  it("the Runner, not the Corp, is asked which agenda to forfeit, and each scored agenda is offered (CR 1.14.5, 1.15.2b)", () => {
    const ready = bothStolen();
    expect(anyOrder(ready.runner.scoreArea)).toEqual(anyOrder(AGENDAS));
    const s = play(ready, "frame-job-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    const options = s.pendingChoice?.options ?? [];
    expect(options).toHaveLength(2);
    for (const option of options) {
      const agenda = AGENDAS.find((a) => option.id.includes(a))!;
      expect(option.label).toBe(`Forfeit ${ready.cards[agenda]!.title}`);
    }
    const named = options.map((o) => AGENDAS.filter((a) => o.id.includes(a)));
    expect(named.every((n) => n.length === 1)).toBe(true);
    expect(anyOrder(named.map((n) => n[0]!))).toEqual(anyOrder(AGENDAS));
  });

  it("forfeiting the agenda listed second removes it from the game, keeps the other scored, drops the Runner's points by its value and gives the Corp 1 bad publicity (CR 4.9.3, 8.2.5)", () => {
    const ready = bothStolen();
    const before = snapshot(ready);
    const pointsBefore = runnerPoints(ready);
    expect(pointsBefore).toBe(4);
    let s = play(ready, "frame-job-1");
    const second = s.pendingChoice!.options[1]!;
    const forfeited = AGENDAS.find((a) => second.id.includes(a))!;
    const kept = AGENDAS.find((a) => a !== forfeited)!;
    const value = forfeited === "hostile-takeover-1" ? 1 : 3;
    s = act(s, { type: "choose_option", optionId: second.id });

    expect(s.pendingChoice).toBeNull();
    expect(s.cards[forfeited]!.zone).toBe("removed-from-game");
    expect(s.runner.scoreArea).toEqual([kept]);
    expect(runnerPoints(s)).toBe(pointsBefore - value);
    expect(s.runner.discardPile).toContain("frame-job-1");
    expectStateDelta(before, s, {
      "corp.badPublicity": { to: 1 },
      "runner.credits": -1,
      "runner.clicks": -2,
    });
  });

  it("control: with no scored agenda Frame Job still plays, forfeits nothing and gives no bad publicity (CR 1.2.4)", () => {
    let ready = newGame({ grip: ["frame-job"] });
    ready = toRunnerAction(endTurn(ready));
    expect(ready.runner.scoreArea).toEqual([]);
    expect(
      legalActions(ready).some(
        (a) => a.type === "play_event" && a.cardId === "frame-job-1",
      ),
    ).toBe(true);
    const before = snapshot(ready);
    const s = play(ready, "frame-job-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toContain("frame-job-1");
    expect(s.corp.badPublicity ?? 0).toBe(0);
    expect(runnerPoints(s)).toBe(0);
    expectStateDelta(before, s, {
      "runner.credits": -1,
      "runner.clicks": -2,
    });
  });
});
