/**
 * The player who spends credits chooses how many come from each allowed place
 * (CR 1.10.3c): the credit pool, the bad publicity fund (CR 10.6.2) or a card
 * whose ability allows it (CR 1.10.4b, 1.10.4c).
 *
 * When a payment can be split in more than one way, the payer is asked before
 * anything is paid, with one option per number of credits from the source
 * outside the pool. When it can be paid in one way, no question opens. Each
 * position here has one source outside the pool.
 *
 * Every position is played with the game builder (tests/helpers/game.ts). Set
 * directly: the Runner's credit pool and the Corp's bad publicity, since how
 * they got there is not what these tests are about.
 */
import { runnerLink } from "../../../src/state/keywordsAndCredits/link.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runToAccess,
  runnerInstall,
  serverOf,
  startRun,
  takeListed,
  toRunnerAction,
} from "../../helpers/game.js";
import { step, walk, walkToListed } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Who is asked, and every option offered, in no order. */
const asked = (s: GameState) =>
  s.pendingChoice && {
    chooser: s.pendingChoice.chooser,
    options: anyOrder(
      s.pendingChoice.options.map((o) => `${o.id} = ${o.label}`),
    ),
  };

/** The Runner is asked how many credits come from `source`, one option per number. */
const splitsFrom = (source: string, counts: readonly number[]) => ({
  chooser: "runner",
  options: anyOrder(
    counts.map((n) => `credit-source:${n} = ${n} from ${source}`),
  ),
});

/** Answer the question: `n` credits from the source outside the pool. */
const answer = (s: GameState, n: number): GameState =>
  takeListed(s, { type: "choose_option", optionId: `credit-source:${n}` })
    .state;

/** The credits on a card, recurring or not. */
const creditsOn = (s: GameState, cardId: string) =>
  (s.cards[cardId]!.recurringCredits ?? 0) +
  (s.cards[cardId]!.hostedCredits ?? 0);

const poolAndFund = (s: GameState) => ({
  pool: s.runner.credits,
  fund: s.badPublicityFund,
});

describe("paying 1 to break a subroutine with 5 in the pool (CR 1.10.3c)", () => {
  const breakIceWall: Action = {
    type: "break_subroutine",
    breakerId: "corroder-1",
    subIndex: 0,
  };
  const CYBERFEEDER = "cyberfeeder-1";

  /**
   * The Runner encounters a rezzed Ice Wall (strength 1) protecting R&D with
   * Corroder (strength 2), 5 credits in the pool and `rig` installed too.
   */
  function encounteringIceWall(
    badPublicity: number,
    rig: readonly string[] = [],
  ): GameState {
    let s = newGame({ hq: ["ice-wall"], grip: ["corroder", ...rig] });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s = runnerInstall(s, "corroder-1");
    for (const defId of rig) s = runnerInstall(s, `${defId}-1`);
    s = toRunnerAction(s);
    s.runner.credits = 5;
    s.corp.badPublicity = badPublicity;
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(poolAndFund(s)).toEqual({ pool: 5, fund: badPublicity });
    return s;
  }

  /** The subroutine was broken: the Runner passes Ice Wall and the run goes on (CR 6.9.4). */
  const expectPastIceWall = (s: GameState) =>
    expect(
      walk(s, (x) => x.run?.phase !== "encounter_ice").run?.phase,
      "the run goes on past Ice Wall",
    ).toBe("movement");

  it.each([
    { n: 0, after: { pool: 4, fund: 1 } },
    { n: 1, after: { pool: 5, fund: 0 } },
  ])(
    "with 1 credit in the bad publicity fund, the Runner may pay $n of it from the fund (CR 1.10.3c, 10.6.2)",
    ({ n, after }) => {
      const s = takeListed(encounteringIceWall(1), breakIceWall).state;
      expect(asked(s)).toEqual(splitsFrom("bad publicity", [0, 1]));
      expect(poolAndFund(s), "nothing is paid yet").toEqual({
        pool: 5,
        fund: 1,
      });
      const paid = answer(s, n);
      expect(poolAndFund(paid)).toEqual(after);
      expectPastIceWall(paid);
    },
  );

  it.each([
    { n: 0, pool: 4, card: 1 },
    { n: 1, pool: 5, card: 0 },
  ])(
    "with 1 credit on Cyberfeeder, the Runner may pay $n of it from Cyberfeeder (CR 1.10.3c, 1.10.4b)",
    ({ n, pool, card }) => {
      const before = encounteringIceWall(0, ["cyberfeeder"]);
      expect(creditsOn(before, CYBERFEEDER)).toBe(1);
      const s = takeListed(before, breakIceWall).state;
      expect(asked(s)).toEqual(splitsFrom("Cyberfeeder", [0, 1]));
      expect(s.runner.credits, "nothing is paid yet").toBe(5);
      expect(creditsOn(s, CYBERFEEDER), "nothing is paid yet").toBe(1);
      const paid = answer(s, n);
      expect(paid.runner.credits).toBe(pool);
      expect(creditsOn(paid, CYBERFEEDER)).toBe(card);
      expectPastIceWall(paid);
    },
  );

  it("control: with no bad publicity and no such card, no question opens and the pool pays (CR 1.10.3c)", () => {
    const s = takeListed(encounteringIceWall(0), breakIceWall).state;
    expect(s.pendingChoice).toBeNull();
    expect(poolAndFund(s)).toEqual({ pool: 4, fund: 0 });
    expectPastIceWall(s);
  });
});

describe("paying PAD Campaign's trash cost of 4 with 2 credits on Paricia (CR 1.10.3c, 1.10.4b)", () => {
  const PAD = "pad-campaign-1";
  const PARICIA = "paricia-1";
  const trashPad: Action = { type: "trash_accessed", cardId: PAD };

  /** The Runner accesses PAD Campaign in a remote, with `pool` credits and 2 on Paricia. */
  function accessingPad(pool: number): GameState {
    let s = newGame({ hq: ["pad-campaign"], grip: ["paricia"] });
    s = endTurn(corpInstall(s, PAD, "new"));
    s = toRunnerAction(runnerInstall(s, PARICIA));
    s.runner.credits = pool;
    s = runToAccess(s, serverOf(s, PAD), PAD);
    expect(creditsOn(s, PARICIA)).toBe(2);
    return s;
  }

  it.each([
    { n: 0, pool: 1, card: 2 },
    { n: 1, pool: 2, card: 1 },
    { n: 2, pool: 3, card: 0 },
  ])(
    "with 5 in the pool, the Runner may pay $n from Paricia (CR 1.10.3c, 1.10.4b)",
    ({ n, pool, card }) => {
      const s = takeListed(accessingPad(5), trashPad).state;
      expect(asked(s)).toEqual(splitsFrom("Paricia", [0, 1, 2]));
      expect(s.runner.credits, "nothing is paid yet").toBe(5);
      expect(creditsOn(s, PARICIA), "nothing is paid yet").toBe(2);
      const paid = answer(s, n);
      expect(paid.runner.credits).toBe(pool);
      expect(creditsOn(paid, PARICIA)).toBe(card);
      expect(paid.cards[PAD]!.zone).toBe("corp:archives");
    },
  );

  it("control: with 2 in the pool the only way to pay is 2 and 2, so no question opens (CR 1.10.3c)", () => {
    const s = takeListed(accessingPad(2), trashPad).state;
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.credits).toBe(0);
    expect(creditsOn(s, PARICIA)).toBe(0);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
  });
});

describe("Whitespace makes the Runner lose 3 credits on a Stimhack run (CR 1.10.3b, 1.14.5)", () => {
  /**
   * The Runner, with `pool` credits, runs R&D (by Stimhack or by the basic
   * action) and encounters Whitespace, rezzed on approach. Returns the first
   * point where a choice opens or the encounter is over.
   */
  function whitespaceResolves(pool: number, stimhack: boolean): GameState {
    let s = newGame({ hq: ["whitespace"], grip: ["stimhack"] });
    s = endTurn(corpInstall(s, "whitespace-1", { ice: "rd" }));
    s.runner.credits = pool;
    s = act(
      s,
      stimhack
        ? { type: "play_event", cardId: "stimhack-1", serverId: "rd" }
        : { type: "basic_run", serverId: "rd" },
    );
    s = walk(s, (x) => x.run?.phase === "encounter_ice", {
      rez: ["whitespace-1"],
    });
    expect(s.cards["whitespace-1"]!.rezzed).toBe(true);
    return walk(
      s,
      (x) => !!x.pendingChoice || x.run?.phase !== "encounter_ice",
    );
  }

  /** Stimhack's credits: the run holds them for the event being resolved. */
  const onStimhack = (s: GameState) =>
    (s.run?.eventCredits ?? 0) + creditsOn(s, "stimhack-1");

  it.each([
    { n: 0, pool: 2, card: 9 },
    { n: 1, pool: 3, card: 8 },
    { n: 2, pool: 4, card: 7 },
    { n: 3, pool: 5, card: 6 },
  ])(
    "Stimhack's credits are considered in the pool, so the Runner may lose $n of the 3 from Stimhack; with 11 left the second subroutine does not end the run (CR 1.14.5, 1.10.3b, 1.2.1)",
    ({ n, pool, card }) => {
      const s = whitespaceResolves(5, true);
      expect(asked(s)).toEqual(splitsFrom("Stimhack", [0, 1, 2, 3]));
      expect(s.runner.credits, "nothing is lost yet").toBe(5);
      expect(onStimhack(s), "nothing is lost yet").toBe(9);
      const after = walk(answer(s, n), (x) => x.run?.phase !== "encounter_ice");
      expect(after.run?.phase, "the run goes on past Whitespace").toBe(
        "movement",
      );
      expect(after.runner.credits).toBe(pool);
      expect(onStimhack(after)).toBe(card);
    },
  );

  it.each([
    { pool: 5, left: 2, goesOn: false },
    { pool: 10, left: 7, goesOn: true },
  ])(
    "control: on a basic run with $pool in the pool no question opens, the Runner loses 3, and the run goes on only with more than 6 left (CR 1.10.3b)",
    ({ pool, left, goesOn }) => {
      const s = whitespaceResolves(pool, false);
      expect(s.pendingChoice).toBeNull();
      expect(s.runner.credits).toBe(left);
      expect(s.run !== null).toBe(goesOn);
    },
  );
});

describe("a bid of 1 in Caprice Nisei's psi game, with 5 in the pool (CR 10.14.4, 10.14.4c)", () => {
  /** The Runner passes the unrezzed ice protecting Caprice Nisei and bids 1; the Corp has not bid. */
  function runnerHasBid(badPublicity: number): GameState {
    let s = newGame({ hq: ["caprice-nisei", "ice-wall"] });
    s = corpInstall(s, "caprice-nisei-1", "new");
    s = rez(s, "caprice-nisei-1");
    const server: ServerId = serverOf(s, "caprice-nisei-1");
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: server }));
    s.runner.credits = 5;
    s.corp.badPublicity = badPublicity;
    s = act(s, { type: "basic_run", serverId: server });
    s = walkToListed(s, (legal) =>
      legal.find((a) => a.type === "psi_runner_bid"),
    );
    s = takeListed(s, { type: "psi_runner_bid", amount: 1 }).state;
    // The Corp's bid is not known yet, so the Runner is not asked how to pay.
    expect(s.pendingChoice).toBeNull();
    expect(poolAndFund(s)).toEqual({ pool: 5, fund: badPublicity });
    return s;
  }

  const corpBids: Action = { type: "psi_corp_bid", amount: 1 };

  // jnet: game.core.rules-test/run-psi-bad-publicity-credits
  it.each([
    { n: 0, after: { pool: 4, fund: 1 } },
    { n: 1, after: { pool: 5, fund: 0 } },
  ])(
    "once both bids are revealed, the Runner may pay $n of the bid from the bad publicity fund (CR 10.14.4c, 1.10.3c, 10.6.2)",
    ({ n, after }) => {
      const { before, state: s } = takeListed(runnerHasBid(1), corpBids);
      expect(asked(s)).toEqual(splitsFrom("bad publicity", [0, 1]));
      // Both bids are spent at the same time, once the Runner has chosen.
      expect(poolAndFund(s)).toEqual({ pool: 5, fund: 1 });
      expect(s.corp.credits).toBe(before.corp.credits);
      const paid = answer(s, n);
      expect(poolAndFund(paid)).toEqual(after);
      expect(paid.corp.credits).toBe(before.corp.credits - 1);
      expect(paid.run, "the bids match, so the run goes on").not.toBeNull();
    },
  );

  it("control: with no bad publicity, no question opens and the pool pays the bid (CR 10.14.4)", () => {
    const { before, state: s } = takeListed(runnerHasBid(0), corpBids);
    expect(s.pendingChoice).toBeNull();
    expect(poolAndFund(s)).toEqual({ pool: 4, fund: 0 });
    expect(s.corp.credits).toBe(before.corp.credits - 1);
    expect(s.run).not.toBeNull();
  });
});

describe("the bad publicity fund raises link strength in a trace during a run (CR 10.6.2, 10.8.3)", () => {
  const spendTwo: Action = { type: "spend_link", amount: 2 };
  const corpSpendsNothing: Action = { type: "boost_trace", credits: 0 };

  /**
   * The Runner has link 3 and uses Security Nexus as they encounter Ice Wall,
   * so the Corp traces [5]. The Corp has spent nothing on it.
   */
  function nexusTrace(pool: number, badPublicity: number): GameState {
    const rig = [
      "security-nexus-1",
      "access-to-globalsec-1",
      "access-to-globalsec-2",
    ];
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["security-nexus", "access-to-globalsec", "access-to-globalsec"],
    });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s.runner.credits = 10; // the installs' costs
    for (const id of rig) s = runnerInstall(s, id);
    s = toRunnerAction(s);
    expect(runnerLink(s)).toBe(3);
    s.runner.credits = pool;
    s.corp.badPublicity = badPublicity;
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = walk(s, (x) => !!x.pendingChoice, { rez: ["ice-wall-1"] });
    s = act(s, { type: "choose_option", optionId: "nexus-trace" });
    return act(s, corpSpendsNothing);
  }

  /** Link strength 3 + 2 equals trace strength 5: unsuccessful, so no tag and the ice is bypassed (CR 10.8.4). */
  const expectTraceFails = (s: GameState) => {
    s = act(s, { type: "resolve_trace" });
    expect(s.runner.tags).toBe(0);
    expect(s.run, "the run goes on").not.toBeNull();
  };

  it("with 0 in the pool and 2 in the fund, the Runner may spend 2 to raise their link strength, and no question opens (CR 10.6.2, 1.10.3c)", () => {
    const s = nexusTrace(0, 2);
    expect(poolAndFund(s)).toEqual({ pool: 0, fund: 2 });
    expect(legalActions(s)).toContainEqual(spendTwo);
    const spent = takeListed(s, spendTwo).state;
    expect(spent.pendingChoice).toBeNull();
    expect(poolAndFund(spent)).toEqual({ pool: 0, fund: 0 });
    expectTraceFails(spent);
  });

  it("control: with 2 in the pool and no bad publicity, the Runner may spend 2 to raise their link strength (CR 10.8.3)", () => {
    const s = nexusTrace(2, 0);
    expect(legalActions(s)).toContainEqual(spendTwo);
    const spent = takeListed(s, spendTwo).state;
    expect(spent.pendingChoice).toBeNull();
    expect(poolAndFund(spent)).toEqual({ pool: 0, fund: 0 });
    expectTraceFails(spent);
  });

  // The ice's trace resolves with neither player asked to spend: trace
  // subroutines are area 11's (CR 10.8.2, 10.8.3).
  it.skip("on Virgo's Trace[2] subroutine with 0 in the pool and 2 in the fund, the Runner may spend 2 and is not tagged (filed, area 11, CR 10.6.2, 10.8.3, 10.8.4)", () => {
    let s = newGame({ hq: ["virgo"] });
    s = endTurn(corpInstall(s, "virgo-1", { ice: "rd" }));
    s.runner.credits = 0;
    s.corp.badPublicity = 2;
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["virgo-1"] });
    expect(poolAndFund(s)).toEqual({ pool: 0, fund: 2 });
    // The Corp spends first (CR 10.8.2).
    s = walkToListed(s, (legal) =>
      legal.find((a) => a.type === "boost_trace" && a.credits === 0),
    );
    expect(legalActions(s), "the Corp may spend on the trace").toContainEqual(
      corpSpendsNothing,
    );
    s = step(s, corpSpendsNothing);
    expect(legalActions(s)).toContainEqual(spendTwo);
    s = takeListed(s, spendTwo).state;
    expect(s.pendingChoice).toBeNull();
    expect(poolAndFund(s)).toEqual({ pool: 0, fund: 0 });
    s = act(s, { type: "resolve_trace" });
    expect(s.runner.tags).toBe(0);
  });
});
