/**
 * Which credits pay for what, part 2: GameNET and credits spent because of a
 * Corp card, installing during a run, credits limited to one use (CR 1.10.4b),
 * costs that cannot be paid in full (CR 1.16.1), Ixodidae and paying against
 * losing (CR 1.10.3), and costs of X credits (CR 1.16.2c).
 * Part 1 is area-15-credits-pay-1.test.ts.
 *
 * Expected values come from the CR (v26.03) and the printed card text only.
 * Every position is played with the game builder (tests/helpers/game.ts).
 * Only the players' credits and the Corp's bad publicity are set directly,
 * on the Runner's action phase: how they got there is not what is tested.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runToAccess,
  runnerInstall,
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

const CLOAK = "cloak-1";
const CORRODER = "corroder-1";
const FLAME_OUT = "flame-out-1";
const SMC = "self-modifying-code-1";
const GORDIAN = "gordian-blade-1";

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

/**
 * The Corp's first turn does `build`; the Runner's installs `rig` with credits
 * enough for it; then the Runner's next action, with `numbers`.
 */
function runnerAction(
  cards: NewGameOptions,
  numbers: Numbers,
  build: (s: GameState) => GameState = (s) => s,
  rig: readonly string[] = [],
): GameState {
  let s = build(withNumbers(newGame(cards), { corp: 40 }));
  s = withNumbers(toRunnerAction(endTurn(s)), { runner: 30 });
  for (const id of rig) s = runnerInstall(s, id);
  return withNumbers(toRunnerAction(s), { corp: 10, ...numbers });
}

/** `ice` protects HQ and `rig` is installed; encounter it with `numbers`. */
function encounter(
  ice: string,
  rig: readonly string[],
  numbers: Numbers,
  more: NewGameOptions = {},
): GameState {
  const s = runnerAction(
    { ...more, hq: [ice], grip: rig },
    numbers,
    (c) => corpInstall(c, `${ice}-1`, { ice: "hq" }),
    rig.map((c) => `${c}-1`),
  );
  return startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
}

const offered = (s: GameState, match: (a: Action) => boolean) =>
  legalActions(s).some(match);
const mayUse = (s: GameState, cardId: string, abilityId: string) =>
  offered(
    s,
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === cardId &&
      a.abilityId === abilityId,
  );
const breakWith = (breakerId: string): Action => ({
  type: "break_subroutine",
  breakerId,
  subIndex: 0,
});

/** The id of the open choice's option whose label holds `text`. */
const optionWith = (s: GameState, text: string) =>
  s.pendingChoice?.options.find((o) => o.label.includes(text))?.id;

/** The labels of the open choice, for a failure's message. */
const labels = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.label).join(" | ");

// ---------------------------------------------------------------------------
// 7. GameNET
// ---------------------------------------------------------------------------

describe("GameNET: the Corp gains 1 when a Corp card's ability makes the Runner spend credits during a run (CR 1.2.1, 1.10.3c)", () => {
  const corpIdentity = "gamenet-where-dreams-are-real";

  it.skip("stealing Bellona for 5 gains the Corp 1 (filed, area 15, CR 1.16.10b)", () => {
    const s = runToAccess(
      runnerAction({ hq: ["bellona"], corpIdentity }, { runner: 5 }),
      "hq",
      "bellona-1",
    );
    const after = step(s, { type: "steal_agenda", cardId: "bellona-1" });
    expect(after.runner.credits).toBe(0);
    expect(after.corp.credits - s.corp.credits, "the Corp's gain").toBe(1);
  });

  it("control: accessing Bellona without paying gains the Corp nothing", () => {
    const s = runToAccess(
      runnerAction({ hq: ["bellona"], corpIdentity }, { runner: 5 }),
      "hq",
      "bellona-1",
    );
    const after = step(s, { type: "finish_access" });
    expect(after.runner.credits).toBe(5);
    expect(after.corp.credits - s.corp.credits).toBe(0);
  });

  /** The Runner's bid in Caprice Nisei's psi game, the Corp bidding 0: the Corp's gain. */
  function capriceBid(amount: 0 | 1): number {
    let s = runnerAction(
      { hq: ["ice-wall", "caprice-nisei"], corpIdentity },
      { runner: 5 },
      (c) => {
        c = corpInstall(c, "caprice-nisei-1", { root: "hq" });
        c = corpInstall(c, "ice-wall-1", { ice: "hq" });
        return rez(c, "caprice-nisei-1");
      },
    );
    s = walk(step(s, { type: "basic_run", serverId: "hq" }), (x) =>
      offered(x, (a) => a.type === "psi_runner_bid"),
    );
    const before = s.corp.credits;
    s = step(s, { type: "psi_runner_bid", amount });
    s = step(s, { type: "psi_corp_bid", amount: 0 });
    expect(s.runner.credits).toBe(5 - amount);
    return s.corp.credits - before;
  }

  it.skip("a bid of 1 in Caprice Nisei's psi game gains the Corp 1 (filed, area 15, CR 10.14.4c)", () => {
    expect(capriceBid(1), "the Corp's gain").toBe(1);
  });

  it("control: a bid of 0 in Caprice Nisei's psi game gains the Corp nothing", () => {
    expect(capriceBid(0)).toBe(0);
  });

  it.skip("2 credits spent on link against Hunter's trace gain the Corp 1 (filed, area 11, CR 10.8.6d)", () => {
    let s = encounter("hunter", [], { runner: 5 }, { corpIdentity });
    const over = (x: GameState) => x.run?.phase !== "encounter_ice";
    const boost: Action = { type: "boost_trace", credits: 0 };
    const spend: Action = { type: "spend_link", amount: 2 };
    const lists = (x: GameState, action: Action) =>
      offered(x, (a) => JSON.stringify(a) === JSON.stringify(action));
    const before = s.corp.credits;
    s = walk(s, (x) => over(x) || lists(x, boost) || lists(x, spend));
    if (lists(s, boost)) s = step(s, boost);
    s = walk(s, (x) => over(x) || lists(x, spend));
    expect(lists(s, spend), "the Runner may spend 2 on link").toBe(true);
    s = step(s, spend);
    s = walk(s, over);
    expect(s.runner.credits).toBe(3);
    expect(s.corp.credits - before, "the Corp's gain").toBe(1);
  });

  it("control: Whitespace's first subroutine, which makes the Runner lose 3, gains the Corp 1 (CR 1.10.3b)", () => {
    const s = encounter("whitespace", [], { runner: 10 }, { corpIdentity });
    const after = walk(s, (x) => x.run?.phase !== "encounter_ice");
    expect(after.runner.credits).toBe(7);
    expect(after.corp.credits - s.corp.credits).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 8. Installing during a run
// ---------------------------------------------------------------------------

describe("the bad publicity fund pays an install cost during a run (CR 10.6.2)", () => {
  /** Use Self-modifying Code while encountering Ice Wall, Gordian Blade in the stack. */
  const search = (n: Numbers) =>
    step(
      encounter("ice-wall", ["self-modifying-code"], n, {
        stack: ["sure-gamble", "gordian-blade"],
      }),
      { type: "use_paid_ability", cardId: SMC, abilityId: "smc-search" },
    );

  it.skip("with 2 credits left in the pool and 2 in the fund, Self-modifying Code can install Gordian Blade for 4, taking both to 0 (filed, area 15)", () => {
    let s = search({ runner: 4, badPublicity: 2 });
    expect(s.runner.credits + s.badPublicityFund).toBe(4);
    const install = optionWith(s, "Gordian Blade");
    expect(
      install,
      `an option to install Gordian Blade, among: ${labels(s)}`,
    ).toBeDefined();
    s = step(s, { type: "choose_option", optionId: install! });
    expect(s.cards[GORDIAN]!.zone).toBe("runner:installed");
    expect([s.runner.credits, s.badPublicityFund]).toEqual([0, 0]);
  });

  it("control: with 4 credits left in the pool, Self-modifying Code can install Gordian Blade for 4 (CR 1.10.3c)", () => {
    let s = search({ runner: 6 });
    s = step(s, {
      type: "choose_option",
      optionId: optionWith(s, "Gordian Blade")!,
    });
    expect(s.cards[GORDIAN]!.zone).toBe("runner:installed");
    expect(s.runner.credits).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 9. No cost is paid with credits that are not there
// ---------------------------------------------------------------------------

describe("a recurring credit for one type of icebreaker does not pay for another type (CR 1.10.4b, 1.16.1)", () => {
  for (const { source, use, breaker, ice, pump } of [
    {
      source: "silencer",
      use: "killers",
      breaker: "corroder",
      ice: "ice-wall",
      pump: "corroder-pump",
    },
    {
      source: "lockpick",
      use: "decoders",
      breaker: "corroder",
      ice: "ice-wall",
      pump: "corroder-pump",
    },
    {
      source: "dyson-fractal-generator",
      use: "fracters",
      breaker: "gordian-blade",
      ice: "quandary",
      pump: "gordian-pump",
    },
  ]) {
    const at = (runner: number) =>
      encounter(ice, [source, breaker], { runner });

    it.skip(`with an empty pool, ${source}'s credit for ${use} does not pay the 1 for ${breaker} to break a subroutine (filed, area 15)`, () => {
      const s = at(0);
      expect(s.cards[`${source}-1`]!.recurringCredits).toBe(1);
      const r = applyAction(s, breakWith(`${breaker}-1`));
      expect(
        r.ok,
        `the break is allowed, leaving ${r.ok ? r.state.runner.credits : 0} in the pool`,
      ).toBe(false);
    });

    it.skip(`with an empty pool, ${source}'s credit for ${use} does not pay the 1 for ${breaker}'s strength ability (filed, area 15)`, () => {
      expect(mayUse(at(0), `${breaker}-1`, pump), "it may be used").toBe(false);
    });

    it(`control: 1 credit in the pool pays for ${breaker} to break, and ${source} keeps its credit`, () => {
      const s = step(at(1), breakWith(`${breaker}-1`));
      expect(s.runner.credits).toBe(0);
      expect(s.cards[`${source}-1`]!.recurringCredits).toBe(1);
    });
  }
});

describe("a recurring credit for one type of icebreaker pays for that type (CR 1.10.4b)", () => {
  for (const { source, breaker, ice } of [
    { source: "silencer", breaker: "mimic", ice: "rototurret" },
    { source: "lockpick", breaker: "gordian-blade", ice: "quandary" },
    { source: "dyson-fractal-generator", breaker: "corroder", ice: "ice-wall" },
  ]) {
    it.skip(`with an empty pool, ${source}'s credit pays the 1 for ${breaker} to break a subroutine (filed, area 15)`, () => {
      let s = encounter(ice, [source, breaker], { runner: 0 });
      s = step(s, breakWith(`${breaker}-1`));
      expect(s.runner.credits, "the pool").toBe(0);
      expect(
        s.cards[`${source}-1`]!.recurringCredits ?? 0,
        `credits on ${source}`,
      ).toBe(0);
    });
  }
});

describe("one cost is paid from several places at once (CR 1.10.3c, 1.10.4c)", () => {
  it.skip("in an Overclock run with an empty pool, Houdini's 2-credit ability takes 1 from Cloak and 1 from Overclock (filed, area 15)", () => {
    let s = runnerAction(
      { hq: ["quandary"], grip: ["houdini", "cloak", "overclock"] },
      { runner: 1 },
      (c) => corpInstall(c, "quandary-1", { ice: "hq" }),
      ["houdini-1", CLOAK],
    );
    s = act(s, { type: "play_event", cardId: "overclock-1", serverId: "hq" });
    s = walk(s, (x) => mayUse(x, "houdini-1", "houdini-pump"), {
      rez: ["quandary-1"],
    });
    expect([s.runner.credits, s.run?.eventCredits]).toEqual([0, 5]);
    expect(s.cards[CLOAK]!.recurringCredits).toBe(1);
    s = step(s, {
      type: "use_paid_ability",
      cardId: "houdini-1",
      abilityId: "houdini-pump",
    });
    expect({
      pool: s.runner.credits,
      cloak: s.cards[CLOAK]!.recurringCredits ?? 0,
      overclock: s.run?.eventCredits,
    }).toEqual({ pool: 0, cloak: 0, overclock: 4 });
  });

  it("control: with 1 credit in the pool, Houdini's 2-credit ability takes 1 from Cloak and 1 from the pool", () => {
    const s = step(encounter("quandary", ["houdini", "cloak"], { runner: 1 }), {
      type: "use_paid_ability",
      cardId: "houdini-1",
      abilityId: "houdini-pump",
    });
    expect(s.runner.credits).toBe(0);
    expect(s.cards[CLOAK]!.recurringCredits ?? 0).toBe(0);
  });
});

describe("Flame-out's credits pay for using the program it hosts (CR 1.10.4b)", () => {
  /** Corroder installed on Flame-out, or beside it; encounter Ice Wall with an empty pool. */
  function flameOut(hosted: boolean): GameState {
    let s = runnerAction(
      { hq: ["ice-wall"], grip: ["flame-out", "corroder"] },
      { runner: 30 },
      (c) => corpInstall(c, "ice-wall-1", { ice: "hq" }),
      [FLAME_OUT],
    );
    s = hosted
      ? act(s, {
          type: "basic_install",
          cardId: CORRODER,
          destination: { kind: "host_card", hostId: FLAME_OUT },
        })
      : runnerInstall(s, CORRODER);
    s = withNumbers(toRunnerAction(s), { runner: 0 });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(s.cards[FLAME_OUT]!.hostedCredits).toBe(9);
    return s;
  }

  it.skip("with an empty pool, 1 credit from Flame-out pays for hosted Corroder to break a subroutine (filed, area 15)", () => {
    const r = applyAction(flameOut(true), breakWith(CORRODER));
    expect(r.ok, r.ok ? "" : `the break is refused: ${r.error}`).toBe(true);
    if (!r.ok) return;
    expect(r.state.runner.credits).toBe(0);
    expect(r.state.cards[FLAME_OUT]!.hostedCredits).toBe(8);
  });

  it.skip("with an empty pool, 1 credit from Flame-out pays for hosted Corroder's strength ability (filed, area 15)", () => {
    let s = flameOut(true);
    expect(mayUse(s, CORRODER, "corroder-pump"), "it may be used").toBe(true);
    s = step(s, {
      type: "use_paid_ability",
      cardId: CORRODER,
      abilityId: "corroder-pump",
    });
    expect(s.runner.credits).toBe(0);
    expect(s.cards[FLAME_OUT]!.hostedCredits).toBe(8);
  });

  it("control: with Corroder not hosted on Flame-out, its credits do not pay for Corroder (CR 1.16.1)", () => {
    const s = flameOut(false);
    expect(applyAction(s, breakWith(CORRODER)).ok).toBe(false);
    expect(mayUse(s, CORRODER, "corroder-pump")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 10. Cloak's credit is only for using icebreakers
// ---------------------------------------------------------------------------

describe("Cloak's credit pays only for using icebreakers (CR 1.10.4b, 1.16.1)", () => {
  const smc = (runner: number) =>
    encounter("ice-wall", ["cloak", "self-modifying-code"], { runner });

  it.skip("with 1 credit in the pool, Self-modifying Code's 2-credit ability may not be used (filed, area 15)", () => {
    const s = smc(1);
    expect(s.cards[CLOAK]!.recurringCredits).toBe(1);
    expect(mayUse(s, SMC, "smc-search"), "it may be used").toBe(false);
  });

  it.skip("with 2 credits in the pool, Self-modifying Code's ability takes both, and Cloak keeps its credit (filed, area 15)", () => {
    const s = step(smc(2), {
      type: "use_paid_ability",
      cardId: SMC,
      abilityId: "smc-search",
    });
    expect(s.runner.credits, "the pool").toBe(0);
    expect(s.cards[CLOAK]!.recurringCredits, "credits on Cloak").toBe(1);
  });

  /**
   * Mu Safecracker and `stealth` installed; a successful run on HQ with 5 in
   * the pool. Stops where Mu Safecracker offers its payment, or at the end of
   * the run when it never does.
   */
  function safecracker(stealth: string): GameState {
    const s = runnerAction(
      { hq: ["hedge-fund", "hedge-fund"], grip: [stealth, "mu-safecracker"] },
      { runner: 5 },
      undefined,
      [`${stealth}-1`, "mu-safecracker-1"],
    );
    return walk(
      step(s, { type: "basic_run", serverId: "hq" }),
      (x) => !x.run || optionWith(x, "Pay 1") !== undefined,
      {
        answer: (x) =>
          optionWith(x, "Mu Safecracker") ??
          optionWith(x, "Decline") ??
          x.pendingChoice?.options[0]?.id,
      },
    );
  }

  it.skip("with Cloak the only stealth card, Mu Safecracker's 1 credit from a stealth card cannot be paid: Mu Safecracker is not an icebreaker (filed, area 15)", () => {
    const s = safecracker("cloak");
    expect(optionWith(s, "Pay 1"), `offered: ${labels(s)}`).toBeUndefined();
  });

  it("control: Ghost Runner, a stealth card whose credits are for anything during a run, pays Mu Safecracker's 1 (CR 1.10.4c)", () => {
    let s = safecracker("ghost-runner");
    s = step(s, { type: "choose_option", optionId: optionWith(s, "Pay 1")! });
    expect(s.runner.credits).toBe(5);
    expect(s.cards["ghost-runner-1"]!.hostedCredits).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// 11. Paying is not losing
// ---------------------------------------------------------------------------

describe("Ixodidae: the Runner gains 1 when the Corp loses credits, not when the Corp pays them (CR 1.10.3b, 1.10.3c)", () => {
  it.skip("the Corp paying 4 for Snare! gains the Runner nothing (filed, area 15)", () => {
    let s = runnerAction(
      {
        hq: ["snare"],
        // Cards enough to survive Snare!'s 3 net damage.
        grip: ["ixodidae", "sure-gamble", "sure-gamble", "sure-gamble"],
        stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
      },
      { runner: 4, corp: 5 },
      undefined,
      ["ixodidae-1"],
    );
    s = runToAccess(s, "hq", "snare-1");
    expect([s.runner.credits, s.corp.credits]).toEqual([4, 5]);
    s = step(s, { type: "choose_option", optionId: optionWith(s, "Pay 4")! });
    expect(s.corp.credits).toBe(1);
    expect(s.runner.credits).toBe(4);
  });

  it("control: Lamprey making the Corp lose 1 gains the Runner 1 (CR 1.10.3b)", () => {
    let s = runnerAction(
      { hq: ["hedge-fund"], grip: ["ixodidae", "lamprey"] },
      { runner: 4, corp: 5 },
      undefined,
      ["ixodidae-1", "lamprey-1"],
    );
    s = walk(step(s, { type: "basic_run", serverId: "hq" }), (x) => !x.run, {
      answer: (x) => x.pendingChoice?.options[0]?.id,
    });
    expect(s.corp.credits).toBe(4);
    expect(s.runner.credits).toBe(5);
  });

  it.skip("Vamp making the Corp lose 3 gains the Runner 1 (filed, area 15, CR 1.10.3b)", () => {
    let s = runnerAction(
      { hq: ["hedge-fund"], grip: ["ixodidae", "vamp"] },
      { runner: 5, corp: 5 },
      undefined,
      ["ixodidae-1"],
    );
    s = act(s, { type: "play_event", cardId: "vamp-1", serverId: "hq" });
    s = walk(s, (x) => !x.run, {
      answer: (x) =>
        optionWith(x, "spend 3") ?? x.pendingChoice?.options[0]?.id,
    });
    expect(s.corp.credits).toBe(2);
    // 5, less the 3 spent on Vamp, plus 1 from Ixodidae.
    expect(s.runner.credits).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// 13. A cost of X credits
// ---------------------------------------------------------------------------

describe("during a run X in a cost of X credits may count the bad publicity fund (CR 1.16.2c, 10.6.2)", () => {
  /** Use Paperclip's X-credit ability on Wall of Static, to the choice of X. */
  const paperclip = (n: Numbers) =>
    step(encounter("wall-of-static", ["paperclip"], n), {
      type: "use_paid_ability",
      cardId: "paperclip-1",
      abilityId: "paperclip-x",
    });

  it.skip("with 3 credits in the pool and 2 in the fund, Paperclip's X may be 5, and all 5 are paid (filed, area 15)", () => {
    let s = paperclip({ runner: 3, badPublicity: 2 });
    expect([s.runner.credits, s.badPublicityFund]).toEqual([3, 2]);
    const five = optionWith(s, "Spend 5");
    expect(five, `an option to spend 5, among: ${labels(s)}`).toBeDefined();
    s = step(s, { type: "choose_option", optionId: five! });
    expect([s.runner.credits, s.badPublicityFund]).toEqual([0, 0]);
  });

  it("control: with 5 credits in the pool, Paperclip's X may be 5 but not 6 (CR 1.16.1)", () => {
    let s = paperclip({ runner: 5 });
    expect(optionWith(s, "Spend 6")).toBeUndefined();
    s = step(s, { type: "choose_option", optionId: optionWith(s, "Spend 5")! });
    expect(s.runner.credits).toBe(0);
  });
});
