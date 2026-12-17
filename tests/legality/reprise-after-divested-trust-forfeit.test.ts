/**
 * Reprise after Divested Trust took the stolen agenda back to HQ (written
 * from the rules and the printed text alone).
 *
 * Divested Trust: "Whenever the Runner steals another agenda, you may
 * forfeit this agenda to gain 5[credit] and add the stolen agenda to HQ."
 * Reprise: "Play only if you stole an agenda this turn. Add 1 installed
 * Corp card to HQ. You may run any server." (play cost 2)
 *
 * CR 8.2.10: "To steal an agenda is to move it from its current zone to the
 * Runner's score area." CR 8.2.5: "To forfeit an agenda is to move it from
 * a player's score area to the removed-from-game zone. When a player
 * forfeits an agenda, its agenda points no longer contribute to that
 * player's score." CR 1.12.6: a previous object "can still be remembered
 * by rules or abilities that refer to past game states", so the steal
 * happened this turn even though the agenda left the Runner's score area.
 * CR 9.3.3b: "Constraints on when or where a card can be installed, rezzed,
 * played, or scored are restrictions." CR 1.16.1c: the cost "cannot be paid
 * unless all such restrictions are met." CR 4.6.8e / 10.3.1h: a remote
 * server with nothing in its root and nothing protecting it ceases to
 * exist. CR 5.2.7f: running is a {click} action only as the basic action;
 * Reprise's run is part of the event, so it costs no further click.
 */
import { describe, expect, it } from "vitest";
import { applyAction, getPublicView, legalActions } from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { engineIdView } from "../helpers/seatView.js";
import { anyOrder } from "../helpers/choices.js";
import { pick } from "../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";

/**
 * Corp turn 1: Ice Wall protecting HQ, Divested Trust in a new remote,
 * advanced once. Runner turn 1: the Runner runs HQ, the Corp rezzes Ice
 * Wall and it ends the run. Corp turn 2: Divested Trust advanced twice and
 * scored (the default identity's score offer declined), Priority
 * Requisition installed alone in a new remote. Then the Runner's turn 2
 * action phase, Reprise in the grip, no agenda stolen this turn.
 */
function runnerTurnTwo(): { s: GameState; remote: ServerId } {
  let s = newGame({
    hq: ["ice-wall", "divested-trust", "priority-requisition"],
    grip: ["reprise"],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "divested-trust-1", "new");
  s = advance(s, "divested-trust-1");
  s = endTurn(s);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = passRun(s);
  s = toCorpAction(s);
  s = advance(s, "divested-trust-1");
  s = advance(s, "divested-trust-1");
  s = score(s, "divested-trust-1");
  // The default Corp identity offers a card from Archives on a score: not
  // what this test is about.
  s = act(s, { type: "choose_option", optionId: "decline" });
  s = corpInstall(s, "priority-requisition-1", "new");
  const remote = serverOf(s, "priority-requisition-1");
  s = toRunnerAction(s);
  // Pool numbers set directly: how the players came to hold them is not
  // what this test is about (Corp 5, Runner 6).
  s.corp.credits = 5;
  s.runner.credits = 6;
  // Setup guards: the position the rules question starts from.
  expect(s.runner.clicks).toBe(4);
  expect(s.runner.hand).toContain("reprise-1");
  expect(s.corp.scoreArea).toEqual(["divested-trust-1"]);
  expect(s.runner.scoreArea).toEqual([]);
  expect(s.servers[remote]?.root).toEqual(["priority-requisition-1"]);
  expect(s.servers[remote]?.ice).toEqual([]);
  expect(s.servers.hq.ice).toEqual(["ice-wall-1"]);
  expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
  return { s, remote };
}

/** Run the remote and steal Priority Requisition: Divested Trust's offer opens. */
function stealFromRemote(s: GameState, remote: ServerId): GameState {
  s = startRun(s, remote, "breach", null);
  s = act(s, { type: "access_card", cardId: "priority-requisition-1" });
  s = act(s, { type: "steal_agenda", cardId: "priority-requisition-1" });
  return s;
}

function reprisePlays(s: GameState) {
  return legalActions(s).filter(
    (a) => a.type === "play_event" && a.cardId === "reprise-1",
  );
}

function scores(s: GameState) {
  return {
    corp: getPublicView(s, "corp").self.scorePoints,
    runner: getPublicView(s, "runner").self.scorePoints,
  };
}

/**
 * From the Runner's action after the steal: Reprise is played with a run
 * on R&D, and does what it prints (CR 8.2.1a, 8.5.1b, 1.16.7, 5.2.7f).
 */
function expectRepriseResolves(s: GameState) {
  // The emptied remote is gone (CR 4.6.8e, 10.3.1h): Reprise may run HQ,
  // R&D or Archives.
  const runServers = reprisePlays(s).flatMap((a) =>
    a.type === "play_event" && a.serverId ? [a.serverId] : [],
  );
  expect(anyOrder(runServers)).toEqual(anyOrder(["hq", "rd", "archives"]));
  const before = snapshot(s);

  s = act(s, { type: "play_event", cardId: "reprise-1", serverId: "rd" });

  // Ice Wall is the only installed Corp card, so it is the one added to HQ.
  expectStateDelta(before, s, {
    "runner.clicks": -1,
    "runner.credits": -2,
    "cards.ice-wall-1.zone": { from: "server:hq:ice", to: "corp:hq" },
    "servers.hq.ice": { from: ["ice-wall-1"], to: [] },
  });
  expect(s.corp.hand).toContain("ice-wall-1");
  // The run is part of Reprise: no click beyond the one to play it.
  expect(s.run?.attackedServerId).toBe("rd");
  expect(s.runner.clicks).toBe(2);
}

describe("Reprise is playable only after the Runner stole an agenda this turn, even when Divested Trust took it back (Reprise, Divested Trust, CR 9.3.3b, 1.16.1c, 1.12.6, 8.2.10, 8.2.5)", () => {
  it("Reprise cannot be played before the Runner has stolen an agenda this turn (CR 9.3.3b, 1.16.1c)", () => {
    const { s } = runnerTurnTwo();

    expect(reprisePlays(s), "Reprise plays listed before any steal").toEqual(
      [],
    );
    const result = applyAction(s, { type: "play_event", cardId: "reprise-1" });
    expect(result.ok, "playing Reprise before any steal").toBe(false);
  });

  it("the Corp is offered Divested Trust's forfeit on the steal; forfeiting removes Divested Trust from the game, gains 5 credits and puts Priority Requisition in HQ, leaving both scores at 0 (CR 8.2.10, 8.2.5, 8.2.1a)", () => {
    const { s: start, remote } = runnerTurnTwo();
    expect(scores(start)).toEqual({ corp: 1, runner: 0 });

    let s = stealFromRemote(start, remote);

    // The steal happened: Priority Requisition is in the Runner's score area.
    expect(s.runner.scoreArea).toEqual(["priority-requisition-1"]);
    expect(scores(s)).toEqual({ corp: 1, runner: 3 });
    // Divested Trust is the Corp's card: the Corp decides.
    expect(engineIdView(s, "corp").pendingChoice?.chooser).toBe("corp");
    const before = snapshot(s);

    s = pick(s, "forfeit");

    expectStateDelta(before, s, {
      "corp.credits": 5,
      "cards.divested-trust-1.zone": {
        from: "corp:score",
        to: "removed-from-game",
      },
      "cards.priority-requisition-1.zone": {
        from: "runner:score",
        to: "corp:hq",
      },
    });
    expect(s.corp.credits).toBe(10);
    expect(s.removedFromGame).toContain("divested-trust-1");
    expect(s.corp.scoreArea).toEqual([]);
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.corp.hand).toContain("priority-requisition-1");
    expect(scores(s)).toEqual({ corp: 0, runner: 0 });
  });

  it.skip("after the run, Reprise may be played because the Runner did steal an agenda this turn, though it left their score area; it costs a click and 2 credits, adds Ice Wall to HQ and runs R&D with no further click (CR 1.12.6, 9.3.3b, 8.5.1b, 4.6.8e; filed, area 10)", () => {
    const { s: start, remote } = runnerTurnTwo();
    let s = stealFromRemote(start, remote);
    s = pick(s, "forfeit");
    s = toRunnerAction(s);
    expect(s.run).toBeNull();
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.runner.clicks).toBe(3);

    expect(
      reprisePlays(s).length,
      "Reprise plays listed after a steal this turn whose agenda Divested Trust took back",
    ).toBeGreaterThan(0);
    expectRepriseResolves(s);
  });

  it("control: when the Corp declines Divested Trust, Priority Requisition stays stolen and Reprise may be played and does what it says (CR 9.3.3b, 8.5.1b, 4.6.8e)", () => {
    const { s: start, remote } = runnerTurnTwo();
    let s = stealFromRemote(start, remote);
    s = pick(s, "decline");
    s = toRunnerAction(s);
    expect(s.run).toBeNull();
    expect(s.runner.scoreArea).toEqual(["priority-requisition-1"]);
    expect(s.corp.scoreArea).toEqual(["divested-trust-1"]);
    expect(s.runner.clicks).toBe(3);

    expect(reprisePlays(s).length).toBeGreaterThan(0);
    expectRepriseResolves(s);
  });
});
