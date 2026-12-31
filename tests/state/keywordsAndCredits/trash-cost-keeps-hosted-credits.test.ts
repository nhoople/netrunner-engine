/**
 * A [trash] cost and the credits hosted on the card it trashes, written from
 * the CR and the printed text alone.
 *
 * - CR 9.5.5: when a paid ability's trigger cost uninstalls its source and
 *   the effect acts on counters hosted there, they are set aside as the cost
 *   is paid and are "still considered 'hosted' for purposes of this
 *   ability"; any left when it finishes go at the next checkpoint. CR 4.8.3:
 *   no other ability sees them meanwhile.
 * - C.I. Fund: "2[credit],[trash]: Take all credits from C.I. Fund."
 * - Algo Trading and Technical Writer: "[click],[trash]: Take all credits".
 * - Bankroll and Cybersand Harvester: "[trash]: Take all credits".
 * - Sealed Vault: "[trash]: Take any number of credits from this asset."
 * - Cybersand Harvester ruling (2025-05-08, verified): it may be trashed
 *   with 0 credits on it. The same cost and effect stand on the others, and
 *   CR 9.5.2 and 9.5.2f ask only that the cost be paid at a proper time.
 * - CR 1.12.1: a card that changes zones is a new object, so a copy
 *   installed again has none of the old credits on it.
 */
import { describe, expect, it } from "vitest";
import { legalActions, type GameState } from "../../../src/index.js";
import { snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  startRun,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

type Side = "corp" | "runner";

const VAULT = "sealed-vault-1";
const TAKE_TRASH = "sealed-vault-take-trash";

const hostedOn = (s: GameState, id: string): number =>
  s.cards[id]!.hostedCredits ?? 0;

/** Every credit hosted on any card, in any zone. */
const hostedAnywhere = (s: GameState): number =>
  Object.keys(s.cards).reduce((sum, id) => sum + hostedOn(s, id), 0);

const toAction = (s: GameState, side: Side): GameState =>
  side === "corp" ? toCorpAction(s) : toRunnerAction(s);

/** The card was trashed for the cost: in its owner's discard pile, not in play. */
function expectTrashed(s: GameState, side: Side, id: string): void {
  expect(s[side].discardPile).toContain(id);
  expect(s.cards[id]!.zone).not.toMatch(/^server:|installed/);
}

/** No credit is left on the card, on any other card, or set aside. */
function expectNoCreditsLeft(s: GameState, id: string): void {
  expect(hostedOn(s, id)).toBe(0);
  expect(hostedAnywhere(s)).toBe(0);
  expect(s.corp.setAside ?? []).toEqual([]);
  expect(s.runner.setAside ?? []).toEqual([]);
}

/** The Corp's first action with `hq` dealt and credits enough for everything. */
function corpGame(hq: string[]): GameState {
  const s = newGame({ hq, rd: Array<string>(6).fill("hedge-fund") });
  // How the Corp got its credits is not under test.
  s.corp.credits = 20;
  return s;
}

/** The Runner's first action with `grip` dealt, and credits enough. */
function runnerGame(grip: string[]): GameState {
  const s = endTurn(newGame({ grip }));
  s.runner.credits = 20;
  return s;
}

interface Case {
  title: string;
  side: Side;
  id: string;
  abilityId: string;
  /** Credits its controller pays as part of the cost. */
  price: number;
  /** Credits it holds when loaded, placed there by its own printed ability. */
  loaded: number;
  /** A point where its ability may be used, with its credits on it or none. */
  board: (loaded: boolean) => GameState;
}

const CASES: readonly Case[] = [
  {
    title: "C.I. Fund",
    side: "corp",
    id: "c-i-fund-1",
    abilityId: "ci-fund-take",
    price: 2,
    loaded: 3,
    board: (loaded) => {
      let s = corpGame(["c-i-fund", "archived-memories"]);
      s = rez(corpInstall(s, "c-i-fund-1", "new"), "c-i-fund-1");
      if (!loaded) return s;
      s = toTurnBeginChoice(endTurn(s), "corp");
      s = toCorpAction(takeOffer(s, "Move 3"));
      return act(s, { type: "basic_gain_credit" });
    },
  },
  {
    title: "Algo Trading",
    side: "runner",
    id: "algo-trading-1",
    abilityId: "algo-take",
    price: 0,
    loaded: 3,
    board: (loaded) => {
      let s = runnerGame(["algo-trading", "deja-vu"]);
      s = runnerInstall(s, "algo-trading-1");
      if (!loaded) return toRunnerAction(s);
      s = toTurnBeginChoice(s, "runner");
      return toRunnerAction(takeOffer(s, "Move 3"));
    },
  },
  {
    title: "Bankroll",
    side: "runner",
    id: "bankroll-1",
    abilityId: "bankroll-take",
    price: 0,
    loaded: 1,
    board: (loaded) => {
      let s = runnerGame(["bankroll", "deja-vu"]);
      s = runnerInstall(s, "bankroll-1");
      if (!loaded) return s;
      s = passRun(act(s, { type: "basic_run", serverId: "archives" }));
      s = toRunnerAction(takeOffer(s, "Place 1"));
      return act(s, { type: "basic_gain_credit" });
    },
  },
  {
    title: "Technical Writer",
    side: "runner",
    id: "technical-writer-1",
    abilityId: "technical-writer-take",
    price: 0,
    loaded: 2,
    board: (loaded) => {
      let s = runnerGame([
        "technical-writer",
        "corroder",
        "corroder",
        "deja-vu",
      ]);
      s = runnerInstall(s, "technical-writer-1");
      if (loaded) {
        s = runnerInstall(s, "corroder-1");
        s = runnerInstall(s, "corroder-2");
      }
      return toRunnerAction(s);
    },
  },
  {
    title: "Cybersand Harvester",
    side: "corp",
    id: "cybersand-harvester-1",
    abilityId: "cybersand-take-all",
    price: 0,
    loaded: 2,
    board: (loaded) => {
      const id = "cybersand-harvester-1";
      let s = corpGame([
        "cybersand-harvester",
        "ice-wall",
        "archived-memories",
      ]);
      s = rez(corpInstall(s, id, "new"), id);
      if (!loaded) return s;
      s = corpInstall(s, "ice-wall-1", { ice: "hq" });
      s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      return act(toCorpAction(s), { type: "basic_gain_credit" });
    },
  },
];

/** From the card in the discard pile: add it to the hand, install it (and rez it) again. */
function reinstall(s: GameState, side: Side, id: string): GameState {
  s = toAction(s, side);
  const recall = side === "corp" ? "archived-memories-1" : "deja-vu-1";
  if (s[side].clicks < 2) {
    s = toAction(endTurn(s), side);
  }
  s = play(s, recall);
  for (let i = 0; i < 3 && s.pendingChoice; i++) {
    const { options } = s.pendingChoice;
    const next =
      options.find((o) => o.id.includes(id)) ??
      options.find((o) => /done/i.test(o.id));
    if (!next) throw new Error(options.map((o) => o.label).join(", "));
    s = act(s, { type: "choose_option", optionId: next.id });
  }
  expect(s[side].hand).toContain(id);
  if (side === "runner") return runnerInstall(s, id);
  return rez(corpInstall(s, id, "new"), id);
}

describe('"[trash]: Take all credits" takes the credits hosted on the card its cost trashes (CR 9.5.5, 4.8.3)', () => {
  for (const c of CASES) {
    const use = (s: GameState) =>
      takeListed(s, {
        type: "use_paid_ability",
        cardId: c.id,
        abilityId: c.abilityId,
      }).state;

    it(`${c.title}: its controller gains the ${c.loaded} hosted credits, it is trashed, and no credit is left on it or set aside`, () => {
      const before = c.board(true);
      expect(hostedOn(before, c.id)).toBe(c.loaded);
      const after = use(before);
      expect(after.pendingChoice).toBeNull();
      expect(after[c.side].credits - before[c.side].credits).toBe(
        c.loaded - c.price,
      );
      expectTrashed(after, c.side, c.id);
      expectNoCreditsLeft(after, c.id);
    });

    it(`${c.title}: with no credits on it, it may still be used: the cost is paid, it is trashed, and nothing is gained (CR 9.5.2, 9.5.2f)`, () => {
      const before = c.board(false);
      expect(hostedOn(before, c.id)).toBe(0);
      expect(
        legalActions(before).some(
          (a) =>
            a.type === "use_paid_ability" &&
            a.cardId === c.id &&
            a.abilityId === c.abilityId,
        ),
        `${c.title}'s [trash] ability is a legal action`,
      ).toBe(true);
      const after = use(before);
      expect(before[c.side].credits - after[c.side].credits).toBe(c.price);
      expectTrashed(after, c.side, c.id);
      expectNoCreditsLeft(after, c.id);
    });

    it(`${c.title}: installed again later, it has no credits on it (CR 1.12.1)`, () => {
      const s = reinstall(use(c.board(true)), c.side, c.id);
      expect(s[c.side].discardPile).not.toContain(c.id);
      expect(hostedOn(s, c.id)).toBe(0);
    });
  }
});

describe('Sealed Vault\'s "[trash]: Take any number of credits from this asset" (CR 9.5.5, 4.8.3, 1.1.3)', () => {
  /** Sealed Vault rezzed with `credits` moved onto it from the Corp's pool. */
  function vault(credits: number): GameState {
    let s = corpGame(["sealed-vault", "archived-memories"]);
    s = rez(corpInstall(s, VAULT, "new"), VAULT);
    if (credits > 0) {
      s = act(s, {
        type: "use_paid_ability",
        cardId: VAULT,
        abilityId: "sealed-vault-store",
      });
      s = takeOffer(s, `Store ${credits}¢`);
    }
    expect(hostedOn(s, VAULT)).toBe(credits);
    return s;
  }
  const use = (s: GameState): GameState =>
    takeListed(s, {
      type: "use_paid_ability",
      cardId: VAULT,
      abilityId: TAKE_TRASH,
    }).state;
  const amountOf = (label: string) => Number(/\d+/.exec(label)?.[0]);

  /** Use the ability with 3 credits hosted and take `amount` of them. */
  function takeOf3(amount: number): { before: GameState; after: GameState } {
    const before = vault(3);
    const asked = use(before);
    const option = asked.pendingChoice?.options.find(
      (o) => amountOf(o.label) === amount,
    );
    expect(option, `the Corp is asked, and may take ${amount}`).toBeDefined();
    const after = takeListed(asked, {
      type: "choose_option",
      optionId: option!.id,
    }).state;
    return { before, after };
  }

  it("with 3 credits hosted, it is trashed for the cost and the Corp is asked how many to take, from 0 to 3", () => {
    const s = use(vault(3));
    expectTrashed(s, "corp", VAULT);
    const choice = engineIdView(s, "corp").pendingChoice;
    expect(choice?.chooser).toBe("corp");
    expect(choice?.sourceId).toBe(VAULT);
    for (const o of choice!.options) expect(o.label).toMatch(/^take \d+/i);
    expect(
      choice!.options.map((o) => amountOf(o.label)).sort((a, b) => a - b),
    ).toEqual([0, 1, 2, 3]);
  });

  for (const amount of [3, 2, 1, 0]) {
    it(`taking ${amount} of 3 gains ${amount}, and the other ${3 - amount} go to the bank: none is left on it or set aside`, () => {
      const { before, after } = takeOf3(amount);
      expect(after.pendingChoice).toBeNull();
      expect(after.corp.credits - before.corp.credits).toBe(amount);
      expectTrashed(after, "corp", VAULT);
      expectNoCreditsLeft(after, VAULT);
    });
  }

  it("the credits not taken do not come back: installed again after taking 1 of 3, it has none on it (CR 1.12.1)", () => {
    const s = reinstall(takeOf3(1).after, "corp", VAULT);
    expect(s.corp.discardPile).not.toContain(VAULT);
    expect(hostedOn(s, VAULT)).toBe(0);
  });

  it("control: with no credits on it, it is trashed and the Corp gains nothing", () => {
    const before = snapshot(vault(0));
    let s = use(before);
    // The only number the Corp could name is 0, whether or not it is asked.
    if (s.pendingChoice) s = act(s, takeZero(s));
    expect(s.corp.credits).toBe(before.corp.credits);
    expectTrashed(s, "corp", VAULT);
    expectNoCreditsLeft(s, VAULT);
  });

  it("the store ability may move 0 credits: the cost is paid and nothing moves (CR 1.1.3)", () => {
    const before = vault(0);
    let s = act(before, {
      type: "use_paid_ability",
      cardId: VAULT,
      abilityId: "sealed-vault-store",
    });
    const paid = s.corp.credits;
    s = takeOffer(s, "Store 0¢");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(paid);
    expect(hostedOn(s, VAULT)).toBe(0);
  });

  function takeZero(s: GameState) {
    expect(s.pendingChoice!.options.map((o) => amountOf(o.label))).toEqual([0]);
    return {
      type: "choose_option" as const,
      optionId: s.pendingChoice!.options[0]!.id,
    };
  }
});
