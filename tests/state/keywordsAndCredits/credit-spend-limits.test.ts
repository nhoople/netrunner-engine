/**
 * Which credits may pay for a thing, and what paying with them records
 * (CR 1.10.3c, 1.10.4b, 1.10.4d, 9.1.6): Fencer Fueno, The Toolbox,
 * Multithreader, Flame-out, Ghost Runner, Overclock and Shackleton Grid. Also
 * the costs a player cannot pay (CR 1.16.1).
 *
 * Every position is played with the game builder (tests/helpers/game.ts). Set
 * directly: a credit pool and the credits on a card, since how they got there
 * is not what these tests are about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  effectiveBreakerStrength,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { evalEffect } from "../../../src/effects/eval.js";
import {
  answeringWith,
  creditsFromSource,
  withoutAsking,
} from "../../../src/state/keywordsAndCredits/creditChoice.js";
import { creditSources } from "../../../src/state/keywordsAndCredits/creditSources.js";
import { noteStealthSpend } from "../../../src/state/keywordsAndCredits/creditSpendTriggers.js";
import {
  canSpendCredits,
  creditsAvailable,
} from "../../../src/state/keywordsAndCredits/spendCredits.js";
import { beginCorpTurnFlags } from "../../../src/state/turnAndActions/turn.js";
import {
  act,
  actWithEvents,
  actFromCards,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  payFromCards,
  payWith,
  play,
  takeListed,
  rez,
  runnerInstall,
  runToAccess,
  serverOf,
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

/** The action is not offered, and the engine refuses it with `message`. */
function expectRefused(s: GameState, action: Action, message: RegExp): void {
  expect(legalActions(s)).not.toContainEqual(action);
  const result = applyAction(s, action);
  expect(result).toMatchObject({ ok: false });
  expect(JSON.stringify(result)).toMatch(message);
  expect(!result.ok && result.cites).toHaveLength(1);
}

/** The Runner's turn, with these cards installed in this order and 20 credits. */
function withInstalled(ids: readonly string[], hq: string[] = []): GameState {
  let s = newGame({ hq, grip: [...ids, ...Array<string>(6).fill("diesel")] });
  s = toRunnerAction(s);
  s.runner.credits = 40; // pool: how it came about does not matter
  for (const id of ids) {
    s = runnerInstall(toRunnerAction(s), `${id}-1`);
  }
  s = toRunnerAction(s);
  s.runner.credits = 20;
  return s;
}

const titles = (s: GameState, cardId: string) =>
  creditSources(s, "runner", { for: "use", cardId }).map((x) => x.title);

describe("Which cards' credits may pay (CR 1.10.4b)", () => {
  it("Fencer Fueno's credits can be spent only once the run is successful", () => {
    const s = withInstalled(["fencer-fueno"], ["pad-campaign"]);
    s.cards["fencer-fueno-1"]!.hostedCredits = 2;
    const available = (x: GameState) =>
      creditsAvailable(x, "runner", { for: "other" }) - x.runner.credits;
    expect(available(s)).toBe(0);
    const running = startRun(s, "rd", "movement", null);
    expect(running.run?.successful ?? false).toBe(false);
    expect(available(running)).toBe(0);
    const accessing = runToAccess(s, "hq", "pad-campaign-1");
    expect(accessing.run?.successful).toBe(true);
    expect(available(accessing)).toBe(2);
  });

  it("The Toolbox pays for using an icebreaker, not for using hardware or for another cost", () => {
    const s = withInstalled(["the-toolbox", "corroder"]);
    const pool = s.runner.credits;
    const available = (use: Parameters<typeof creditsAvailable>[2]) =>
      creditsAvailable(s, "runner", use) - pool;
    expect(available({ for: "use", cardId: "corroder-1" })).toBe(2);
    expect(available({ for: "other" })).toBe(0);
    expect(available({ for: "use", cardId: "the-toolbox-1" })).toBe(0);
  });

  it("Multithreader pays for using any program, not for using hardware", () => {
    const s = withInstalled(["multithreader", "the-toolbox"]);
    const pool = s.runner.credits;
    const available = (cardId: string) =>
      creditsAvailable(s, "runner", { for: "use", cardId }) - pool;
    expect(available("multithreader-1")).toBe(2);
    expect(available("the-toolbox-1")).toBe(0);
  });

  it("Mantle pays for using hardware or a program, not a resource or another cost", () => {
    const s = withInstalled(["mantle", "the-toolbox", "net-mercur"]);
    const available = (use: Parameters<typeof creditsAvailable>[2]) =>
      creditsAvailable(s, "runner", use) - s.runner.credits;
    expect(available({ for: "use", cardId: "the-toolbox-1" })).toBe(1);
    expect(available({ for: "use", cardId: "mantle-1" })).toBe(1);
    expect(available({ for: "use", cardId: "net-mercur-1" })).toBe(0);
    expect(available({ for: "other" })).toBe(0);
  });

  it("Cezve's credits can be spent during a run on a central server only", () => {
    const s = withInstalled(["cezve"], ["pad-campaign"]);
    const remote = corpInstall(
      toCorpAction(endTurn(s)),
      "pad-campaign-1",
      "new",
    );
    const turn = toRunnerAction(endTurn(remote));
    const server = serverOf(turn, "pad-campaign-1");
    const extra = (x: GameState) =>
      creditsAvailable(x, "runner", { for: "other" }) - x.runner.credits;
    expect(extra(turn)).toBe(0);
    expect(extra(startRun(turn, "rd", "movement", null))).toBe(2);
    expect(extra(startRun(turn, server, "movement", null))).toBe(0);
  });

  it("Hades Shard breaches Archives with no run: Cezve's credits cannot be spent (CR 1.10.4c)", () => {
    let s = withInstalled(["cezve", "hades-shard"], ["hedge-fund"]);
    s = play(toCorpAction(endTurn(s)), "hedge-fund-1");
    s = toRunnerAction(endTurn(s));
    const beyondThePool = (x: GameState) =>
      creditsAvailable(x, "runner", { for: "other" }) - x.runner.credits;
    const running = startRun(s, "archives", "movement", null);
    expect(beyondThePool(running)).toBe(2);
    s = act(s, { type: "basic_gain_credit" });
    const breach = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "hades-shard-1",
    )!;
    s = act(s, breach);
    expect(s.run?.attackedServerId).toBe("archives");
    expect(beyondThePool(s)).toBe(0);
  });

  it("Crash Space pays for removing a tag with an empty pool, and for nothing else", () => {
    const s = withInstalled(["crash-space"]);
    s.runner.credits = 0;
    s.runner.tags = 1;
    const untag: Action = { type: "basic_remove_tag" };
    expect(creditsAvailable(s, "runner", { for: "other" })).toBe(0);
    expect(legalActions(s)).toContainEqual(untag);
    const after = act(s, untag);
    expect(after.runner.tags).toBe(0);
    expect(after.cards["crash-space-1"]!.recurringCredits).toBe(0);
    s.cards["crash-space-1"]!.recurringCredits = 1;
    expect(legalActions(s)).not.toContainEqual(untag);
    const refused = applyAction(s, untag);
    expect(refused).toMatchObject({
      ok: false,
      error: "Need 2¢ to remove a tag.",
    });
  });

  it("recurring credits are asked for first, whatever was installed first, and a card with none left is not asked for", () => {
    const s = withInstalled(["miss-bones", "the-toolbox", "corroder"]);
    expect(titles(s, "corroder-1")).toEqual(["The Toolbox", "the credit pool"]);
    s.cards["the-toolbox-1"]!.recurringCredits = 0;
    expect(titles(s, "corroder-1")).toEqual(["the credit pool"]);
  });
});

describe("Which icebreaker credits may pay for (CR 1.10.4b)", () => {
  it.each([
    ["cyberfeeder", 1],
    ["spinal-modem", 2],
  ] as const)(
    "%s's credits pay for using an icebreaker, not for using another program",
    (id, amount) => {
      const s = withInstalled([id, "corroder", "mantle"]);
      const from = (cardId: string) =>
        creditSources(s, "runner", { for: "use", cardId }).find(
          (x) => x.card?.id === `${id}-1`,
        )?.amount ?? 0;
      expect(from("corroder-1")).toBe(amount);
      expect(from("mantle-1")).toBe(0);
    },
  );

  it("Cyberfeeder's credit pays for a break with an empty pool; with none left the break is refused (CR 6.5.4)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["cyberfeeder", "corroder", "diesel"],
    });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s.runner.credits = 20; // pool: how it came about does not matter
    s = runnerInstall(runnerInstall(s, "cyberfeeder-1"), "corroder-1");
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s.runner.credits = 0;
    const breakIt: Action = {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    };
    expect(legalActions(s)).toContainEqual(breakIt);
    expect(act(s, breakIt).cards["cyberfeeder-1"]!.recurringCredits).toBe(0);
    s.cards["cyberfeeder-1"]!.recurringCredits = 0;
    expect(legalActions(s)).not.toContainEqual(breakIt);
    expect(applyAction(s, breakIt)).toMatchObject({
      ok: false,
      error: "Insufficient credits to break.",
      cites: [{ number: "6.5.4" }],
    });
  });

  it("an empty credit pool is no place to spend from", () => {
    const s = withInstalled(["the-toolbox", "corroder"]);
    s.runner.credits = 0;
    expect(titles(s, "corroder-1")).toEqual(["The Toolbox"]);
  });
});

describe("Aircheck", () => {
  it("locks the Runner's credit pool during its run, not the Corp's", () => {
    let s = newGame({ grip: ["aircheck"] });
    s = act(endTurn(s), {
      type: "play_event",
      cardId: "aircheck-1",
      serverId: "rd",
    });
    const kinds = (side: "corp" | "runner") =>
      creditSources(s, side, { for: "other" }).map((x) => x.kind);
    expect(s.run).toBeTruthy();
    expect(kinds("runner")).not.toContain("pool");
    expect(kinds("corp")).toEqual(["pool"]);
  });
});

describe("Mu Safecracker, paid only from stealth cards (CR 1.10.4b)", () => {
  /** A successful run on HQ with Mu Safecracker and these cards installed. */
  function onHq(ids: readonly string[]): GameState {
    const s = withInstalled(
      ["mu-safecracker", ...ids],
      ["hedge-fund", "hedge-fund"],
    );
    const choosing = walk(act(s, { type: "basic_run", serverId: "hq" }), (x) =>
      Boolean(x.pendingChoice),
    );
    return takeOffer(choosing, "Mu Safecracker");
  }

  it("Mantle's credit pays for it, since Mantle pays for using hardware", () => {
    const s = onHq(["mantle"]);
    expect(s.pendingChoice!.options.map((o) => o.label)).toContain(
      "Pay 1¢ (stealth) for +1 access",
    );
    const paid = takeOffer(s, "pay-bonus-access");
    expect(paid.cards["mantle-1"]!.recurringCredits).toBe(0);
    expect(paid.runner.credits).toBe(s.runner.credits);
  });

  it.each([
    ["credits in the pool alone", []],
    ["Cloak's credit, which is for icebreakers", ["cloak"]],
    ["The Toolbox's credits, which are not on a stealth card", ["the-toolbox"]],
  ])("payment is not offered with %s", (_with, ids) => {
    const s = onHq(ids);
    expect(s.pendingChoice!.options.map((o) => o.label)).toEqual(["Decline"]);
    const refused = evalEffect(
      { state: s, sourceId: "mu-safecracker-1" },
      { op: "do", action: { kind: "spend_stealth_credits", amount: 1 } },
    );
    expect(refused).toMatchObject({
      ok: false,
      error: "Insufficient stealth credits.",
      cites: [{ number: "9.5.1" }],
    });
  });
});

describe("RSVP (CR 1.10.3c)", () => {
  it("only the Runner cannot spend credits for the rest of the run: the Corp still can", () => {
    let s = newGame({ hq: ["rsvp"], grip: ["diesel"] });
    s = endTurn(corpInstall(s, "rsvp-1", { ice: "rd" }));
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["rsvp-1"] });
    expect(creditsAvailable(s, "runner", { for: "other" })).toBe(5);
    s = walk(s, (x) => x.run?.phase === "movement");
    expect(creditsAvailable(s, "runner", { for: "other" })).toBe(0);
    // A cost of 0 can always be paid (CR 1.16.1d).
    expect(canSpendCredits(s, "runner", 0, { for: "other" })).toBe(true);
    expect(canSpendCredits(s, "runner", 1, { for: "other" })).toBe(false);
    expect(s.corp.credits).toBeGreaterThan(0);
    expect(creditsAvailable(s, "corp", { for: "other" })).toBe(s.corp.credits);
  });
});

describe("Paying X credits", () => {
  it("Angel Arena installed after RSVP: the Runner cannot spend credits, so X can only be 0 (CR 1.16.1)", () => {
    let s = newGame({
      hq: ["rsvp"],
      grip: ["street-peddler"],
      stack: ["angel-arena", ...Array<string>(12).fill("diesel")],
    });
    s = endTurn(corpInstall(s, "rsvp-1", { ice: "rd" }));
    s = runnerInstall(s, "street-peddler-1");
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["rsvp-1"] });
    s = walk(
      s,
      (x) =>
        x.run?.phase === "movement" &&
        legalActions(x).some((a) => a.type === "use_paid_ability"),
    );
    s = act(s, {
      type: "use_paid_ability",
      cardId: "street-peddler-1",
      abilityId: "street-peddler-install",
    });
    s = takeOffer(s, "Angel Arena");
    expect(s.pendingChoice!.options.map((o) => o.label)).toEqual([
      "Place 0 power counter(s) (pay 0¢)",
    ]);
  });

  it("Fawkes' pump is offered only while a stealth card has a credit for it (CR 1.16.1)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["fawkes", "ghost-runner"] });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s.runner.credits = 30; // pool: how it came about does not matter
    s = runnerInstall(runnerInstall(s, "ghost-runner-1"), "fawkes-1");
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    const pump: Action = {
      type: "use_paid_ability",
      cardId: "fawkes-1",
      abilityId: "fawkes-pump",
    };
    expect(legalActions(s)).toContainEqual(pump);
    s.cards["ghost-runner-1"]!.hostedCredits = 0;
    expect(legalActions(s)).not.toContainEqual(pump);
  });

  it("Fawkes with The Toolbox and Ghost Runner: X strength costs X credits in all (CR 1.10.3c)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["fawkes", "the-toolbox", "ghost-runner"],
    });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s.runner.credits = 30; // pool: how it came about does not matter
    for (const id of ["the-toolbox-1", "ghost-runner-1", "fawkes-1"]) {
      s = runnerInstall(s, id);
    }
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    const held = (x: GameState) =>
      x.runner.credits +
      x.cards["the-toolbox-1"]!.recurringCredits! +
      x.cards["ghost-runner-1"]!.hostedCredits!;
    const asked = takeOffer(
      act(s, {
        type: "use_paid_ability",
        cardId: "fawkes-1",
        abilityId: "fawkes-pump",
      }),
      "fawkes-x:3",
    );
    // Three places could pay, so the Runner says how much from each.
    expect(asked.pendingChoice!.options[0]!.label).toMatch(/^\d from /);
    const before = effectiveBreakerStrength(s, "fawkes-1");
    const pumped = payFromCards(asked);
    expect(held(s) - held(pumped)).toBe(3);
    expect(effectiveBreakerStrength(pumped, "fawkes-1")).toBe(before + 3);
  });
});

describe("Asking which credits pay (CR 1.10.3c)", () => {
  const question = {
    payer: "runner" as const,
    amount: 3,
    what: () => "a cost",
    from: "Paricia",
    sourceId: "paricia-1",
    min: 0,
    max: 3,
    lose: false,
  };

  it("an error that is no question is not taken for one", () => {
    expect(() =>
      answeringWith([], () => {
        throw new Error("broken");
      }),
    ).toThrow("broken");
  });

  it("the answers count only for the action they were given for", () => {
    expect(answeringWith([1], () => creditsFromSource(question))).toEqual({
      result: 1,
    });
    answeringWith([1], () => 0);
    expect(creditsFromSource(question)).toBe(3);
  });

  it("checking whether something can be paid asks nothing and uses up no answer", () => {
    const taken = answeringWith([1], () => [
      withoutAsking(() => creditsFromSource(question)),
      creditsFromSource(question),
    ]);
    expect(taken).toEqual({ result: [3, 1] });
  });
});

describe("Shackleton Grid, once per turn (CR 9.1.6b, 9.3.6g)", () => {
  const GRID = "shackleton-grid-1";
  const pump: Action = {
    type: "use_paid_ability",
    cardId: "corroder-1",
    abilityId: "corroder-pump",
  };
  const breakIt: Action = {
    type: "break_subroutine",
    breakerId: "corroder-1",
    subIndex: 0,
  };

  /** At Ice Wall in front of Shackleton Grid, with 2 credits on The Toolbox. */
  function atIceWall(): GameState {
    let s = newGame({
      hq: ["shackleton-grid", "ice-wall"],
      grip: ["the-toolbox", "corroder", ...Array<string>(9).fill("diesel")],
    });
    s = rez(corpInstall(s, GRID, { root: "rd" }), GRID);
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s.runner.credits = 20; // pool: how it came about does not matter
    s = runnerInstall(runnerInstall(s, "the-toolbox-1"), "corroder-1");
    return startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  }

  it("the Corp used it: a second payment from a card this turn does nothing more", () => {
    const s = atIceWall();
    const once = takeOffer(actFromCards(s, pump));
    expect(once.runner.hand).toHaveLength(s.runner.hand.length - 4);
    const twice = actFromCards(once, breakIt);
    expect(twice.cards["the-toolbox-1"]!.recurringCredits).toBe(0);
    expect(twice.pendingChoice).toBeNull();
    expect(twice.runner.hand).toEqual(once.runner.hand);
  });

  it("the Corp used it: not offered on a second run the same turn", () => {
    let s = takeOffer(actFromCards(atIceWall(), pump));
    s = walk(s, (x) => !x.run);
    s = startRun(s, "rd", "encounter_ice", 0);
    const { hand } = s.runner;
    s = actFromCards(s, pump);
    expect(s.cards["the-toolbox-1"]!.recurringCredits).toBe(0);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toEqual(hand);
  });

  it("the Corp declined: the next payment from a card asks again", () => {
    const s = atIceWall();
    const declined = declineOffer(actFromCards(s, pump));
    expect(declined.runner.hand).toEqual(s.runner.hand);
    const again = actFromCards(declined, breakIt);
    expect(again.pendingChoice).toMatchObject({
      chooser: "corp",
      sourceId: GRID,
    });
  });
});

describe("Shackleton Grid and a payment from more than one place", () => {
  it("1 credit from Ghost Runner and 1 from the pool: credits were spent from outside the pool", () => {
    let s = newGame({
      hq: ["shackleton-grid", "ice-wall"],
      grip: ["ghost-runner", "houdini", ...Array<string>(8).fill("diesel")],
    });
    s = corpInstall(s, "shackleton-grid-1", { root: "rd" });
    s = rez(s, "shackleton-grid-1");
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s.runner.credits = 20; // pool: how it came about does not matter
    s = runnerInstall(runnerInstall(s, "ghost-runner-1"), "houdini-1");
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    const pool = s.runner.credits;
    s = act(s, {
      type: "use_paid_ability",
      cardId: "houdini-1",
      abilityId: "houdini-pump",
    });
    s = payWith(s, 1);
    expect(s.runner.credits).toBe(pool - 1);
    expect(s.pendingChoice).toMatchObject({
      chooser: "corp",
      sourceId: "shackleton-grid-1",
    });
  });
});

describe("Shackleton Grid and the credits on a run event", () => {
  /** Corroder at Ice Wall in a run on Shackleton Grid's server with `event`. */
  function runWith(event: string): GameState {
    let s = newGame({
      hq: ["shackleton-grid", "ice-wall"],
      grip: [event, "corroder", ...Array<string>(8).fill("diesel")],
    });
    s = rez(
      corpInstall(s, "shackleton-grid-1", { root: "rd" }),
      "shackleton-grid-1",
    );
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s.runner.credits = 20; // pool: how it came about does not matter
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "play_event", cardId: `${event}-1`, serverId: "rd" });
    return walk(s, (x) => x.timingKey === "run.encounterPaw", {
      rez: ["ice-wall-1"],
    });
  }
  const pump: Action = {
    type: "use_paid_ability",
    cardId: "corroder-1",
    abilityId: "corroder-pump",
  };

  it("Overclock's credits are outside the credit pool (CR 1.10.4)", () => {
    const s = payFromCards(act(runWith("overclock"), pump));
    expect(s.run!.eventCredits).toBe(4);
    expect(s.pendingChoice).toMatchObject({
      chooser: "corp",
      sourceId: "shackleton-grid-1",
    });
  });

  it("Overclock's run paid from the credit pool: the Corp may do nothing", () => {
    const s = payWith(act(runWith("overclock"), pump), 0);
    expect(s.run!.eventCredits).toBe(5);
    expect(s.pendingChoice).toBeNull();
  });

  it("Stimhack's credits are considered to be in the credit pool, so the Corp may do nothing", () => {
    const s = payFromCards(act(runWith("stimhack"), pump));
    expect(s.run!.eventCredits).toBe(8);
    expect(s.pendingChoice).toBeNull();
  });
});

describe("Shackleton Grid, when a trash cost is paid from outside the pool (CR 1.10.4d)", () => {
  /** PAD Campaign beside a rezzed Shackleton Grid in a remote. */
  function besideGrid(): { s: GameState; server: ReturnType<typeof serverOf> } {
    let s = newGame({
      hq: ["shackleton-grid", "pad-campaign"],
      grip: ["ghost-runner", "overclock", ...Array<string>(8).fill("diesel")],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "shackleton-grid-1", { root: server });
    s = endTurn(rez(s, "shackleton-grid-1"));
    s.runner.credits = 20; // pool: how it came about does not matter
    return { s, server };
  }
  const trashPad = (s: GameState) =>
    payFromCards(act(s, { type: "trash_accessed", cardId: "pad-campaign-1" }));
  const asksGrid = {
    chooser: "corp",
    sourceId: "shackleton-grid-1",
  };

  it("Ghost Runner's credits: the Corp may do 4 meat damage", () => {
    const { s, server } = besideGrid();
    const ready = runnerInstall(s, "ghost-runner-1");
    const at = runToAccess(ready, server, "pad-campaign-1");
    const paid = trashPad(at);
    expect(paid.cards["ghost-runner-1"]?.hostedCredits ?? 0).toBe(0);
    expect(paid.pendingChoice).toMatchObject(asksGrid);
  });

  it("Overclock's credits: the Corp may do 4 meat damage", () => {
    const { s, server } = besideGrid();
    const running = act(s, {
      type: "play_event",
      cardId: "overclock-1",
      serverId: server,
    });
    const at = walk(
      running,
      (x) => x.run?.accessingCardId === "pad-campaign-1",
    );
    const paid = trashPad(at);
    expect(paid.pendingChoice).toMatchObject(asksGrid);
  });

  it("Cezve's recurring credits, in a run on HQ: the Corp may do 4 meat damage", () => {
    let s = newGame({
      hq: ["shackleton-grid", "pad-campaign"],
      grip: ["cezve", ...Array<string>(8).fill("diesel")],
    });
    s = corpInstall(s, "shackleton-grid-1", { root: "hq" });
    s = endTurn(rez(s, "shackleton-grid-1"));
    s.runner.credits = 20; // pool: how it came about does not matter
    s = runnerInstall(s, "cezve-1");
    const paid = trashPad(runToAccess(s, "hq", "pad-campaign-1"));
    expect(paid.cards["cezve-1"]!.recurringCredits).toBe(0);
    expect(paid.pendingChoice).toMatchObject(asksGrid);
  });
});

describe("Abilities that trigger on spending credits", () => {
  it("none waits when a new turn begins", () => {
    const s = newGame({});
    beginCorpTurnFlags(s);
    expect(s.turn.creditSpendPending).toEqual([]);
  });

  it("Net Mercur's waits as the Runner's, not the Corp's (CR 1.14.4)", () => {
    let s = endTurn(newGame({ grip: ["net-mercur"] }));
    s.runner.credits = 20; // pool: how it came about does not matter
    s = startRun(runnerInstall(s, "net-mercur-1"), "rd", "movement", null);
    noteStealthSpend(s);
    expect(s.turn.creditSpendPending).toEqual([
      expect.objectContaining({
        cardId: "net-mercur-1",
        controller: "runner",
      }),
    ]);
  });

  it("a game saved before the engine kept this list still goes on: Net Mercur's ability is met", () => {
    let s = endTurn(newGame({ grip: ["net-mercur"] }));
    s.runner.credits = 20; // pool: how it came about does not matter
    s = startRun(runnerInstall(s, "net-mercur-1"), "rd", "movement", null);
    const saved: Partial<GameState["turn"]> = s.turn;
    delete saved.creditSpendPending;
    noteStealthSpend(s);
    expect(s.turn.creditSpendPending).toHaveLength(1);
  });
});

describe("Shackleton Grid, when an install during a run is paid from outside the pool (CR 1.10.4d)", () => {
  it("Cezve's recurring credits pay for the program: the Corp may do 4 meat damage", () => {
    let s = newGame({
      hq: ["shackleton-grid", "ice-wall"],
      grip: [
        "cezve",
        "self-modifying-code",
        ...Array<string>(8).fill("diesel"),
      ],
      stack: ["corroder"],
    });
    s = corpInstall(s, "shackleton-grid-1", { root: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(rez(s, "shackleton-grid-1"));
    s.runner.credits = 20; // pool: how it came about does not matter
    s = runnerInstall(s, "cezve-1");
    s = runnerInstall(s, "self-modifying-code-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    const smc = legalActions(s).find(
      (a) =>
        a.type === "use_paid_ability" && a.cardId === "self-modifying-code-1",
    )!;
    // The ability itself is paid from the pool.
    s = payWith(act(s, smc), 0);
    expect(s.cards["cezve-1"]!.recurringCredits).toBe(2);
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = takeOffer(s, "Install Corroder");
    // Nothing is trashed to make room (CR 1.15.2).
    s = takeOffer(s, "choose-cards-done");
    s = payWith(s, 2); // both from Cezve (CR 1.10.3c)
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.cards["cezve-1"]!.recurringCredits).toBe(0);
    expect(s.pendingChoice).toMatchObject({
      chooser: "corp",
      sourceId: "shackleton-grid-1",
    });
  });
});

describe("Penumbral Toolkit with its last credit spent", () => {
  it("is trashed by the Runner, whose card it is (CR 1.14.5)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["penumbral-toolkit", "corroder"],
    });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s.runner.credits = 20;
    s = runnerInstall(s, "penumbral-toolkit-1");
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s.cards["penumbral-toolkit-1"]!.hostedCredits = 1;
    const asked = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    const { state, events } = actWithEvents(asked, {
      type: "choose_option",
      optionId: "credit-source:1",
    });
    expect(state.runner.discardPile).toContain("penumbral-toolkit-1");
    expect(events).toContainEqual({
      kind: "trash_card",
      card: "penumbral-toolkit-1",
      by: "runner",
      cause: null,
    });
  });
});

describe("A cost a player cannot pay (CR 1.16.1)", () => {
  it("Corroder's pump is refused with no credits, for the rule on costs", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["corroder"] });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s = startRun(runnerInstall(s, "corroder-1"), "rd", "encounter_ice", 0, {
      rez: ["ice-wall-1"],
    });
    s.runner.credits = 0;
    const result = applyAction(s, {
      type: "use_paid_ability",
      cardId: "corroder-1",
      abilityId: "corroder-pump",
    });
    expect(result).toMatchObject({
      ok: false,
      error: "Cannot pay ability cost.",
    });
    expect(!result.ok && result.cites.map((c) => c.number)).toEqual([
      "9.5.1",
      "1.16.1",
    ]);
  });

  it("Jarogniew Mercs: the Corp may choose it while another resource is installed, but it is trashed only once it is alone (CR 1.2.2, 1.15.2b, 5.2.6g)", () => {
    const mercs: Action = {
      type: "basic_trash_resource",
      cardId: "jarogniew-mercs-1",
    };
    const other: Action = {
      type: "basic_trash_resource",
      cardId: "wireless-net-pavilion-1",
    };
    let s = withInstalled(["wireless-net-pavilion", "jarogniew-mercs"]);
    s = toCorpAction(endTurn(s));
    s.corp.credits = 10;
    expect(legalActions(s)).toContainEqual(mercs);
    // The cost is paid, 2 credits and Wireless Net Pavilion's 2 more.
    const { clicks } = s.corp;
    s = toCorpAction(act(s, mercs));
    expect(s.corp.credits).toBe(6);
    expect(s.corp.clicks).toBe(clicks - 1);
    expect(s.runner.installed).toContain("jarogniew-mercs-1");
    expect(s.runner.installed).toContain("wireless-net-pavilion-1");
    s = toCorpAction(act(s, other));
    expect(s.runner.discardPile).toContain("wireless-net-pavilion-1");
    // Alone now, and without Wireless Net Pavilion's 2 more.
    const alone = takeListed(s, mercs);
    expect(alone.state.corp.credits).toBe(alone.before.corp.credits - 2);
    expect(alone.state.runner.discardPile).toContain("jarogniew-mercs-1");
  });

  it("Wireless Net Pavilion: the Corp needs 4 credits to trash a resource, and pays all 4", () => {
    let s = withInstalled(["wireless-net-pavilion"]);
    s.runner.tags = 1;
    s = toCorpAction(endTurn(s));
    const trash: Action = {
      type: "basic_trash_resource",
      cardId: "wireless-net-pavilion-1",
    };
    s.corp.credits = 3;
    expectRefused(s, trash, /Cannot pay the whole cost: 1 \[click\], 4¢/);
    s.corp.credits = 4;
    const after = act(s, trash);
    expect(after.corp.credits).toBe(0);
    expect(after.runner.discardPile).toContain("wireless-net-pavilion-1");
  });

  it("Vic's ability needs 1 credit, and takes it", () => {
    let s = newGame({
      runnerIdentity: "virtual-intelligence-p-i-you-can-call-me-vic",
      grip: ["diesel"],
      stack: Array<string>(10).fill("diesel"),
    });
    s = toRunnerAction(s);
    s.runner.tags = 1;
    const draw = legalActions(s).find((a) =>
      JSON.stringify(a).includes("vic-draw-untag"),
    )!;
    expect(draw).toBeDefined();
    const after = act(s, draw);
    expect(after.runner.credits).toBe(s.runner.credits - 1);
    s.runner.credits = 0;
    expectRefused(s, draw, /Cannot pay identity ability cost\./);
  });

  it("Hellion Alpha Test can be played only after a turn in which the Runner installed a resource", () => {
    const playIt: Action = {
      type: "play_operation",
      cardId: "hellion-alpha-test-1",
    };
    let s = newGame({
      hq: ["hellion-alpha-test"],
      grip: ["wireless-net-pavilion"],
    });
    const none = toCorpAction(endTurn(toRunnerAction(s)));
    // Only the refusal: the list of legal actions still names it here.
    expect(applyAction(none, playIt)).toMatchObject({ ok: false });
    expect(JSON.stringify(applyAction(none, playIt))).toContain(
      "installed a resource during their last turn",
    );
    s = runnerInstall(toRunnerAction(s), "wireless-net-pavilion-1");
    expect(legalActions(toCorpAction(endTurn(s)))).toContainEqual(playIt);
  });
});

describe("Flame-out (CR 1.10.4d)", () => {
  /** Corroder on Flame-out, at Ice Wall on R&D, in an encounter with it. */
  function hosted(): GameState {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["flame-out", "corroder"],
    });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s.runner.credits = 20; // pool: how it came about does not matter
    s = runnerInstall(s, "flame-out-1");
    s = act(s, {
      type: "basic_install",
      cardId: "corroder-1",
      destination: { kind: "host_card", hostId: "flame-out-1" },
    } as Action);
    return startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  }

  it("its program is trashed at the end of a turn in which its credits were spent", () => {
    const s = hosted();
    const breakIt: Action = {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    };
    const paid = actFromCards(s, breakIt);
    expect(paid.cards["flame-out-1"]!.hostedCredits).toBe(8);
    expect(toCorpAction(endTurn(paid)).runner.discardPile).toContain(
      "corroder-1",
    );
  });

  it("its credits pay for using its program, and for nothing else (CR 1.10.4b)", () => {
    const s = hosted();
    const available = (use: Parameters<typeof creditsAvailable>[2]) =>
      creditsAvailable(s, "runner", use) - s.runner.credits;
    expect(available({ for: "use", cardId: "corroder-1" })).toBe(9);
    expect(available({ for: "use", cardId: "flame-out-1" })).toBe(0);
    expect(available({ for: "remove_tag" })).toBe(0);
  });

  it("The Toolbox's recurring credits are asked for before its credits, though it was installed first", () => {
    const s = hosted();
    const list = (x: GameState) => titles(x, "corroder-1");
    expect(list(s)).toEqual(["Flame-out", "the credit pool"]);
    let both = newGame({ grip: ["flame-out", "corroder", "the-toolbox"] });
    both = toRunnerAction(endTurn(both));
    both.runner.credits = 40; // pool: how it came about does not matter
    both = runnerInstall(both, "flame-out-1");
    both = act(both, {
      type: "basic_install",
      cardId: "corroder-1",
      destination: { kind: "host_card", hostId: "flame-out-1" },
    } as Action);
    both = runnerInstall(both, "the-toolbox-1");
    expect(list(both)).toEqual(["The Toolbox", "Flame-out", "the credit pool"]);
  });

  it("its program stays when the credits spent came from the pool", () => {
    const paid = payWith(
      act(hosted(), {
        type: "break_subroutine",
        breakerId: "corroder-1",
        subIndex: 0,
      }),
      0,
    );
    expect(paid.cards["flame-out-1"]!.hostedCredits).toBe(9);
    expect(toCorpAction(endTurn(paid)).runner.discardPile).not.toContain(
      "corroder-1",
    );
  });
});
