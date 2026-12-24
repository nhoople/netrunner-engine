/**
 * Agendas the Runner accesses and cannot steal (written from the rules and the
 * printed text alone).
 *
 * - CR 7.1.6: "If, after resolving mid-access abilities, the Runner is still
 *   accessing an agenda, they must steal it."
 * - CR 1.17.3d: "The Runner cannot decline to steal an agenda they access,
 *   unless there is an additional cost to steal that agenda".
 * - CR 1.2.2: "the "cannot" ability takes precedence".
 * - CR 9.1.7, 1.8.3c: an unrezzed card's abilities are inactive.
 *
 * Haarpsichord Studios: "The Runner cannot steal more than one agenda each
 * turn."
 * Old Hollywood Grid: "Persistent -> The Runner cannot steal agendas from this
 * server or its root. Ignore this ability for any agenda the Runner has a copy
 * of in their score area."
 * Lakshmi Smartfabrics: "Whenever you rez a card, place 1 power counter on
 * Lakshmi Smartfabrics. X hosted power counters: Reveal an agenda worth X
 * points from HQ. The Runner cannot steal copies of that agenda for the
 * remainder of this turn."
 * The Future Perfect: "When the Runner accesses this agenda while it is not
 * installed, play a Psi Game. If the bids differ, the Runner cannot steal this
 * agenda during this access."
 *
 * Every game is played forward with actions `legalActions` lists, and nothing
 * is set directly.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState, ServerId } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { accessFromHq } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

const HAARPSICHORD = "haarpsichord-studios-entertainment-unleashed";
const GRID = "old-hollywood-grid-1";
const LAKSHMI = "lakshmi-smartfabrics-1";
const TAKEOVER = "hostile-takeover-1";
const TAKEOVER_2 = "hostile-takeover-2";
const BEALE = "project-beale-1";
const BEALE_2 = "project-beale-2";
const PERFECT = "the-future-perfect-1";
/** The card a new game's Corp draws or holds besides the ones dealt. */
const DEFAULT_CARD = "corp-asset-1";

const FINISH: Action = { type: "finish_access" };
const steal = (cardId: string): Action => ({ type: "steal_agenda", cardId });

/** `action` is not offered, is refused if tried, and changes nothing. */
function expectRefused(s: GameState, action: Action): void {
  const before = snapshot(s);
  expect(legalActions(s)).not.toContainEqual(action);
  expect(applyAction(s, action).ok, `${action.type} is refused`).toBe(false);
  expect(s).toEqual(before);
}

/** The Runner's only move is to steal the agenda they are accessing. */
function expectMustSteal(s: GameState, cardId: string): void {
  expect(legalActions(s)).toEqual([steal(cardId)]);
  expect(s.pendingChoice).toBeNull();
  expectRefused(s, FINISH);
  expectRefused(s, { type: "finish_breach" });
}

/** The Runner's only move is to end the access without stealing. */
function expectCannotSteal(s: GameState): void {
  expect(legalActions(s)).toEqual([FINISH]);
  expect(s.pendingChoice).toBeNull();
}

/** Run `server` and access `cardId` there. */
function access(s: GameState, server: ServerId, cardId: string): GameState {
  s = startRun(s, server, "breach", null);
  return step(s, { type: "access_card", cardId });
}

/** The rest of the run: each other card is accessed and left there. */
const endRun = (s: GameState): GameState => walk(s, (x) => !x.run);

/** The Runner's score area and score, the same in both seats' views. */
function expectRunnerScore(s: GameState, ids: string[], points: number): void {
  const runner = engineIdView(s, "runner").self;
  const corp = engineIdView(s, "corp").opponent;
  for (const seen of [runner, corp]) {
    expect(seen.scoreArea).toEqual(ids);
    expect(seen.scorePoints).toBe(points);
  }
}

/** The titles the Runner sees in the root of `server`, null for a facedown card. */
const runnerSeesRoot = (s: GameState, server: ServerId) =>
  engineIdView(s, "runner")
    .servers.find((x) => x.id === server)
    ?.root.map((c) => [c.id, c.title]);

describe("Haarpsichord Studios: the Runner cannot steal a second agenda in one turn (CR 1.2.2, 7.1.6, 1.17.3d)", () => {
  /** Hostile Takeover and Project Beale are each alone in a remote. */
  function twoRemotes(): GameState {
    let s = newGame({
      hq: ["hostile-takeover", "project-beale"],
      corpIdentity: HAARPSICHORD,
    });
    s = corpInstall(s, TAKEOVER, "new");
    return corpInstall(s, BEALE, "new");
  }

  it("the first agenda must be stolen, the second cannot be that turn and stays installed, and the next turn it must be stolen (CR 1.2.2, 1.17.3d)", () => {
    let s = twoRemotes();
    const first = serverOf(s, TAKEOVER);
    const second = serverOf(s, BEALE);

    s = access(s, first, TAKEOVER);
    expectMustSteal(s, TAKEOVER);
    s = endRun(step(s, steal(TAKEOVER)));
    expectRunnerScore(s, [TAKEOVER], 1);

    const turn = s.turnNumber;
    s = access(s, second, BEALE);
    expect(s.turnNumber).toBe(turn);
    expectCannotSteal(s);
    s = step(s, FINISH);
    expect(s.run).toBeNull();
    expectRunnerScore(s, [TAKEOVER], 1);
    expect(s.cards[BEALE]!.zone).toBe(`server:${second}:root`);
    expect(runnerSeesRoot(s, second)).toEqual([[BEALE, null]]);

    // The Corp's turn, then the Runner's next one.
    s = toRunnerAction(toCorpAction(s));
    expect(s.cards[BEALE]!.zone).toBe(`server:${second}:root`);
    s = access(s, second, BEALE);
    expectMustSteal(s, BEALE);
    s = endRun(step(s, steal(BEALE)));
    expectRunnerScore(s, [TAKEOVER, BEALE], 3);
    expect(runnerSeesRoot(s, second)).toBeUndefined();
  });

  it.skip("trying to steal the second agenda of the turn from a remote is refused, and nothing moves (filed, area 11, CR 1.2.2)", () => {
    let s = twoRemotes();
    s = access(s, serverOf(s, TAKEOVER), TAKEOVER);
    s = endRun(step(s, steal(TAKEOVER)));
    s = access(s, serverOf(s, BEALE), BEALE);
    expectRefused(s, steal(BEALE));
  });

  /** Both agendas were discarded at the end of the Corp's turn; the Runner breaches Archives. */
  function breachArchives(corpIdentity?: string): GameState {
    let s = newGame({
      hq: [
        ...["ice-wall", "ice-wall", "ice-wall", "hunter", "hunter"],
        ...["hostile-takeover", "project-beale"],
      ],
      ...(corpIdentity ? { corpIdentity } : {}),
    });
    s = corpInstall(s, DEFAULT_CARD, "new");
    // 7 cards in HQ: the Corp discards the last two (CR 5.5.4c).
    s = endTurn(s);
    expect([...s.corp.discardPile].sort()).toEqual([TAKEOVER, BEALE]);
    return startRun(s, "archives", "breach", null);
  }

  const ORDERS = [
    { first: TAKEOVER, second: BEALE, points: 1 },
    { first: BEALE, second: TAKEOVER, points: 2 },
  ];

  it.each(ORDERS)(
    "both agendas in Archives in one breach: $first is stolen, then $second is accessed, cannot be stolen and stays in Archives (CR 1.2.2, 7.3.4)",
    ({ first, second, points }) => {
      let s = breachArchives(HAARPSICHORD);
      s = step(s, { type: "access_card", cardId: first });
      expectMustSteal(s, first);
      s = step(s, steal(first));
      // The breach goes on: the other agenda is still a candidate.
      expect(legalActions(s)).toEqual([
        { type: "access_card", cardId: second },
      ]);
      s = step(s, { type: "access_card", cardId: second });
      expectCannotSteal(s);
      s = step(s, FINISH);
      expect(s.run).toBeNull();
      expectRunnerScore(s, [first], points);
      expect(s.corp.discardPile).toEqual([second]);
      // Breaching Archives turned it faceup (CR 7.5.2).
      expect(engineIdView(s, "runner").opponent.discardPileFaceup).toEqual([
        second,
      ]);
      s = toRunnerAction(s);
      expect(s.runner.clicks).toBe(3);
    },
  );

  it.skip("trying to steal the second agenda of a breach of Archives is refused, and nothing moves (filed, area 11, CR 1.2.2)", () => {
    let s = breachArchives(HAARPSICHORD);
    s = step(s, { type: "access_card", cardId: TAKEOVER });
    s = step(s, steal(TAKEOVER));
    s = step(s, { type: "access_card", cardId: BEALE });
    expectRefused(s, steal(BEALE));
  });

  it("control: with another Corp identity, both agendas in Archives must be stolen in one breach (CR 7.1.6)", () => {
    let s = breachArchives();
    for (const cardId of [TAKEOVER, BEALE]) {
      s = step(s, { type: "access_card", cardId });
      expectMustSteal(s, cardId);
      s = step(s, steal(cardId));
    }
    expect(s.run).toBeNull();
    expectRunnerScore(s, [TAKEOVER, BEALE], 3);
    expect(s.corp.discardPile).toEqual([]);
  });
});

describe("Old Hollywood Grid: the Runner cannot steal from its server an agenda they have no copy of (CR 1.2.2, 10.1.5)", () => {
  /** `stolen` was stolen this turn; `target` is with a rezzed Grid and is being accessed. */
  function afterStealing(stolen: string, target: string): GameState {
    let s = newGame({
      hq: [stolen, target, "old-hollywood-grid"].map((id) =>
        id.replace(/-\d$/, ""),
      ),
    });
    s = corpInstall(s, stolen, "new");
    s = corpInstall(s, target, "new");
    s = corpInstall(s, GRID, { root: serverOf(s, target) });
    s = rez(s, GRID);
    s = access(s, serverOf(s, stolen), stolen);
    s = endRun(step(s, steal(stolen)));
    expect(s.runner.scoreArea).toEqual([stolen]);
    return access(s, serverOf(s, target), target);
  }

  it("with a different agenda, Hostile Takeover, in the score area, Project Beale cannot be stolen and stays in the server (CR 1.2.2)", () => {
    let s = afterStealing(TAKEOVER, BEALE);
    const server = serverOf(s, BEALE);
    expectCannotSteal(s);
    s = endRun(step(s, FINISH));
    expectRunnerScore(s, [TAKEOVER], 1);
    expect(runnerSeesRoot(s, server)).toEqual([
      [BEALE, null],
      [GRID, "Old Hollywood Grid"],
    ]);
    expect(toRunnerAction(s).runner.clicks).toBe(2);
  });

  it.skip("with a different agenda in the score area, trying to steal Project Beale is refused, and nothing moves (filed, area 11, CR 1.2.2)", () => {
    expectRefused(afterStealing(TAKEOVER, BEALE), steal(BEALE));
  });

  it("control: with a copy of Project Beale in the score area, the Project Beale with the Grid must be stolen (CR 7.1.6, 10.1.5)", () => {
    let s = afterStealing(BEALE, BEALE_2);
    const server = serverOf(s, BEALE_2);
    expectMustSteal(s, BEALE_2);
    s = endRun(step(s, steal(BEALE_2)));
    expectRunnerScore(s, [BEALE, BEALE_2], 4);
    expect(runnerSeesRoot(s, server)).toEqual([[GRID, "Old Hollywood Grid"]]);
  });

  it.skip("facedown in Project Beale's own server, the Grid does nothing: Project Beale must be stolen (filed, area 10, CR 9.1.7, 1.8.3c, 7.1.6)", () => {
    let s = newGame({ hq: ["project-beale", "old-hollywood-grid"] });
    s = corpInstall(s, BEALE, "new");
    const server = serverOf(s, BEALE);
    s = corpInstall(s, GRID, { root: server });
    s = access(s, server, BEALE);
    expect(s.cards[GRID]!.rezzed).toBe(false);
    expect(s.cards[GRID]!.zone).toBe(`server:${server}:root`);
    expectMustSteal(s, BEALE);
    s = endRun(step(s, steal(BEALE)));
    expectRunnerScore(s, [BEALE], 2);
    expect(runnerSeesRoot(s, server)).toEqual([[GRID, null]]);
  });

  it("rezzed in the root of HQ, the Grid does not protect a remote: Project Beale there must be stolen (CR 7.1.6, 1.17.3d)", () => {
    let s = newGame({ hq: ["project-beale", "old-hollywood-grid"] });
    s = corpInstall(s, BEALE, "new");
    const server = serverOf(s, BEALE);
    s = corpInstall(s, GRID, { root: "hq" });
    s = rez(s, GRID);
    s = access(s, server, BEALE);
    expect(s.cards[GRID]!.rezzed).toBe(true);
    expectMustSteal(s, BEALE);
    s = endRun(step(s, steal(BEALE)));
    expectRunnerScore(s, [BEALE], 2);
    expect(runnerSeesRoot(s, server)).toBeUndefined();
    expect(runnerSeesRoot(s, "hq")).toEqual([[GRID, "Old Hollywood Grid"]]);
  });
});

describe("Lakshmi Smartfabrics: the Runner cannot steal copies of the revealed agenda that turn (CR 1.2.2, 10.1.5, 1.21.3)", () => {
  it("Hostile Takeover revealed from HQ cannot be stolen from HQ nor from a remote that turn, Project Beale must be, and next turn the remote Hostile Takeover must be (CR 1.2.2, 7.1.6)", () => {
    let s = newGame({
      hq: [
        ...["hostile-takeover", "hostile-takeover"],
        ...["project-beale", "lakshmi-smartfabrics"],
      ],
    });
    s = corpInstall(s, TAKEOVER_2, "new");
    s = corpInstall(s, BEALE, "new");
    s = corpInstall(s, LAKSHMI, "new");
    s = rez(s, LAKSHMI);
    const takeoverServer = serverOf(s, TAKEOVER_2);
    const bealeServer = serverOf(s, BEALE);
    const use: Action = {
      type: "use_paid_ability",
      cardId: LAKSHMI,
      abilityId: "lakshmi-reveal",
    };
    // On to the Runner's turn, where the Corp has priority.
    s = walk(
      s,
      (x) =>
        x.activeSide === "runner" &&
        legalActions(x).some(
          (a) => a.type === "use_paid_ability" && a.cardId === LAKSHMI,
        ),
    );
    expect([...s.corp.hand].sort()).toEqual([DEFAULT_CARD, TAKEOVER]);
    const before = snapshot(s);
    s = step(s, use);
    // The Corp chooses, among the 1-point agendas in HQ.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice!.options).toHaveLength(1);
    expect(s.pendingChoice!.options[0]!.label).toContain("Hostile Takeover");
    s = step(s, {
      type: "choose_option",
      optionId: s.pendingChoice!.options[0]!.id,
    });
    for (const viewer of ["corp", "runner"] as const) {
      expect(
        engineIdView(s, viewer).reveals.map((r) => r.cards.map((c) => c.title)),
        `${viewer}'s view`,
      ).toEqual([["Hostile Takeover"]]);
    }
    expectStateDelta(before, s, {
      [`cards.${LAKSHMI}.powerCounters`]: { from: 1, to: 0 },
    });
    expect(s.corp.hand).toEqual(before.corp.hand);
    expect(s.corp.credits).toBe(before.corp.credits);

    // The other copy, in a remote.
    s = access(s, takeoverServer, TAKEOVER_2);
    expectCannotSteal(s);
    expectRefused(s, steal(TAKEOVER_2));
    s = endRun(step(s, FINISH));
    expect(s.cards[TAKEOVER_2]!.zone).toBe(`server:${takeoverServer}:root`);

    // The revealed card itself, in HQ.
    s = accessFromHq(startRun(s, "hq", "breach", null), TAKEOVER);
    expectCannotSteal(s);
    expectRefused(s, steal(TAKEOVER));
    s = endRun(step(s, FINISH));
    expect(s.corp.hand).toContain(TAKEOVER);
    expectRunnerScore(s, [], 0);

    // Another agenda.
    s = access(s, bealeServer, BEALE);
    expectMustSteal(s, BEALE);
    s = endRun(step(s, steal(BEALE)));
    expectRunnerScore(s, [BEALE], 2);

    // The Runner's next turn: "for the remainder of this turn" is over.
    s = toRunnerAction(toCorpAction(s));
    s = access(s, takeoverServer, TAKEOVER_2);
    expectMustSteal(s, TAKEOVER_2);
    s = endRun(step(s, steal(TAKEOVER_2)));
    expectRunnerScore(s, [BEALE, TAKEOVER_2], 3);
  });
});

describe("The Future Perfect: a Psi Game decides each access on its own (CR 1.2.2, 7.1.6, 10.14.6d)", () => {
  /** Each player is offered 0, 1 and 2 (CR 10.14.6b), and bids. */
  function bid(s: GameState, bids: { runner: number; corp: number }) {
    const waiting = new Set(["runner", "corp"]);
    while (waiting.size > 0) {
      const legal = legalActions(s);
      const type = legal[0]?.type;
      const side = type === "psi_runner_bid" ? "runner" : "corp";
      expect(waiting.delete(side), `${side} bids once`).toBe(true);
      const bidType = `psi_${side}_bid` as const;
      expect(legal).toEqual(
        [0, 1, 2].map((amount) => ({ type: bidType, amount })),
      );
      s = step(s, { type: bidType, amount: bids[side] });
    }
    return s;
  }

  it.each([
    { runner: 1, corp: 0 },
    { runner: 0, corp: 1 },
  ])(
    "bids of $runner (Runner) and $corp (Corp) leave it in HQ; accessed again that turn there is a new Psi Game, and equal bids mean it must be stolen (CR 10.14.6d)",
    (bids) => {
      let s = newGame({ hq: ["the-future-perfect"] });
      s = corpInstall(s, DEFAULT_CARD, "new");
      s = toRunnerAction(s);
      expect(s.corp.hand).toEqual([PERFECT]);
      const turn = s.turnNumber;
      const start = { runner: s.runner.credits, corp: s.corp.credits };

      s = accessFromHq(startRun(s, "hq", "breach", null), PERFECT);
      expectRefused(s, steal(PERFECT));
      s = bid(s, bids);
      expect(s.runner.credits).toBe(start.runner - bids.runner);
      expect(s.corp.credits).toBe(start.corp - bids.corp);
      expectCannotSteal(s);
      expectRefused(s, steal(PERFECT));
      s = step(s, FINISH);
      expect(s.run).toBeNull();
      expect(s.corp.hand).toEqual([PERFECT]);
      expectRunnerScore(s, [], 0);

      s = accessFromHq(startRun(s, "hq", "breach", null), PERFECT);
      expect(s.turnNumber).toBe(turn);
      expect(s.activeSide).toBe("runner");
      s = bid(s, { runner: 1, corp: 1 });
      expect(s.runner.credits).toBe(start.runner - bids.runner - 1);
      expect(s.corp.credits).toBe(start.corp - bids.corp - 1);
      expectMustSteal(s, PERFECT);
      s = endRun(step(s, steal(PERFECT)));
      expect(s.corp.hand).toEqual([]);
      expectRunnerScore(s, [PERFECT], 3);
      expect(toRunnerAction(s).runner.clicks).toBe(2);
    },
  );
});
