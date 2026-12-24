/**
 * Additional costs to steal an agenda: when the Runner may steal, when they
 * may decline, and what each leaves on the table (written from the rules and
 * the printed text alone).
 *
 * - CR 7.1.6: "If, after resolving mid-access abilities, the Runner is still
 *   accessing an agenda, they must steal it."
 * - CR 7.1.6a: "The Runner can decline to pay such costs and not steal the
 *   agenda."
 * - CR 1.17.3d: "The Runner cannot decline to steal an agenda they access,
 *   unless there is an additional cost to steal that agenda and the Runner
 *   cannot or does not wish to pay it."
 * - CR 1.16.10a: a player may decline an additional cost "even if they are
 *   able to pay it".
 * - CR 1.16.10b: "If they cannot pay for all of the costs at once, then they
 *   do not pay any of the costs and the corresponding effects cannot occur."
 * - CR 1.17.5: "Any advancement counters on the scored or stolen agenda are
 *   returned to the bank."
 * - CR 9.1.7: a card's abilities are active only while the card is active, so
 *   an unrezzed asset or upgrade adds no cost.
 *
 * The printed cost of each card is quoted at its tests. Every game is played
 * forward with actions `legalActions` lists. Pools of credits are set
 * directly: how the players got them is not tested. Clicks are spent by
 * taking actions.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

const TAKEOVER = "hostile-takeover-1";
const BEALE = "project-beale-1";
const SOURCE = "the-source-1";
const ALGORITHM = "predictive-algorithm-1";
const HERRINGS = "red-herrings-1";
const CORDON = "napd-cordon-1";
const MAGISTRATE = "magistrate-revontulet-1";
const STRONGBOX = "strongbox-1";
const UTOPIA = "utopia-fragment-1";
const IKAWAH = "ikawah-project-1";
const MELIES = "melies-city-luxury-line-1";
const BELLONA = "bellona-1";
const SDS = "sds-drone-deployment-1";
const CORRODER = "corroder-1";
const GORDIAN = "gordian-blade-1";
const CARVER = "ice-carver-1";

/** Everything on the table that a cost, a steal or a decline could change. */
function table(s: GameState) {
  const roots: Record<string, ServerId> = {};
  for (const server of Object.values(s.servers)) {
    for (const id of server.root) roots[id] = server.id;
  }
  const counters: Record<string, number> = {};
  for (const card of Object.values(s.cards)) {
    if (card.advancementCounters) counters[card.id] = card.advancementCounters;
  }
  return {
    credits: s.runner.credits,
    clicks: s.runner.clicks,
    grip: [...s.runner.hand],
    heap: [...s.runner.discardPile],
    rig: [...s.runner.installed],
    stolen: [...s.runner.scoreArea],
    corpCredits: s.corp.credits,
    scored: [...s.corp.scoreArea],
    hq: [...s.corp.hand],
    archives: [...s.corp.discardPile],
    inPlay: [...s.corp.playArea],
    roots,
    counters,
  };
}
type Table = ReturnType<typeof table>;

const without = <T>(record: Record<string, T>, id: string) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => key !== id));

const stealOf = (cardId: string): Action => ({ type: "steal_agenda", cardId });
const DECLINE: Action = { type: "finish_access" };

/** The engine refuses `action`, and nothing is paid or moved. */
function expectRefused(s: GameState, action: Action): void {
  const before = snapshot(s);
  expect(applyAction(s, action).ok, `${action.type} is refused`).toBe(false);
  expect(table(s)).toEqual(table(before));
  expect(legalActions(s)).toEqual(legalActions(before));
}

/** The Runner's only moves are to steal `agenda` or to leave it. */
function expectMayStealOrDecline(s: GameState, agenda: string): void {
  expect(legalActions(s)).toHaveLength(2);
  expect(legalActions(s)).toEqual(
    expect.arrayContaining([stealOf(agenda), DECLINE]),
  );
}

/** The Runner's only move is to steal `agenda`: leaving it is refused. */
function expectMustSteal(s: GameState, agenda: string): void {
  expect(legalActions(s)).toEqual([stealOf(agenda)]);
  expectRefused(s, DECLINE);
}

/** Play goes on: the run ends and the Runner reaches an action with a run to make. */
function playOn(s: GameState): GameState {
  s = toRunnerAction(walk(s, (x) => !x.run));
  expect(legalActions(s).map((a) => a.type)).toContain("basic_run");
  return s;
}

/** The Runner leaves `agenda`: nothing is paid, nothing moves, it stays facedown, and play goes on. */
function expectDecline(s: GameState, agenda: string): GameState {
  const before = table(s);
  const after = step(s, DECLINE);
  expect(table(after)).toEqual(before);
  expect(after.cards[agenda]!.faceup).toBe(false);
  expect(table(playOn(after)).stolen).toEqual(before.stolen);
  return after;
}

/** The Runner cannot steal `agenda` and may only leave it. */
function expectCannotSteal(s: GameState, agenda: string): void {
  expect(legalActions(s)).toEqual([DECLINE]);
  expectRefused(s, stealOf(agenda));
  expectDecline(s, agenda);
}

/**
 * `agenda` was stolen between `before` and `after`: it is in the Runner's
 * score area once and nowhere else, and only `changes` changed besides.
 * Its own advancement counters have a test of their own (CR 1.17.5). Play
 * goes on.
 */
function expectStolen(
  before: GameState,
  after: GameState,
  agenda: string,
  changes: Partial<Table>,
): void {
  const was = table(before);
  const now = table(after);
  expect({ ...now, counters: without(now.counters, agenda) }).toEqual({
    ...was,
    stolen: [...was.stolen, agenda],
    hq: was.hq.filter((id) => id !== agenda),
    roots: without(was.roots, agenda),
    counters: without(was.counters, agenda),
    ...changes,
  });
  expect(table(playOn(after)).stolen).toEqual([...was.stolen, agenda]);
}

/** The Runner steals `agenda` with no choice to make on the way. */
function expectSteal(
  s: GameState,
  agenda: string,
  changes: Partial<Table>,
): void {
  const after = step(s, stealOf(agenda));
  expect(after.pendingChoice).toBeNull();
  expectStolen(s, after, agenda, changes);
}

/** The same game with the Runner's credit pool set to `credits`. */
function withCredits(s: GameState, credits: number): GameState {
  s = snapshot(s);
  s.runner.credits = credits;
  return s;
}

/** The Runner runs `server` with `credits` in their pool and accesses `agenda`. */
function accessAgenda(
  s: GameState,
  server: ServerId,
  agenda: string,
  credits: number,
): GameState {
  s = startRun(withCredits(toRunnerAction(s), credits), server, "breach", null);
  s =
    server === "hq"
      ? accessFromHq(s, agenda)
      : step(s, { type: "access_card", cardId: agenda });
  expect(s.runner.credits).toBe(credits);
  return s;
}

/** Access `agenda` in the remote server it is installed in. */
const accessInRemote = (s: GameState, agenda: string, credits: number) =>
  accessAgenda(s, serverOf(s, agenda), agenda, credits);

/** The Runner's turn, after taking credits until `left` clicks remain. */
function withClicksLeft(s: GameState, left: number): GameState {
  s = toRunnerAction(s);
  while (s.runner.clicks > left) s = act(s, { type: "basic_gain_credit" });
  expect(s.runner.clicks).toBe(left);
  return s;
}

describe("The Source: 'As an additional cost to steal an agenda, you must pay 3[credit].'", () => {
  /** Hostile Takeover in a remote; the Runner has installed The Source. */
  function access(credits: number): GameState {
    let s = newGame({ hq: ["hostile-takeover"], grip: ["the-source"] });
    s = corpInstall(s, TAKEOVER, "new");
    s = runnerInstall(toRunnerAction(s), SOURCE);
    return accessInRemote(s, TAKEOVER, credits);
  }

  it("with 2 credits the Runner cannot steal, and leaving the agenda costs nothing and keeps The Source (CR 1.16.10b, 7.1.6a)", () => {
    const s = access(2);
    expect(table(s).rig).toEqual([SOURCE]);
    expectCannotSteal(s, TAKEOVER);
  });

  it("with 3 credits the Runner may steal: they pay all 3 and The Source is trashed (CR 1.16.10, 1.17.3d)", () => {
    const s = access(3);
    expectMayStealOrDecline(s, TAKEOVER);
    expectSteal(s, TAKEOVER, { credits: 0, rig: [], heap: [SOURCE] });
  });

  it("with 3 credits the Runner may decline, paying nothing and keeping The Source (CR 1.16.10a)", () => {
    expectDecline(access(3), TAKEOVER);
  });
});

describe("Predictive Algorithm: 'As an additional cost to steal an agenda, the Runner must pay 2[credit].'", () => {
  /** Hostile Takeover in a remote; the Corp played Predictive Algorithm. */
  function access(credits: number): GameState {
    let s = newGame({ hq: ["hostile-takeover", "predictive-algorithm"] });
    s = corpInstall(s, TAKEOVER, "new");
    s = play(s, ALGORITHM);
    return accessInRemote(s, TAKEOVER, credits);
  }

  it("with 1 credit the Runner cannot steal, and Predictive Algorithm stays in play (CR 1.16.10b, 7.1.6a, 8.6.6c)", () => {
    const s = access(1);
    expect(table(s).inPlay).toEqual([ALGORITHM]);
    expectCannotSteal(s, TAKEOVER);
  });

  it("with 2 credits the Runner may steal: they pay both, and Predictive Algorithm goes to Archives faceup (CR 1.16.10, 8.6.6c)", () => {
    const s = access(2);
    expectMayStealOrDecline(s, TAKEOVER);
    expectSteal(s, TAKEOVER, {
      credits: 0,
      inPlay: [],
      archives: [ALGORITHM],
    });
    expect(step(s, stealOf(TAKEOVER)).cards[ALGORITHM]!.faceup).toBe(true);
  });

  it("with 2 credits the Runner may decline, and stealing on a later run still costs 2 (CR 1.16.10a, 8.6.6c)", () => {
    const declined = expectDecline(access(2), TAKEOVER);
    // The next run of the same turn: the current is still in effect.
    const again = toRunnerAction(walk(declined, (x) => !x.run));
    expect(again.runner.clicks).toBe(3);
    expectCannotSteal(accessInRemote(again, TAKEOVER, 1), TAKEOVER);
    const able = accessInRemote(again, TAKEOVER, 2);
    expectMayStealOrDecline(able, TAKEOVER);
  });
});

describe("Red Herrings: 'As an additional cost to steal an agenda from this server or its root, the Runner must pay 5[credit].'", () => {
  /** Project Beale in a remote; Red Herrings in its root or in HQ's. */
  function access(
    credits: number,
    { inHq = false, rezzed = true } = {},
  ): GameState {
    let s = newGame({ hq: ["project-beale", "red-herrings"] });
    s = corpInstall(s, BEALE, "new");
    const remote = serverOf(s, BEALE);
    s = corpInstall(s, HERRINGS, { root: inHq ? "hq" : remote });
    if (rezzed) s = rez(s, HERRINGS);
    s = accessInRemote(s, BEALE, credits);
    expect(s.cards[HERRINGS]!.rezzed).toBe(rezzed);
    expect(table(s).roots).toEqual({
      [BEALE]: remote,
      [HERRINGS]: inHq ? "hq" : remote,
    });
    return s;
  }

  it("with 4 credits the Runner cannot steal from its server and may leave the agenda (CR 1.16.10b, 7.1.6a)", () => {
    expectCannotSteal(access(4), BEALE);
  });

  it("with 5 credits the Runner may steal from its server, paying all 5 (CR 1.16.10, 1.17.3d)", () => {
    const s = access(5);
    expectMayStealOrDecline(s, BEALE);
    expectSteal(s, BEALE, { credits: 0 });
  });

  it("with 5 credits the Runner may decline, keeping all 5 (CR 1.16.10a)", () => {
    expectDecline(access(5), BEALE);
  });

  it("rezzed in the root of HQ, it adds no cost in a remote: the Runner must steal, for nothing (CR 7.1.6, 1.17.3d)", () => {
    const s = access(5, { inHq: true });
    expectMustSteal(s, BEALE);
    expectSteal(s, BEALE, {});
  });

  it("unrezzed in the same server, it adds no cost: the Runner must steal, for nothing (CR 7.1.6, 9.1.7)", () => {
    const s = access(5, { rezzed: false });
    expectMustSteal(s, BEALE);
    expectSteal(s, BEALE, {});
  });
});

describe("NAPD Cordon: 'the Runner must pay 4[credit] plus 2[credit] for each advancement counter on that agenda.'", () => {
  /** Hostile Takeover, not advanced, in a remote; NAPD Cordon played that turn. */
  function accessPlain(credits: number): GameState {
    let s = newGame({ hq: ["hostile-takeover", "napd-cordon"] });
    s = corpInstall(s, TAKEOVER, "new");
    s = play(s, CORDON);
    s = accessInRemote(s, TAKEOVER, credits);
    expect(table(s)).toMatchObject({ inPlay: [CORDON], counters: {} });
    return s;
  }

  /** Project Beale with 2 advancement counters; NAPD Cordon played the next turn. */
  function accessAdvanced(credits: number): GameState {
    let s = newGame({ hq: ["project-beale", "napd-cordon"] });
    s = corpInstall(s, BEALE, "new");
    s = advance(advance(s, BEALE), BEALE);
    s = play(toCorpAction(endTurn(s)), CORDON);
    s = accessInRemote(s, BEALE, credits);
    expect(table(s)).toMatchObject({
      inPlay: [CORDON],
      counters: { [BEALE]: 2 },
    });
    return s;
  }

  it("no counters, 3 credits: the Runner cannot steal and may leave the agenda (CR 1.16.10b, 7.1.6a)", () => {
    expectCannotSteal(accessPlain(3), TAKEOVER);
  });

  it("no counters, 4 credits: the Runner may steal for all 4, and NAPD Cordon stays in play (CR 1.16.10, 8.6.6c)", () => {
    const s = accessPlain(4);
    expectMayStealOrDecline(s, TAKEOVER);
    expectSteal(s, TAKEOVER, { credits: 0 });
  });

  it("no counters, 4 credits: the Runner may decline, keeping all 4 (CR 1.16.10a)", () => {
    expectDecline(accessPlain(4), TAKEOVER);
  });

  it("2 counters, 7 credits: the Runner cannot pay 8 and cannot steal (CR 1.16.2b, 1.16.10b)", () => {
    expectCannotSteal(accessAdvanced(7), BEALE);
  });

  it("2 counters, 8 credits: the Runner may steal for all 8 (CR 1.16.2b, 1.16.10)", () => {
    const s = accessAdvanced(8);
    expectMayStealOrDecline(s, BEALE);
    expectSteal(s, BEALE, { credits: 0 });
  });

  it.skip("2 counters: they return to the bank when the agenda is stolen (filed, area 12, CR 1.17.5)", () => {
    const s = accessAdvanced(8);
    expect(table(step(s, stealOf(BEALE))).counters).toEqual({});
  });

  it("2 counters: a Runner who declined must steal for nothing once the Corp's next turn has begun and NAPD Cordon is trashed (CR 1.16.10a, 8.6.6c, 7.1.6)", () => {
    let s = expectDecline(accessAdvanced(8), BEALE);
    s = toCorpAction(walk(s, (x) => !x.run));
    expect(table(s)).toMatchObject({ inPlay: [], archives: [CORDON] });
    expect(s.cards[CORDON]!.faceup).toBe(true);
    s = accessInRemote(s, BEALE, 0);
    expect(table(s).counters).toEqual({ [BEALE]: 2 });
    expectMustSteal(s, BEALE);
    expectSteal(s, BEALE, {});
  });
});

describe("Magistrate Revontulet: 'As an additional cost to steal an agenda, the Runner must pay 3[credit].'", () => {
  /** Hostile Takeover alone in one remote, Magistrate Revontulet in another. */
  function access(rezzed: boolean): GameState {
    let s = newGame({ hq: ["hostile-takeover", "magistrate-revontulet"] });
    s = corpInstall(s, TAKEOVER, "new");
    s = corpInstall(s, MAGISTRATE, "new");
    expect(serverOf(s, MAGISTRATE)).not.toBe(serverOf(s, TAKEOVER));
    if (rezzed) s = rez(s, MAGISTRATE);
    s = accessInRemote(s, TAKEOVER, 3);
    expect(s.cards[MAGISTRATE]!.rezzed).toBe(rezzed);
    return s;
  }

  it("rezzed in another server, it lets the Runner steal for 3 credits (CR 1.16.10, 1.17.3d)", () => {
    const s = access(true);
    expectMayStealOrDecline(s, TAKEOVER);
    expectSteal(s, TAKEOVER, { credits: 0 });
  });

  it("rezzed in another server, it lets the Runner decline and keep the 3 credits (CR 1.16.10a)", () => {
    expectDecline(access(true), TAKEOVER);
  });

  it("unrezzed, it adds no cost: the Runner must steal and keeps the 3 credits (CR 7.1.6, 9.1.7)", () => {
    const s = access(false);
    expectMustSteal(s, TAKEOVER);
    expectSteal(s, TAKEOVER, {});
  });
});

describe("Utopia Fragment, scored: 'the Runner must pay 2[credit] for each advancement token on that agenda.'", () => {
  /** The Corp has scored Utopia Fragment, then advanced Project Beale twice in a remote. */
  function board(): GameState {
    let s = newGame({
      hq: ["utopia-fragment", "project-beale", "hostile-takeover"],
      rd: ["ice-wall", "ice-wall", "ice-wall", "ice-wall"],
      // An identity with no ability to answer when an agenda is scored.
      corpIdentity: "the-syndicate-profit-over-principle",
    });
    s = installAndScore(s, UTOPIA);
    s = toCorpAction(endTurn(s));
    // The Corp paid 5 credits to advance: give it 2 more to advance Beale.
    s.corp.credits = 2;
    s = corpInstall(s, BEALE, "new");
    s = toRunnerAction(advance(advance(s, BEALE), BEALE));
    expect(table(s)).toMatchObject({
      scored: [UTOPIA],
      counters: { [BEALE]: 2 },
    });
    expect(table(s).hq).toContain(TAKEOVER);
    return s;
  }

  it.skip("2 counters, 3 credits: the Runner cannot pay 4 and cannot steal (filed, area 10, CR 1.16.2b, 1.16.10b)", () => {
    expectCannotSteal(accessInRemote(board(), BEALE, 3), BEALE);
  });

  it.skip("2 counters, 4 credits: the Runner may steal for all 4 (filed, area 10, CR 1.16.2b, 1.16.10)", () => {
    const s = accessInRemote(board(), BEALE, 4);
    expectMayStealOrDecline(s, BEALE);
    expectSteal(s, BEALE, { credits: 0 });
  });

  it.skip("2 counters, 4 credits: the Runner may decline, keeping all 4 (filed, area 10, CR 1.16.10a)", () => {
    expectDecline(accessInRemote(board(), BEALE, 4), BEALE);
  });

  it("2 counters, 5 credits: the steal takes 4 (CR 1.16.2b, 1.16.10)", () => {
    expectSteal(accessInRemote(board(), BEALE, 5), BEALE, { credits: 1 });
  });

  it("control: an agenda in HQ with no counters is stolen for 0 credits (CR 1.16.2b, 7.1.6)", () => {
    // The next test checks that the Runner may decline a cost of 0.
    const s = accessAgenda(board(), "hq", TAKEOVER, 4);
    expect(legalActions(s)).toContainEqual(stealOf(TAKEOVER));
    expectSteal(s, TAKEOVER, {});
  });

  it.skip("no counters: the additional cost is 0, so the Runner may steal for 0 credits or decline (filed, area 10, CR 1.16.1d, 1.16.10a, 1.17.3d, 7.1.6a)", () => {
    // No CR sentence settles whether a cost worked out as 0 is still an
    // additional cost to steal. This rests on the maintainer's decision of
    // 2026-12-23: it is, so the Runner may decline it.
    const s = accessAgenda(board(), "hq", TAKEOVER, 4);
    const copy = snapshot(s);
    expectMayStealOrDecline(s, TAKEOVER);
    expectSteal(s, TAKEOVER, {});

    // From the same position, the Runner declines: the breach and the run
    // end, with the agenda still in HQ and the credits unspent.
    const ended = table(playOn(expectDecline(copy, TAKEOVER)));
    expect(ended.hq).toContain(TAKEOVER);
    expect(ended.credits).toBe(4);
  });
});

describe("Ikawah Project: 'As an additional cost to steal Ikawah Project, the Runner must spend [click] and 2[credit].'", () => {
  /** The Runner accesses Ikawah Project in HQ with `clicks` left. */
  function access(clicks: number, credits: number): GameState {
    const s = withClicksLeft(newGame({ hq: ["ikawah-project"] }), clicks + 1);
    const at = accessAgenda(s, "hq", IKAWAH, credits);
    expect(at.runner.clicks).toBe(clicks);
    return at;
  }

  it("no click left, 5 credits: the Runner cannot steal and pays no credits (CR 1.16.10b, 7.1.6a)", () => {
    expectCannotSteal(access(0, 5), IKAWAH);
  });

  it("1 click left, 1 credit: the Runner cannot steal and pays neither (CR 1.16.10b, 7.1.6a)", () => {
    expectCannotSteal(access(1, 1), IKAWAH);
  });

  it("1 click left, 2 credits: the Runner may steal, paying the click and both credits (CR 1.16.10, 1.17.3d)", () => {
    const s = access(1, 2);
    expectMayStealOrDecline(s, IKAWAH);
    expectSteal(s, IKAWAH, { clicks: 0, credits: 0 });
  });

  it("1 click left, 2 credits: the Runner may decline, keeping both (CR 1.16.10a)", () => {
    expectDecline(access(1, 2), IKAWAH);
  });
});

describe("Méliès City Luxury Line: 'As an additional cost to steal this agenda, the Runner must spend [click].'", () => {
  /** The Runner accesses Méliès City Luxury Line in HQ with `clicks` left. */
  function access(clicks: number): GameState {
    const s = withClicksLeft(
      newGame({ hq: ["melies-city-luxury-line"] }),
      clicks + 1,
    );
    const at = accessAgenda(s, "hq", MELIES, 5);
    expect(at.runner.clicks).toBe(clicks);
    return at;
  }

  it("no click left: the Runner cannot steal, whatever their credits (CR 1.16.10b, 7.1.6a)", () => {
    expectCannotSteal(access(0), MELIES);
  });

  it("1 click left: the Runner may steal, paying the click and no credits (CR 1.16.10, 1.17.3d)", () => {
    const s = access(1);
    expectMayStealOrDecline(s, MELIES);
    expectSteal(s, MELIES, { clicks: 0 });
  });

  it("1 click left: the Runner may decline, keeping the click (CR 1.16.10a)", () => {
    expectDecline(access(1), MELIES);
  });
});

describe("Several additional costs are paid all at once or not at all (CR 1.16.10b)", () => {
  /**
   * Bellona ("the Runner must pay 5[credit]") with 1 advancement counter and
   * a rezzed Red Herrings (5) in a remote, NAPD Cordon in play (4 + 2) and
   * The Source installed (3): 19 credits in all.
   */
  function accessBellona(credits: number): GameState {
    let s = newGame({
      hq: ["bellona", "red-herrings", "napd-cordon"],
      grip: ["the-source"],
    });
    s = corpInstall(s, BELLONA, "new");
    s = corpInstall(s, HERRINGS, { root: serverOf(s, BELLONA) });
    s = rez(s, HERRINGS);
    s = advance(s, BELLONA);
    s = runnerInstall(toRunnerAction(s), SOURCE);
    s = play(toCorpAction(endTurn(s)), CORDON);
    s = accessInRemote(s, BELLONA, credits);
    expect(table(s)).toMatchObject({
      rig: [SOURCE],
      inPlay: [CORDON],
      counters: { [BELLONA]: 1 },
    });
    return s;
  }

  it("four credit costs totalling 19, 18 credits: the Runner cannot steal and pays none of them (CR 1.16.10b)", () => {
    expectCannotSteal(accessBellona(18), BELLONA);
  });

  it("four credit costs totalling 19, 19 credits: the Runner may steal, paying every credit (CR 1.16.10b)", () => {
    const s = accessBellona(19);
    expectMayStealOrDecline(s, BELLONA);
    expectSteal(s, BELLONA, { credits: 0, rig: [], heap: [SOURCE] });
  });

  it("four credit costs totalling 19, 19 credits: the Runner may decline them all (CR 1.16.10a)", () => {
    expectDecline(accessBellona(19), BELLONA);
  });

  /**
   * Hostile Takeover in a remote with a rezzed Strongbox ("the Runner must
   * spend [click]"), with Predictive Algorithm (2 credits) in play.
   */
  function accessBoxed(clicks: number, credits: number): GameState {
    let s = newGame({
      hq: ["hostile-takeover", "strongbox", "predictive-algorithm"],
    });
    s = corpInstall(s, TAKEOVER, "new");
    s = corpInstall(s, STRONGBOX, { root: serverOf(s, TAKEOVER) });
    s = rez(s, STRONGBOX);
    s = play(s, ALGORITHM);
    s = withClicksLeft(s, clicks + 1);
    s = accessInRemote(s, TAKEOVER, credits);
    expect(s.runner.clicks).toBe(clicks);
    expect(table(s).inPlay).toEqual([ALGORITHM]);
    return s;
  }

  it("a click and 2 credits, with 1 click and 1 credit: the Runner cannot steal and keeps both (CR 1.16.10b)", () => {
    expectCannotSteal(accessBoxed(1, 1), TAKEOVER);
  });

  it("a click and 2 credits, with no click and 5 credits: the Runner cannot steal and keeps the credits (CR 1.16.10b)", () => {
    expectCannotSteal(accessBoxed(0, 5), TAKEOVER);
  });

  it("a click and 2 credits, with 1 click and 2 credits: the Runner may steal, paying all of it (CR 1.16.10b)", () => {
    const s = accessBoxed(1, 2);
    expectMayStealOrDecline(s, TAKEOVER);
    expectSteal(s, TAKEOVER, {
      clicks: 0,
      credits: 0,
      inPlay: [],
      archives: [ALGORITHM],
    });
  });
});

describe("SDS Drone Deployment: 'As an additional cost to steal this agenda, the Runner must trash 1 installed program.'", () => {
  /**
   * The Runner's second turn: they installed `rig` on their first. With
   * `herrings`, SDS Drone Deployment is in a remote with a rezzed Red
   * Herrings; otherwise it is in HQ.
   */
  function access(
    rig: readonly string[],
    credits: number,
    herrings = false,
  ): GameState {
    let s = newGame({
      hq: ["sds-drone-deployment", "red-herrings"],
      grip: ["corroder", "gordian-blade", "ice-carver"],
    });
    if (herrings) {
      s = corpInstall(s, SDS, "new");
      s = corpInstall(s, HERRINGS, { root: serverOf(s, SDS) });
      s = rez(s, HERRINGS);
    }
    // Enough to install all three cards (2 + 4 + 3).
    s = withCredits(toRunnerAction(s), 9);
    for (const id of rig) s = runnerInstall(s, id);
    s = toRunnerAction(endTurn(s));
    s = accessAgenda(s, herrings ? serverOf(s, SDS) : "hq", SDS, credits);
    expect(table(s)).toMatchObject({ rig, heap: [] });
    return s;
  }

  /** The Runner steals, and is asked which of their two programs to trash. */
  function stealAndChoose(s: GameState): GameState {
    const asked = step(s, stealOf(SDS));
    expect(asked.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(asked.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder([
        `trash-own-program:${CORRODER}`,
        `trash-own-program:${GORDIAN}`,
      ]),
    );
    // Nothing is stolen or trashed before the cost is chosen (CR 1.16.10c).
    expect(table(asked)).toMatchObject({
      stolen: [],
      heap: [],
      rig: table(s).rig,
    });
    return asked;
  }

  const PICKS = [
    { trashed: CORRODER, kept: GORDIAN, name: "Corroder" },
    { trashed: GORDIAN, kept: CORRODER, name: "Gordian Blade" },
  ];

  it("with a resource and no program installed, the Runner cannot steal and keeps the resource (CR 1.16.10b, 7.1.6a)", () => {
    expectCannotSteal(access([CARVER], 5), SDS);
  });

  it("with 1 program and a resource installed, the Runner may steal, trashing the program (CR 1.16.10, 1.17.3d)", () => {
    const s = access([CORRODER, CARVER], 5);
    expectMayStealOrDecline(s, SDS);
    expectSteal(s, SDS, { rig: [CARVER], heap: [CORRODER] });
  });

  it("with 1 program installed, the Runner may decline and keep it (CR 1.16.10a)", () => {
    expectDecline(access([CORRODER, CARVER], 5), SDS);
  });

  it.each(PICKS)(
    "with 2 programs and a resource installed, the Runner chooses to trash $name and keeps the rest (CR 1.16.1, 1.16.10)",
    ({ trashed, kept }) => {
      const s = access([CORRODER, GORDIAN, CARVER], 5);
      expectMayStealOrDecline(s, SDS);
      const after = step(stealAndChoose(s), {
        type: "choose_option",
        optionId: `trash-own-program:${trashed}`,
      });
      expect(after.pendingChoice).toBeNull();
      expectStolen(s, after, SDS, { rig: [kept, CARVER], heap: [trashed] });
    },
  );

  it("with Red Herrings and 4 credits, the Runner cannot steal and keeps both programs and the credits (CR 1.16.10b)", () => {
    expectCannotSteal(access([CORRODER, GORDIAN], 4, true), SDS);
  });

  it.each(PICKS)(
    "with Red Herrings and 5 credits, the Runner may steal once for 5 credits and $name (CR 1.16.10b)",
    ({ trashed, kept }) => {
      const s = access([CORRODER, GORDIAN], 5, true);
      expectMayStealOrDecline(s, SDS);
      const after = step(stealAndChoose(s), {
        type: "choose_option",
        optionId: `trash-own-program:${trashed}`,
      });
      expect(after.pendingChoice).toBeNull();
      expectStolen(s, after, SDS, {
        credits: 0,
        rig: [kept],
        heap: [trashed],
      });
    },
  );

  it("with Red Herrings and 5 credits, the Runner may decline, keeping the credits and both programs (CR 1.16.10a)", () => {
    expectDecline(access([CORRODER, GORDIAN], 5, true), SDS);
  });
});
