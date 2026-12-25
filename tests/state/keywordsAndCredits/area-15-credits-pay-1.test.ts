/**
 * Which credits pay for what, part 1: costs during a run paid from the pool,
 * the bad publicity fund and hosted credits (CR 1.10.3, 1.10.4, 1.16, 10.6),
 * RSVP and Aircheck closing the pool, psi games and traces (CR 10.8, 10.14).
 * Part 2 is area-15-credits-pay-2.test.ts.
 *
 * Expected values come from the CR (v26.03) and the printed card text only.
 * Every position is played with the game builder (tests/helpers/game.ts).
 * Only the players' credits and the Corp's bad publicity are set directly,
 * on the Runner's action phase: how they got there is not what is tested.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState, ServerId } from "../../../src/index.js";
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
  toRunnerAction,
} from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const NAPD = "napd-contract-1";
const BELLONA = "bellona-1";
const PAD = "pad-campaign-1";
const GHOST = "ghost-runner-1";

type NewGameOptions = NonNullable<Parameters<typeof newGame>[0]>;

/** Credits and bad publicity set as the position's starting numbers. */
interface Numbers {
  runner?: number;
  corp?: number;
  badPublicity?: number;
}

/** A copy of `s` with these numbers (see the header: setup, not the subject). */
function withNumbers(s: GameState, n: Numbers): GameState {
  const next = structuredClone(s);
  if (n.runner !== undefined) next.runner.credits = n.runner;
  if (n.corp !== undefined) next.corp.credits = n.corp;
  if (n.badPublicity !== undefined) next.corp.badPublicity = n.badPublicity;
  return next;
}

/** The Corp's first turn does `build`; then the Runner's first action, with `numbers`. */
function runnerAction(
  cards: NewGameOptions,
  numbers: Numbers,
  build: (s: GameState) => GameState = (s) => s,
): GameState {
  const s = build(withNumbers(newGame(cards), { corp: 40 }));
  return withNumbers(toRunnerAction(endTurn(s)), { corp: 10, ...numbers });
}

const offered = (s: GameState, match: (a: Action) => boolean) =>
  legalActions(s).some(match);
const maySteal = (s: GameState, cardId: string) =>
  offered(s, (a) => a.type === "steal_agenda" && a.cardId === cardId);
const mayTrash = (s: GameState, cardId: string) =>
  offered(s, (a) => a.type === "trash_accessed" && a.cardId === cardId);

/** The id of the open choice's option whose label holds `text`. */
const optionWith = (s: GameState, text: string) =>
  s.pendingChoice?.options.find((o) => o.label.includes(text))?.id;

/** The labels of the open choice, for a failure's message. */
const labels = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.label).join(" | ");

/** Run `server` with `rezIds` rezzed on approach, to a choice, `stop`, or the run's end. */
function runTo(
  s: GameState,
  server: ServerId,
  rezIds: readonly string[],
  stop: (s: GameState) => boolean = () => false,
): GameState {
  return walk(
    step(s, { type: "basic_run", serverId: server }),
    (x) => !x.run || !!x.pendingChoice || stop(x),
    { rez: rezIds },
  );
}

/** Which bids the psi game offers the Runner, lowest first. */
const bids = (s: GameState) =>
  legalActions(s)
    .flatMap((a) => (a.type === "psi_runner_bid" ? [a.amount] : []))
    .sort((a, b) => a - b);

/** How much the trace offers the Runner to spend on link, lowest first. */
const linkSpends = (s: GameState) =>
  legalActions(s)
    .flatMap((a) => (a.type === "spend_link" ? [a.amount] : []))
    .sort((a, b) => a - b);

/**
 * From an encounter, let the ice's trace come up, the Corp adding 0
 * (CR 10.8.6c), to where the Runner may spend credits on link (CR 10.8.6d),
 * or to the end of the encounter when that never comes.
 */
function toLinkSpend(s: GameState): GameState {
  const over = (x: GameState) => x.run?.phase !== "encounter_ice";
  const boost = (a: Action) => a.type === "boost_trace" && a.credits === 0;
  s = walk(s, (x) => over(x) || offered(x, boost) || linkSpends(x).length > 0);
  if (offered(s, boost)) s = step(s, { type: "boost_trace", credits: 0 });
  return walk(s, (x) => over(x) || linkSpends(x).length > 0);
}

const upTo = (n: number) => Array.from({ length: n + 1 }, (_, i) => i);

// ---------------------------------------------------------------------------
// 1. The additional cost to steal
// ---------------------------------------------------------------------------

describe("the additional cost to steal an agenda is paid from every place the Runner may spend from (CR 1.10.3c, 1.16.10b)", () => {
  /** NAPD Contract accessed in HQ; Ghost Runner, if `ghost`, holds 3. */
  function accessNapd(pool: number, ghost: boolean): GameState {
    let s = runnerAction(
      { hq: ["napd-contract"], grip: ["ghost-runner"] },
      { runner: 5 },
    );
    if (ghost) s = runnerInstall(s, GHOST);
    s = withNumbers(toRunnerAction(s), { runner: pool });
    return runToAccess(s, "hq", NAPD);
  }

  it.skip("1 credit in the pool and 3 on Ghost Runner pay the 4 to steal NAPD Contract (filed, area 15, CR 1.10.4c)", () => {
    let s = accessNapd(1, true);
    expect(s.runner.credits).toBe(1);
    expect(s.cards[GHOST]!.hostedCredits).toBe(3);
    expect(maySteal(s, NAPD), "NAPD Contract may be stolen").toBe(true);
    s = step(s, { type: "steal_agenda", cardId: NAPD });
    expect(s.runner.credits).toBe(0);
    expect(s.runner.discardPile, "Ghost Runner is empty").toContain(GHOST);
  });

  it("control: with 1 credit and no Ghost Runner, NAPD Contract may not be stolen (CR 1.16.1)", () => {
    expect(maySteal(accessNapd(1, false), NAPD)).toBe(false);
  });

  it("control: 4 credits in the pool pay the 4 to steal NAPD Contract (CR 1.16.10b)", () => {
    const s = accessNapd(4, false);
    expect(maySteal(s, NAPD)).toBe(true);
    expect(step(s, { type: "steal_agenda", cardId: NAPD }).runner.credits).toBe(
      0,
    );
  });

  it.skip("with an empty pool, 4 of the 5 credits on Overclock pay the 4 to steal NAPD Contract (filed, area 15, CR 1.10.4c)", () => {
    let s = runnerAction(
      { hq: ["napd-contract"], grip: ["overclock"] },
      { runner: 1 },
    );
    s = act(s, { type: "play_event", cardId: "overclock-1", serverId: "hq" });
    s = walk(s, (x) => !x.run || x.run.accessingCardId === NAPD, {
      answer: () => undefined,
    });
    expect(s.run?.accessingCardId).toBe(NAPD);
    expect(s.runner.credits).toBe(0);
    expect(maySteal(s, NAPD), "NAPD Contract may be stolen").toBe(true);
  });

  /** Bellona accessed in HQ. */
  const accessBellona = (n: Numbers) =>
    runToAccess(runnerAction({ hq: ["bellona"] }, n), "hq", BELLONA);

  it.skip("3 credits in the pool and 2 in the bad publicity fund pay the 5 to steal Bellona (filed, area 15, CR 10.6.2)", () => {
    let s = accessBellona({ runner: 3, badPublicity: 2 });
    expect([s.runner.credits, s.badPublicityFund]).toEqual([3, 2]);
    expect(maySteal(s, BELLONA), "Bellona may be stolen").toBe(true);
    s = step(s, { type: "steal_agenda", cardId: BELLONA });
    expect(s.runner.credits).toBe(0);
  });

  it("control: 3 credits in the pool and 1 in the bad publicity fund do not pay for Bellona (CR 1.16.1)", () => {
    expect(
      maySteal(accessBellona({ runner: 3, badPublicity: 1 }), BELLONA),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 2. "Unless the Runner pays" and payments asked for by ice and upgrades
// ---------------------------------------------------------------------------

describe("the bad publicity fund pays what ice and upgrades ask for during a run (CR 10.6.2, 1.16.11b)", () => {
  /** `ice` protects HQ. */
  const behind = (ice: string, n: Numbers) =>
    runnerAction({ hq: [ice] }, n, (s) =>
      corpInstall(s, `${ice}-1`, { ice: "hq" }),
    );

  it.skip("with an empty pool and 1 bad publicity, the Runner may pay 1 for Pop-up Window's subroutine and run on (filed, area 15)", () => {
    let s = behind("pop-up-window", { runner: 0, badPublicity: 1 });
    s = runTo(s, "hq", ["pop-up-window-1"]);
    const pay = optionWith(s, "Pay 1");
    expect(pay, `an option to pay 1, among: ${labels(s)}`).toBeDefined();
    s = step(s, { type: "choose_option", optionId: pay! });
    expect(s.run, "the run goes on").not.toBeNull();
    expect([s.runner.credits, s.badPublicityFund]).toEqual([0, 0]);
  });

  it("control: with 1 credit in the pool and no bad publicity, the Runner may pay 1 for Pop-up Window's subroutine (CR 1.10.3c)", () => {
    let s = behind("pop-up-window", { runner: 1 });
    s = runTo(s, "hq", ["pop-up-window-1"]);
    s = step(s, {
      type: "choose_option",
      optionId: optionWith(s, "Pay 1")!,
    });
    expect(s.run).not.toBeNull();
    expect(s.runner.credits).toBe(0);
  });

  /** Encounter Tollbooth: to the encounter's paid ability window, or the run's end. */
  const tollbooth = (n: Numbers) =>
    runTo(
      behind("tollbooth", n),
      "hq",
      ["tollbooth-1"],
      (x) =>
        x.run?.phase === "encounter_ice" &&
        offered(x, (a) => a.type === "pass_window"),
    );

  it.skip("with an empty pool and 3 bad publicity, the Runner pays Tollbooth's 3 from the fund and the run goes on (filed, area 15)", () => {
    const s = tollbooth({ runner: 0, badPublicity: 3 });
    expect(s.run, "the run goes on").not.toBeNull();
    expect([s.runner.credits, s.badPublicityFund]).toEqual([0, 0]);
  });

  it("control: 3 credits in the pool pay Tollbooth's 3 and the run goes on (CR 1.10.3c)", () => {
    const s = tollbooth({ runner: 3 });
    expect(s.run).not.toBeNull();
    expect(s.runner.credits).toBe(0);
  });

  it("control: with an empty pool and 2 bad publicity, Tollbooth's 3 cannot be paid and the run ends (CR 1.16.1)", () => {
    expect(tollbooth({ runner: 0, badPublicity: 2 }).run).toBeNull();
  });

  /** Approach HQ, with Manegarm Skunkworks rezzed in its root. */
  const manegarm = (n: Numbers) =>
    runTo(
      runnerAction({ hq: ["manegarm-skunkworks"] }, n, (s) =>
        rez(
          corpInstall(s, "manegarm-skunkworks-1", { root: "hq" }),
          "manegarm-skunkworks-1",
        ),
      ),
      "hq",
      [],
    );

  it.skip("3 credits in the pool and 2 in the fund pay the 5 for Manegarm Skunkworks (filed, area 15)", () => {
    let s = manegarm({ runner: 3, badPublicity: 2 });
    const pay = optionWith(s, "5¢");
    expect(pay, `an option to pay 5, among: ${labels(s)}`).toBeDefined();
    s = step(s, { type: "choose_option", optionId: pay! });
    expect(s.run, "the run goes on").not.toBeNull();
    expect([s.runner.credits, s.badPublicityFund]).toEqual([0, 0]);
  });

  it("control: 5 credits in the pool pay the 5 for Manegarm Skunkworks (CR 1.10.3c)", () => {
    let s = manegarm({ runner: 5 });
    s = step(s, { type: "choose_option", optionId: optionWith(s, "5¢")! });
    expect(s.run).not.toBeNull();
    expect(s.runner.credits).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 3 and 4. RSVP
// ---------------------------------------------------------------------------

describe("after RSVP's subroutine the Runner cannot spend credits for the rest of the run (CR 1.2.1)", () => {
  /** `target` alone in a remote behind RSVP, accessed with 10 credits. */
  function accessBehindRsvp(target: string, rsvp: boolean): GameState {
    const s = runnerAction({ hq: ["rsvp", target] }, { runner: 10 }, (c) => {
      c = corpInstall(c, `${target}-1`, "new");
      return corpInstall(c, "rsvp-1", { ice: serverOf(c, `${target}-1`) });
    });
    return runToAccess(s, serverOf(s, `${target}-1`), `${target}-1`, {
      rez: rsvp ? ["rsvp-1"] : [],
    });
  }

  it.skip("the Runner may not pay PAD Campaign's trash cost of 4 with 10 credits (filed, area 15, CR 1.10.3c, 1.16.1)", () => {
    const s = accessBehindRsvp("pad-campaign", true);
    expect(s.runner.credits).toBe(10);
    expect(mayTrash(s, PAD), "PAD Campaign may be trashed").toBe(false);
  });

  it("control: with RSVP not rezzed, the Runner may pay PAD Campaign's trash cost (CR 1.16.1)", () => {
    expect(mayTrash(accessBehindRsvp("pad-campaign", false), PAD)).toBe(true);
  });

  it.skip("the Runner may not pay the 4 to steal NAPD Contract with 10 credits (filed, area 15, CR 1.10.3c, 1.16.10b)", () => {
    const s = accessBehindRsvp("napd-contract", true);
    expect(s.runner.credits).toBe(10);
    expect(maySteal(s, NAPD), "NAPD Contract may be stolen").toBe(false);
  });

  it("control: with RSVP not rezzed, the Runner may pay the 4 to steal NAPD Contract (CR 1.16.10b)", () => {
    expect(maySteal(accessBehindRsvp("napd-contract", false), NAPD)).toBe(true);
  });

  /** Caprice Nisei rezzed in HQ's root behind RSVP; run HQ to her psi game. */
  function caprice(rsvp: boolean): GameState {
    const s = runnerAction(
      { hq: ["rsvp", "caprice-nisei"] },
      { runner: 10 },
      (c) => {
        c = corpInstall(c, "caprice-nisei-1", { root: "hq" });
        c = corpInstall(c, "rsvp-1", { ice: "hq" });
        return rez(c, "caprice-nisei-1");
      },
    );
    return runTo(s, "hq", rsvp ? ["rsvp-1"] : [], (x) => bids(x).length > 0);
  }

  it("the Runner may bid only 0 in Caprice Nisei's psi game (CR 10.14.3)", () => {
    expect(bids(caprice(true))).toEqual([0]);
  });

  it("control: with RSVP not rezzed, the Runner may bid 0, 1 or 2 (CR 10.14.3)", () => {
    expect(bids(caprice(false))).toEqual([0, 1, 2]);
  });

  /** Hunter's trace behind RSVP, where the Runner may spend on link. */
  function hunterTrace(rsvp: boolean): GameState {
    let s = runnerAction({ hq: ["rsvp", "hunter"] }, { runner: 10 }, (c) => {
      c = corpInstall(c, "hunter-1", { ice: "hq" });
      return corpInstall(c, "rsvp-1", { ice: "hq" });
    });
    // Hunter is the inner of the two ice.
    s = startRun(s, "hq", "encounter_ice", 1, {
      rez: rsvp ? ["hunter-1", "rsvp-1"] : ["hunter-1"],
    });
    return toLinkSpend(s);
  }

  it.skip("the Runner may spend nothing on Hunter's trace, where 10 credits would otherwise all be spendable (filed, area 11, CR 10.8.6d)", () => {
    expect(
      linkSpends(hunterTrace(false)),
      "without RSVP, spends offered on link",
    ).toEqual(upTo(10));
    expect(
      linkSpends(hunterTrace(true)).filter((n) => n > 0),
      "after RSVP, spends above 0 offered on link",
    ).toEqual([]);
  });
});

describe("RSVP stops spending, not losing (CR 1.10.3b, 1.10.3c)", () => {
  /** Encounter RSVP, then Whitespace, on HQ; both ice resolve all subroutines. */
  function whitespace(rsvp: boolean, runner: number): GameState {
    const s = runnerAction({ hq: ["rsvp", "whitespace"] }, { runner }, (c) => {
      c = corpInstall(c, "whitespace-1", { ice: "hq" });
      return corpInstall(c, "rsvp-1", { ice: "hq" });
    });
    return runTo(s, "hq", rsvp ? ["rsvp-1", "whitespace-1"] : ["whitespace-1"]);
  }

  it.skip("after RSVP, Whitespace's first subroutine still makes a Runner with 5 credits lose 3 (filed, area 15)", () => {
    expect(whitespace(true, 5).runner.credits).toBe(2);
  });

  it("control: with RSVP not rezzed, Whitespace makes a Runner with 5 credits lose 3 (CR 1.10.3b)", () => {
    expect(whitespace(false, 5).runner.credits).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// 5. Aircheck
// ---------------------------------------------------------------------------

describe("while Aircheck is active its hosted credits pay, and the pool is neither spent nor lost (CR 1.2.1, 1.10.4c)", () => {
  /** `ice` protects HQ and Corroder is installed; play Aircheck on HQ, leaving 5 in the pool. */
  function aircheck(ice: string, extraHq: readonly string[] = []): GameState {
    let s = runnerAction(
      { hq: [ice, ...extraHq], grip: ["aircheck", "corroder"] },
      { runner: 5 },
      (c) => corpInstall(c, `${ice}-1`, { ice: "hq" }),
    );
    s = runnerInstall(s, "corroder-1");
    s = withNumbers(toRunnerAction(s), { runner: 6 });
    s = act(s, { type: "play_event", cardId: "aircheck-1", serverId: "hq" });
    expect(s.runner.credits).toBe(5);
    expect(s.run?.eventCredits, "credits on Aircheck").toBe(4);
    return s;
  }

  const breakIceWall = (a: Action) =>
    a.type === "break_subroutine" && a.breakerId === "corroder-1";

  it.skip("paying 1 for Pop-up Window's subroutine takes 1 from Aircheck and none from the pool (filed, area 15)", () => {
    let s = walk(
      aircheck("pop-up-window"),
      (x) => !x.run || !!x.pendingChoice,
      { rez: ["pop-up-window-1"] },
    );
    const pay = optionWith(s, "Pay 1");
    expect(pay, `an option to pay 1, among: ${labels(s)}`).toBeDefined();
    s = step(s, { type: "choose_option", optionId: pay! });
    expect(s.runner.credits, "the pool").toBe(5);
    expect(s.run?.eventCredits, "credits on Aircheck").toBe(3);
  });

  it("control: Corroder's 1-credit break takes 1 from Aircheck and none from the pool", () => {
    let s = walk(aircheck("ice-wall"), (x) => offered(x, breakIceWall), {
      rez: ["ice-wall-1"],
    });
    s = step(s, legalActions(s).find(breakIceWall)!);
    expect(s.runner.credits, "the pool").toBe(5);
    expect(s.run?.eventCredits, "credits on Aircheck").toBe(3);
  });

  /** PAD Campaign accessed in HQ during Aircheck's run, `spent` of its credits used on Corroder. */
  function accessPad(spent: 0 | 1): GameState {
    let s = aircheck("ice-wall", ["pad-campaign"]);
    if (spent) {
      s = walk(s, (x) => offered(x, breakIceWall), { rez: ["ice-wall-1"] });
      s = step(s, legalActions(s).find(breakIceWall)!);
    }
    s = walk(s, (x) => !x.run || x.run.accessingCardId === PAD);
    expect(s.run?.accessingCardId).toBe(PAD);
    expect(s.run?.eventCredits, "credits on Aircheck").toBe(4 - spent);
    return s;
  }

  it.skip("with 3 credits left on Aircheck and 5 in the pool, PAD Campaign's trash cost of 4 cannot be paid (filed, area 15, CR 1.16.1)", () => {
    expect(mayTrash(accessPad(1), PAD), "PAD Campaign may be trashed").toBe(
      false,
    );
  });

  it("control: with 4 credits on Aircheck, PAD Campaign's trash cost of 4 is paid and the pool stays at 5", () => {
    let s = accessPad(0);
    expect(mayTrash(s, PAD)).toBe(true);
    s = step(s, { type: "trash_accessed", cardId: PAD });
    expect(s.runner.credits).toBe(5);
    expect(s.corp.discardPile).toContain(PAD);
  });

  it("Whitespace's first subroutine takes nothing from the pool (CR 1.10.3b)", () => {
    const s = walk(aircheck("whitespace"), (x) => !x.run, {
      rez: ["whitespace-1"],
    });
    expect(s.runner.credits).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// 6. Psi games and traces
// ---------------------------------------------------------------------------

describe("the bad publicity fund pays psi bids and link spends during a run (CR 10.6.2, 10.14.3, 10.8.6d)", () => {
  /** Caprice Nisei rezzed in HQ's root behind an unrezzed Ice Wall; run HQ to her psi game. */
  function caprice(n: Numbers): GameState {
    const s = runnerAction({ hq: ["ice-wall", "caprice-nisei"] }, n, (c) => {
      c = corpInstall(c, "caprice-nisei-1", { root: "hq" });
      c = corpInstall(c, "ice-wall-1", { ice: "hq" });
      return rez(c, "caprice-nisei-1");
    });
    return runTo(s, "hq", [], (x) => bids(x).length > 0);
  }

  it.skip("with an empty pool and 2 bad publicity, the Runner may bid 0, 1 or 2 in Caprice Nisei's psi game, and a bid of 2 is paid from the fund (filed, area 15, CR 10.14.4b, 10.14.4c)", () => {
    let s = caprice({ runner: 0, badPublicity: 2 });
    expect(s.badPublicityFund).toBe(2);
    expect(bids(s), "bids offered").toEqual([0, 1, 2]);
    s = step(s, { type: "psi_runner_bid", amount: 2 });
    // The same bid keeps the run, and so the fund, going.
    s = step(s, { type: "psi_corp_bid", amount: 2 });
    expect([s.runner.credits, s.badPublicityFund]).toEqual([0, 0]);
  });

  it("control: with 2 credits in the pool and no bad publicity, the Runner may bid 0, 1 or 2, and a bid of 2 is paid from the pool (CR 10.14.4c)", () => {
    let s = caprice({ runner: 2 });
    expect(bids(s)).toEqual([0, 1, 2]);
    s = step(s, { type: "psi_runner_bid", amount: 2 });
    s = step(s, { type: "psi_corp_bid", amount: 2 });
    expect(s.runner.credits).toBe(0);
  });

  it("control: with an empty pool and no bad publicity, the Runner may bid only 0 (CR 10.14.3)", () => {
    expect(bids(caprice({ runner: 0 }))).toEqual([0]);
  });

  /** Turnpike's trace, at the Runner's spend, after its encounter took 1 credit. */
  function turnpike(n: Numbers): GameState {
    const s = runnerAction({ hq: ["turnpike"] }, n, (c) =>
      corpInstall(c, "turnpike-1", { ice: "hq" }),
    );
    return toLinkSpend(
      startRun(s, "hq", "encounter_ice", 0, { rez: ["turnpike-1"] }),
    );
  }

  it.skip("with 3 credits in the pool and 3 in the fund, the Runner may spend up to 6 on Turnpike's Trace[5], and 6 beats it with no tag (filed, area 11, CR 10.8.4)", () => {
    // 4 before the encounter: Turnpike makes the Runner lose 1.
    let s = turnpike({ runner: 4, badPublicity: 3 });
    expect([s.runner.credits, s.badPublicityFund]).toEqual([3, 3]);
    expect(linkSpends(s), "spends offered on link").toEqual(upTo(6));
    s = step(s, { type: "spend_link", amount: 6 });
    s = walk(s, (x) => x.run?.phase !== "encounter_ice");
    expect([s.runner.credits, s.badPublicityFund]).toEqual([0, 0]);
    expect(s.runner.tags).toBe(0);
  });

  it.skip("with 3 credits in the pool and no bad publicity, the Runner may spend up to 3 on Turnpike's trace (filed, area 11, CR 10.8.6d)", () => {
    expect(linkSpends(turnpike({ runner: 4 })), "spends offered").toEqual(
      upTo(3),
    );
  });
});
