/**
 * What a card's payment does at its edges: the player who cannot pay is not
 * offered it, or the payment is refused (CR 1.16.1), and the one who can pays
 * from their own credits. The cards are put in place and the credits set
 * directly; each effect then runs through the engine's own effect code.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  evalEffect,
  fx,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import { act, newGame } from "../../helpers/game.js";
import {
  newRemote,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** A game with `corp` and `runner` credits in the pools. */
function game(
  corp: number,
  runner: number,
  runnerIdentity?: string,
): GameState {
  const s = newGame({
    corpIdentity: "weyland-consortium-building-a-better-world",
    ...(runnerIdentity ? { runnerIdentity } : {}),
  });
  s.corp.credits = corp;
  s.runner.credits = runner;
  return s;
}

/** Runs one effect of the card and returns its result. */
const run = (s: GameState, sourceId: string, effect: Effect) =>
  evalEffect({ state: s, sourceId }, effect);

const offered = (s: GameState) =>
  s.pendingChoice && {
    who: s.pendingChoice.chooser,
    options: s.pendingChoice.options.map((o) => o.id),
  };

const pick = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

const pools = (s: GameState) => [s.corp.credits, s.runner.credits];

describe("A player who cannot pay is refused (CR 1.16.1)", () => {
  it.each([
    [
      "Shattered Remains",
      "shattered-remains",
      "corp:hq",
      fx.do({ kind: "pay_shattered_remains", hardwareCount: 1 }),
      "The Corp cannot pay 1¢ (CR 1.16.1).",
    ],
    [
      "Cupellation",
      "cupellation",
      "runner:installed",
      fx.do({ kind: "runner_pay_credits", amount: 1 }),
      "The Runner cannot pay 1¢ (CR 1.16.1).",
    ],
  ] as const)(
    "%s: the payment is refused and nothing is taken",
    (_, defId, zone, effect, error) => {
      const s = game(0, 0);
      const card = putCard(s, defId, zone);
      const r = run(s, card.id, effect);
      expect(r).toMatchObject({
        ok: false,
        error,
        cites: [{ number: "1.16.1" }],
      });
      expect(pools(s)).toEqual([0, 0]);
    },
  );

  it("419: the Corp pays with its own credits, whatever the Runner has", () => {
    const s = game(1, 9, "419-amoral-scammer");
    const pay = fx.do({ kind: "pay_419", credits: 1 });
    expect(run(s, s.runner.identityId, pay).ok).toBe(true);
    expect(pools(s)).toEqual([0, 9]);
    expect(run(s, s.runner.identityId, pay)).toMatchObject({
      ok: false,
      error: "The Corp cannot pay 1¢ (CR 1.16.1).",
      cites: [{ number: "1.16.1" }],
    });
    expect(pools(s)).toEqual([0, 9]);
  });
});

describe("A payment is offered only to a player who can make it (CR 1.16.1)", () => {
  const focus = (corp: number) => {
    const s = game(corp, 9);
    const card = putCard(s, "focus-group", "corp:play-area");
    const target = putCard(
      s,
      "hostile-takeover",
      `server:${newRemote(s)}:root`,
    );
    expect(
      run(s, card.id, fx.do({ kind: "may_pay_place", amount: 2 })).ok,
    ).toBe(true);
    return { s, target: target.id };
  };

  it("Focus Group: a Corp with 1 credit is not offered to pay 2", () => {
    expect(offered(focus(1).s)).toEqual({ who: "corp", options: ["decline"] });
  });

  it("Focus Group: a Corp with 2 credits pays them and places 2 counters", () => {
    const { s, target } = focus(2);
    expect(offered(s)).toEqual({
      who: "corp",
      options: ["pay-place", "decline"],
    });
    let next = pick(s, "pay-place");
    if (next.pendingChoice)
      next = pick(next, next.pendingChoice.options[0]!.id);
    expect(pools(next)).toEqual([0, 9]);
    expect(next.cards[target]!.advancementCounters).toBe(2);
  });

  it("Clyde Van Rite: a Runner with a credit may pay it and keeps their stack", () => {
    const s = game(5, 1);
    const card = putCard(s, "clyde-van-rite", "corp:play-area");
    const stack = s.runner.deck.length;
    run(s, card.id, fx.do({ kind: "pay_or_trash_top_stack" }));
    expect(offered(s)).toEqual({
      who: "runner",
      options: ["pay", "trash-top"],
    });
    const next = pick(s, "pay");
    expect(pools(next)).toEqual([5, 0]);
    expect(next.runner.deck).toHaveLength(stack);
  });

  it("Early Premiere: a Corp with no credits gets no choice", () => {
    const s = game(0, 5);
    const card = putCard(s, "early-premiere", "corp:play-area");
    putCard(s, "project-beale", `server:${newRemote(s)}:root`);
    run(s, card.id, fx.do({ kind: "pay_place_advancement" }));
    expect(offered(s)).toBeNull();
    s.corp.credits = 1;
    run(s, card.id, fx.do({ kind: "pay_place_advancement" }));
    expect(offered(s)?.who).toBe("corp");
  });

  it("Algernon: a Runner with 1 credit is not asked to pay 2", () => {
    const s = game(5, 1);
    const card = putCard(s, "algernon", "runner:installed");
    const kind =
      "may_pay_credits_gain_click_trash_at_turn_end_if_no_successful_run";
    run(s, card.id, fx.do({ kind, credits: 2 }));
    expect(offered(s)).toBeNull();
    s.runner.credits = 2;
    run(s, card.id, fx.do({ kind, credits: 2 }));
    expect(offered(s)).toEqual({
      who: "runner",
      options: ["pay-click", "decline"],
    });
  });
});

describe("An option that opens with a payment (CR 1.16.1, 1.16.11b)", () => {
  /** The choice in the card's printed instructions, as the card data has it. */
  const choice = (chooser: "corp" | "runner", first: Effect): Effect => ({
    op: "choose",
    chooser,
    options: [
      { id: "pay", label: "Pay", effect: first },
      {
        id: "decline",
        label: "Decline",
        effect: fx.do({ kind: "gain_credits", side: chooser, amount: 0 }),
      },
    ],
  });
  const loseOf = (side: "corp" | "runner", amount: number) =>
    fx.do({ kind: "lose_credits", side, amount });

  it("Lewi Guilherme: with no credits, losing 1 is still a choice, for it is no payment (CR 1.10.3b)", () => {
    const s = game(5, 0);
    const card = putCard(s, "lewi-guilherme", "runner:installed");
    run(s, card.id, choice("runner", loseOf("runner", 1)));
    expect(offered(s)).toEqual({ who: "runner", options: ["pay", "decline"] });
  });

  it.each([
    [2, ["decline"]],
    [3, ["pay", "decline"]],
  ])(
    "Sudden Commandment: a Corp with %i credits is offered %j",
    (corp, options) => {
      const s = game(corp, 9);
      const card = putCard(s, "sudden-commandment", "corp:play-area");
      s.turn.mandatesPlayedThisTurn = 1;
      const click = fx.do({ kind: "gain_clicks", side: "corp", amount: 1 });
      run(
        s,
        card.id,
        choice("corp", {
          op: "if",
          cond: { op: "first_mandate_this_turn" },
          then: { op: "seq", effects: [loseOf("corp", 3), click] },
        }),
      );
      expect(offered(s)).toEqual({ who: "corp", options });
    },
  );
});

/** A run on HQ, encountering the rezzed ice, with the cards installed. */
function encounter(
  iceDef: string,
  installed: readonly string[],
  runner: number,
): GameState {
  const s = playToRunnerAction(game(5, 5));
  const ice = putCard(s, iceDef, "server:hq:ice", { id: "the-ice" });
  ice.rezzed = true;
  ice.faceup = true;
  for (const id of installed) putCard(s, id, "runner:installed", { id });
  s.corp.credits = 5;
  s.runner.credits = runner;
  return startRunAt(s, "hq", "encounter_ice", 0);
}

describe("An effect that needs a payment does nothing unpaid (CR 1.16.1)", () => {
  it.each([
    ["with 1 of the 2 credits is offered nothing", 1, null],
    [
      "with 2 credits may pay",
      2,
      { who: "runner", options: ["derez:asset", "decline"] },
    ],
  ] as const)("Councilman: a Runner %s", (_when, credits, expected) => {
    const s = game(5, credits);
    putCard(s, "councilman", "runner:installed", { id: "councilman" });
    const asset = putCard(
      s,
      "marilyn-campaign",
      `server:${newRemote(s)}:root`,
      {
        id: "asset",
      },
    );
    asset.rezzed = true;
    asset.faceup = true;
    const result = run(
      s,
      "councilman",
      fx.do({ kind: "may_derez_rezzed", cardId: "asset" }),
    );
    expect(result).toEqual({ ok: true });
    expect(offered(s)?.who ?? null).toBe(expected?.who ?? null);
    expect(offered(s)?.options.length ?? 0).toBe(expected?.options.length ?? 0);
    expect(pools(s)).toEqual([5, credits]);
  });

  it.each([
    ["with 1 credit and 2 tags pays nothing and accesses nothing", 1, 1, 0],
    ["with 2 credits and 2 tags pays both", 2, 0, 1],
  ] as const)(
    "Counter Surveillance: a Runner %s",
    (_when, credits, left, offers) => {
      const s = game(5, credits);
      s.runner.tags = 2;
      putCard(s, "counter-surveillance", "runner:installed", { id: "cs" });
      putCard(s, "hedge-fund", "corp:hq");
      run(s, "cs", fx.do({ kind: "counter_surveillance_on_success" }));
      expect(s.runner.credits).toBe(left);
      expect(s.pendingChoice ? 1 : 0).toBe(offers);
    },
  );

  it.each([
    ["with 2 credits accesses the card, offered no payment", 2, null],
    [
      "with 3 credits may pay them",
      3,
      { who: "runner", options: ["pay-avoid-access", "access-card"] },
    ],
  ] as const)("Otoroshi: a Runner %s", (_when, credits, expected) => {
    const s = encounter("otoroshi", [], credits);
    const target = putCard(
      s,
      "hostile-takeover",
      `server:${newRemote(s)}:root`,
    );
    const result = run(
      s,
      "the-ice",
      fx.do({
        kind: "place_advancements_then_access_unless_pay",
        cardId: target.id,
        amount: 3,
        credits: 3,
      }),
    );
    expect(result.ok).toBe(true);
    expect(s.cards[target.id]!.advancementCounters).toBe(3);
    if (expected) expect(offered(s)).toEqual(expected);
    else {
      expect(s.pendingChoice).toBeNull();
      expect(s.pendingAccess).toMatchObject({ cardId: target.id });
    }
    expect(s.runner.credits).toBe(credits);
  });

  it("Utae: a Runner with 1 credit breaks one subroutine, not two", () => {
    const s = encounter("enigma", ["utae"], 1);
    s.run!.encounter!.broken = [false, false];
    run(
      s,
      "utae",
      fx.do({
        kind: "break_encounter_subroutine",
        maxSubs: 99,
        requireSubtype: "code gate",
        payCreditsPerBrokenSub: 1,
      }),
    );
    expect(s.run!.encounter!.broken.filter(Boolean)).toHaveLength(1);
    expect(s.runner.credits).toBe(0);
  });
});

describe("Spending X credits (CR 1.16.1)", () => {
  it("Corporate Troubleshooter: ice derezzed since gets no strength and takes no credits", () => {
    const s = encounter("ice-wall", [], 5);
    putCard(s, "corporate-troubleshooter", "server:hq:root", { id: "ct" });
    s.cards["the-ice"]!.rezzed = false;
    s.cards["the-ice"]!.faceup = false;
    const result = run(
      s,
      "ct",
      fx.do({
        kind: "fortify_ice_spend_x_resolve",
        iceId: "the-ice",
        amount: 2,
      }),
    );
    expect(result).toEqual({ ok: true });
    expect(pools(s)).toEqual([5, 5]);
  });

  it("Fawkes: X credits with none from a stealth card are refused", () => {
    const s = encounter("ice-wall", ["fawkes"], 5);
    const result = run(
      s,
      "fawkes",
      fx.do({ kind: "spend_x_pump_resolve", amount: 2 }),
    );
    expect(result).toMatchObject({
      ok: false,
      error: "Cannot spend 2¢ with at least 1 from a stealth card (CR 1.16.1).",
    });
    expect((result as { cites: { number: string }[] }).cites).toHaveLength(1);
    expect(s.runner.credits).toBe(5);
  });
});

describe("Unless they pay two costs at once (CR 1.16.10b, 10.6.2)", () => {
  it("Thule Subsea: the Runner spends the click, 1 credit of the pool and 1 of the bad publicity fund", () => {
    let s = encounter("ice-wall", [], 1);
    putCard(s, "sure-gamble", "runner:grip");
    s.badPublicityFund = 1;
    s.runner.clicks = 2;
    run(
      s,
      s.corp.identityId,
      fx.do({
        kind: "unless",
        payer: "runner",
        cost: fx.seq(
          fx.do({ kind: "lose_clicks", side: "runner", amount: 1 }),
          fx.do({ kind: "lose_credits", side: "runner", amount: 2 }),
        ),
        instruction: fx.do({ kind: "core_damage", amount: 1 }),
      }),
    );
    expect(offered(s)?.who).toBe("runner");
    s = pick(s, s.pendingChoice!.options[0]!.id);
    expect([s.runner.credits, s.badPublicityFund, s.runner.clicks]).toEqual([
      0, 0, 1,
    ]);
    expect(s.runner.coreDamage ?? 0).toBe(0);
  });
});
