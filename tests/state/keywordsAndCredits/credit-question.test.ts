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
import { creditSources } from "../../../src/state/keywordsAndCredits/creditSources.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  payFromCards,
  payWith,
  runnerInstall,
  runToAccess,
  startRun,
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
const count = (s: GameState, line: string) =>
  s.log.filter((l) => l.includes(line)).length;

describe("While the Runner is choosing which credits to spend (CR 1.10.3c)", () => {
  const untag: Action = { type: "basic_remove_tag" };

  /** A tagged Runner with Net Mercur (1 credit on it), asked how to pay 2. */
  function asking(): { before: GameState; open: GameState } {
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
    return { before, open: result.state };
  }

  it("nothing is paid yet, the card is named as the source and the view is new", () => {
    const { before, open } = asking();
    expect(labels(open)).toEqual(["0 from Net Mercur", "1 from Net Mercur"]);
    expect(open.pendingCost?.sourceId).toBe("net-mercur-1");
    expect(open.runner).toEqual(before.runner);
    expect(open.viewEpoch).toBe(8);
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
    expect(result.state.log.at(-1)).toContain(
      "The action could not be completed: Runner has no tags to remove.",
    );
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
    // Declining the fund spends nothing from it, and says nothing of it.
    const kept = payWith(s, 0);
    expect(kept.runner.credits).toBe(4);
    expect(kept.badPublicityFund).toBe(1);
    expect(count(kept, "from bad publicity (CR")).toBe(0);
    expect(count(payWith(s, 1), "Spend 1¢ from bad publicity (CR")).toBe(1);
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
    expect(count(s, "Cost paid (use_paid_ability:houdini-pump)")).toBe(1);
    expect(s.run!.eventCredits).toBe(2);
  });

  it("an event with no credits left on it is no longer a place to pay from", () => {
    const s = encounter("overclock", [], 5);
    const titles = () =>
      creditSources(s, "runner", { for: "other" }).map((x) => x.title);
    expect(titles()).toEqual(["Overclock", "the credit pool"]);
    s.run!.eventCredits = 0;
    expect(titles()).toEqual(["the credit pool"]);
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
