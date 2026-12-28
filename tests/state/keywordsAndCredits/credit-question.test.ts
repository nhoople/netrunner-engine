/**
 * The question of which credits to pay with, while it is open and after it is
 * answered (CR 1.10.3c), and what may be paid with a card's credits at the
 * edges of what a player has (CR 1.16.1): Net Mercur, Recon Drone, Lampades,
 * Rime, Houdini, Overclock and Order of Sol.
 *
 * Every position is played with the game builder (tests/helpers/game.ts). Set
 * directly: a credit pool, the credits on a card, bad publicity and tags,
 * since how they got there is not what these tests are about.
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
import { spendCredits } from "../../../src/state/keywordsAndCredits/spendCredits.js";
import { creditSources } from "../../../src/state/keywordsAndCredits/creditSources.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  payFromCards,
  payWith,
  rez,
  runnerInstall,
  runToAccess,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The Runner's action phase with these cards installed, in order. */
function withInstalled(
  start: GameState,
  ids: readonly string[],
  credits: number,
): GameState {
  let s = toRunnerAction(start);
  s.runner.credits = 40;
  for (const id of ids) s = runnerInstall(toRunnerAction(s), `${id}-1`);
  s = toRunnerAction(s);
  s.runner.credits = credits;
  return s;
}

const labels = (s: GameState) => s.pendingChoice?.options.map((o) => o.label);

describe("While the Runner is choosing which credits to spend (CR 1.10.3c)", () => {
  const untag: Action = { type: "basic_remove_tag" };

  /** A tagged Runner with Net Mercur (1 credit on it), asked how to pay 2. */
  function asking(): {
    before: GameState;
    open: GameState;
    events: readonly unknown[];
  } {
    const before = withInstalled(
      newGame({ grip: ["net-mercur"] }),
      ["net-mercur"],
      5,
    );
    before.runner.tags = 1;
    before.cards["net-mercur-1"]!.hostedCredits = 1;
    before.viewEpoch = 7;
    const result = applyAction(before, untag);
    if (!result.ok) throw new Error(result.error);
    return { before, open: result.state, events: result.events };
  }

  it("nothing is paid yet, the card is named as the source and the view is new", () => {
    const { before, open, events } = asking();
    expect(labels(open)).toEqual(["0 from Net Mercur", "1 from Net Mercur"]);
    // No card is picked for this cost, and none is offered.
    expect(open.pendingCost).toMatchObject({
      sourceId: "net-mercur-1",
      payer: "runner",
      candidates: [],
      picked: [],
      hidden: false,
    });
    expect(open.runner).toEqual(before.runner);
    expect(open.viewEpoch).toBe(8);
    expect(events).toEqual([]);
  });

  it("only the numbers that pay the whole cost are offered (CR 1.16.1)", () => {
    const s = withInstalled(
      newGame({ grip: ["net-mercur"] }),
      ["net-mercur"],
      1,
    );
    s.runner.tags = 1;
    s.cards["net-mercur-1"]!.hostedCredits = 3;
    // 2 credits to remove a tag, and only 1 of them can come from the pool.
    const open = act(s, untag);
    expect(labels(open)).toEqual(["1 from Net Mercur", "2 from Net Mercur"]);
    const paid = payWith(open, 1);
    expect(paid.runner.credits).toBe(0);
    expect(paid.cards["net-mercur-1"]!.hostedCredits).toBe(2);
  });

  it("no other action can be taken, and no other answer given", () => {
    const { open } = asking();
    const refused = {
      ok: false,
      error: "Choose which credits to spend first.",
      events: [],
    };
    for (const action of [
      { type: "pass_window" },
      untag,
      { type: "choose_option", optionId: "credit-source:2" },
    ] as Action[]) {
      const result = applyAction(open, action);
      expect(result).toMatchObject(refused);
      expect(!result.ok && result.cites.map((c) => c.number)).toEqual([
        "1.10.3c",
      ]);
    }
  });

  it("if the action can no longer be taken, the game goes on from before it (CR 1.16.1)", () => {
    const { open } = asking();
    // Not reachable in play: nothing happens while the question is open. It
    // stands in for a later cost that these credits leave unpaid.
    open.runner.tags = 0;
    const result = applyAction(open, {
      type: "choose_option",
      optionId: "credit-source:1",
    });
    if (!result.ok) throw new Error(result.error);
    expect(result.events).toEqual([]);
    expect(result.state.pendingCost ?? null).toBeNull();
    expect(result.state.pendingChoice ?? null).toBeNull();
    expect(result.state.runner).toEqual(open.runner);
    expect(result.state.cards["net-mercur-1"]!.hostedCredits).toBe(1);
    expect(result.state.viewEpoch).toBe(9);
  });

  it("the bad publicity fund is asked about in the name of the Runner's identity (CR 10.6.2)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["corroder"] });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = withInstalled(endTurn(s), ["corroder"], 5);
    s.corp.badPublicity = 1;
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    expect(labels(s)).toEqual(["0 from bad publicity", "1 from bad publicity"]);
    expect(s.pendingCost?.sourceId).toBe(s.runner.identityId);
    // Declining the fund spends nothing from it.
    const kept = payWith(s, 0);
    expect(kept.runner.credits).toBe(4);
    expect(kept.badPublicityFund).toBe(1);
    expect(payWith(s, 1).badPublicityFund).toBe(0);
  });
});

describe("What a cost of X credits may be (CR 1.16.1, 9.1.6a)", () => {
  it("Recon Drone: X goes up to the pool and Mantle's credit together (CR 1.10.4b)", () => {
    let s = newGame({
      hq: ["project-junebug"],
      grip: ["recon-drone", "mantle", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "project-junebug-1", "new");
    s = advance(s, "project-junebug-1");
    s = withInstalled(endTurn(s), ["recon-drone", "mantle"], 1);
    s = startRun(s, "remote-1", "breach", null);
    s = act(s, { type: "access_card", cardId: "project-junebug-1" });
    s = act(s, { type: "choose_option", optionId: "pay" });
    s = act(s, {
      type: "use_paid_ability",
      cardId: "recon-drone-1",
      abilityId: "recon-drone-prevent",
    });
    expect(s.pendingChoice?.options).toHaveLength(3);
    expect(labels(s)!.map((l) => /\d+/.exec(l)?.[0])).toEqual(["0", "1", "2"]);
    // Nothing beside X: Recon Drone's X trashes no card.
    expect(labels(s)!.filter((l) => /trash/i.test(l))).toEqual([]);
  });
});

describe("Costs a player cannot pay (CR 1.16.1)", () => {
  it("Lampades: with too few credits on stealth cards the card cannot be trashed, whatever is in the pool", () => {
    let s = newGame({
      hq: ["pad-campaign"],
      grip: ["lampades", "ghost-runner"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = withInstalled(endTurn(s), ["lampades", "ghost-runner"], 20);
    s = runToAccess(s, "remote-1", "pad-campaign-1");
    const trash: Action = {
      type: "access_trash_paying_printed_cost_from_stealth",
      cardId: "pad-campaign-1",
      lampadesId: "lampades-1",
    };
    expect(s.runner.credits).toBe(20);
    s.cards["ghost-runner-1"]!.hostedCredits = 2;
    expect(legalActions(s)).toContainEqual(trash);
    s.cards["ghost-runner-1"]!.hostedCredits = 1;
    expect(legalActions(s)).not.toContainEqual(trash);
    expect(applyAction(s, trash)).toMatchObject({
      ok: false,
      error: "Insufficient stealth credits for printed cost.",
    });
  });

  it("Rime: during a run on its server it is offered only if the Corp can pay to rez it (Xanadu)", () => {
    let s = newGame({ hq: ["rime"], grip: ["xanadu"] });
    s = corpInstall(s, "rime-1", { ice: "rd" });
    s = withInstalled(endTurn(s), ["xanadu"], 5);
    // Past Rime, unrezzed, where the Corp may rez cards that are not ice.
    s = startRun(s, "rd", "movement", null);
    const rezRime: Action = { type: "rez_ice", cardId: "rime-1" };
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
    expect(s.corp.credits).toBeGreaterThan(0);
    expect(legalActions(s)).toContainEqual(rezRime);
    s.corp.credits = 0;
    expect(legalActions(s)).not.toContainEqual(rezRime);
  });
});

describe("Credits from stealth cards (Houdini's pump: 2 credits, at least 1 of them stealth)", () => {
  const pump: Action = {
    type: "use_paid_ability",
    cardId: "houdini-1",
    abilityId: "houdini-pump",
  };

  /** Houdini encounters Enigma in a run made with `event`. */
  function encounter(event: string, others: string[], pool: number) {
    let s = newGame({ hq: ["enigma"], grip: [event, "houdini", ...others] });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = withInstalled(endTurn(s), ["houdini", ...others], pool);
    s = act(s, { type: "play_event", cardId: `${event}-1`, serverId: "rd" });
    return walk(s, (x) => x.timingKey === "run.encounterPaw", {
      rez: ["enigma-1"],
    });
  }

  it("one credit from Overclock leaves the other to Ghost Runner, the stealth card, with nothing more to choose", () => {
    let s = encounter("overclock", ["ghost-runner"], 5);
    const { eventCredits } = s.run!;
    const pool = s.runner.credits;
    s = act(s, pump);
    expect(labels(s)).toEqual(["0 from Overclock", "1 from Overclock"]);
    s = payWith(s, 1);
    expect(s.pendingCost ?? null).toBeNull();
    expect(s.run!.eventCredits).toBe(eventCredits! - 1);
    expect(s.cards["ghost-runner-1"]!.hostedCredits).toBe(2);
    expect(s.runner.credits).toBe(pool);
  });

  it("Cold Read is a stealth card, so its credits pay for it (CR 1.10.4b)", () => {
    let s = encounter("cold-read", [], 0);
    expect(s.run!.eventCredits).toBe(4);
    expect(legalActions(s)).toContainEqual(pump);
    s = payFromCards(act(s, pump));
    expect(s.run!.eventCredits).toBe(2);
  });

  it("an event with no credits left on it is no longer a place to pay from", () => {
    const s = encounter("overclock", [], 5);
    const titles = () =>
      creditSources(s, "runner", { for: "other" }).map((x) => x.title);
    expect(titles()).toEqual(["Overclock", "the credit pool"]);
    expect(
      spendCredits(
        s,
        "runner",
        s.run!.eventCredits!,
        { for: "other" },
        { stealth: 0 },
      ),
    ).toBe(true);
    expect(titles()).toEqual(["the credit pool"]);
  });
});

describe("What the bad publicity fund and a run event's credits pay for (CR 10.6.2)", () => {
  /** The Runner's run on HQ with Overclock and a fund of 2. */
  function running(): GameState {
    let s = toRunnerAction(newGame({ grip: ["overclock"] }));
    s.corp.badPublicity = 2;
    s = act(s, { type: "play_event", cardId: "overclock-1", serverId: "hq" });
    return walk(s, (x) => x.badPublicityFund > 0);
  }
  const sources = (s: GameState, side: "corp" | "runner") =>
    creditSources(s, side, { for: "other" }).map((x) => [x.title, x.stealth]);

  it("the Runner's costs during the run, and neither is a stealth card", () => {
    expect(sources(running(), "runner")).toEqual([
      ["Overclock", false],
      ["bad publicity", false],
      ["the credit pool", false],
    ]);
  });

  it("not the Corp's", () => {
    expect(sources(running(), "corp")).toEqual([["the credit pool", false]]);
  });

  it("an empty fund is no place to pay from", () => {
    const s = running();
    s.badPublicityFund = 0;
    expect(sources(s, "runner")).toEqual([
      ["Overclock", false],
      ["the credit pool", false],
    ]);
  });

  it("with no run there is no fund to pay from", () => {
    const s = toRunnerAction(newGame({}));
    s.badPublicityFund = 2;
    expect(sources(s, "runner")).toEqual([["the credit pool", false]]);
  });
});

describe("Net Mercur, the first time each run a stealth card's credits are spent", () => {
  it("offers to place 1 credit on it or to draw 1 card", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["net-mercur", "ghost-runner", "corroder"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = withInstalled(
      endTurn(s),
      ["net-mercur", "ghost-runner", "corroder"],
      5,
    );
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = payFromCards(
      act(s, {
        type: "break_subroutine",
        breakerId: "corroder-1",
        subIndex: 0,
      }),
    );
    s = walk(s, (x) => Boolean(x.pendingChoice));
    expect(s.pendingChoice!.options.map((o) => [o.id, o.label])).toEqual([
      ["place-credit", "Place 1¢ on this resource"],
      ["draw", "Draw 1 card"],
    ]);
    const paid = takeOffer(s, "place-credit");
    expect(paid.cards["net-mercur-1"]!.hostedCredits).toBe(1);
    expect(paid.runner.hand).toHaveLength(s.runner.hand.length);

    // The second payment from a stealth card this run is not the first.
    const pump: Action = {
      type: "use_paid_ability",
      cardId: "corroder-1",
      abilityId: "corroder-pump",
    };
    const again = payFromCards(act(paid, pump));
    const left = (x: GameState) =>
      x.cards["ghost-runner-1"]!.hostedCredits! +
      x.cards["net-mercur-1"]!.hostedCredits!;
    expect(left(paid) - left(again)).toBe(1);
    expect(again.pendingChoice ?? null).toBeNull();
    expect(again.turn.creditSpendPending).toEqual([]);
  });

  it("Baker paid with Ghost Runner's credit is such a time (CR 1.10.4d)", () => {
    const s = redirectWithBaker(["net-mercur"]);
    expect(s.pendingChoice!.sourceId).toBe("net-mercur-1");
    expect(s.pendingChoice!.chooser).toBe("runner");
    expect(labels(s)).toEqual(["Place 1¢ on this resource", "Draw 1 card"]);
    const placed = takeOffer(s, "Place 1¢").cards["net-mercur-1"]!;
    expect(placed.hostedCredits).toBe(1);
    const drew = takeOffer(s, "Draw 1 card");
    expect(drew.runner.hand).toHaveLength(s.runner.hand.length + 1);
    expect(drew.cards["net-mercur-1"]!.hostedCredits ?? 0).toBe(0);
  });
});

describe("Net Mercur and a payment from more than one place", () => {
  /** Houdini or Corroder paid for with these cards; is Net Mercur offered? */
  function offered(ids: string[], breaker: string, picks: number[]): boolean {
    let s = newGame({ hq: ["ice-wall"], grip: ["net-mercur", ...ids] });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = withInstalled(endTurn(s), ["net-mercur", ...ids], 5);
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = act(s, {
      type: "use_paid_ability",
      cardId: `${breaker}-1`,
      abilityId: `${breaker}-pump`,
    });
    s = payWith(s, ...picks);
    expect(s.pendingCost ?? null).toBeNull();
    return s.pendingChoice?.sourceId === "net-mercur-1";
  }

  it("1 from Ghost Runner and 1 from the pool: stealth credits were spent", () => {
    expect(offered(["houdini", "ghost-runner"], "houdini", [1])).toBe(true);
  });

  it("1 from The Toolbox, which is not a stealth card: they were not", () => {
    expect(offered(["corroder", "the-toolbox"], "corroder", [1])).toBe(false);
  });
});

describe("Baker: only credits from stealth cards pay (CR 1.10.4b)", () => {
  /** What Baker offers at Archives with Ghost Runner's credits set to `stealth`. */
  function offeredWith(stealth: number): string[] {
    let s = withInstalled(
      endTurn(
        newGame({
          grip: ["baker", "ghost-runner", ...Array(9).fill("diesel")],
        }),
      ),
      ["baker", "ghost-runner"],
      5,
    );
    s.cards["ghost-runner-1"]!.hostedCredits = stealth;
    s = act(s, {
      type: "use_paid_ability",
      cardId: "baker-1",
      abilityId: "baker-run",
      serverId: "archives",
    });
    s = walk(s, (x) => x.pendingChoice?.sourceId === "baker-1");
    return s.pendingChoice!.options.map((o) => o.id);
  }
  const redirects = ["baker-redirect:hq", "baker-redirect:rd"];

  it("1 credit on a stealth card is enough", () => {
    expect(offeredWith(1)).toEqual(expect.arrayContaining(redirects));
  });

  it("5 credits in the pool and none on a stealth card is not", () => {
    for (const id of redirects) expect(offeredWith(0)).not.toContain(id);
  });
});

describe("GameNET: a Corp card's ability makes the Runner spend credits (CR 9.3.7c)", () => {
  it("the Corp gains 1 for one payment during a run, and nothing for a cost that no Corp card asked for", () => {
    const s = startRun(
      endTurn(
        corpInstall(
          newGame({
            corpIdentity: "gamenet-where-dreams-are-real",
            hq: ["ice-wall"],
          }),
          "ice-wall-1",
          { ice: "rd" },
        ),
      ),
      "hq",
      "movement",
      null,
    );
    const gained = (causedBy?: string) => {
      const x = structuredClone(s);
      const terms = causedBy ? { causedBy } : {};
      expect(spendCredits(x, "runner", 2, { for: "other" }, terms)).toBe(true);
      expect(x.runner.credits).toBe(s.runner.credits - 2);
      return x.corp.credits - s.corp.credits;
    };
    expect(gained("ice-wall-1")).toBe(1);
    expect(gained()).toBe(0);
  });
});

/** The Runner uses Baker, and pays Ghost Runner's credit to go to R&D instead. */
function redirectWithBaker(
  others: readonly string[],
  start = newGame({
    grip: ["baker", "ghost-runner", ...others, ...Array(9).fill("diesel")],
  }),
): GameState {
  let s = withInstalled(
    endTurn(start),
    ["baker", "ghost-runner", ...others],
    5,
  );
  s = act(s, {
    type: "use_paid_ability",
    cardId: "baker-1",
    abilityId: "baker-run",
    serverId: "archives",
  });
  s = walk(s, (x) => x.pendingChoice?.sourceId === "baker-1");
  s = act(s, { type: "choose_option", optionId: "baker-redirect:rd" });
  expect(s.cards["ghost-runner-1"]!.hostedCredits).toBe(2);
  return walk(s, (x) => Boolean(x.pendingChoice));
}

describe("Shackleton Grid in the root of Archives (CR 1.10.4d)", () => {
  it("Baker paid with Ghost Runner's credit during the run on Archives: the Corp may do 4 meat damage", () => {
    let s = newGame({
      hq: ["shackleton-grid"],
      grip: ["baker", "ghost-runner", ...Array(9).fill("diesel")],
    });
    s = corpInstall(s, "shackleton-grid-1", { root: "archives" });
    s = redirectWithBaker([], rez(s, "shackleton-grid-1"));
    expect(s.pendingChoice).toMatchObject({
      chooser: "corp",
      sourceId: "shackleton-grid-1",
    });
    expect(takeOffer(s).runner.hand).toHaveLength(s.runner.hand.length - 4);
  });
});

describe("Abilities with a [click] cost (CR 1.16.1)", () => {
  it("Beatriz Friere Gonzalez is offered with 2 clicks left and not with 1", () => {
    const use: Action = {
      type: "use_paid_ability",
      cardId: "beatriz-friere-gonzalez-1",
      abilityId: "beatriz-run",
      serverId: "hq",
    };
    const two = withInstalled(
      endTurn(newGame({ grip: ["beatriz-friere-gonzalez"] })),
      ["beatriz-friere-gonzalez"],
      5,
    );
    two.runner.clicks = 2;
    expect(legalActions(two)).toContainEqual(use);
    two.runner.clicks = 1;
    expect(legalActions(two)).not.toContainEqual(use);
    expect(applyAction(two, use).ok).toBe(false);
  });
});

describe("What a player can pay with (CR 1.10.2, 1.10.4)", () => {
  it("each player pays with their own cards: the Corp not with Net Mercur's credits", () => {
    const s = withInstalled(
      endTurn(newGame({ grip: ["net-mercur"] })),
      ["net-mercur"],
      5,
    );
    s.cards["net-mercur-1"]!.hostedCredits = 1;
    const titles = (side: "corp" | "runner") =>
      creditSources(s, side, { for: "other" }).map((x) => x.title);
    expect(titles("runner")).toEqual(["Net Mercur", "the credit pool"]);
    expect(titles("corp")).toEqual(["the credit pool"]);
  });

  it("Silencer's credit is for using killers, so not for removing a tag", () => {
    const s = withInstalled(
      endTurn(newGame({ grip: ["silencer"] })),
      ["silencer"],
      5,
    );
    expect(s.cards["silencer-1"]!.recurringCredits).toBe(1);
    expect(
      creditSources(s, "runner", { for: "remove_tag" }).map((x) => x.title),
    ).toEqual(["the credit pool"]);
  });

  it("a payment larger than the pool takes nothing (CR 1.16.1)", () => {
    const s = newGame();
    s.runner.credits = 3;
    expect(spendCredits(s, "runner", 4, { for: "other" })).toBe(false);
    expect(s.runner.credits).toBe(3);
    expect(spendCredits(s, "runner", 3, { for: "other" })).toBe(true);
    expect(s.runner.credits).toBe(0);
    // A cost of 0 can always be paid (CR 1.16.1d).
    expect(spendCredits(s, "runner", 0, { for: "other" })).toBe(true);
    expect(s.runner.credits).toBe(0);
  });
});

describe("Order of Sol, the first time each turn the Runner has no credits in their pool", () => {
  it("the Corp paying a cost does not count, though the Runner has none (CR 1.10.2)", () => {
    let s = newGame({ grip: ["order-of-sol", "net-mercur"] });
    s = withInstalled(endTurn(s), ["order-of-sol", "net-mercur"], 5);
    s = toCorpAction(endTurn(s));
    s.runner.tags = 1;
    s.runner.credits = 0;
    s = act(s, { type: "basic_trash_resource", cardId: "net-mercur-1" });
    expect(s.runner.discardPile).toContain("net-mercur-1");
    expect(s.runner.credits).toBe(0);
    expect(s.turn.firstCreditPoolEmptyMetPending ?? false).toBe(false);
  });
});
