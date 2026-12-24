/**
 * TL-survivors-3a: Leverage's lasting prevention, and the prevention cards
 * Ramujan-reliant 550 BMI and Bio-Modeled Network.
 *
 * - Leverage: "The Corp may take 2 bad publicity. If they do not, whenever
 *   you would take damage until your next turn begins, prevent all of that
 *   damage." (CR 9.9.7b)
 * - Ramujan: "Prevent up to X core damage or net damage. Trash cards from the
 *   top of your stack equal to the amount of damage prevented. X is equal to
 *   the number of other installed copies ... plus 1."
 * - Bio-Modeled Network: "Prevent all but 1 net damage." CR 9.9.7c: such an
 *   ability is not relevant to damage that is not above that amount.
 * - CR 9.9.4d, 9.9.3a: an interrupt can be used only if it is relevant, so
 *   if it could prevent part of what is about to happen. One that prevents
 *   net damage could prevent none of a meat damage instruction.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState, ServerId } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  atCorpAction,
  drive,
  must,
  optionIds,
  paidAbility,
} from "../../rulings/rulings-helpers.js";

const FILLER = [
  "sure-gamble-1",
  "sure-gamble-2",
  "sure-gamble-3",
  "diesel-1",
  "diesel-2",
];

/** The Corp's first action: `hq` in HQ, `grip` in the grip, 10 credits, stack 10. */
function start(hq: readonly string[], grip: readonly string[]): GameState {
  const defs = (ids: readonly string[]) => ids.map((id) => id.slice(0, -2));
  const s = newGame({
    hq: defs(hq),
    rd: Array<string>(8).fill("hedge-fund"),
    grip: defs(grip),
    stack: Array<string>(10).fill("easy-mark"),
  });
  setZone(s, "corp:hq", [...hq]);
  setZone(s, "runner:grip", [...grip]);
  setZone(
    s,
    "runner:stack",
    s.runner.deck.filter((id) => id.startsWith("easy-mark-")),
  );
  expect(s.runner.deck).toHaveLength(10);
  // Set directly: credits for the installs and rezzes.
  s.corp.credits = 10;
  return s;
}

const choose = (s: GameState, optionId: string) =>
  must(s, { type: "choose_option", optionId });

/** Run `serverId`, the Corp rezzing `ice` on approach, on to `stop`. */
function runInto(
  s: GameState,
  serverId: ServerId,
  ice: string,
  stop: (s: GameState) => boolean = (x) => !x.run,
): GameState {
  s = act(toRunnerAction(s), { type: "basic_run", serverId });
  s = drive(s, (x) =>
    legalActions(x).some((a) => a.type === "rez_ice" && a.cardId === ice),
  );
  return drive(must(s, { type: "rez_ice", cardId: ice }), stop);
}

describe("Leverage: the Corp takes 2 bad publicity, or the Runner's damage is prevented until their next turn begins (CR 1.2.1, 9.9.7b)", () => {
  /** Leverage was played after a successful run on HQ; the Corp is asked. */
  function played(): GameState {
    let s = start(
      ["data-mine-1", "data-mine-2", "neural-emp-1", "hedge-fund-1"],
      ["leverage-1", ...FILLER.slice(0, 4)],
    );
    s = corpInstall(s, "data-mine-1", { ice: "rd" });
    s = corpInstall(s, "data-mine-2", { ice: "archives" });
    s = endTurn(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => !x.run);
    expect(s.corp.badPublicity ?? 0).toBe(0);
    s = play(toRunnerAction(s), "leverage-1");
    expect(s.pendingChoice?.sourceId).toBe("leverage-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(optionIds(s))).toEqual(["decline", "take-bp"]);
    expect(s.runner.credits).toBe(4);
    return s;
  }

  it("the Corp takes 2 bad publicity: Data Mine and, on the Corp's turn, Neural EMP each do 1 net damage (CR 1.2.1, 1.14.5)", () => {
    let s = choose(played(), "take-bp");
    expect(s.corp.badPublicity).toBe(2);
    s = runInto(s, "rd", "data-mine-1");
    expect(s.runner.hand).toHaveLength(3);
    expect(s.corp.discardPile).toEqual(["data-mine-1"]);
    s = play(toCorpAction(s), "neural-emp-1");
    s = drive(s, atCorpAction);
    expect(s.runner.hand).toHaveLength(2);
    expect(s.corp.badPublicity).toBe(2);
  });

  it("the Corp refuses: no damage from Data Mine or from Neural EMP on the Corp's turn, but damage again once the Runner's next turn has begun (CR 1.2.1, 9.9.7b)", () => {
    let s = choose(played(), "decline");
    expect(s.corp.badPublicity ?? 0).toBe(0);
    s = runInto(s, "rd", "data-mine-1");
    expect(s.runner.hand).toEqual(FILLER.slice(0, 4));
    expect(s.corp.discardPile, "Data Mine is still trashed").toEqual([
      "data-mine-1",
    ]);
    s = play(toCorpAction(s), "neural-emp-1");
    s = drive(s, atCorpAction);
    expect(s.corp.discardPile).toEqual(["data-mine-1", "neural-emp-1"]);
    expect(s.runner.hand).toEqual(FILLER.slice(0, 4));
    expect(s.runner.discardPile).toEqual(["leverage-1"]);

    s = runInto(toRunnerAction(s), "archives", "data-mine-2");
    expect(s.runner.hand).toHaveLength(3);
    expect(s.runner.discardPile).toHaveLength(2);
    expect(s.corp.badPublicity ?? 0).toBe(0);
  });
});

const RAMUJAN = ["ramujan-reliant-550-bmi-1", "ramujan-reliant-550-bmi-2"];
const NETWORK = "bio-modeled-network-1";

/** `rig` installed on the Runner's first turn, with FILLER left in the grip. */
function installed(hq: readonly string[], rig: readonly string[]): GameState {
  let s = start(hq, [...rig, ...FILLER]);
  if (hq[0]!.startsWith("neural-katana") || hq[0]!.startsWith("data-mine")) {
    s = corpInstall(s, hq[0]!, { ice: "hq" });
  }
  s = endTurn(s);
  for (const id of rig) s = runnerInstall(s, id);
  expect(s.runner.hand).toEqual(FILLER);
  expect(s.runner.installed).toEqual(rig);
  return s;
}

/** The Runner may use one of `cards` now. */
const canUse =
  (...cards: readonly string[]) =>
  (s: GameState) =>
    cards.some((id) => !!paidAbility(s, id));

/** The Runner takes what is left of the damage and the run plays out. */
function takeTheRest(s: GameState): GameState {
  const accept = legalActions(s).find((a) => a.type === "accept_damage");
  if (accept) s = must(s, accept);
  return drive(s, (x) => !x.run);
}

/** The amounts the Runner may choose to prevent, by option id. */
function amounts(s: GameState): Map<number, string> {
  return new Map(
    optionIds(s).flatMap((id) => {
      const n = /(\d+)$/.exec(id);
      return n ? [[Number(n[1]), id] as const] : [];
    }),
  );
}

/** Use `id`; if the Runner is asked how much to prevent, choose `amount`. */
function use(s: GameState, id: string, amount: number): GameState {
  s = must(s, paidAbility(s, id)!);
  const option = amounts(s).get(amount);
  return option ? choose(s, option) : s;
}

describe("Ramujan-reliant 550 BMI prevents up to X net damage, X counting the other installed copies (CR 1.2.1, 10.4.2a)", () => {
  /** Neural Katana's 3 net damage is about to be done; both copies can be used. */
  function threeNet(): GameState {
    let s = installed(["neural-katana-1", "hedge-fund-1"], RAMUJAN);
    s = runInto(s, "hq", "neural-katana-1", canUse(...RAMUJAN));
    for (const id of RAMUJAN) expect(canUse(id)(s)).toBe(true);
    expect(s.runner.hand).toEqual(FILLER);
    return s;
  }

  it("one of two copies prevents 2 and trashes the top 2 cards of the stack; the Runner takes 1 (CR 1.2.1, 10.4.2a)", () => {
    let s = threeNet();
    const stack = [...s.runner.deck];
    s = takeTheRest(use(s, RAMUJAN[0]!, 2));
    expect(s.runner.deck).toEqual(stack.slice(2));
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.installed).toEqual([RAMUJAN[1]]);
    expect(s.runner.discardPile).toHaveLength(4);
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining([RAMUJAN[0], ...stack.slice(0, 2)]),
    );
  });

  it("the second copy, now alone, prevents the last 1: no damage, 3 cards trashed from the stack (CR 1.2.1, 9.9.7)", () => {
    let s = threeNet();
    const stack = [...s.runner.deck];
    s = use(s, RAMUJAN[0]!, 2);
    s = drive(s, canUse(RAMUJAN[1]!));
    s = takeTheRest(use(s, RAMUJAN[1]!, 1));
    expect(s.runner.deck).toEqual(stack.slice(3));
    expect(s.runner.hand).toEqual(FILLER);
    expect(s.runner.installed).toEqual([]);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder([...RAMUJAN, ...stack.slice(0, 3)]),
    );
  });

  it.skip('"up to X": with X = 2 the Runner may prevent only 1, trashing 1 card from the stack and taking 2 (filed, cut C, CR 1.2.1)', () => {
    let s = threeNet();
    const stack = [...s.runner.deck];
    s = must(s, paidAbility(s, RAMUJAN[0]!)!);
    expect(
      [...amounts(s).keys()],
      "the Runner chooses how much to prevent",
    ).toEqual(expect.arrayContaining([1, 2]));
    s = takeTheRest(choose(s, amounts(s).get(1)!));
    expect(s.runner.deck).toEqual(stack.slice(1));
    expect(s.runner.hand).toHaveLength(3);
    expect(s.runner.installed).toEqual([RAMUJAN[1]]);
  });
});

describe("prevention for net damage cannot be used against meat damage (CR 9.9.4d, 9.9.3a)", () => {
  it("Scorched Earth: neither Ramujan-reliant 550 BMI nor Bio-Modeled Network can be used, and 4 cards are lost (CR 9.9.4d, 10.4.2a)", () => {
    const rig = [RAMUJAN[0]!, NETWORK];
    let s = installed(["scorched-earth-1", "hedge-fund-1"], rig);
    s = toCorpAction(s);
    expect(s.runner.hand).toEqual(FILLER);
    // Set directly: the tag Scorched Earth needs.
    s.runner.tags = 1;
    s = play(s, "scorched-earth-1");
    let offered = canUse(...rig)(s);
    s = drive(s, (x) => {
      offered ||= canUse(...rig)(x);
      return atCorpAction(x);
    });
    expect(offered, "neither card can be used").toBe(false);
    expect(optionIds(s)).toEqual([]);
    expect(s.runner.hand).toHaveLength(1);
    expect(s.runner.deck).toHaveLength(10);
    expect(s.runner.installed).toEqual(rig);
    expect(s.done).toBe(false);
  });
});

describe("Bio-Modeled Network prevents all but 1 net damage (CR 1.2.1, 9.9.7c)", () => {
  it("against Neural Katana's 3 net damage: exactly 1 is done and the Network is trashed (CR 1.2.1, 10.4.2a)", () => {
    let s = installed(["neural-katana-1", "hedge-fund-1"], [NETWORK]);
    s = runInto(s, "hq", "neural-katana-1", canUse(NETWORK));
    expect(s.runner.hand).toEqual(FILLER);
    s = takeTheRest(must(s, paidAbility(s, NETWORK)!));
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.discardPile).toHaveLength(2);
    expect(s.runner.discardPile).toContain(NETWORK);
    expect(s.runner.deck).toHaveLength(10);
  });

  it("against Data Mine's 1 net damage there is nothing for it to prevent: 1 is done and the Network stays installed (CR 9.9.7c)", () => {
    let s = installed(["data-mine-1", "hedge-fund-1"], [NETWORK]);
    s = runInto(s, "hq", "data-mine-1", (x) => !x.run || canUse(NETWORK)(x));
    expect(canUse(NETWORK)(s), "it cannot be used").toBe(false);
    expect(s.run).toBeNull();
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.installed).toEqual([NETWORK]);
    expect(s.corp.discardPile).toEqual(["data-mine-1"]);
  });
});
