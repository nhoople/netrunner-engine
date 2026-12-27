/**
 * Credits outside the pool make a cost payable when they are the only way to
 * pay it (CR 1.16.1, 1.10.3c): the bad publicity fund during a run
 * (CR 10.6.2) and Penumbral Toolkit, "You can spend hosted credits during
 * runs" (CR 1.10.4c). Here the costs are those of interrupts that prevent
 * damage, a tag or a trash, and Fairchild's "must pay or trash". And once
 * both bids of a psi game are known, the player who chooses how to pay is
 * told the other bid (CR 10.14.4c).
 *
 * Written from the Comprehensive Rules and the cards' printed text alone.
 * Every position is played with the game builder (tests/helpers/game.ts). Set
 * directly: credit pools and the Corp's bad publicity, since how they got
 * there is not what these tests are about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  optionFor,
  payWith,
  rez,
  runnerInstall,
  score,
  serverOf,
  takeListed,
  toRunnerAction,
} from "../../helpers/game.js";
import { walk, walkToListed } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const TOOLKIT = "penumbral-toolkit-1";

/** The Runner's credits as the run begins. Penumbral Toolkit, if installed, holds 4. */
interface Money {
  pool?: number;
  fund?: number;
  toolkit?: boolean;
}

/** The Runner's credits in each place now. */
const credits = (s: GameState) => ({
  pool: s.runner.credits,
  fund: s.badPublicityFund,
  toolkit: s.cards[TOOLKIT]?.hostedCredits ?? 0,
});

const use = (cardId: string, abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});

/** The action that lets the damage, tag or trash happen: an interrupt window is open. */
const letHappen = (s: GameState): Action | undefined =>
  legalActions(s).find((a) =>
    ["accept_damage", "accept_tags", "accept_installed_trash"].includes(a.type),
  );

/** Pass the open interrupt window, if one is still open, so the effect resolves. */
function resolve(s: GameState): GameState {
  const pass = letHappen(s);
  return pass ? takeListed(s, pass).state : s;
}

/** Install `rig` (each card once), and Penumbral Toolkit if `money` has it. */
function installRig(s: GameState, rig: readonly string[], money: Money) {
  s.runner.credits = 20; // the installs' costs
  for (const defId of rig) s = runnerInstall(s, `${defId}-1`);
  return money.toolkit ? runnerInstall(s, TOOLKIT) : s;
}

const gripWith = (rig: readonly string[], money: Money) => [
  ...rig,
  ...(money.toolkit ? ["penumbral-toolkit"] : []),
  ...Array<string>(4).fill("diesel"),
];

/** With `rig` installed and `money` to spend, the Runner runs R&D, protected by the unrezzed `ice`. */
function running(ice: string, rig: readonly string[], money: Money): GameState {
  let s = newGame({ hq: [ice], grip: gripWith(rig, money) });
  s.corp.credits = 20; // the rez cost
  s = endTurn(corpInstall(s, `${ice}-1`, { ice: "rd" }));
  s = toRunnerAction(installRig(s, rig, money));
  s.runner.credits = money.pool ?? 0;
  s.corp.badPublicity = money.fund ?? 0;
  s = act(s, { type: "basic_run", serverId: "rd" });
  expect(credits(s), "the Runner's credits as the run begins").toEqual({
    pool: money.pool ?? 0,
    fund: money.fund ?? 0,
    toolkit: money.toolkit ? 4 : 0,
  });
  return s;
}

/**
 * The Corp rezzes the ice and no subroutine is broken: the first point where
 * an interrupt window is open, else where a choice opens, the ice is passed
 * or the run ends.
 */
const toInterrupt = (s: GameState, ice: string): GameState =>
  walk(
    s,
    (x) =>
      !x.run ||
      !!x.pendingChoice ||
      !!letHappen(x) ||
      x.run.phase === "movement",
    { rez: [`${ice}-1`] },
  );

describe.each([
  {
    title: "Net Shield",
    card: "net-shield",
    id: "net-shield-prevent",
    cost: 1,
  },
  { title: "Caldera", card: "caldera", id: "caldera-prevent", cost: 3 },
  { title: "Feedback Filter", card: "feedback-filter", id: "ff-net", cost: 3 },
])(
  "$title pays $cost to prevent 1 of Neural Katana's 3 net damage (CR 1.16.1, 1.10.3c)",
  ({ card, id, cost }) => {
    const prevent = use(`${card}-1`, id);
    const hit = (money: Money) =>
      toInterrupt(running("neural-katana", [card], money), "neural-katana");

    /** The interrupt is offered, and used: 2 damage is suffered and `left` remains. */
    function expectPrevents(s: GameState, left: ReturnType<typeof credits>) {
      const grip = s.runner.hand.length;
      expect(legalActions(s), "the interrupt is offered").toContainEqual(
        prevent,
      );
      const used = takeListed(s, prevent).state;
      expect(used.pendingChoice, "one way to pay asks nothing").toBeNull();
      expect(credits(used)).toEqual(left);
      expect(resolve(used).runner.hand).toHaveLength(grip - 2);
    }

    it("with an empty pool, the bad publicity fund pays for it (CR 10.6.2, 1.16.1)", () => {
      expectPrevents(hit({ fund: cost }), { pool: 0, fund: 0, toolkit: 0 });
    });

    it("with an empty pool, Penumbral Toolkit pays for it (CR 1.10.4c, 1.16.1)", () => {
      expectPrevents(hit({ toolkit: true }), {
        pool: 0,
        fund: 0,
        toolkit: 4 - cost,
      });
    });

    it("control: with the cost in the pool and nothing else, the pool pays for it (CR 1.10.3c)", () => {
      expectPrevents(hit({ pool: cost }), { pool: 0, fund: 0, toolkit: 0 });
    });

    it("control: with an empty pool and 1 credit too few in the fund, it is not offered and 3 damage is suffered (CR 1.16.1)", () => {
      const start = running("neural-katana", [card], { fund: cost - 1 });
      const s = toInterrupt(start, "neural-katana");
      expect(s.cards["neural-katana-1"]!.rezzed).toBe(true);
      expect(letHappen(s), "no interrupt window opens").toBeUndefined();
      expect(s.runner.hand).toHaveLength(start.runner.hand.length - 3);
    });
  },
);

describe("the pool and the bad publicity fund together pay for an interrupt (CR 1.10.3c)", () => {
  it("with 2 in the pool and 1 in the fund, Caldera's 3 credits can be paid, and both are emptied (CR 1.16.1, 10.6.2)", () => {
    const s = toInterrupt(
      running("neural-katana", ["caldera"], { pool: 2, fund: 1 }),
      "neural-katana",
    );
    const prevent = use("caldera-1", "caldera-prevent");
    expect(legalActions(s), "the interrupt is offered").toContainEqual(prevent);
    const used = takeListed(s, prevent).state;
    expect(used.pendingChoice, "one way to pay asks nothing").toBeNull();
    expect(credits(used)).toEqual({ pool: 0, fund: 0, toolkit: 0 });
    expect(resolve(used).runner.hand).toHaveLength(s.runner.hand.length - 2);
  });

  it("with nothing else to spend, Mantle's credit for using programs pays for Net Shield (CR 1.10.4b)", () => {
    const s = toInterrupt(
      running("neural-katana", ["mantle", "net-shield"], {}),
      "neural-katana",
    );
    expect(s.cards["mantle-1"]!.recurringCredits).toBe(1);
    const prevent = use("net-shield-1", "net-shield-prevent");
    expect(legalActions(s), "the interrupt is offered").toContainEqual(prevent);
    const used = takeListed(s, prevent).state;
    expect(used.cards["mantle-1"]!.recurringCredits).toBe(0);
    expect(resolve(used).runner.hand).toHaveLength(s.runner.hand.length - 2);
  });

  it.each([
    { n: 0, pool: 0, fund: 1 },
    { n: 1, pool: 1, fund: 0 },
  ])(
    "with 1 in the pool and 1 in the fund, the Runner may pay $n of Net Shield's credit from the fund (CR 1.10.3c, 10.6.2)",
    ({ n, pool, fund }) => {
      const s = toInterrupt(
        running("neural-katana", ["net-shield"], { pool: 1, fund: 1 }),
        "neural-katana",
      );
      const asked = takeListed(
        s,
        use("net-shield-1", "net-shield-prevent"),
      ).state;
      expect(asked.pendingChoice?.chooser, "the Runner is asked").toBe(
        "runner",
      );
      expect(
        anyOrder(asked.pendingChoice!.options.map((o) => o.label)),
      ).toEqual(anyOrder(["0 from bad publicity", "1 from bad publicity"]));
      const paid = takeListed(
        asked,
        optionFor(asked, `${n} from bad publicity`),
      ).state;
      expect(credits(paid)).toEqual({ pool, fund, toolkit: 0 });
      expect(resolve(paid).runner.hand).toHaveLength(s.runner.hand.length - 2);
    },
  );
});

describe.each([
  {
    title: "Net Shield",
    card: "net-shield",
    id: "net-shield-prevent",
    cost: 1,
  },
  { title: "Caldera", card: "caldera", id: "caldera-prevent", cost: 3 },
  { title: "Feedback Filter", card: "feedback-filter", id: "ff-net", cost: 3 },
])(
  "outside a run, credits good only during runs do not pay for $title (CR 1.10.4c, 10.6.2)",
  ({ card, id, cost }) => {
    const prevent = use(`${card}-1`, id);
    const AGENDA = "project-vitruvius-1"; // 3 advancements

    /**
     * On the Corp's turn, Jinteki: Personal Evolution scores an agenda and is
     * doing 1 net damage. The Runner has `pool` credits and 4 on Penumbral
     * Toolkit, and the Corp has 3 bad publicity.
     */
    function scoring(pool: number) {
      const money = { toolkit: true };
      let s = newGame({
        corpIdentity: "jinteki-personal-evolution",
        hq: ["project-vitruvius"],
        grip: gripWith([card], money),
      });
      s = endTurn(corpInstall(s, AGENDA, "new"));
      s = endTurn(installRig(s, [card], money));
      for (let i = 0; i < 3; i++) s = advance(s, AGENDA);
      s.runner.credits = pool;
      s.corp.badPublicity = 3;
      const grip = s.runner.hand.length;
      s = walk(
        score(s, AGENDA),
        (x) => !!letHappen(x) || x.runner.hand.length < grip,
      );
      expect(s.run).toBeNull();
      expect(s.corp.scoreArea).toEqual([AGENDA]);
      expect(credits(s)).toEqual({ pool, fund: 0, toolkit: 4 });
      return { s, grip };
    }

    it("control: with an empty pool, it is not offered and the damage is suffered (CR 1.16.1)", () => {
      const { s, grip } = scoring(0);
      expect(letHappen(s), "no interrupt window opens").toBeUndefined();
      expect(s.runner.hand).toHaveLength(grip - 1);
      expect(credits(s)).toEqual({ pool: 0, fund: 0, toolkit: 4 });
    });

    it("control: with the cost in the pool, it is offered and the pool pays (CR 1.10.3c)", () => {
      const { s, grip } = scoring(cost);
      expect(legalActions(s)).toContainEqual(prevent);
      const used = takeListed(s, prevent).state;
      expect(used.pendingChoice).toBeNull();
      expect(credits(used)).toEqual({ pool: 0, fund: 0, toolkit: 4 });
      expect(resolve(used).runner.hand).toHaveLength(grip);
    });
  },
);

describe.each([
  { what: "Bandwidth's subroutine", ice: "bandwidth" },
  { what: "Ping's ability as the Corp rezzes it", ice: "ping" },
])(
  "New Angeles City Hall pays 2 to prevent the tag from $what (CR 1.16.1, 1.10.3c)",
  ({ ice }) => {
    const prevent = use("new-angeles-city-hall-1", "nach-prevent-tag");
    const tagging = (money: Money) =>
      toInterrupt(running(ice, ["new-angeles-city-hall"], money), ice);

    /** The interrupt is offered, and used: no tag is taken and `left` remains. */
    function expectPrevents(s: GameState, left: ReturnType<typeof credits>) {
      expect(legalActions(s), "the interrupt is offered").toContainEqual(
        prevent,
      );
      const used = takeListed(s, prevent).state;
      expect(used.pendingChoice, "one way to pay asks nothing").toBeNull();
      expect(credits(used)).toEqual(left);
      expect(resolve(used).runner.tags).toBe(0);
    }

    it("with an empty pool, the bad publicity fund pays for it (CR 10.6.2, 1.16.1)", () => {
      expectPrevents(tagging({ fund: 2 }), { pool: 0, fund: 0, toolkit: 0 });
    });

    it("with an empty pool, Penumbral Toolkit pays for it (CR 1.10.4c, 1.16.1)", () => {
      expectPrevents(tagging({ toolkit: true }), {
        pool: 0,
        fund: 0,
        toolkit: 2,
      });
    });

    it("control: with 2 in the pool and nothing else, the pool pays for it (CR 1.10.3c)", () => {
      expectPrevents(tagging({ pool: 2 }), { pool: 0, fund: 0, toolkit: 0 });
    });

    it.each([0, 1])(
      "control: with an empty pool and %i in the fund, it is not offered and the tag is taken (CR 1.16.1)",
      (fund) => {
        const s = tagging({ fund });
        expect(letHappen(s), "no interrupt window opens").toBeUndefined();
        expect(s.runner.tags).toBe(1);
      },
    );
  },
);

describe("LLDS Energy Regulator pays 3 to prevent Zed 2.0 from trashing a piece of hardware (CR 1.16.1, 1.10.3c)", () => {
  const LLDS = "llds-energy-regulator-1";
  const HARDWARE = "cyberdelia-1";
  const payCredits = use(LLDS, "llds-prevent-credits");
  const trashItself = use(LLDS, "llds-prevent-trash");

  /**
   * Zed 2.0's first subroutine is trashing Cyberdelia, which the Corp chose
   * over Aniccam, and the interrupt window is open.
   */
  function trashing(money: Money): GameState {
    let s = running(
      "zed-2-0",
      ["llds-energy-regulator", "cyberdelia", "aniccam"],
      money,
    );
    const choose: Action = { type: "choose_trash_program", cardId: HARDWARE };
    s = walkToListed(s, (legal) => legal.find((a) => a.type === choose.type), {
      rez: ["zed-2-0-1"],
    });
    s = takeListed(s, choose).state;
    expect(s.runner.installed).toContain(HARDWARE);
    // Its other cost is payable in every case, so the window opens.
    expect(legalActions(s)).toContainEqual(trashItself);
    return s;
  }

  /** The 3-credit cost is offered, and paid: both cards stay installed and `left` remains. */
  function expectPrevents(s: GameState, left: ReturnType<typeof credits>) {
    expect(legalActions(s), "the 3-credit cost is offered").toContainEqual(
      payCredits,
    );
    const used = takeListed(s, payCredits).state;
    expect(used.pendingChoice, "one way to pay asks nothing").toBeNull();
    expect(credits(used)).toEqual(left);
    expect(used.runner.installed).toContain(HARDWARE);
    expect(used.runner.installed).toContain(LLDS);
    expect(used.runner.discardPile).not.toContain(HARDWARE);
  }

  it("with an empty pool, the bad publicity fund pays the 3 credits (CR 10.6.2, 1.16.1)", () => {
    expectPrevents(trashing({ fund: 3 }), { pool: 0, fund: 0, toolkit: 0 });
  });

  it("with an empty pool, Penumbral Toolkit pays the 3 credits (CR 1.10.4c, 1.16.1)", () => {
    expectPrevents(trashing({ toolkit: true }), {
      pool: 0,
      fund: 0,
      toolkit: 1,
    });
  });

  it("control: with 3 in the pool and nothing else, the pool pays the 3 credits (CR 1.10.3c)", () => {
    expectPrevents(trashing({ pool: 3 }), { pool: 0, fund: 0, toolkit: 0 });
  });

  it.each([0, 2])(
    "control: with an empty pool and %i in the fund, only trashing it is offered, and passing loses the hardware (CR 1.16.1)",
    (fund) => {
      const s = trashing({ fund });
      expect(legalActions(s)).not.toContainEqual(payCredits);
      expect(resolve(s).runner.discardPile).toContain(HARDWARE);
    },
  );
});

describe.each([
  { title: "Fairchild 1.0", ice: "fairchild-1-0", cost: 1 },
  { title: "Fairchild 2.0", ice: "fairchild-2-0", cost: 2 },
  { title: "Fairchild 3.0", ice: "fairchild-3-0", cost: 3 },
])(
  "$title: the Runner must pay $cost or trash 1 of their installed cards (CR 1.16.1, 1.10.3c)",
  ({ ice, cost }) => {
    const PAY = `Pay ${cost}¢`;
    const TRASH = "Trash 1 installed card";
    const labels = (s: GameState) =>
      anyOrder(s.pendingChoice?.options.map((o) => o.label) ?? []);
    // Three cards, so after one is trashed the second subroutine still asks.
    const RIG = ["cyberdelia", "caldera", "feedback-filter"];
    const LEFT = ["cyberdelia-1", "feedback-filter-1"];

    /** The first subroutine resolves with the three cards of RIG installed, and the Runner is asked. */
    function asked(money: Money): GameState {
      const s = toInterrupt(running(ice, RIG, money), ice);
      expect(s.pendingChoice).toMatchObject({
        chooser: "runner",
        sourceId: `${ice}-1`,
      });
      return s;
    }

    /** Both ways out are offered, and paying leaves `left` and every card installed. */
    function expectPays(s: GameState, left: ReturnType<typeof credits>) {
      expect(labels(s), "both ways out are offered").toEqual(
        anyOrder([PAY, TRASH]),
      );
      const paid = takeListed(s, optionFor(s, PAY)).state;
      expect(credits(paid)).toEqual(left);
      expect(paid.runner.installed).toEqual(s.runner.installed);
    }

    it("with an empty pool, the Runner may pay from the bad publicity fund (CR 10.6.2, 1.16.1)", () => {
      expectPays(asked({ fund: cost }), { pool: 0, fund: 0, toolkit: 0 });
    });

    it("with an empty pool, the Runner may pay from Penumbral Toolkit (CR 1.10.4c, 1.16.1)", () => {
      expectPays(asked({ toolkit: true }), {
        pool: 0,
        fund: 0,
        toolkit: 4 - cost,
      });
    });

    it("with an empty pool and enough in the fund, the Runner may trash a card instead and keep the fund (CR 10.6.2)", () => {
      let s = asked({ fund: cost });
      expect(labels(s), "both ways out are offered").toEqual(
        anyOrder([PAY, TRASH]),
      );
      s = takeListed(s, optionFor(s, TRASH)).state;
      s = takeListed(s, optionFor(s, "Trash Caldera")).state;
      expect(s.runner.discardPile).toContain("caldera-1");
      expect(anyOrder(s.runner.installed)).toEqual(LEFT);
      expect(credits(s)).toEqual({ pool: 0, fund: cost, toolkit: 0 });
    });

    it("control: with the cost in the pool and nothing else, the Runner may pay from the pool (CR 1.10.3c)", () => {
      expectPays(asked({ pool: cost }), { pool: 0, fund: 0, toolkit: 0 });
    });

    it("control: with an empty pool and 1 credit too few in the fund, the Runner can only trash a card (CR 1.16.1)", () => {
      const s = asked({ fund: cost - 1 });
      expect(labels(s)).toEqual(
        anyOrder([
          "Trash Cyberdelia",
          "Trash Caldera",
          "Trash Feedback Filter",
        ]),
      );
      const after = takeListed(s, optionFor(s, "Trash Caldera")).state;
      expect(after.runner.discardPile).toContain("caldera-1");
      expect(anyOrder(after.runner.installed)).toEqual(LEFT);
      expect(credits(after)).toEqual({ pool: 0, fund: cost - 1, toolkit: 0 });
    });
  },
);

describe("Caprice Nisei: the Runner chooses how to pay their bid after learning the Corp's (CR 10.14.4c)", () => {
  const CAPRICE = "caprice-nisei-1";

  /** The Runner, with 2 in the pool and 2 in the fund, bids 2, and the Corp bids `bid`. */
  function bothBid(bid: number) {
    let s = newGame({ hq: ["caprice-nisei", "ice-wall"] });
    s = rez(corpInstall(s, CAPRICE, "new"), CAPRICE);
    const server = serverOf(s, CAPRICE);
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: server }));
    s.runner.credits = 2;
    s.corp.badPublicity = 2;
    s = act(s, { type: "basic_run", serverId: server });
    s = walkToListed(s, (legal) =>
      legal.find((a) => a.type === "psi_runner_bid"),
    );
    s = takeListed(s, { type: "psi_runner_bid", amount: 2 }).state;
    expect(s.pendingChoice, "not asked before the Corp's bid").toBeNull();
    return takeListed(s, { type: "psi_corp_bid", amount: bid });
  }

  it.each([0, 1, 2])(
    "with a Corp bid of %i, the Runner is told that bid as they are asked how to divide their 2 credits (CR 10.14.4c, 1.10.3c)",
    (bid) => {
      const { state: s } = bothBid(bid);
      expect(credits(s), "nothing is paid yet").toMatchObject({
        pool: 2,
        fund: 2,
      });
      const shown = getPublicView(s, "runner").pendingChoice;
      expect(shown?.chooser).toBe("runner");
      expect(anyOrder(shown!.options.map((o) => o.label))).toEqual(
        anyOrder([0, 1, 2].map((n) => `${n} from bad publicity`)),
      );
      expect(shown!.prompt ?? "").toMatch(new RegExp(`Corp bid ${bid}\\b`));
    },
  );

  // The bids differ, so the run ends and the fund's remaining credits go back
  // to the bank (CR 10.6.3b): the pool shows what was taken from it.
  it.each([
    { bid: 0, n: 0 },
    { bid: 0, n: 1 },
    { bid: 1, n: 1 },
    { bid: 1, n: 2 },
  ])(
    "control: with a Corp bid of $bid, paying $n from the fund leaves $n in the pool, and the run ends (CR 10.14.4c)",
    ({ bid, n }) => {
      const { before, state } = bothBid(bid);
      const s = payWith(state, n);
      expect(s.runner.credits).toBe(n);
      expect(s.corp.credits).toBe(before.corp.credits - bid);
      expect(s.run).toBeNull();
    },
  );

  it.each([0, 1, 2])(
    "control: with a Corp bid of 2, paying %i from the fund takes that many from it and the rest from the pool, and the run goes on (CR 10.14.4c)",
    (n) => {
      const { before, state } = bothBid(2);
      const s = payWith(state, n);
      expect(credits(s)).toMatchObject({ pool: n, fund: 2 - n });
      expect(s.corp.credits).toBe(before.corp.credits - 2);
      expect(s.run).not.toBeNull();
    },
  );
});
