/**
 * Hosting the card being accessed on a Runner card: Cupellation and Film
 * Critic, and Mumbad Virtual Tour, which must be trashed instead (written from
 * the rules and the printed text alone).
 *
 * - CR 1.13.2a: a card hosted "without reference to installing it" does not
 *   become installed. CR 1.13.2b: an installed Corp card that becomes hosted on
 *   a Runner card "becomes uninstalled".
 * - CR 1.13.5: a card hosts any number of others "except where explicitly
 *   restricted by a card ability".
 * - CR 1.13.7b: a card hosted without being installed is hosted faceup.
 * - CR 1.8.3a, 9.1.7: a Corp card is active only while installed and rezzed.
 * - CR 4.6.8e: a remote server with no cards ceases to exist.
 * - CR 7.1.5c: with Mumbad Virtual Tour, the Runner "cannot decline to use a
 *   mid-access ability or use one that would not trash the accessed card unless
 *   they are unable to pay the cost of any ability that would trash it".
 * - CR 7.1.6: an agenda still being accessed must be stolen.
 *
 * Cupellation: "Limit 1 hosted card. Access -> 1[credit]: Host the non-agenda
 * card you are accessing faceup on this program."
 * Film Critic: "Film Critic can host a single agenda. Whenever you access an
 * agenda, you may host that agenda on Film Critic (the agenda is no longer
 * being accessed and is uninstalled)."
 * PAD Campaign (trash cost 4): "When your turn begins, gain 1[credit]."
 * Mumbad Virtual Tour (trash cost 5): "When the Runner accesses this upgrade
 * while it is installed, they must trash it, if able."
 *
 * Every game is played forward with actions `legalActions` lists. The Runner's
 * credits are set directly where a test names a number: how they got them is
 * not tested.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState, ServerId } from "../../../src/index.js";
import { canSeeCard } from "../../../src/state/visibility/seatVisibility.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  corpInstall,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { step } from "../../helpers/walk.js";

const CUPELLATION = "cupellation-1";
const CRITIC = "film-critic-1";
const CRITIC_2 = "film-critic-2";
const PAD = "pad-campaign-1";
const TOUR = "mumbad-virtual-tour-1";
const REQUISITION = "priority-requisition-1";
const BEALE = "project-beale-1";
const TAKEOVER = "hostile-takeover-1";

const FINISH: Action = { type: "finish_access" };
const steal = (cardId: string): Action => ({ type: "steal_agenda", cardId });
const trash = (cardId: string): Action => ({ type: "trash_accessed", cardId });
const onCupellation = (cardId: string): Action => ({
  type: "access_host_non_agenda_faceup",
  cardId,
});
const onCritic = (cardId: string, hostId: string): Action => ({
  type: "access_host_agenda_on_film_critic",
  cardId,
  hostId,
});

/** `action` is not offered, is refused if tried, and changes nothing. */
function expectRefused(s: GameState, action: Action): void {
  const before = snapshot(s);
  expect(legalActions(s)).not.toContainEqual(action);
  expect(applyAction(s, action).ok, `${action.type} is refused`).toBe(false);
  expect(s).toEqual(before);
}

/** Exactly these moves are offered, in no order. */
function expectOnly(s: GameState, actions: Action[]): void {
  const legal = legalActions(s);
  expect(legal).toHaveLength(actions.length);
  expect(legal).toEqual(expect.arrayContaining(actions));
  expect(s.pendingChoice).toBeNull();
}

/** Run the server `cardId` is in and access it. */
function access(s: GameState, cardId: string): GameState {
  s = startRun(s, serverOf(s, cardId), "breach", null);
  return step(s, { type: "access_card", cardId });
}

/** The servers each seat sees; the same for both. */
function serverIds(s: GameState): ServerId[] {
  const ids = engineIdView(s, "runner").servers.map((x) => x.id);
  expect(engineIdView(s, "corp").servers.map((x) => x.id)).toEqual(ids);
  return ids;
}

/** `cardId` is hosted faceup on `hostId`, the only card there, and is not installed. */
function expectHostedOn(s: GameState, cardId: string, hostId: string): void {
  const card = s.cards[cardId]!;
  expect(s.cards[hostId]!.hostedCardIds).toEqual([cardId]);
  expect(card.hostId).toBe(hostId);
  expect(card.zone).toBe(`hosted:${hostId}`);
  expect(card.rezzed).toBe(false);
  expect(card.faceup).toBe(true);
  for (const viewer of ["corp", "runner", "spectator"] as const) {
    expect(canSeeCard(s, cardId, viewer), `${viewer} sees it`).toBe(true);
  }
  expect(engineIdView(s, "runner").self.installed).not.toContain(cardId);
  expect(engineIdView(s, "runner").self.installed).toContain(hostId);
}

const inAScoreArea = (s: GameState): string[] => [
  ...s.runner.scoreArea,
  ...s.corp.scoreArea,
];

describe("Cupellation hosts a rezzed PAD Campaign accessed in a remote (CR 1.13.2a, 1.13.2b, 1.13.7b)", () => {
  /** PAD Campaign, rezzed and alone in a remote, is accessed with `credits`. */
  function accessPad(credits: number): GameState {
    let s = newGame({ hq: ["pad-campaign"], grip: ["cupellation"] });
    s = corpInstall(s, PAD, "new");
    s = rez(s, PAD);
    s = runnerInstall(toRunnerAction(s), CUPELLATION);
    s = toRunnerAction(s);
    s.runner.credits = credits;
    return access(s, PAD);
  }

  it("for its last credit the Runner hosts PAD Campaign faceup and uninstalled, its remote is gone, and the Corp gains nothing from it next turn (CR 1.13.2a, 1.13.7b, 4.6.8e, 9.1.7)", () => {
    let s = accessPad(1);
    const server = serverOf(s, PAD);
    expect(serverIds(s)).toContain(server);
    expectOnly(s, [onCupellation(PAD), FINISH]);
    const before = snapshot(s);
    s = step(s, onCupellation(PAD));
    expect(s.run).toBeNull();
    expectStateDelta(before, s, { "runner.credits": { from: 1, to: 0 } });
    expectHostedOn(s, PAD, CUPELLATION);
    expect(serverIds(s)).toEqual(["hq", "rd", "archives"]);
    expect(s.corp.discardPile).toEqual([]);
    expect(s.corp.hand).toEqual(before.corp.hand);
    expect(inAScoreArea(s)).toEqual([]);

    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(2);
    s = toCorpAction(s);
    expect(s.corp.credits).toBe(before.corp.credits);
    expectHostedOn(s, PAD, CUPELLATION);
  });

  it("with 0 credits, the Runner cannot host PAD Campaign; it stays rezzed in its remote and the Corp gains 1 credit from it next turn (CR 1.16.1, 9.1.7)", () => {
    let s = accessPad(0);
    const server = serverOf(s, PAD);
    expectRefused(s, onCupellation(PAD));
    const credits = s.corp.credits;
    // The Runner's only move, which the engine may make for them.
    if (s.run) {
      expectOnly(s, [FINISH]);
      s = step(s, FINISH);
    }
    expect(s.run).toBeNull();
    expect(s.runner.credits).toBe(0);
    expect(s.cards[CUPELLATION]!.hostedCardIds ?? []).toEqual([]);
    expect(serverIds(s)).toContain(server);
    s = toCorpAction(s);
    expect(s.cards[PAD]!.zone).toBe(`server:${server}:root`);
    expect(s.cards[PAD]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits + 1);
  });
});

describe("Two Film Critics: each hosts a single agenda (CR 1.13.5)", () => {
  /**
   * The first Film Critic hosts Priority Requisition and the second is empty.
   * Project Beale and PAD Campaign, unrezzed, are each alone in a remote.
   */
  function oneFull(): GameState {
    let s = newGame({
      hq: [
        ...["priority-requisition", "project-beale"],
        ...["pad-campaign", "hostile-takeover"],
      ],
      grip: ["film-critic", "film-critic"],
    });
    for (const id of [REQUISITION, BEALE, PAD]) s = corpInstall(s, id, "new");
    s = runnerInstall(toRunnerAction(s), CRITIC);
    s = access(s, REQUISITION);
    s = step(s, onCritic(REQUISITION, CRITIC));
    s = runnerInstall(toRunnerAction(s), CRITIC_2);
    expect(s.runner.installed).toEqual([CRITIC, CRITIC_2]);
    expectHostedOn(s, REQUISITION, CRITIC);
    return s;
  }

  it("Project Beale may be hosted on the empty Film Critic, not on the full one, and is then in no server and no score area (CR 1.13.5, 1.13.2b, 7.1.7)", () => {
    let s = access(oneFull(), BEALE);
    const server = serverOf(s, BEALE);
    expectOnly(s, [steal(BEALE), onCritic(BEALE, CRITIC_2)]);
    expectRefused(s, onCritic(BEALE, CRITIC));
    expectRefused(s, FINISH);
    const before = snapshot(s);
    s = step(s, onCritic(BEALE, CRITIC_2));
    expect(s.run).toBeNull();
    expectHostedOn(s, BEALE, CRITIC_2);
    expectHostedOn(s, REQUISITION, CRITIC);
    expect(serverIds(s)).not.toContain(server);
    expect(inAScoreArea(s)).toEqual([]);
    expect(engineIdView(s, "runner").self.scorePoints).toBe(0);
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.runner.clicks).toBe(before.runner.clicks);
    // The game goes on.
    expect(toCorpAction(s).activeSide).toBe("corp");
  });

  it("Project Beale may be stolen instead, and the second Film Critic stays empty (CR 7.1.6)", () => {
    let s = access(oneFull(), BEALE);
    s = step(s, steal(BEALE));
    expect(s.run).toBeNull();
    expect(inAScoreArea(s)).toEqual([BEALE]);
    expect(engineIdView(s, "runner").self.scorePoints).toBe(2);
    expect(s.cards[CRITIC_2]!.hostedCardIds ?? []).toEqual([]);
    expectHostedOn(s, REQUISITION, CRITIC);
  });

  it("with both Film Critics full, a third agenda, Hostile Takeover, must be stolen (CR 1.13.5, 7.1.6)", () => {
    let s = step(access(oneFull(), BEALE), onCritic(BEALE, CRITIC_2));
    s = corpInstall(toCorpAction(s), TAKEOVER, "new");
    s = access(s, TAKEOVER);
    expectOnly(s, [steal(TAKEOVER)]);
    for (const critic of [CRITIC, CRITIC_2]) {
      expectRefused(s, onCritic(TAKEOVER, critic));
    }
    expectRefused(s, FINISH);
    s = step(s, steal(TAKEOVER));
    expect(s.run).toBeNull();
    expect(inAScoreArea(s)).toEqual([TAKEOVER]);
    expectHostedOn(s, REQUISITION, CRITIC);
    expectHostedOn(s, BEALE, CRITIC_2);
  });

  it("control: Film Critic is not offered for an accessed PAD Campaign, which is no agenda (CR 1.13.6b)", () => {
    let s = access(oneFull(), PAD);
    // 3 credits, less than its trash cost of 4.
    expect(s.runner.credits).toBe(3);
    expectOnly(s, [FINISH]);
    expectRefused(s, onCritic(PAD, CRITIC_2));
    const server = serverOf(s, PAD);
    s = step(s, FINISH);
    expect(s.run).toBeNull();
    expect(s.cards[PAD]!.zone).toBe(`server:${server}:root`);
    expect(s.cards[CRITIC_2]!.hostedCardIds ?? []).toEqual([]);
  });
});

describe("Mumbad Virtual Tour must be trashed when the Runner can pay for it, not hosted on Cupellation (CR 7.1.5c)", () => {
  /** Mumbad Virtual Tour, alone in a remote, is accessed with `credits`. */
  function accessTour(credits: number, rezzed = false): GameState {
    let s = newGame({ hq: ["mumbad-virtual-tour"], grip: ["cupellation"] });
    s = corpInstall(s, TOUR, "new");
    if (rezzed) s = rez(s, TOUR);
    s = runnerInstall(toRunnerAction(s), CUPELLATION);
    s = toRunnerAction(s);
    s.runner.credits = credits;
    expect(s.cards[TOUR]!.rezzed).toBe(rezzed);
    return access(s, TOUR);
  }

  it.each([
    { state: "facedown", rezzed: false },
    { state: "rezzed", rezzed: true },
  ])(
    "$state, with 6 credits: hosting it and ending the access are refused; it is trashed for 5 (CR 7.1.5c)",
    ({ rezzed }) => {
      let s = accessTour(6, rezzed);
      expectRefused(s, onCupellation(TOUR));
      expectRefused(s, FINISH);
      // The Runner's only move, which the engine may make for them.
      if (s.run) {
        expectOnly(s, [trash(TOUR)]);
        s = step(s, trash(TOUR));
      }
      expect(s.run).toBeNull();
      expect(s.runner.credits).toBe(1);
      expect(s.corp.discardPile).toEqual([TOUR]);
      expect(engineIdView(s, "runner").opponent.discardPileFaceup).toEqual([
        TOUR,
      ]);
      expect(s.cards[CUPELLATION]!.hostedCardIds ?? []).toEqual([]);
      expect(serverIds(s)).toEqual(["hq", "rd", "archives"]);
    },
  );

  it("with 4 credits it cannot be trashed, and may be hosted on Cupellation for 1 (CR 7.1.5c)", () => {
    let s = accessTour(4);
    expectOnly(s, [onCupellation(TOUR), FINISH]);
    expectRefused(s, trash(TOUR));
    s = step(s, onCupellation(TOUR));
    expect(s.run).toBeNull();
    expect(s.runner.credits).toBe(3);
    expectHostedOn(s, TOUR, CUPELLATION);
    expect(s.corp.discardPile).toEqual([]);
    expect(serverIds(s)).toEqual(["hq", "rd", "archives"]);
  });

  it("with 4 credits the Runner may end the access instead, and it stays in its remote (CR 7.1.5c)", () => {
    let s = accessTour(4);
    const server = serverOf(s, TOUR);
    s = step(s, FINISH);
    expect(s.run).toBeNull();
    expect(s.runner.credits).toBe(4);
    expect(s.cards[TOUR]!.zone).toBe(`server:${server}:root`);
    expect(s.cards[TOUR]!.faceup).toBe(false);
    expect(s.corp.discardPile).toEqual([]);
    expect(s.cards[CUPELLATION]!.hostedCardIds ?? []).toEqual([]);
  });
});
