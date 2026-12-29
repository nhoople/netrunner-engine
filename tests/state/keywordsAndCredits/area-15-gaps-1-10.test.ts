/**
 * Credits that are not in a player's credit pool (CR 1.10): positions no test
 * tried before CR audit area 15. Each is played with the game builder
 * (tests/helpers/game.ts); the expected outcomes come from the rules and the
 * printed cards.
 *
 * Set directly, by `withCredits`: the number of credits in a player's pool,
 * where how it got there is not what the test is about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runToAccess,
  runnerInstall,
  score,
  serverOf,
  startRun,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
  payFromCards,
} from "../../helpers/game.js";
import { expectSameViews, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const CORRODER = "corroder-1";
const GHOST = "ghost-runner-1";
const ICE_WALL = "ice-wall-1";

/** `s` with this many credits in each pool named (see the header). */
function withCredits(
  s: GameState,
  pools: { corp?: number; runner?: number },
): GameState {
  const next = snapshot(s);
  if (pools.corp !== undefined) next.corp.credits = pools.corp;
  if (pools.runner !== undefined) next.runner.credits = pools.runner;
  return next;
}

/** The credits on a card, as its own ability placed them. */
const hosted = (s: GameState, cardId: string): number =>
  s.cards[cardId]!.hostedCredits ?? 0;

/** The recurring credits on a card. */
const recurring = (s: GameState, cardId: string): number =>
  s.cards[cardId]!.recurringCredits ?? 0;

/** The credits left on the run event being resolved. */
const onRunEvent = (s: GameState): number => s.run?.eventCredits ?? 0;

const zone = (s: GameState, cardId: string): string => s.cards[cardId]!.zone;

/** Corroder's "1[credit]: Break 1 barrier subroutine." */
const breakWith = (breakerId: string): Action => ({
  type: "break_subroutine",
  breakerId,
  subIndex: 0,
});

/** Corroder's "1[credit]: +1 strength." */
const pumpWith = (cardId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId: "corroder-pump",
});

/** Neither listed nor accepted. */
function expectRefused(s: GameState, action: Action): void {
  expect(applyAction(s, action).ok, `${action.type} is accepted`).toBe(false);
  expect(legalActions(s)).not.toContainEqual(action);
}

const encountering =
  (position: number) =>
  (s: GameState): boolean =>
    s.run?.phase === "encounter_ice" && s.run.position === position;

/** Play the run out passively; also says which cards were accessed. */
function finishRun(s: GameState): { after: GameState; accessed: string[] } {
  const accessed = new Set<string>();
  const after = walk(s, (x) => !x.run, {
    record: (x) => {
      if (x.run?.accessingCardId) accessed.add(x.run.accessingCardId);
    },
  });
  return { after, accessed: [...accessed] };
}

/** Play a run event from the Runner's next action. */
const playRun = (s: GameState, cardId: string, serverId: ServerId) =>
  act(toRunnerAction(s), { type: "play_event", cardId, serverId });

describe("Sahasrara's credits and the program trashed to make room (CR 1.10.4b, 8.5.6c, 8.5.16c, 8.5.16d)", () => {
  const SAHASRARA = "sahasrara-1";
  const SECOND = "corroder-2";

  /**
   * Sahasrara, Magnum Opus and Corroder fill the Runner's 4 memory, and the
   * Runner's next turn has begun, so Sahasrara holds 2 credits.
   */
  function memoryFull(pool: number): GameState {
    let s = newGame({
      grip: ["sahasrara", "magnum-opus", "corroder", "corroder"],
    });
    s = withCredits(endTurn(s), { runner: 20 });
    for (const id of [SAHASRARA, "magnum-opus-1", CORRODER]) {
      s = payFromCards(runnerInstall(s, id));
    }
    s = withCredits(endTurn(endTurn(s)), { runner: pool });
    expect(recurring(s, SAHASRARA)).toBe(2);
    expect(zone(s, SECOND)).toBe("runner:grip");
    return s;
  }

  /** Stop choosing programs to trash, if the Runner is still asked. */
  const doneTrashing = (s: GameState) =>
    s.pendingChoice
      ? act(s, { type: "choose_option", optionId: "cost-card-done" })
      : s;

  /** Install the second Corroder, answering with the program to trash. */
  const trashAndInstall = (s: GameState, trashed: string) =>
    doneTrashing(
      payFromCards(
        act(runnerInstall(s, SECOND), {
          type: "choose_option",
          optionId: `cost-card:${trashed}`,
        }),
      ),
    );

  /** Install the second Corroder, naming the program trashed first. */
  const installTrashing = (trashed: string): Action => ({
    type: "basic_install",
    cardId: SECOND,
    destination: { kind: "installed" },
    trashFirst: true,
    trashFirstIds: [trashed],
  });

  it("with an empty pool, trashing the first Corroder leaves Sahasrara to pay all 2 for the second (CR 1.10.4b, 8.5.16d)", () => {
    const before = memoryFull(0);
    const s = trashAndInstall(before, CORRODER);
    expectStateDelta(before, s, {
      [`cards.${SAHASRARA}.recurringCredits`]: { from: 2, to: 0 },
      [`cards.${CORRODER}.zone`]: { to: "runner:heap" },
      [`cards.${SECOND}.zone`]: { to: "runner:installed" },
    });
    expect(s.runner.credits).toBe(0);
  });

  it("with 2 credits in the pool, trashing Sahasrara means the pool pays all 2 (CR 8.5.16c, 8.5.16d, 10.3.1l)", () => {
    const before = memoryFull(2);
    const s = trashAndInstall(before, SAHASRARA);
    expectStateDelta(before, s, {
      "runner.credits": { from: 2, to: 0 },
      [`cards.${SAHASRARA}.zone`]: { to: "runner:heap" },
      [`cards.${SECOND}.zone`]: { to: "runner:installed" },
    });
    // The same install with the trashed program named in the action.
    const named = applyAction(before, installTrashing(SAHASRARA));
    if (!named.ok) throw new Error(named.error);
    expect(zone(named.state, SECOND)).toBe("runner:installed");
    expect(named.state.runner.credits).toBe(0);
  });

  it("with an empty pool, trashing Sahasrara cannot end with the program installed: its credits may not pay for it (CR 1.16.4b, 1.2.1)", () => {
    const before = memoryFull(0);
    const named = applyAction(before, installTrashing(SAHASRARA));
    if (named.ok) {
      expect(zone(named.state, SECOND)).not.toBe("runner:installed");
    }
    // The same through the question the Runner is asked, if it offers this.
    let s = runnerInstall(before, SECOND);
    const optionId = s.pendingChoice?.options.find((o) =>
      o.id.endsWith(SAHASRARA),
    )?.id;
    if (optionId) {
      s = doneTrashing(act(s, { type: "choose_option", optionId }));
      expect(zone(s, SECOND)).not.toBe("runner:installed");
    }
  });
});

describe("Vamp's X can be paid with the credits on Ghost Runner (CR 1.10.3c, 1.10.4c)", () => {
  const VAMP = "vamp-1";

  /** Vamp's run on HQ has succeeded and the Runner chooses X. */
  function choosingX(pool: number, withGhostRunner: boolean): GameState {
    let s = endTurn(newGame({ grip: ["vamp", "ghost-runner"] }));
    if (withGhostRunner) s = toRunnerAction(runnerInstall(s, GHOST));
    s = withCredits(s, { runner: pool, corp: 10 });
    s = passRun(playRun(s, VAMP, "hq"));
    expect(hosted(s, GHOST)).toBe(withGhostRunner ? 3 : 0);
    expect(s.runner.credits).toBe(pool);
    return s;
  }

  /** The amounts above 0 the Runner may spend. */
  const amounts = (s: GameState) =>
    (s.pendingChoice?.options ?? [])
      .map((o) => /^vamp:(\d+)$/.exec(o.id)?.[1])
      .filter((n) => n !== undefined)
      .map(Number)
      .filter((n) => n > 0)
      .sort((a, b) => a - b);

  const spend = (x: number): Action => ({
    type: "choose_option",
    optionId: `vamp:${x}`,
  });

  /** Spend X, then play the run out. */
  const spendAndFinish = (s: GameState, x: number) =>
    finishRun(takeListed(s, spend(x)).state);

  it("control: with 3 credits in the pool and no Ghost Runner, X is 1 to 3; at 3 the Corp loses 3, the Runner takes 1 tag and HQ is not breached (CR 1.10.3c)", () => {
    const s = choosingX(3, false);
    expect(amounts(s)).toEqual([1, 2, 3]);
    expect(applyAction(s, spend(4)).ok).toBe(false);
    const { after, accessed } = spendAndFinish(s, 3);
    expectStateDelta(s, after, {
      "runner.credits": { from: 3, to: 0 },
      "corp.credits": { from: 10, to: 7 },
      "runner.tags": 1,
    });
    expect(accessed).toEqual([]);
  });

  it.each([
    { pool: 0, most: 3 },
    { pool: 2, most: 5 },
  ])(
    "with $pool in the pool and 3 on Ghost Runner, X may be up to $most; spending it all takes $most from the Corp, gives 1 tag and trashes Ghost Runner (CR 1.10.3c, 1.10.4c)",
    ({ pool, most }) => {
      const s = choosingX(pool, true);
      expect(applyAction(s, spend(most + 1)).ok).toBe(false);
      expect(amounts(s)).toEqual(Array.from({ length: most }, (_, i) => i + 1));
      const { after, accessed } = spendAndFinish(s, most);
      expectStateDelta(s, after, {
        "corp.credits": -most,
        "runner.tags": 1,
        [`cards.${GHOST}.zone`]: {
          from: "runner:installed",
          to: "runner:heap",
        },
      });
      expect(after.runner.credits).toBe(0);
      expect(accessed).toEqual([]);
    },
  );
});

describe("RSVP stops the Runner spending the credits on their cards for the rest of the run (CR 1.10.4b, 1.10.4c, 1.16.1)", () => {
  const RSVP = "rsvp-1";
  const OVERCLOCK = "overclock-1";

  /**
   * RSVP is outside Ice Wall on HQ, and a second Ice Wall protects R&D. The
   * Runner has Corroder and Ghost Runner (3 credits), and spends the last
   * credit in the pool playing Overclock (5 credits) on HQ. Returns the
   * encounter with Ice Wall.
   */
  function atIceWall(rsvpRezzed: boolean): GameState {
    let s = newGame({
      hq: ["ice-wall", "rsvp", "ice-wall"],
      grip: ["corroder", "ghost-runner", "overclock"],
    });
    s = withCredits(s, { corp: 10 });
    s = corpInstall(s, ICE_WALL, { ice: "hq" });
    s = corpInstall(s, RSVP, { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "rd" });
    s = runnerInstall(endTurn(s), CORRODER);
    s = toRunnerAction(runnerInstall(s, GHOST));
    s = playRun(withCredits(s, { runner: 1 }), OVERCLOCK, "hq");
    s = walk(s, encountering(1), {
      rez: rsvpRezzed ? [RSVP, ICE_WALL] : [ICE_WALL],
    });
    expect(s.cards[RSVP]!.rezzed).toBe(rsvpRezzed);
    expect(s.runner.credits).toBe(0);
    expect([onRunEvent(s), hosted(s, GHOST)]).toEqual([5, 3]);
    return s;
  }

  it("control: with RSVP unrezzed, the credits on their cards pay for Corroder at Ice Wall (CR 1.10.4c)", () => {
    const s = atIceWall(false);
    for (const action of [pumpWith(CORRODER), breakWith(CORRODER)]) {
      const after = payFromCards(takeListed(s, action).state);
      expect(onRunEvent(after) + hosted(after, GHOST)).toBe(7);
      expect(after.runner.credits).toBe(0);
    }
  });

  it("after RSVP's subroutine, Corroder's +1 strength for 1 credit cannot be used, with 5 credits on Overclock and 3 on Ghost Runner (CR 1.16.1)", () => {
    expectRefused(atIceWall(true), pumpWith(CORRODER));
  });

  it("after RSVP's subroutine, Corroder cannot break Ice Wall's subroutine for 1 credit, with 5 credits on Overclock and 3 on Ghost Runner (CR 1.16.1)", () => {
    expectRefused(atIceWall(true), breakWith(CORRODER));
  });

  it("Ice Wall then ends the run with 3 credits still on Ghost Runner, which pay for Corroder in a later run that turn (CR 1.10.4c)", () => {
    let s = finishRun(atIceWall(true)).after;
    expect(hosted(s, GHOST)).toBe(3);
    expect(zone(s, OVERCLOCK)).toBe("runner:heap");
    expect(s.runner.credits).toBe(0);
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-2"] });
    expect(s.activeSide).toBe("runner");
    const { before, state: after } = takeListed(s, breakWith(CORRODER));
    expectStateDelta(before, after, {
      [`cards.${GHOST}.hostedCredits`]: { from: 3, to: 2 },
    });
    expect(after.runner.credits).toBe(0);
    // Ice Wall no longer ends the run.
    expect(finishRun(after).accessed).toHaveLength(1);
  });
});

describe("Caprice Nisei: bids are secret until both are in, then paid (CR 10.14.2, 10.14.4, 10.14.5)", () => {
  const CAPRICE = "caprice-nisei-1";

  /**
   * The Runner, with Ghost Runner (3 credits) and `pool`, has passed the
   * unrezzed Ice Wall protecting Caprice Nisei, rezzed during the run.
   * Returns where the first bid is asked for.
   */
  function firstBid(pool: number): GameState {
    let s = newGame({
      hq: ["caprice-nisei", "ice-wall"],
      grip: ["ghost-runner"],
    });
    s = corpInstall(s, CAPRICE, "new");
    s = corpInstall(s, ICE_WALL, { ice: serverOf(s, CAPRICE) });
    s = toRunnerAction(runnerInstall(endTurn(s), GHOST));
    s = withCredits(s, { runner: pool, corp: 10 });
    s = act(s, { type: "basic_run", serverId: serverOf(s, CAPRICE) });
    return walk(s, (x) => !x.run || bidding(x), { rez: [CAPRICE] });
  }

  const bidding = (s: GameState) =>
    legalActions(s).some(
      (a) => a.type === "psi_runner_bid" || a.type === "psi_corp_bid",
    );

  const runnerBids = (s: GameState, amount: number) =>
    takeListed(s, { type: "psi_runner_bid", amount }).state;
  const corpBids = (s: GameState, amount: number) =>
    takeListed(s, { type: "psi_corp_bid", amount }).state;

  /** The Runner's credits, in the pool and on Ghost Runner. */
  const runnerTotal = (s: GameState) => s.runner.credits + hosted(s, GHOST);

  it.each([{ pool: 2 }, { pool: 0 }])(
    "with $pool in the pool and 3 on Ghost Runner, the Runner's bid of 0, 1 or 2 looks the same to the Corp and a spectator until the Corp has bid, and nothing is paid (CR 10.14.2, 10.14.4)",
    ({ pool }) => {
      const start = firstBid(pool);
      const [zero, one, two] = [0, 1, 2].map((n) => runnerBids(start, n));
      for (const s of [zero!, one!, two!]) {
        expect(s.runner.credits).toBe(pool);
        expect(hosted(s, GHOST)).toBe(3);
        expect(s.corp.credits).toBe(start.corp.credits);
        // No question about how to pay opens: it would show the bid is not 0.
        expect(s.pendingChoice).toBeNull();
        // The Corp has the same moves whatever the Runner bid.
        expect(legalActions(s)).toEqual(legalActions(zero!));
        expect(legalActions(s)).toContainEqual({
          type: "psi_corp_bid",
          amount: 2,
        });
        expectSameViews(zero!, s, { viewers: ["corp", "spectator"] });
      }
    },
  );

  const bidsDiffer = (pool: number): void => {
    const start = firstBid(pool);
    for (const viewer of ["corp", "spectator"] as const) {
      expect(
        getPublicView(corpBids(runnerBids(start, 2), 1), viewer),
      ).not.toEqual(getPublicView(corpBids(runnerBids(start, 0), 1), viewer));
    }
  };

  it("control: with 2 in the pool and 3 on Ghost Runner, once both bids are in, the Corp and a spectator can tell a Runner's bid of 2 from a bid of 0 (CR 10.14.4, 10.2.3a)", () => {
    bidsDiffer(2);
  });

  it("with 0 in the pool and 3 on Ghost Runner, once both bids are in, the Corp and a spectator can tell a Runner's bid of 2 from a bid of 0 (CR 10.14.4, 10.2.3a)", () => {
    bidsDiffer(0);
  });

  it("with 2 in the pool and 3 on Ghost Runner, a revealed bid of 2 against 1 takes 2 of the Runner's 5 credits and 1 of the Corp's, and the run ends (CR 10.14.4, 10.14.6d)", () => {
    const start = firstBid(2);
    let s = corpBids(runnerBids(start, 2), 1);
    // The Runner may be asked which credits to pay with (CR 10.14.4c).
    if (s.pendingChoice?.chooser === "runner") {
      s = walk(s, (x) => !x.pendingChoice, {
        answer: (x) => x.pendingChoice!.options[0]!.id,
      });
    }
    expect(runnerTotal(s)).toBe(3);
    expect(s.corp.credits).toBe(start.corp.credits - 1);
    expect(s.run).toBeNull();
  });

  it("with an empty pool, a revealed bid of 2 is paid from Ghost Runner (CR 1.10.3c, 10.14.3, 10.14.4)", () => {
    const start = firstBid(0);
    const s = corpBids(runnerBids(start, 2), 1);
    expectStateDelta(start, s, {
      [`cards.${GHOST}.hostedCredits`]: { from: 3, to: 1 },
      "corp.credits": -1,
    });
    expect(s.runner.credits).toBe(0);
    expect(s.run).toBeNull();
  });

  it.skip("when the bids match, the players bid only once for passing the ice, and the run goes on to the server (filed, area 11, CR 6.9.4a, 9.6.4b, 10.14.6d)", () => {
    let s = corpBids(runnerBids(firstBid(0), 1), 1);
    expect(hosted(s, GHOST)).toBe(2);
    s = walk(s, (x) => !x.run || bidding(x) || !!x.run.accessingCardId);
    expect(bidding(s), "a second round of bids").toBe(false);
    expect(s.run?.accessingCardId).toBe(CAPRICE);
  });
});

describe("one payment empties two cards, with The Twinning installed (CR 1.10.3c, 1.10.4d)", () => {
  const TOOLKIT = "penumbral-toolkit-1";
  const TWINNING = "the-twinning-1";
  const PAD = "pad-campaign-1";
  const trashPad: Action = { type: "trash_accessed", cardId: PAD };

  /**
   * On their first turn the Runner spends `spent` of Penumbral Toolkit's 4
   * credits on Corroder's strength. On their second they install The Twinning
   * and Ghost Runner (3 credits), and access PAD Campaign with an empty pool.
   */
  function accessingPad(spent: 3 | 4): GameState {
    let s = newGame({
      hq: ["pad-campaign", "ice-wall"],
      grip: ["penumbral-toolkit", "corroder", "the-twinning", "ghost-runner"],
    });
    s = corpInstall(s, PAD, "new");
    s = corpInstall(s, ICE_WALL, { ice: "hq" });
    s = runnerInstall(endTurn(s), TOOLKIT);
    s = toRunnerAction(runnerInstall(s, CORRODER));
    s = withCredits(s, { runner: 0 });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });
    for (let i = 0; i < spent; i++) s = act(s, pumpWith(CORRODER));
    s = finishRun(s).after;
    expect(hosted(s, TOOLKIT)).toBe(4 - spent);
    s = withCredits(endTurn(endTurn(s)), { runner: 10 });
    s = runnerInstall(s, TWINNING);
    s = toRunnerAction(runnerInstall(s, GHOST));
    s = runToAccess(withCredits(s, { runner: 0 }), serverOf(s, PAD), PAD);
    expect(s.cards[TWINNING]!.powerCounters ?? 0).toBe(0);
    expect(hosted(s, GHOST)).toBe(3);
    return s;
  }

  it("1 credit on Penumbral Toolkit and 3 on Ghost Runner pay PAD Campaign's trash cost of 4; both are trashed, and The Twinning gets 1 power counter (CR 1.10.3c, 1.16.1)", () => {
    const s = accessingPad(3);
    expect(zone(s, TOOLKIT)).toBe("runner:installed");
    const { before, state } = takeListed(s, trashPad);
    // Both are empty at once: the Runner orders the two trashes (CR 9.2.8d).
    expect(state.pendingChoice?.options.map((o) => o.label).sort()).toEqual([
      "Ghost Runner",
      "Penumbral Toolkit",
    ]);
    const { after } = finishRun(
      act(state, {
        type: "choose_option",
        optionId: state.pendingChoice!.options[0]!.id,
      }),
    );
    expectStateDelta(before, after, {
      [`cards.${PAD}.zone`]: { to: "corp:archives" },
      [`cards.${TOOLKIT}.zone`]: { to: "runner:heap" },
      [`cards.${GHOST}.zone`]: { to: "runner:heap" },
      [`cards.${TWINNING}.powerCounters`]: { to: 1 },
    });
    expect(after.runner.credits).toBe(0);
  });

  it("control: with 1 credit fewer, PAD Campaign cannot be trashed (CR 1.16.1)", () => {
    const s = accessingPad(4);
    expect(zone(s, TOOLKIT)).toBe("runner:heap");
    expectRefused(s, trashPad);
  });
});

describe("Adonis Campaign keeps its credits while derezzed, and gets 12 more when rezzed again (CR 1.12.5, 1.10.4, 9.1.7)", () => {
  const ADONIS = "adonis-campaign-1";
  const RAPID = "maglectric-rapid-748-mod-1";

  /** The Corp's second turn, just begun: Adonis Campaign has given 3 of its 12. */
  function nineLeft(): GameState {
    let s = newGame({
      hq: ["adonis-campaign", "divert-power"],
      grip: ["maglectric-rapid-748-mod"],
    });
    s = rez(corpInstall(s, ADONIS, "new"), ADONIS);
    expect(hosted(s, ADONIS)).toBe(12);
    s = endTurn(s);
    const before = s;
    s = endTurn(s);
    expectStateDelta(before, s, {
      "corp.credits": 3,
      [`cards.${ADONIS}.hostedCredits`]: { from: 12, to: 9 },
    });
    return s;
  }

  it("derezzed with 9 credits, it gives nothing as the Corp's turn begins and is not trashed; rezzed again it holds 21, and 18 after the next turn begins (CR 1.12.5, 9.1.7)", () => {
    let s = toRunnerAction(runnerInstall(endTurn(nineLeft()), RAPID));
    s = passRun(act(s, { type: "basic_run", serverId: "hq" }));
    s = takeOffer(s);
    if (s.pendingChoice) s = takeOffer(s, "Adonis Campaign");
    s = finishRun(s).after;
    expect(zone(s, RAPID)).toBe("runner:heap");
    expect(s.cards[ADONIS]!.rezzed).toBe(false);
    expect(hosted(s, ADONIS)).toBe(9);

    const root = zone(s, ADONIS);
    const beforeTurn = s.corp.credits;
    s = toCorpAction(s);
    expect(s.corp.credits).toBe(beforeTurn);
    expect(hosted(s, ADONIS)).toBe(9);
    expect(zone(s, ADONIS)).toBe(root);

    s = act(s, { type: "basic_gain_credit" });
    const beforeRez = s;
    s = rez(s, ADONIS);
    expectStateDelta(beforeRez, s, {
      "corp.credits": -4,
      [`cards.${ADONIS}.hostedCredits`]: { from: 9, to: 21 },
    });

    s = endTurn(s);
    const beforeNext = s;
    s = endTurn(s);
    expectStateDelta(beforeNext, s, {
      "corp.credits": 3,
      [`cards.${ADONIS}.hostedCredits`]: { from: 21, to: 18 },
    });
  });

  it("derezzed and rezzed by Divert Power, it costs 1 to rez and holds 21 (CR 1.12.5, 8.1.2d)", () => {
    const before = nineLeft();
    let s = play(before, "divert-power-1");
    s = takeOffer(s, "Adonis Campaign");
    s = act(s, { type: "choose_option", optionId: "done-derez-any" });
    expect(s.cards[ADONIS]!.rezzed).toBe(false);
    expect(hosted(s, ADONIS)).toBe(9);
    s = takeOffer(s, "Adonis Campaign");
    expect(s.cards[ADONIS]!.rezzed).toBe(true);
    // Divert Power's 2, then 4 less 3 for the one card derezzed.
    expectStateDelta(before, s, {
      "corp.credits": -3,
      [`cards.${ADONIS}.hostedCredits`]: { from: 9, to: 21 },
    });
  });
});

describe("Stimhack's credits are in the credit pool during its run, so the Runner can lose them (CR 1.2.1, 1.10.3b)", () => {
  const WHITESPACE = "whitespace-1";

  /** Every credit the Runner has in the pool: Stimhack's count as in it. */
  const total = (s: GameState) => s.runner.credits + onRunEvent(s);

  /**
   * Run HQ, protected by Whitespace, with `pool` credits, by Stimhack or by
   * the basic action. Returns the credits the Runner had after its
   * subroutines (undefined when the run ended there) and the end of the run.
   */
  function throughWhitespace(pool: number, stimhack: boolean) {
    let s = newGame({
      hq: ["whitespace"],
      // Stimhack does 1 core damage after the run: leave cards to lose.
      grip: ["stimhack", "sure-gamble", "sure-gamble"],
    });
    s = endTurn(corpInstall(s, WHITESPACE, { ice: "hq" }));
    s = withCredits(s, { runner: pool });
    s = stimhack
      ? playRun(s, "stimhack-1", "hq")
      : act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, encountering(0), { rez: [WHITESPACE] });
    const met = total(s);
    s = walk(s, (x) => !encountering(0)(x), {
      // The loss of 3 is split between the pool and Stimhack.
      answer: (x) =>
        x.pendingChoice!.options.find((o) => o.id.startsWith("credit-source:"))!
          .id,
    });
    const left = s.run ? total(s) : undefined;
    const { after, accessed } = finishRun(s);
    return { met, left, accessed: accessed.length, s: after };
  }

  it("control: without Stimhack, a Runner with 10 credits loses 3 and the run goes on; with 9, it ends (CR 1.10.3b)", () => {
    expect(throughWhitespace(10, false)).toMatchObject({
      met: 10,
      left: 7,
      accessed: 1,
    });
    const nine = throughWhitespace(9, false);
    expect(nine).toMatchObject({ met: 9, left: undefined, accessed: 0 });
    expect(nine.s.runner.credits).toBe(6);
  });

  it("with 1 in the pool and 9 on Stimhack, the Runner loses 3 of 10; with 7 left Whitespace does not end the run (CR 1.2.1, 1.10.3b)", () => {
    expect(throughWhitespace(1, true)).toMatchObject({
      met: 10,
      left: 7,
      accessed: 1,
    });
  });

  it("with an empty pool and 9 on Stimhack, the Runner is left with 6 and Whitespace ends the run (CR 1.2.1, 1.10.3b)", () => {
    expect(throughWhitespace(0, true)).toMatchObject({
      met: 9,
      left: undefined,
      accessed: 0,
    });
  });
});

describe("a recurring credit on a card turned faceup or facedown (CR 1.10.5b, 8.1.4a, 8.1.4e)", () => {
  const CYBERFEEDER = "cyberfeeder-1";

  /**
   * Apex installs Cyberfeeder facedown as their first turn begins, then
   * Assimilator and Corroder. Returns their second turn, with an empty pool.
   */
  function facedownCyberfeeder(): GameState {
    let s = newGame({
      hq: ["ice-wall"],
      runnerIdentity: "apex-invasive-predator",
      grip: ["cyberfeeder", "assimilator", "corroder"],
    });
    s = corpInstall(s, ICE_WALL, { ice: "hq" });
    s = takeOffer(toTurnBeginChoice(s, "runner"));
    s = toRunnerAction(takeOffer(s, "Cyberfeeder"));
    expect(recurring(s, CYBERFEEDER)).toBe(0);
    s = withCredits(s, { runner: 7 });
    s = runnerInstall(s, "assimilator-1");
    s = runnerInstall(s, CORRODER);
    s = declineOffer(toTurnBeginChoice(s, "runner"));
    s = withCredits(toRunnerAction(s), { runner: 0 });
    expect(zone(s, CYBERFEEDER)).toBe("runner:installed");
    expect(s.cards[CYBERFEEDER]!.faceup).toBe(false);
    return s;
  }

  it("facedown, Cyberfeeder has no credit, even after the Runner's turn begins, and cannot pay for Corroder (CR 8.1.4a, 1.10.5a)", () => {
    let s = facedownCyberfeeder();
    expect(recurring(s, CYBERFEEDER)).toBe(0);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });
    expectRefused(s, breakWith(CORRODER));
    expectRefused(s, pumpWith(CORRODER));
  });

  it("turned faceup by Assimilator, Cyberfeeder gets its credit at once, and it pays for Corroder that turn (CR 1.10.5b, 8.1.4e)", () => {
    let s = act(facedownCyberfeeder(), {
      type: "use_paid_ability",
      cardId: "assimilator-1",
      abilityId: "assimilator-faceup",
    });
    if (s.pendingChoice) s = takeOffer(s);
    expect(s.cards[CYBERFEEDER]!.faceup).toBe(true);
    expect(recurring(s, CYBERFEEDER)).toBe(1);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });
    const { before, state: after } = takeListed(s, pumpWith(CORRODER));
    expectStateDelta(before, after, {
      [`cards.${CYBERFEEDER}.recurringCredits`]: { from: 1, to: 0 },
    });
    expect(after.runner.credits).toBe(0);
  });

  /**
   * The Runner has Cyberfeeder with its credit unspent, runs each central
   * server, and plays Apocalypse or not. Next turn they install Corroder and,
   * with an empty pool, encounter an Ice Wall the Corp has installed since.
   */
  function afterCentralRuns(apocalypse: boolean): GameState {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["cyberfeeder", "apocalypse", "corroder"],
    });
    s = runnerInstall(endTurn(s), CYBERFEEDER);
    s = withCredits(endTurn(endTurn(s)), { runner: 3 });
    for (const server of ["archives", "rd", "hq"] as const) {
      s = act(toRunnerAction(s), { type: "basic_run", serverId: server });
      s = finishRun(s).after;
    }
    expect(recurring(s, CYBERFEEDER)).toBe(1);
    if (apocalypse) s = play(toRunnerAction(s), "apocalypse-1");
    expect(s.cards[CYBERFEEDER]!.faceup).toBe(!apocalypse);
    s = corpInstall(endTurn(s), ICE_WALL, { ice: "hq" });
    s = withCredits(endTurn(s), { runner: 2 });
    // Paid from the pool: Corroder is not a virus program.
    s = toRunnerAction(runnerInstall(s, CORRODER));
    expect(s.runner.credits).toBe(0);
    return startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });
  }

  it("turned facedown by Apocalypse, Cyberfeeder's unspent credit cannot be spent on Corroder (CR 8.1.4a, 1.10.4)", () => {
    const s = afterCentralRuns(true);
    expectRefused(s, breakWith(CORRODER));
    expectRefused(s, pumpWith(CORRODER));
  });

  it("control: without Apocalypse, Cyberfeeder's credit pays for Corroder (CR 1.10.4b)", () => {
    const { before, state } = takeListed(
      afterCentralRuns(false),
      pumpWith(CORRODER),
    );
    expectStateDelta(before, state, {
      [`cards.${CYBERFEEDER}.recurringCredits`]: { from: 1, to: 0 },
    });
  });
});

describe("Cyberfeeder's credit alone pays for each use of an icebreaker (CR 1.10.4b, 1.16.1)", () => {
  /** An empty pool, 1 credit on Cyberfeeder, and Corroder at Ice Wall. */
  function atIceWall(): GameState {
    let s = newGame({ hq: ["ice-wall"], grip: ["cyberfeeder", "corroder"] });
    s = endTurn(corpInstall(s, ICE_WALL, { ice: "hq" }));
    s = withCredits(runnerInstall(s, "cyberfeeder-1"), { runner: 2 });
    s = toRunnerAction(runnerInstall(s, CORRODER));
    s = startRun(withCredits(s, { runner: 0 }), "hq", "encounter_ice", 0, {
      rez: [ICE_WALL],
    });
    expect(recurring(s, "cyberfeeder-1")).toBe(1);
    return s;
  }

  const paysFor = (action: Action): void => {
    const s = atIceWall();
    expect(legalActions(s)).toContainEqual(action);
    const after = takeListed(s, action).state;
    expect(recurring(after, "cyberfeeder-1")).toBe(0);
    expect(after.runner.credits).toBe(0);
  };

  it("control: +1 strength for 1 credit is offered and spends it (CR 1.10.4b)", () => {
    paysFor(pumpWith(CORRODER));
  });

  it("breaking Ice Wall's subroutine for 1 credit is offered and spends it (CR 1.10.4b, 1.16.1)", () => {
    paysFor(breakWith(CORRODER));
  });
});

describe("Net Celebrity's recurring credit (CR 1.10.5, 3.7.1b, 8.6.7c)", () => {
  const CELEBRITY = "net-celebrity-1";

  /**
   * Ice Wall protects HQ and the Runner has just played Net Celebrity, with
   * Corroder installed.
   */
  function celebrityPlayed(): GameState {
    let s = newGame({
      hq: [
        "ice-wall",
        "enhanced-login-protocol",
        "hedge-fund",
        "hostile-takeover",
      ],
      grip: ["net-celebrity", "corroder", "ghost-runner"],
    });
    s = endTurn(corpInstall(s, ICE_WALL, { ice: "hq" }));
    s = runnerInstall(s, CORRODER);
    s = toRunnerAction(play(s, CELEBRITY));
    expect(zone(s, CELEBRITY)).toBe("runner:play-area");
    return s;
  }

  const emptyPool = (s: GameState) => withCredits(s, { runner: 0 });
  const atIceWall = (s: GameState) =>
    startRun(emptyPool(s), "hq", "encounter_ice", 0, { rez: [ICE_WALL] });

  it("holds 1 credit as soon as it is played, which pays for Corroder in a run that turn (CR 1.10.5b, 8.6.7c)", () => {
    const s = celebrityPlayed();
    expect(recurring(s, CELEBRITY)).toBe(1);
    const { before, state } = takeListed(atIceWall(s), pumpWith(CORRODER));
    expectStateDelta(before, state, {
      [`cards.${CELEBRITY}.recurringCredits`]: { from: 1, to: 0 },
    });
    expect(state.runner.credits).toBe(0);
    // It held only the one credit.
    expectRefused(state, pumpWith(CORRODER));
    expectRefused(state, breakWith(CORRODER));
  });

  it("cannot pay for an install outside a run (CR 1.10.4b, 1.10.4c)", () => {
    const install: Action = {
      type: "basic_install",
      cardId: GHOST,
      destination: { kind: "installed" },
    };
    const s = celebrityPlayed();
    expectRefused(emptyPool(s), install);
    // Control: 1 credit in the pool pays for it.
    expect(legalActions(withCredits(s, { runner: 1 }))).toContainEqual(install);
  });

  it("spent, it is refilled to 1 as the Runner's turn begins and not as the Corp's does; unspent, it stays at 1 (CR 1.10.5c, 1.10.5d)", () => {
    const played = celebrityPlayed();
    // Unspent through two turn beginnings.
    expect(recurring(endTurn(endTurn(played)), CELEBRITY)).toBe(1);
    // Spent on Corroder.
    let s = takeListed(atIceWall(played), pumpWith(CORRODER)).state;
    s = endTurn(finishRun(s).after);
    expect(recurring(s, CELEBRITY)).toBe(0);
    s = endTurn(s);
    expect(recurring(s, CELEBRITY)).toBe(1);
  });

  it("control: is still in play after the Corp plays Hedge Fund, which is not a current (CR 3.7.1b)", () => {
    const s = withCredits(endTurn(celebrityPlayed()), { corp: 10 });
    expect(zone(play(s, "hedge-fund-1"), CELEBRITY)).toBe("runner:play-area");
  });

  it("is trashed when the Corp plays another current, and its credit can no longer be spent (CR 3.7.1b, 10.3.1l)", () => {
    let s = withCredits(endTurn(celebrityPlayed()), { corp: 10 });
    s = play(s, "enhanced-login-protocol-1");
    expect(zone(s, CELEBRITY)).toBe("runner:heap");
    s = atIceWall(endTurn(s));
    expectRefused(s, pumpWith(CORRODER));
    expectRefused(s, breakWith(CORRODER));
  });

  it("is trashed when the Corp scores an agenda (CR 3.7.1b)", () => {
    let s = withCredits(endTurn(celebrityPlayed()), { corp: 10 });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = advance(s, "hostile-takeover-1");
    s = advance(s, "hostile-takeover-1");
    expect(zone(s, CELEBRITY)).toBe("runner:play-area");
    s = score(s, "hostile-takeover-1");
    expect(zone(s, CELEBRITY)).toBe("runner:heap");
  });
});
