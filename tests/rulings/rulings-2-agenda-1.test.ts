/**
 * Official rulings on agendas, TL-rulings-2 batch agenda-1 (CR audit tool
 * 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Each ruling was rechecked against its card's NetrunnerDB page as it reads
 * today: where netrunnerdb.com has replaced a ruling, the replacement is cited
 * and tested; a later question on the page has its own test, titled
 * "follow-up"; a ruling no longer on the page is kept only where the CR or the
 * printed text gives the same answer, cited in its comment. Every game is set
 * up by legal moves from `newGame`; the expected values come from the ruling,
 * the printed text and the CR (v26.03), not from the engine.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { setRng } from "../../src/state/rng.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { accessFromHq } from "../helpers/setup.js";
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

afterEach(() => setRng(null));

// ---------------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------------

/**
 * A Corp identity with no ability that acts on scoring, installing,
 * damage or credits (its one ability gives bioroid ice +1 strength), so
 * the default identity's score choice does not open in these tests.
 */
const PLAIN_CORP = "haas-bioroid-stronger-together";

/** Hedge Funds to put under the cards a test deals into R&D, so the Corp does not deck out over several turns. */
const PAD = Array.from({ length: 12 }, () => "hedge-fund");

/** A new game with the plain Corp identity and padded R&D. */
function game(cards: Deal = {}): GameState {
  return newGame({
    corpIdentity: PLAIN_CORP,
    ...cards,
    rd: [...(cards.rd ?? []), ...PAD],
  });
}

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok)
    throw new Error(`${action.type} refused at ${s.timingKey}: ${r.error}`);
  return r.state;
}

function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** Answer the open choice with the option `optionId`. */
function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

/** Answer the open choice with the first option whose id contains `part`. */
function chooseLike(s: GameState, part: string): GameState {
  const id = optionIds(s).find((o) => o.includes(part));
  if (!id)
    throw new Error(`no option with ${part}: ${optionIds(s).join(", ")}`);
  return choose(s, id);
}

function listed(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

/** The cards hosted on `hostId`. */
function hostedOn(s: GameState, hostId: string): string[] {
  return Object.values(s.cards)
    .filter((c) => c.hostId === hostId)
    .map((c) => c.id);
}

/**
 * From the Corp's action, install the agenda `cardId` in a new remote and
 * advance it to `counters` advancement counters over as many Corp turns as
 * it takes, without scoring it. Returns at a Corp action.
 */
function advanceTo(s: GameState, cardId: string, counters: number): GameState {
  s = toCorpAction(s);
  s = corpInstall(s, cardId, "new");
  for (let turn = 0; turn < 10; turn++) {
    while (
      (s.cards[cardId]!.advancementCounters ?? 0) < counters &&
      s.corp.clicks > 0
    ) {
      s = advance(s, cardId);
    }
    if ((s.cards[cardId]!.advancementCounters ?? 0) >= counters) return s;
    s = toCorpAction(endTurn(s));
  }
  throw new Error(`advanceTo: ${cardId} did not reach ${counters}`);
}

// ---------------------------------------------------------------------------
// Architect Deployment Test
// ---------------------------------------------------------------------------

describe("Architect Deployment Test", () => {
  it.skip("Architect Deployment Test: the cards the Corp looked at and did not install stay in R&D in the order they were in (ruling 1; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    let s = game({
      hq: ["architect-deployment-test"],
      rd: [
        "ice-wall",
        "enigma",
        "ice-wall",
        "enigma",
        "ice-wall",
        "enigma",
        "ice-wall",
        "enigma",
      ],
    });
    s.corp.credits = 20; // enough to advance; not what the test is about
    s = advanceTo(s, "architect-deployment-test-1", 4);
    const before = [...s.corp.deck];
    s = score(s, "architect-deployment-test-1");
    // Install the third card looked at, a piece of ice, protecting HQ.
    const third = before[2]!;
    expect(third).toMatch(/^(ice-wall|enigma)-/);
    s = choose(s, `rd-look-install-rez:${third}`);
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice).toContain(third);
    // The other four looked-at cards, and every card under them, in order.
    expect(s.corp.deck).toEqual(before.filter((id) => id !== third));
  });
});

// ---------------------------------------------------------------------------
// Armed Intimidation
// ---------------------------------------------------------------------------

describe("Armed Intimidation", () => {
  it("Armed Intimidation: once the Runner chooses to take 2 tags, they may still prevent some of them (ruling 1)", () => {
    let s = game({ hq: ["armed-intimidation"], grip: ["decoy"] });
    s = toRunnerAction(s);
    s = runnerInstall(s, "decoy-1");
    s.corp.credits = 20; // enough to advance; not what the test is about
    s = installAndScore(s, "armed-intimidation-1");
    s = choose(s, "tags");
    // Decoy: "[trash]: Prevent 1 tag."
    s = act(s, {
      type: "use_paid_ability",
      cardId: "decoy-1",
      abilityId: "decoy-prevent-tag",
    });
    s = act(s, { type: "accept_tags" });
    expect(s.runner.tags).toBe(1);
    expect(s.runner.discardPile).toContain("decoy-1");
  });
});

// ---------------------------------------------------------------------------
// Brain Rewiring
// ---------------------------------------------------------------------------

describe("Brain Rewiring", () => {
  /** A random stream that repeats `values`. */
  const stream = (values: number[]) => {
    let i = 0;
    return () => values[i++ % values.length]!;
  };

  /**
   * Score Brain Rewiring with a grip of 4 cards and spend `spend` credits
   * with the random stream `rng`. Returns the cards put on the bottom of
   * the stack, top to bottom, and whether a choice was left open.
   */
  function rewire(rng: () => number, spend: number) {
    let s = game({
      hq: ["brain-rewiring"],
      grip: ["sure-gamble", "diesel", "corroder"],
    });
    s.corp.credits = 20; // enough to advance and spend; not what the test is about
    s = installAndScore(s, "brain-rewiring-1");
    const stackBefore = s.runner.deck.length;
    s = choose(s, "accept");
    setRng(rng);
    try {
      s = choose(s, `br:${spend}`);
    } finally {
      setRng(null);
    }
    // The Runner drew 1 from the top, so the bottom `spend` cards are new.
    const bottom = s.runner.deck.slice(stackBefore - 1);
    return { bottom, open: s.pendingChoice };
  }

  const rngs = [
    () => 0.01,
    () => 0.99,
    stream([0.5, 0.2, 0.8, 0.35]),
    stream([0.7, 0.9, 0.1, 0.6]),
  ];

  it("Brain Rewiring: both which grip cards go and the order they go to the bottom of the stack are random (ruling 1)", () => {
    // Which cards: 1 card of 4, under different random streams.
    const picked = rngs.map((r) => rewire(r, 1));
    for (const p of picked) {
      expect(p.open).toBeNull();
      expect(p.bottom).toHaveLength(1);
    }
    expect(new Set(picked.map((p) => p.bottom[0])).size).toBeGreaterThan(1);
    // The order: all 4 cards go, under different random streams.
    const orders = rngs.map((r) => rewire(r, 4));
    for (const o of orders) {
      expect(o.open).toBeNull();
      expect([...o.bottom].sort()).toEqual(
        ["corroder-1", "diesel-1", "runner-program-1", "sure-gamble-1"].sort(),
      );
    }
    expect(new Set(orders.map((o) => o.bottom.join(","))).size).toBeGreaterThan(
      1,
    );
  });
});

// ---------------------------------------------------------------------------
// Cyberdex Sandbox
// ---------------------------------------------------------------------------

describe("Cyberdex Sandbox", () => {
  function scored(): GameState {
    const s = game({ hq: ["cyberdex-sandbox"] });
    s.corp.credits = 20; // enough to advance; not what the test is about
    return installAndScore(s, "cyberdex-sandbox-1");
  }

  it("Cyberdex Sandbox: the Corp may purge virus counters even when no virus counter is in play (ruling 1; CR 10.1.2)", () => {
    const s = scored();
    expect(Object.values(s.cards).some((c) => (c.virusCounters ?? 0) > 0)).toBe(
      false,
    );
    expect(optionIds(s)).toContain("purge");
  });

  it("Cyberdex Sandbox: purging with its scoring ability is the first purge of the turn, so its first ability gains the Corp 4 credits (ruling 1; follow-up)", () => {
    const s = scored();
    const before = snapshot(s);
    const after = choose(s, "purge");
    expectStateDelta(before, after, { "corp.credits": 4 });
  });
});

// ---------------------------------------------------------------------------
// Glenn Station
// ---------------------------------------------------------------------------

describe("Glenn Station", () => {
  it("Glenn Station: it hosts no card when it is scored, only through its click ability (ruling 3)", () => {
    let s = game({ hq: ["glenn-station", "hedge-fund"] });
    s.corp.credits = 20; // enough to advance; not what the test is about
    s = installAndScore(s, "glenn-station-1");
    // Scoring opens no choice to host a card, and nothing is hosted.
    expect(s.pendingChoice?.sourceId).not.toBe("glenn-station-1");
    expect(hostedOn(s, "glenn-station-1")).toEqual([]);
    // Control: on the Corp's next turn the click ability hosts a card.
    s = toCorpAction(endTurn(s));
    s = act(s, {
      type: "use_paid_ability",
      cardId: "glenn-station-1",
      abilityId: "glenn-host",
    });
    if (s.pendingChoice) s = chooseLike(s, "hedge-fund-1");
    expect(hostedOn(s, "glenn-station-1")).toEqual(["hedge-fund-1"]);
  });
});

// ---------------------------------------------------------------------------
// Mandatory Seed Replacement
// ---------------------------------------------------------------------------

describe("Mandatory Seed Replacement", () => {
  it("Mandatory Seed Replacement: after the rearrangement each server has as many ice as before, and no server is made (ruling 1)", () => {
    let s = game({
      hq: ["mandatory-seed-replacement", "ice-wall", "enigma", "ice-wall"],
    });
    s.corp.credits = 20; // enough to install and advance; not what the test is about
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "rd" });
    s = installAndScore(s, "mandatory-seed-replacement-1");
    const servers = Object.keys(s.servers).sort();
    // Move R&D's Ice Wall to HQ's outermost position, then take the first
    // option of each choice until the rearrangement is done.
    s = choose(s, "arrange:hq:0:ice-wall-2");
    for (let i = 0; i < 6 && s.pendingChoice; i++) {
      for (const id of optionIds(s)) {
        // No option puts ice in a position the server did not have.
        expect(id).not.toMatch(/^arrange:hq:[2-9]/);
        expect(id).not.toMatch(/^arrange:rd:[1-9]/);
        expect(id).not.toMatch(/^arrange:(archives|remote)/);
      }
      s = choose(s, optionIds(s)[0]!);
    }
    expect(s.pendingChoice).toBeNull();
    expect(s.servers.hq.ice).toHaveLength(2);
    expect(s.servers.hq.ice).toContain("ice-wall-2");
    expect(s.servers.rd.ice).toHaveLength(1);
    expect(s.servers.archives.ice).toHaveLength(0);
    expect(Object.keys(s.servers).sort()).toEqual(servers);
  });
});

// ---------------------------------------------------------------------------
// New Construction
// ---------------------------------------------------------------------------

describe("New Construction", () => {
  it("New Construction: its ability cannot install a piece of ice, which goes protecting a server, not in a root (ruling 1)", () => {
    let s = game({ hq: ["new-construction", "ice-wall", "pad-campaign"] });
    s.corp.credits = 20; // enough to install and advance; not what the test is about
    s = corpInstall(s, "new-construction-1", "new");
    s = advance(s, "new-construction-1");
    s = choose(s, "accept");
    const ids = optionIds(s);
    expect(ids.some((id) => id.includes("ice-wall-1"))).toBe(false);
    // Control: an asset in HQ is offered.
    expect(ids.some((id) => id.includes("pad-campaign-1"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Reeducation
// ---------------------------------------------------------------------------

describe("Reeducation", () => {
  /** Score Reeducation and add 2 cards from HQ to the bottom of R&D. */
  function reeducate(grip: string[]) {
    let s = game({ hq: ["reeducation", "hedge-fund", "hedge-fund"], grip });
    s.corp.credits = 20; // enough to advance; not what the test is about
    s = installAndScore(s, "reeducation-1");
    const before = snapshot(s);
    s = choose(s, "add:hedge-fund-1");
    s = choose(s, "add:hedge-fund-2");
    s = choose(s, "done");
    return { before, s };
  }

  it("Reeducation: when the Runner has fewer grip cards than the Corp added, they add none to the stack (ruling 1)", () => {
    const { before, s } = reeducate([]);
    expect(before.runner.hand).toHaveLength(1);
    expect(s.runner.hand).toEqual(before.runner.hand);
    expect(s.runner.deck).toEqual(before.runner.deck);
    // Control: the Corp's part resolved.
    expect(s.corp.deck.slice(-2).sort()).toEqual(
      ["hedge-fund-1", "hedge-fund-2"].sort(),
    );
  });

  it("Reeducation: control, with at least as many grip cards as the Corp added, the Runner adds that many to the stack (ruling 1)", () => {
    const { before, s } = reeducate(["sure-gamble", "diesel"]);
    expect(before.runner.hand).toHaveLength(3);
    expectStateDelta(before, s, {
      "runner.hand.length": -2,
      "runner.deck.length": 2,
    });
  });
});

// ---------------------------------------------------------------------------
// Forfeiting to rez Archer: Glenn Station, Braintrust, Remote Enforcement
// ---------------------------------------------------------------------------

/**
 * From the Corp's action, with Archer in HQ: install it protecting HQ, play
 * to the Runner's turn, run HQ and pass until the Corp may rez Archer.
 */
function approachArcher(s: GameState): GameState {
  s = corpInstall(s, "archer-1", { ice: "hq" });
  s = toRunnerAction(s);
  s = act(s, { type: "basic_run", serverId: "hq" });
  for (let i = 0; i < 10; i++) {
    if (listed(s, (a) => a.type === "rez_ice" && a.cardId === "archer-1")) {
      return s;
    }
    s = take(s, { type: "pass_window" });
  }
  throw new Error("approachArcher: Archer was never offered to rez");
}

describe("Glenn Station", () => {
  it("Glenn Station: when it is forfeited, the card it hosts is trashed (ruling 3)", () => {
    let s = game({ hq: ["glenn-station", "hedge-fund", "archer"] });
    s.corp.credits = 30; // enough to advance and rez; not what the test is about
    s = installAndScore(s, "glenn-station-1");
    s = toCorpAction(endTurn(s));
    s = act(s, {
      type: "use_paid_ability",
      cardId: "glenn-station-1",
      abilityId: "glenn-host",
    });
    s = choose(s, "glenn-host:hedge-fund-1");
    expect(hostedOn(s, "glenn-station-1")).toEqual(["hedge-fund-1"]);
    s = approachArcher(s);
    // Archer: "As an additional cost to rez this ice, forfeit 1 agenda."
    s = take(s, { type: "rez_ice", cardId: "archer-1" });
    if (s.pendingChoice) s = chooseLike(s, "glenn-station-1");
    expect(s.cards["archer-1"]!.rezzed).toBe(true);
    expect(s.corp.scoreArea).not.toContain("glenn-station-1");
    expect(s.corp.discardPile).toContain("hedge-fund-1");
  });
});

describe("Braintrust", () => {
  // No longer on the card's page. CR 1.16.2a sets a cost's value by applying
  // each effect that lowers it before it is paid, and CR 1.16.10b pays every
  // additional cost at once with the cost it adds to, so Braintrust still
  // lowers Archer's rez cost while it is the agenda forfeited to pay it.
  it("Braintrust: with 1 agenda counter, forfeiting it to rez Archer costs 3 credits plus the forfeit (ruling 2; CR 1.16.10b)", () => {
    let s = game({ hq: ["braintrust", "archer"] });
    s.corp.credits = 30; // enough to advance and rez; not what the test is about
    // 5 advancement counters: 2 over 3, so 1 agenda counter.
    s = advanceTo(s, "braintrust-1", 5);
    s = score(s, "braintrust-1");
    expect(s.cards["braintrust-1"]!.agendaCounters).toBe(1);
    s = toCorpAction(endTurn(s));
    s = approachArcher(s);
    const before = snapshot(s);
    s = take(s, { type: "rez_ice", cardId: "archer-1" });
    if (s.pendingChoice) s = chooseLike(s, "braintrust-1");
    expect(s.cards["archer-1"]!.rezzed).toBe(true);
    expect(s.corp.scoreArea).not.toContain("braintrust-1");
    expectStateDelta(before, s, { "corp.credits": -3 });
  });
});

describe("Remote Enforcement", () => {
  it("Remote Enforcement: an Archer it installs stays unrezzed when the Corp does not forfeit an agenda (ruling 1)", () => {
    let s = game({
      hq: ["remote-enforcement", "pad-campaign", "hostile-takeover"],
      rd: [...PAD.slice(0, 6), "archer"],
    });
    s.corp.credits = 30; // enough to install and advance; not what the test is about
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = installAndScore(s, "hostile-takeover-1");
    s = installAndScore(s, "remote-enforcement-1");
    s = choose(s, "accept");
    s = choose(s, "re:archer-1");
    s = choose(s, `install-dest:${remote}`);
    // The Corp has agendas it could forfeit, and does not.
    s = chooseLike(s, "rez-decline");
    expect(s.servers[remote as ServerId].ice).toContain("archer-1");
    expect(s.cards["archer-1"]!.rezzed).toBe(false);
    expect(s.corp.scoreArea).toEqual(
      expect.arrayContaining(["hostile-takeover-1", "remote-enforcement-1"]),
    );
  });
});

// ---------------------------------------------------------------------------
// Runs that steal or access an agenda
// ---------------------------------------------------------------------------

/** Pass the run's windows (no jack out) until the Runner may access a card. */
function toAccess(s: GameState): GameState {
  for (let i = 0; i < 20; i++) {
    if (listed(s, (a) => a.type === "access_card")) return s;
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "continue_run") ??
      l.find((a) => a.type === "pass_window");
    if (!next) break;
    s = act(s, next);
  }
  throw new Error(`toAccess: no access offered at ${s.timingKey}`);
}

/** The cards the Corp's seat has seen revealed. */
function revealedToCorp(s: GameState): string[] {
  return getPublicView(s, "corp").reveals.flatMap((r) =>
    r.cards.map((c) => c.defId),
  );
}

describe("NAPD Contract", () => {
  function accessNapd(): GameState {
    let s = game({ rd: ["hedge-fund", "napd-contract"] });
    s = toRunnerAction(s);
    expect(s.corp.deck[0]).toBe("napd-contract-1");
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = toAccess(s);
    return take(s, { type: "access_card", cardId: "napd-contract-1" });
  }

  it("NAPD Contract: a Runner who accesses it in R&D may steal it by paying 4 credits (ruling 3)", () => {
    const s = accessNapd();
    const before = snapshot(s);
    const after = take(s, { type: "steal_agenda", cardId: "napd-contract-1" });
    expect(after.runner.scoreArea).toContain("napd-contract-1");
    expectStateDelta(before, after, { "runner.credits": -4 });
  });

  it("NAPD Contract: when the Runner does not pay to steal it from R&D, it is not revealed (ruling 3)", () => {
    let s = accessNapd();
    s = take(s, { type: "finish_access" });
    expect(s.corp.deck).toContain("napd-contract-1");
    expect(revealedToCorp(s)).not.toContain("napd-contract");
  });
});

describe("Obokata Protocol", () => {
  it.skip("Obokata Protocol: Tori Hanzō cannot turn the net damage the Runner suffers to steal it into core damage (ruling 1; filed, area 11, CR 1.16.1a: Tori Hanzo is offered on the net damage paid as a cost)", () => {
    let s = game({
      hq: ["obokata-protocol", "tori-hanzo"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 20; // enough to install and rez; not what the test is about
    s = corpInstall(s, "obokata-protocol-1", "new");
    const remote = serverOf(s, "obokata-protocol-1");
    s = corpInstall(s, "tori-hanzo-1", { root: remote });
    s = rez(s, "tori-hanzo-1");
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: remote });
    s = toAccess(s);
    s = take(s, { type: "access_card", cardId: "obokata-protocol-1" });
    const before = snapshot(s);
    s = take(s, { type: "steal_agenda", cardId: "obokata-protocol-1" });
    // Tori Hanzō: "The first time you would do 1 or more net damage": the
    // Runner suffering net damage as a cost is not damage the Corp does.
    expect(
      listed(
        s,
        (a) => a.type === "use_paid_ability" && a.cardId === "tori-hanzo-1",
      ),
    ).toBe(false);
    if (listed(s, (a) => a.type === "accept_damage")) {
      s = take(s, { type: "accept_damage" });
    }
    expect(s.runner.scoreArea).toContain("obokata-protocol-1");
    expect(s.runner.coreDamage).toBe(0);
    expectStateDelta(before, s, { "runner.hand.length": -4 });
  });
});

describe("Fetal AI", () => {
  it("Fetal AI: a Runner who accesses it in Archives must pay 2 credits to steal it, and suffers no net damage (ruling 2)", () => {
    let s = game({ hq: ["fetal-ai", ...PAD.slice(0, 5)] });
    // The Corp clicks for credits, then discards Fetal AI to hand size.
    for (let i = 0; i < 30; i++) {
      const l = legalActions(s);
      const discard = l.find((a) => a.type === "discard_to_hand_size");
      if (discard) break;
      const next =
        l.find((a) => a.type === "basic_gain_credit") ??
        l.find((a) => a.type === "pass_window");
      if (!next) break;
      s = take(s, next);
    }
    const extra = s.corp.hand.length - 5;
    const discards = [
      "fetal-ai-1",
      ...s.corp.hand.filter((id) => id !== "fetal-ai-1"),
    ].slice(0, extra);
    s = take(s, { type: "discard_to_hand_size", cardIds: discards });
    expect(s.corp.discardPile).toContain("fetal-ai-1");
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = toAccess(s);
    const before = snapshot(s);
    s = take(s, { type: "access_card", cardId: "fetal-ai-1" });
    expect(s.runner.hand).toEqual(before.runner.hand);
    s = take(s, { type: "steal_agenda", cardId: "fetal-ai-1" });
    expect(s.runner.scoreArea).toContain("fetal-ai-1");
    expectStateDelta(before, s, { "runner.credits": -2 });
  });
});

describe("Sting!", () => {
  it("Sting!: the first copy does 1 net damage, a copy the other player then steals does 2, and a third copy scored by the first player does 2 (ruling 1)", () => {
    let s = game({
      hq: ["sting", "sting", "sting"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 30; // enough to install and advance; not what the test is about
    // 1: the Corp scores the first copy; the Runner has none.
    let before = snapshot(s);
    s = installAndScore(s, "sting-1");
    expectStateDelta(before, s, { "runner.hand.length": -1 });
    // 2: the Runner steals the second; the Corp has 1.
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "sting-2", "new");
    const remote = serverOf(s, "sting-2");
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: remote });
    before = snapshot(s);
    s = toAccess(s);
    s = take(s, { type: "access_card", cardId: "sting-2" });
    s = take(s, { type: "steal_agenda", cardId: "sting-2" });
    if (listed(s, (a) => a.type === "accept_damage")) {
      s = take(s, { type: "accept_damage" });
    }
    expect(s.runner.scoreArea).toContain("sting-2");
    expectStateDelta(before, s, { "runner.hand.length": -2 });
    // 3: the Corp scores the third; it has 1 and the Runner has 1.
    s = toCorpAction(s);
    before = snapshot(s);
    s = installAndScore(s, "sting-3");
    expectStateDelta(before, s, { "runner.hand.length": -2 });
  });
});

describe("Transport Monopoly", () => {
  /**
   * The Corp scores Transport Monopoly; the Runner installs Desperado and
   * runs R&D, where Hostile Takeover is on top. With `block`, the Corp
   * uses Transport Monopoly when the run begins.
   */
  function runRd(block: boolean) {
    let s = game({
      hq: ["transport-monopoly"],
      rd: Array.from({ length: 6 }, () => "hostile-takeover"),
      grip: ["desperado"],
    });
    s.corp.credits = 20; // enough to advance; not what the test is about
    s = installAndScore(s, "transport-monopoly-1");
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "desperado-1");
    const top = s.corp.deck[0]!;
    expect(top).toMatch(/^hostile-takeover-/);
    s = act(s, { type: "basic_run", serverId: "rd" });
    if (block) {
      const use = (a: Action) =>
        a.type === "use_paid_ability" && a.cardId === "transport-monopoly-1";
      while (!listed(s, use)) s = take(s, { type: "pass_window" });
      s = take(s, legalActions(s).find(use)!);
    }
    const before = snapshot(s);
    s = toAccess(s);
    s = take(s, { type: "access_card", cardId: top });
    s = take(s, { type: "steal_agenda", cardId: top });
    return { s, before, top };
  }

  it("Transport Monopoly: a run that cannot be declared successful still reaches the breach, where the Runner accesses cards, but Desperado does not see a successful run (ruling 1)", () => {
    const { s, before, top } = runRd(true);
    expect(s.runner.scoreArea).toContain(top);
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("Transport Monopoly: control, without it the run is successful and Desperado gains 1 credit (ruling 1)", () => {
    const { s, before, top } = runRd(false);
    expect(s.runner.scoreArea).toContain(top);
    expectStateDelta(before, s, { "runner.credits": 1 });
  });
});

describe("Viral Weaponization", () => {
  it("Viral Weaponization: its damage comes during the Corp's turn, so Genetics Pavilion does not stop I've Had Worse drawing all 3 cards (ruling 2)", () => {
    let s = game({
      hq: ["viral-weaponization", "genetics-pavilion"],
      grip: ["ive-had-worse"],
      stack: Array.from({ length: 6 }, () => "sure-gamble"),
    });
    s.corp.credits = 20; // enough to install, rez and advance; not what the test is about
    s = corpInstall(s, "genetics-pavilion-1", "new");
    s = rez(s, "genetics-pavilion-1");
    s = installAndScore(s, "viral-weaponization-1");
    const grip = s.runner.hand.length;
    expect(s.runner.hand).toContain("ive-had-worse-1");
    s = endTurn(s);
    // Each grip card was trashed by 1 net damage each, I've Had Worse among them.
    expect(s.runner.discardPile).toContain("ive-had-worse-1");
    expect(s.runner.discardPile).toHaveLength(grip);
    expect(s.runner.hand).toHaveLength(3);
  });
});

describe("False Lead", () => {
  it("False Lead: the Corp may forfeit 2 copies after the Runner gains clicks, and the Runner's turn goes on to the discard phase with no clicks (ruling 4)", () => {
    let s = game({ hq: ["false-lead", "false-lead"] });
    s.corp.credits = 20; // enough to advance; not what the test is about
    s = installAndScore(s, "false-lead-1");
    s = installAndScore(s, "false-lead-2");
    // Play on to the first window of the Runner's turn after they gain clicks.
    const forfeit = (id: string) => (a: Action) =>
      a.type === "use_paid_ability" && a.cardId === id;
    for (let i = 0; i < 40; i++) {
      if (s.activeSide === "runner" && s.runner.clicks > 0) break;
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "pass_window") ??
        l.find((a) => a.type === "basic_gain_credit") ??
        l.find((a) => a.type === "discard_to_hand_size");
      if (!next) break;
      s = take(s, next);
    }
    while (!listed(s, forfeit("false-lead-1"))) {
      expect(listed(s, (a) => a.type.startsWith("basic_"))).toBe(false);
      s = take(s, { type: "pass_window" });
    }
    expect(s.runner.clicks).toBe(4);
    s = take(s, legalActions(s).find(forfeit("false-lead-1"))!);
    s = take(s, legalActions(s).find(forfeit("false-lead-2"))!);
    expect(s.runner.clicks).toBe(0);
    // The Runner takes no action; play goes on to the Runner's discard.
    for (let i = 0; i < 10; i++) {
      expect(listed(s, (a) => a.type.startsWith("basic_"))).toBe(false);
      if (listed(s, (a) => a.type === "discard_to_hand_size")) break;
      s = take(s, { type: "pass_window" });
    }
    expect(listed(s, (a) => a.type === "discard_to_hand_size")).toBe(true);
    expect(s.activeSide).toBe("runner");
  });
});

/** From the Runner's action, run `server` and access `cardId` there. */
function runAndAccess(s: GameState, server: ServerId, cardId: string) {
  s = act(s, { type: "basic_run", serverId: server });
  s = toAccess(s);
  return take(s, { type: "access_card", cardId });
}

describe("Bellona", () => {
  it.skip("Bellona: paying its 5 credits to steal it is spending caused by a Corp card ability, so GameNET gains the Corp 1 credit (ruling 1; filed, area 11, CR 1.16.10: GameNET gives the Corp no credit for the steal cost)", () => {
    let s = game({
      hq: ["bellona"],
      corpIdentity: "gamenet-where-dreams-are-real",
    });
    s = corpInstall(s, "bellona-1", "new");
    const remote = serverOf(s, "bellona-1");
    s = toRunnerAction(s);
    s = runAndAccess(s, remote, "bellona-1");
    const before = snapshot(s);
    s = take(s, { type: "steal_agenda", cardId: "bellona-1" });
    expect(s.runner.scoreArea).toContain("bellona-1");
    expectStateDelta(before, s, { "runner.credits": -5, "corp.credits": 1 });
  });

  it("Bellona: control, GameNET gains the Corp 1 credit when Tollbooth makes the Runner pay 3 credits on a run (ruling 1)", () => {
    let s = game({
      hq: ["tollbooth"],
      corpIdentity: "gamenet-where-dreams-are-real",
    });
    s.corp.credits = 20; // enough to rez Tollbooth; not what the test is about
    s = corpInstall(s, "tollbooth-1", { ice: "hq" });
    s = toRunnerAction(s);
    const before = snapshot(s);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["tollbooth-1"] });
    expect(s.cards["tollbooth-1"]!.rezzed).toBe(true);
    // Rez cost 8, then GameNET's 1.
    expectStateDelta(before, s, { "runner.credits": -3, "corp.credits": -7 });
  });

  it.skip("Bellona: with 2 advancement counters and NAPD Cordon active, the Runner pays both costs at once, 13 credits, and GameNET gains the Corp 1 credit for each, 2 in all (ruling 1; follow-up, CR 1.16.10b; outdated in that part, CR 1.16.2b; filed, area 11, CR 1.16.10: GameNET gives the Corp no credit for the steal costs)", () => {
    let s = game({
      hq: ["bellona", "napd-cordon"],
      corpIdentity: "gamenet-where-dreams-are-real",
    });
    s.corp.credits = 20; // enough to advance; not what the test is about
    s = advanceTo(s, "bellona-1", 2);
    const remote = serverOf(s, "bellona-1");
    s = toCorpAction(endTurn(s));
    s = play(s, "napd-cordon-1");
    s = toRunnerAction(s);
    s.runner.credits = 20; // enough to pay to steal; not what the test is about
    s = runAndAccess(s, remote, "bellona-1");
    const before = snapshot(s);
    s = take(s, { type: "steal_agenda", cardId: "bellona-1" });
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      s = choose(s, optionIds(s)[0]!);
    }
    expect(s.runner.scoreArea).toContain("bellona-1");
    expectStateDelta(before, s, { "runner.credits": -13, "corp.credits": 2 });
  });
});

describe("Divested Trust", () => {
  it("Divested Trust: the Runner who steals their 7th agenda point wins while its ability is still pending (ruling 1; CR 10.3.1c)", () => {
    let s = game({
      hq: ["divested-trust"],
      rd: [
        "hedge-fund",
        "hedge-fund",
        "priority-requisition",
        "priority-requisition",
        "hostile-takeover",
      ],
    });
    s.corp.credits = 20; // enough to advance; not what the test is about
    s = installAndScore(s, "divested-trust-1");
    s = toRunnerAction(endTurn(s));
    expect(s.corp.deck.slice(0, 3)).toEqual([
      "priority-requisition-1",
      "priority-requisition-2",
      "hostile-takeover-1",
    ]);
    for (const id of ["priority-requisition-1", "priority-requisition-2"]) {
      s = runAndAccess(s, "rd", id);
      s = take(s, { type: "steal_agenda", cardId: id });
      // The Corp keeps Divested Trust for now.
      if (s.pendingChoice) s = chooseLike(s, "decline");
      s = toRunnerAction(s);
    }
    expect(getPublicView(s, "runner").self.scorePoints).toBe(6);
    s = runAndAccess(s, "rd", "hostile-takeover-1");
    s = take(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    expect(s.winner).toBe("runner");
    expect(s.done).toBe(true);
  });
});

describe("Divested Trust", () => {
  it.skip("Divested Trust: when the Runner steals a 3-point agenda, the Corp takes it back to HQ and the Runner steals it again, Punitive Counterstrike counts both steals, 6 meat damage (ruling 1; follow-up; filed, area 11, CR 1.2.1: Punitive Counterstrike counts only one of the two steals)", () => {
    let s = game({
      hq: ["divested-trust", "punitive-counterstrike"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "priority-requisition"],
      grip: [
        "public-sympathy",
        ...Array.from({ length: 6 }, () => "sure-gamble"),
      ],
    });
    s.corp.credits = 20; // enough to advance and play Punitive; not what the test is about
    // Public Sympathy lets the Runner keep 7 cards, enough to count 6 damage.
    s = toRunnerAction(s);
    s = runnerInstall(s, "public-sympathy-1");
    s = installAndScore(s, "divested-trust-1");
    s = toRunnerAction(endTurn(s));
    expect(s.runner.hand).toHaveLength(7);
    expect(s.corp.deck[0]).toBe("priority-requisition-1");
    // The first steal: the Corp forfeits Divested Trust to take it back.
    s = runAndAccess(s, "rd", "priority-requisition-1");
    s = take(s, { type: "steal_agenda", cardId: "priority-requisition-1" });
    s = choose(s, "forfeit-return");
    expect(s.corp.scoreArea).not.toContain("divested-trust-1");
    expect(s.corp.hand).toContain("priority-requisition-1");
    // The second steal, from HQ.
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = toAccess(s);
    s = accessFromHq(s, "priority-requisition-1");
    s = take(s, { type: "steal_agenda", cardId: "priority-requisition-1" });
    expect(s.runner.scoreArea).toContain("priority-requisition-1");
    s = toCorpAction(endTurn(s));
    const before = snapshot(s);
    s = play(s, "punitive-counterstrike-1");
    // The Runner does not boost their link; trace 5 against 0 succeeds.
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      s = chooseLike(
        s,
        optionIds(s).find((id) => /0|decline|none/.test(id)) ?? "",
      );
    }
    for (let i = 0; i < 4; i++) {
      if (!listed(s, (a) => a.type === "accept_damage")) break;
      s = take(s, { type: "accept_damage" });
    }
    expectStateDelta(before, s, { "runner.hand.length": -6 });
  });
});

// ---------------------------------------------------------------------------
// Score areas: Merger, Megaprix Qualifier, Project Vacheron
// ---------------------------------------------------------------------------

/**
 * At the Runner's action, run R&D once for each of `ids`, which must be the
 * top cards of R&D in that order, and steal each one.
 */
function stealFromRd(s: GameState, ids: readonly string[]): GameState {
  expect(s.corp.deck.slice(0, ids.length)).toEqual(ids);
  for (const id of ids) {
    s = runAndAccess(s, "rd", id);
    s = take(s, { type: "steal_agenda", cardId: id });
    if (s.done) return s;
    s = toRunnerAction(s);
  }
  return s;
}

/** Score `cardId`, declining a "when scored" choice it opens. */
function scoreDeclining(s: GameState, cardId: string): GameState {
  s = installAndScore(s, cardId);
  if (s.pendingChoice?.sourceId === cardId) s = chooseLike(s, "decline");
  return s;
}

function points(s: GameState, side: "corp" | "runner"): number {
  return getPublicView(s, side).self.scorePoints;
}

describe("Merger", () => {
  it("Merger: at 6 points each, swapping the Corp's Merger for the Runner's Global Food Initiative brings both to 7 and the game ends in a draw (ruling 1; CR 1.7.1a)", () => {
    let s = game({
      hq: [
        "merger",
        "priority-requisition",
        "hostile-takeover",
        "exchange-of-information",
      ],
      rd: [
        ...PAD.slice(0, 5),
        "global-food-initiative",
        "priority-requisition",
        "hostile-takeover",
      ],
    });
    s.corp.credits = 30; // enough to advance; not what the test is about
    s = scoreDeclining(s, "merger-1");
    s = scoreDeclining(s, "priority-requisition-1");
    s = scoreDeclining(s, "hostile-takeover-1");
    s = toRunnerAction(endTurn(s));
    s = stealFromRd(s, [
      "global-food-initiative-1",
      "priority-requisition-2",
      "hostile-takeover-2",
    ]);
    expect(points(s, "corp")).toBe(6);
    expect(points(s, "runner")).toBe(6);
    s = toCorpAction(endTurn(s));
    s.runner.tags = 1; // Exchange of Information needs a tagged Runner; not what the test is about
    s = play(s, "exchange-of-information-1");
    s = chooseLike(s, "merger-1");
    if (s.pendingChoice) s = chooseLike(s, "global-food-initiative-1");
    expect(s.runner.scoreArea).toContain("merger-1");
    expect(s.corp.scoreArea).toContain("global-food-initiative-1");
    expect(s.winner).toBe("draw");
    expect(s.done).toBe(true);
  });
});

describe("Megaprix Qualifier", () => {
  it.skip("Megaprix Qualifier: a copy with an agenda counter in the Runner's score area is worth its printed 1 point (ruling 3; filed, area 12, CR 1.2.1: the copy with an agenda counter is worth 2 points, not 1)", () => {
    let s = game({
      hq: [
        "megaprix-qualifier",
        "megaprix-qualifier",
        "exchange-of-information",
      ],
      rd: [...PAD.slice(0, 3), "hostile-takeover"],
    });
    s.corp.credits = 30; // enough to advance; not what the test is about
    s = scoreDeclining(s, "megaprix-qualifier-1");
    s = scoreDeclining(s, "megaprix-qualifier-2");
    expect(s.cards["megaprix-qualifier-2"]!.agendaCounters).toBe(1);
    expect(points(s, "corp")).toBe(3);
    s = toRunnerAction(endTurn(s));
    s = stealFromRd(s, ["hostile-takeover-1"]);
    s = toCorpAction(endTurn(s));
    s.runner.tags = 1; // Exchange of Information needs a tagged Runner; not what the test is about
    s = play(s, "exchange-of-information-1");
    s = chooseLike(s, "megaprix-qualifier-2");
    if (s.pendingChoice) s = chooseLike(s, "hostile-takeover-1");
    expect(s.runner.scoreArea).toEqual(["megaprix-qualifier-2"]);
    expect(s.cards["megaprix-qualifier-2"]!.agendaCounters).toBe(1);
    expect(points(s, "runner")).toBe(1);
  });

  it("Megaprix Qualifier: Bifrost Array can trigger its scoring ability, which places an agenda counter when another copy is scored (ruling 2)", () => {
    let s = game({
      hq: ["megaprix-qualifier", "megaprix-qualifier", "bifrost-array"],
    });
    s.corp.credits = 30; // enough to advance; not what the test is about
    s = scoreDeclining(s, "megaprix-qualifier-1");
    s = scoreDeclining(s, "megaprix-qualifier-2");
    expect(s.cards["megaprix-qualifier-1"]!.agendaCounters ?? 0).toBe(0);
    s = installAndScore(s, "bifrost-array-1");
    s = chooseLike(s, "megaprix-qualifier-1");
    if (s.pendingChoice) s = chooseLike(s, "bifrost-resolve");
    expect(s.cards["megaprix-qualifier-1"]!.agendaCounters).toBe(1);
    // 2 for each Megaprix Qualifier with a counter, 1 for Bifrost Array.
    expect(points(s, "corp")).toBe(5);
  });
});

describe("Project Vacheron", () => {
  it("Project Vacheron: a Runner with 4 points who steals it does not win, since it enters their score area with 4 counters worth 0 points (ruling 1)", () => {
    let s = game({
      hq: ["hedge-fund"],
      rd: [
        "hedge-fund",
        "priority-requisition",
        "hostile-takeover",
        "project-vacheron",
      ],
    });
    s = toRunnerAction(s);
    s = stealFromRd(s, ["priority-requisition-1", "hostile-takeover-1"]);
    expect(points(s, "runner")).toBe(4);
    s = runAndAccess(s, "rd", "project-vacheron-1");
    s = take(s, { type: "steal_agenda", cardId: "project-vacheron-1" });
    expect(s.runner.scoreArea).toContain("project-vacheron-1");
    expect(s.cards["project-vacheron-1"]!.agendaCounters).toBe(4);
    expect(s.winner).toBeNull();
    expect(points(s, "runner")).toBe(4);
  });

  /** The Runner steals `agenda` from R&D; play goes on to the Corp's next action. */
  function stolenLastTurn(agenda: string): GameState {
    let s = game({
      hq: ["game-over", "punitive-counterstrike"],
      rd: ["hedge-fund", agenda],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 20; // enough to play Game Over or Punitive; not what the test is about
    s = toRunnerAction(s);
    s = stealFromRd(s, [`${agenda}-1`]);
    return toCorpAction(endTurn(s));
  }

  const gameOverListed = (s: GameState) =>
    listed(s, (a) => a.type === "play_operation" && a.cardId === "game-over-1");

  it.skip("Project Vacheron: after the Runner steals it, the Corp may play Game Over on their next turn (ruling 1; follow-up; filed, area 12, CR 1.2.1: Game Over cannot be played after the steal)", () => {
    const s = stolenLastTurn("project-vacheron");
    expect(points(s, "runner")).toBe(0);
    expect(gameOverListed(s)).toBe(true);
  });

  it("Project Vacheron: control, after the Runner steals Hostile Takeover the Corp may play Game Over (ruling 1; follow-up)", () => {
    const s = stolenLastTurn("hostile-takeover");
    expect(gameOverListed(s)).toBe(true);
  });

  /** The Corp plays Punitive Counterstrike; the Runner does not boost. */
  function punitive(s: GameState): GameState {
    s = play(s, "punitive-counterstrike-1");
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      s = chooseLike(
        s,
        optionIds(s).find((id) => /0|decline|none/.test(id)) ?? "",
      );
    }
    for (let i = 0; i < 4; i++) {
      if (!listed(s, (a) => a.type === "accept_damage")) break;
      s = take(s, { type: "accept_damage" });
    }
    return s;
  }

  it.skip("Project Vacheron: Punitive Counterstrike counts its printed 3 points after the Runner steals it, 3 meat damage (ruling 1; follow-up; filed, area 12, CR 1.2.1: Punitive Counterstrike deals 0, not its printed 3)", () => {
    const s = stolenLastTurn("project-vacheron");
    expectStateDelta(snapshot(s), punitive(s), { "runner.hand.length": -3 });
  });

  it("Project Vacheron: control, Punitive Counterstrike after the Runner steals Hostile Takeover does 1 meat damage (ruling 1; follow-up)", () => {
    const s = stolenLastTurn("hostile-takeover");
    expectStateDelta(snapshot(s), punitive(s), { "runner.hand.length": -1 });
  });
});

// ---------------------------------------------------------------------------
// Resolving a "when scored" ability again: NEXT Wave 2, Mandatory Upgrades
// ---------------------------------------------------------------------------

describe("NEXT Wave 2", () => {
  /**
   * The Corp scores NEXT Wave 2 and Hostile Takeover, and NEXT Bronze is
   * rezzed when the Runner approaches it on a run on HQ. Returns at the
   * Corp's next action.
   */
  function scoredWithNextIce(extra: string): GameState {
    let s = game({
      hq: ["next-bronze", "next-wave-2", "hostile-takeover", extra],
    });
    s.corp.credits = 30; // enough to install, rez and advance; not what the test is about
    s = corpInstall(s, "next-bronze-1", { ice: "hq" });
    s = scoreDeclining(s, "next-wave-2-1");
    s = scoreDeclining(s, "hostile-takeover-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["next-bronze-1"] });
    s = passRun(s);
    expect(s.cards["next-bronze-1"]!.rezzed).toBe(true);
    return toCorpAction(endTurn(s));
  }

  /** Answer the choices that resolve NEXT Wave 2's ability, doing the damage. */
  function resolveNextWave(s: GameState): GameState {
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      const ids = optionIds(s);
      const pick =
        ids.find((id) => id.includes("next-wave-2-1")) ??
        ids.find(
          (id) => /accept|core|resolve|yes/.test(id) && !/decline/.test(id),
        );
      if (!pick) break;
      s = choose(s, pick);
    }
    return s;
  }

  it("NEXT Wave 2: Bifrost Array can trigger its scoring ability, which may do 1 core damage with a rezzed NEXT ice (ruling 2)", () => {
    let s = scoredWithNextIce("bifrost-array");
    expect(s.runner.coreDamage).toBe(0);
    s = installAndScore(s, "bifrost-array-1");
    s = resolveNextWave(s);
    expect(s.runner.coreDamage).toBe(1);
  });

  it("NEXT Wave 2: 24/7 News Cycle can resolve its scoring ability, which may do 1 core damage with a rezzed NEXT ice (ruling 2)", () => {
    let s = scoredWithNextIce("24-7-news-cycle");
    expect(s.runner.coreDamage).toBe(0);
    s = play(s, "24-7-news-cycle-1");
    // Forfeit Hostile Takeover; resolve NEXT Wave 2.
    s = chooseLike(s, "hostile-takeover-1");
    s = resolveNextWave(s);
    expect(s.runner.coreDamage).toBe(1);
  });
});

describe("Mandatory Upgrades", () => {
  it("Mandatory Upgrades: forfeiting it during the Corp's turn does not take away the click already gained that turn (ruling 2)", () => {
    let s = game({
      hq: ["mandatory-upgrades", "hostile-takeover", "24-7-news-cycle"],
    });
    s.corp.credits = 30; // enough to advance; not what the test is about
    s = scoreDeclining(s, "hostile-takeover-1");
    s = scoreDeclining(s, "mandatory-upgrades-1");
    s = toCorpAction(endTurn(s));
    expect(s.corp.clicks).toBe(4);
    s = play(s, "24-7-news-cycle-1");
    // Forfeit Mandatory Upgrades; resolve Hostile Takeover.
    s = chooseLike(s, "mandatory-upgrades-1");
    if (s.pendingChoice) s = chooseLike(s, "hostile-takeover-1");
    expect(s.corp.scoreArea).not.toContain("mandatory-upgrades-1");
    // 4 clicks, 1 spent on 24/7 News Cycle.
    expect(s.corp.clicks).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Net Quarantine
// ---------------------------------------------------------------------------

describe("Net Quarantine", () => {
  const KATE = "kate-mac-mccaffrey-digital-tinker";

  /**
   * Score Net Quarantine (when `scoreIt`), let the Runner install `rig` over
   * their turns and make a successful run on Archives, then play SEA Source
   * (trace 3: 1 tag) with neither player boosting. Returns the state after
   * the trace and the Runner's installed cards before it.
   */
  function seaSource(scoreIt: boolean, rig: readonly string[]) {
    let s = game({
      hq: ["net-quarantine", "sea-source"],
      grip: [...rig],
      runnerIdentity: KATE,
    });
    s.corp.credits = 30; // enough to advance and play; not what the test is about
    s = toRunnerAction(s);
    s.runner.credits = 20; // enough to install the rig; not what the test is about
    const dealt = new Map<string, number>();
    for (const defId of rig) {
      if (s.runner.clicks < 2) s = toRunnerAction(endTurn(s));
      dealt.set(defId, (dealt.get(defId) ?? 0) + 1);
      const id = `${defId}-${dealt.get(defId)}`;
      s = runnerInstall(s, id);
      // Rabbit Hole: the Runner does not search for another copy.
      if (s.pendingChoice) s = choose(s, "do-not-search");
    }
    s = toCorpAction(s);
    if (scoreIt) s = scoreDeclining(s, "net-quarantine-1");
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = passRun(s);
    s = toCorpAction(endTurn(s));
    const installed = [...s.runner.installed];
    s = take(s, { type: "play_operation", cardId: "sea-source-1" });
    for (let i = 0; i < 10 && !s.timingKey.endsWith("takeAction"); i++) {
      const l = legalActions(s);
      let next: Action | undefined;
      if (l.some((a) => a.type === "boost_trace"))
        next = { type: "boost_trace", credits: 0 };
      else if (l.some((a) => a.type === "spend_link"))
        next = { type: "spend_link", amount: 0 };
      else
        next =
          l.find((a) => a.type === "resolve_trace") ??
          l.find((a) => a.type === "pass_window");
      if (!next || s.pendingChoice) break;
      s = take(s, next);
    }
    return { s, installed };
  }

  const linkRig = ["access-to-globalsec", "rabbit-hole"];

  it("Net Quarantine: link from installed cards is treated as 0 too, so trace 3 beats a Runner with 3 link (ruling 1)", () => {
    const { s } = seaSource(true, linkRig);
    expect(getPublicView(s, "runner").self.link).toBe(3);
    expect(s.runner.tags).toBe(1);
  });

  it("Net Quarantine: control, without it trace 3 does not beat a Runner with 3 link (ruling 1)", () => {
    const { s } = seaSource(false, linkRig);
    expect(getPublicView(s, "runner").self.link).toBe(3);
    expect(s.runner.tags).toBe(0);
  });

  it("Net Quarantine: during its trace a cloud breaker does not start costing memory, so no program is trashed (ruling 1; follow-up)", () => {
    const { s, installed } = seaSource(true, [
      "access-to-globalsec",
      "corroder",
      "corroder",
      "gordian-blade",
      "marjanah",
      "crowbar",
    ]);
    // Kate's 1 link and Access to Globalsec's 1: Crowbar costs 0 memory,
    // and the 4 other programs fill the Runner's 4.
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual(installed);
    expect(s.runner.installed).toContain("crowbar-1");
    expect(s.runner.tags).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Agenda counters used during a run: Project Yagi-Uda, Project Kusanagi
// ---------------------------------------------------------------------------

/** Pass windows until `match` is listed, and take it. Throws if never listed. */
function passUntil(s: GameState, match: (a: Action) => boolean): GameState {
  for (let i = 0; i < 20; i++) {
    const found = legalActions(s).find(match);
    if (found) return take(s, found);
    if (!listed(s, (a) => a.type === "pass_window")) break;
    s = take(s, { type: "pass_window" });
  }
  throw new Error(`passUntil: not listed by ${s.timingKey}`);
}

describe("Project Yagi-Uda", () => {
  /**
   * Score Project Yagi-Uda with 4 advancement counters (1 agenda counter),
   * with Ice Wall protecting R&D and Enigma in HQ, and start a run on R&D
   * stopped as the Runner approaches Ice Wall.
   */
  function approachingIceWall(): GameState {
    let s = game({ hq: ["project-yagi-uda", "ice-wall", "enigma"] });
    s.corp.credits = 30; // enough to install, advance and rez; not what the test is about
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = advanceTo(s, "project-yagi-uda-1", 4);
    s = score(s, "project-yagi-uda-1");
    expect(s.cards["project-yagi-uda-1"]!.agendaCounters).toBe(1);
    return startRun(s, "rd", "approach_ice", 0);
  }

  const useYagi = (a: Action) =>
    a.type === "use_paid_ability" && a.cardId === "project-yagi-uda-1";

  it("Project Yagi-Uda: swapping the approached ice keeps the Runner approaching that position, the Runner may jack out, and the Corp may rez the swapped-in ice (ruling 1)", () => {
    let s = approachingIceWall();
    s = passUntil(s, (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    s = passUntil(s, useYagi);
    s = chooseLike(s, "enigma-1");
    expect(s.servers.rd.ice).toEqual(["enigma-1"]);
    expect(s.corp.hand).toContain("ice-wall-1");
    // The Runner is offered to jack out, and goes on.
    expect(optionIds(s)).toContain("jack_out");
    s = choose(s, "continue");
    expect(s.run).not.toBeNull();
    s = passUntil(s, (a) => a.type === "rez_ice" && a.cardId === "enigma-1");
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
  });

  it("Project Yagi-Uda: the Corp cannot swap a card in HQ with a card in R&D, only with installed cards (ruling 1; follow-up)", () => {
    let s = approachingIceWall();
    s = passUntil(s, useYagi);
    const ids = optionIds(s);
    expect(ids.length).toBeGreaterThan(0);
    for (const card of s.corp.deck) {
      expect(ids.some((id) => id.includes(card))).toBe(false);
    }
    // Control: the ice protecting R&D is offered.
    expect(ids.some((id) => id.includes("ice-wall-1"))).toBe(true);
  });
});

describe("Project Kusanagi", () => {
  /**
   * Score Project Kusanagi with 3 advancement counters (1 agenda counter),
   * with Ice Wall protecting HQ and Enigma protecting R&D, all unrezzed.
   */
  function scoredKusanagi(): GameState {
    let s = game({ hq: ["project-kusanagi", "ice-wall", "enigma"] });
    s.corp.credits = 30; // enough to install, advance and rez; not what the test is about
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = advanceTo(s, "project-kusanagi-1", 3);
    s = score(s, "project-kusanagi-1");
    expect(s.cards["project-kusanagi-1"]!.agendaCounters).toBe(1);
    return s;
  }

  const useKusanagi = (a: Action) =>
    a.type === "use_paid_ability" && a.cardId === "project-kusanagi-1";

  it("Project Kusanagi: the Corp can use it during a run while no ice is rezzed (ruling 1; outdated, docs/cr-removed-rules.md: CR version 25.04 removed the rule it rests on)", () => {
    let s = scoredKusanagi();
    s = startRun(s, "hq", "approach_ice", 0);
    let offered = false;
    for (let i = 0; i < 30 && s.run && !offered; i++) {
      offered = listed(s, useKusanagi);
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "pass_window") ??
        l.find((a) => a.type === "continue_run") ??
        l.find((a) => a.type === "access_card");
      if (!next) break;
      s = take(s, next);
    }
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
    expect(offered).toBe(true);
  });

  it("Project Kusanagi: with a rezzed ice somewhere, the Corp may use it and may choose an unrezzed ice (ruling 1)", () => {
    let s = scoredKusanagi();
    s = startRun(s, "rd", "approach_ice", 0);
    s = passUntil(s, (a) => a.type === "rez_ice" && a.cardId === "enigma-1");
    s = passUntil(s, useKusanagi);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    expect(optionIds(s).some((id) => id.includes("ice-wall-1"))).toBe(true);
  });
});

describe("Armored Servers", () => {
  const useAs = (id: string) => (a: Action) =>
    a.type === "use_paid_ability" && a.cardId === id;

  /** Answer any open choice (which grip cards to trash) with its first options. */
  function payAll(s: GameState): GameState {
    for (let i = 0; i < 6 && s.pendingChoice; i++) {
      s = take(s, { type: "choose_option", optionId: optionIds(s)[0]! });
    }
    return s;
  }

  /**
   * Score `copies` Armored Servers, start a run on R&D (no ice), have the
   * Corp use each, and jack out. Returns the states before and after.
   */
  function jackOutWith(copies: number) {
    const ids = Array.from(
      { length: copies },
      (_, i) => `armored-servers-${i + 1}`,
    );
    let s = game({
      hq: ids.map(() => "armored-servers"),
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 30; // enough to advance; not what the test is about
    for (const id of ids) s = scoreDeclining(s, id);
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "basic_run", serverId: "rd" });
    for (const id of ids) s = passUntil(s, useAs(id));
    const before = snapshot(s);
    s = passUntil(s, (a) => a.type === "jack_out");
    s = payAll(s);
    return { before, s };
  }

  it("Armored Servers: with 2 copies used in a run, jacking out costs the Runner 2 cards from the grip (ruling 1; CR 1.16.10b)", () => {
    const { before, s } = jackOutWith(2);
    expect(s.run).toBeNull();
    expectStateDelta(before, s, { "runner.hand.length": -2 });
  });

  it("Armored Servers: control, with 1 copy used, jacking out costs the Runner 1 card from the grip (ruling 1)", () => {
    const { before, s } = jackOutWith(1);
    expect(s.run).toBeNull();
    expectStateDelta(before, s, { "runner.hand.length": -1 });
  });

  /**
   * Score Armored Servers, rez Spiderweb on HQ as the Runner approaches it,
   * use Armored Servers, and break `subs` of Spiderweb's subroutines with one
   * use of Cleaver. Returns the grip size before and after.
   */
  function breakWithCleaver(subs: 1 | 2) {
    let s = game({
      hq: ["armored-servers", "spiderweb"],
      grip: ["cleaver", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 30; // enough to install, advance and rez; not what the test is about
    s = corpInstall(s, "spiderweb-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "cleaver-1");
    s = toCorpAction(s);
    s = scoreDeclining(s, "armored-servers-1");
    s = startRun(s, "hq", "approach_ice", 0);
    s = passUntil(s, (a) => a.type === "rez_ice" && a.cardId === "spiderweb-1");
    s = passUntil(s, useAs("armored-servers-1"));
    // Cleaver: "1[credit]: Break up to 2 barrier subroutines."
    const before = s.runner.hand.length;
    s = passUntil(s, (a) => a.type === "break_subroutine" && a.subIndex === 0);
    s = payAll(s);
    if (subs === 2) {
      s = take(s, {
        type: "break_subroutine",
        breakerId: "cleaver-1",
        subIndex: 1,
      });
      s = payAll(s);
    }
    return { before, after: s.runner.hand.length };
  }

  it.skip("Armored Servers: breaking 2 subroutines with one use of Cleaver costs the Runner 1 grip card for each, 2 in all (ruling 1; follow-up; filed, area 11, CR 1.16.10b: blocked by the Armored Servers row)", () => {
    const { before, after } = breakWithCleaver(2);
    expect(after).toBe(before - 2);
  });

  it.skip("Armored Servers: control, breaking 1 subroutine costs the Runner 1 grip card (ruling 1; follow-up; filed, area 11, CR 1.2.1: breaking a subroutine costs no grip card)", () => {
    const { before, after } = breakWithCleaver(1);
    expect(after).toBe(before - 1);
  });
});

describe("The Cleaners", () => {
  const plascretePrevent = (a: Action) =>
    a.type === "use_paid_ability" && a.abilityId === "plascrete-prevent-meat";

  /**
   * Flare protects HQ; the Runner has 2 Plascrete Carapaces installed (Flare
   * trashes 1 piece of hardware); the Corp scores `agenda`. The Runner runs
   * HQ, the Corp rezzes Flare and its subroutine fires. Returns the grip
   * before and after, and whether Plascrete's prevention was ever offered.
   */
  function flareRun(agenda: "the-cleaners" | "armored-servers") {
    let s = game({
      hq: [agenda, "flare"],
      grip: [
        "plascrete-carapace",
        "plascrete-carapace",
        ...Array.from({ length: 6 }, () => "sure-gamble"),
      ],
    });
    s.corp.credits = 30; // enough to install, advance and rez; not what the test is about
    s = corpInstall(s, "flare-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 20; // enough to install both; not what the test is about
    s = runnerInstall(s, "plascrete-carapace-1");
    s = runnerInstall(s, "plascrete-carapace-2");
    s = toCorpAction(s);
    s = scoreDeclining(s, `${agenda}-1`);
    s = startRun(s, "hq", "approach_ice", 0);
    const before = s.runner.hand.length;
    let offered = false;
    for (let i = 0; i < 40; i++) {
      if (listed(s, plascretePrevent)) offered = true;
      if (listed(s, (a) => a.type === "rez_ice")) {
        s = take(s, { type: "rez_ice", cardId: "flare-1" });
      } else if (s.pendingChoice) {
        s = take(s, { type: "choose_option", optionId: optionIds(s)[0]! });
      } else if (listed(s, (a) => a.type === "choose_trash_program")) {
        // Flare: "trash 1 piece of hardware"
        s = take(s, {
          type: "choose_trash_program",
          cardId: "plascrete-carapace-1",
        });
      } else if (listed(s, (a) => a.type === "accept_damage")) {
        s = take(s, { type: "accept_damage" });
      } else if (s.run && listed(s, (a) => a.type === "pass_window")) {
        s = take(s, { type: "pass_window" });
      } else break;
    }
    expect(s.run).toBeNull();
    return { before, after: s.runner.hand.length, offered };
  }

  it("The Cleaners: Flare's 2 meat damage that cannot be prevented is increased to 3 (ruling 3)", () => {
    const { before, after } = flareRun("the-cleaners");
    expect(after).toBe(before - 3);
  });

  it("The Cleaners: control, without The Cleaners Flare does 2 meat damage (ruling 3)", () => {
    const { before, after } = flareRun("armored-servers");
    expect(after).toBe(before - 2);
  });

  it("The Cleaners: the extra meat damage added to Flare's unpreventable damage cannot be prevented either (ruling 3)", () => {
    const { offered } = flareRun("the-cleaners");
    expect(offered).toBe(false);
  });

  it("The Cleaners: control, Plascrete Carapace can prevent Scorched Earth's preventable meat damage with The Cleaners scored (ruling 3)", () => {
    let s = game({
      hq: ["the-cleaners", "scorched-earth"],
      grip: [
        "plascrete-carapace",
        ...Array.from({ length: 6 }, () => "sure-gamble"),
      ],
    });
    s.corp.credits = 30; // enough to advance and play; not what the test is about
    s = toRunnerAction(s);
    s = runnerInstall(s, "plascrete-carapace-1");
    s = toCorpAction(s);
    s = scoreDeclining(s, "the-cleaners-1");
    s = toCorpAction(endTurn(s));
    s.runner.tags = 1; // Scorched Earth: "Play only if the Runner is tagged."
    s = take(s, { type: "play_operation", cardId: "scorched-earth-1" });
    expect(listed(s, plascretePrevent)).toBe(true);
  });

  it("The Cleaners: on the Runner's turn the Runner may prevent the 2 meat damage before The Cleaners increases it, which then raises it from 0 to 1 (ruling 3; CR 9.2.9c, 9.9.7a)", () => {
    let s = game({
      hq: ["the-cleaners", "dedicated-response-team"],
      grip: [
        "plascrete-carapace",
        ...Array.from({ length: 6 }, () => "sure-gamble"),
      ],
    });
    s.corp.credits = 30; // enough to advance and rez; not what the test is about
    s = corpInstall(s, "dedicated-response-team-1", "new");
    s = toRunnerAction(s);
    s = runnerInstall(s, "plascrete-carapace-1");
    s = toCorpAction(s);
    s = rez(scoreDeclining(s, "the-cleaners-1"), "dedicated-response-team-1");
    s = toRunnerAction(s);
    s.runner.tags = 1; // Dedicated Response Team: "If the Runner is tagged"
    const before = s.runner.hand.length;
    // A successful run on Archives; as it ends, 2 meat damage is about to be
    // done. The Runner, the active player, has priority first.
    s = startRun(s, "archives", "movement", null);
    let prevented = 0;
    for (let i = 0; i < 30 && s.timingKey !== "runner.takeAction"; i++) {
      const prevent = legalActions(s).find(plascretePrevent);
      if (prevent && prevented < 2) {
        // The Cleaners has not added its 1 yet.
        expect(s.pendingDamage?.remaining).toBe(2 - prevented);
        prevented += 1;
        s = take(s, prevent);
      } else if (listed(s, (a) => a.type === "accept_damage")) {
        s = take(s, { type: "accept_damage" });
      } else if (s.pendingChoice) {
        s = take(s, { type: "choose_option", optionId: optionIds(s)[0]! });
      } else {
        s = take(s, { type: "pass_window" });
      }
    }
    expect(prevented).toBe(2);
    expect(s.runner.hand.length).toBe(before - 1);
    expect(s.cards["plascrete-carapace-1"]!.powerCounters).toBe(2);
  });
});

describe("Bacterial Programming", () => {
  /**
   * Drive the breach: access each offered card, steal agendas, answer
   * Bacterial Programming's choice with `bacterial` and any other choice
   * with its first option. Returns the end state and the cards accessed.
   */
  function breach(
    s: GameState,
    bacterial: (ids: string[]) => string,
  ): { s: GameState; accessed: string[] } {
    const accessed: string[] = [];
    for (let i = 0; i < 60 && s.timingKey !== "runner.actionPaw"; i++) {
      const l = legalActions(s);
      if (s.pendingChoice?.sourceId === "bacterial-programming-1") {
        s = take(s, {
          type: "choose_option",
          optionId: bacterial(optionIds(s)),
        });
        continue;
      }
      if (s.pendingChoice) {
        s = take(s, { type: "choose_option", optionId: optionIds(s)[0]! });
        continue;
      }
      const access = l.find((a) => a.type === "access_card");
      if (access && access.type === "access_card") accessed.push(access.cardId);
      const next =
        access ??
        l.find((a) => a.type === "steal_agenda") ??
        l.find((a) => a.type === "finish_access") ??
        l.find((a) => a.type === "continue_run") ??
        l.find((a) => a.type === "pass_window");
      if (!next) break;
      s = take(s, next);
    }
    return { s, accessed };
  }

  it.skip("Bacterial Programming: stolen from R&D with accesses left, the Runner goes on accessing from the card the Corp left on top (ruling 1; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    let s = game({
      rd: [
        "hedge-fund", // drawn by the Corp's first mandatory draw
        "bacterial-programming",
        "ice-wall",
        "enigma",
        "hostile-takeover",
        "hostile-takeover",
      ],
      grip: ["the-makers-eye"],
    });
    s = toRunnerAction(s);
    // The Maker's Eye: "Run R&D. If successful, access 2 additional cards".
    s = act(s, {
      type: "play_event",
      cardId: "the-makers-eye-1",
      serverId: "rd",
    });
    // The Corp keeps all 7 in R&D and puts the 2 Hostile Takeovers on top.
    const order = [
      "hostile-takeover-1",
      "hostile-takeover-2",
      "ice-wall-1",
      "enigma-1",
    ];
    const { s: end } = breach(s, (ids) => {
      if (ids.includes("accept")) return "accept";
      if (ids.includes("begin")) return "begin";
      if (ids.includes("keep-order")) return "keep-order";
      const next = order.find((id) => ids.includes(`rd-arrange:${id}`));
      return next ? `rd-arrange:${next}` : ids[0]!;
    });
    // Bacterial Programming (3) and both Hostile Takeovers (1 each).
    expect(end.runner.scoreArea).toHaveLength(3);
    expect(points(end, "runner")).toBe(5);
  });

  it.skip("Bacterial Programming: stolen from HQ with accesses left, cards the Corp adds to HQ do not change how many cards the Runner accesses (ruling 1; follow-up; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    let s = game({
      hq: ["bacterial-programming", "ice-wall", "enigma", "wall-of-static"],
      rd: ["hostile-takeover", "hostile-takeover"],
      grip: ["legwork"],
    });
    s = toRunnerAction(s);
    // Legwork: "Run HQ. If successful, access 2 additional cards".
    s = act(s, { type: "play_event", cardId: "legwork-1", serverId: "hq" });
    const { s: end, accessed } = breach(s, (ids) => {
      if (ids.includes("accept")) return "accept";
      if (ids.includes("begin")) return "begin";
      const add = ids.find((id) => id.startsWith("hq:hostile-takeover"));
      return add ?? (ids.includes("keep-order") ? "keep-order" : ids[0]!);
    });
    expect(end.runner.scoreArea).toContain("bacterial-programming-1");
    // Legwork: 1 + 2 additional accesses, however many cards enter HQ.
    expect(accessed).toHaveLength(3);
  });
});

describe("Dedicated Neural Net", () => {
  /**
   * Score Dedicated Neural Net with Ice Wall, Enigma and Hostile Takeover in
   * HQ, then on the Runner's turn play `event` on HQ and pass to the psi
   * game, which the Runner bids 0 on and the Corp bids `corpBid` on.
   */
  function toPsi(event: "legwork" | "information-sifting", corpBid: number) {
    let s = game({
      hq: ["dedicated-neural-net", "ice-wall", "enigma", "hostile-takeover"],
      grip: [event],
    });
    s.corp.credits = 20; // enough to advance; not what the test is about
    s = scoreDeclining(s, "dedicated-neural-net-1");
    s = toRunnerAction(s);
    s = act(s, { type: "play_event", cardId: `${event}-1`, serverId: "hq" });
    for (let i = 0; i < 40; i++) {
      if (listed(s, (a) => a.type === "psi_runner_bid")) {
        s = take(s, { type: "psi_runner_bid", amount: 0 });
        return take(s, { type: "psi_corp_bid", amount: corpBid });
      }
      if (s.pendingChoice?.sourceId === "information-sifting-1") {
        // The Corp puts Ice Wall and Enigma in one pile and the rest in the
        // other; the Runner chooses the pile with Hostile Takeover.
        const ids = optionIds(s);
        const pick = ids.includes("pile-b")
          ? "pile-b"
          : (ids.find((id) => /^sift-a:(ice-wall|enigma)/.test(id)) ??
            ids.find((id) => id.startsWith("sift-b:")) ??
            ids[0]!);
        s = take(s, { type: "choose_option", optionId: pick });
      } else if (s.pendingChoice) {
        s = take(s, { type: "choose_option", optionId: optionIds(s)[0]! });
      } else {
        const l = legalActions(s);
        const next =
          l.find((a) => a.type === "continue_run") ??
          l.find((a) => a.type === "pass_window");
        if (!next) break;
        s = take(s, next);
      }
    }
    throw new Error(`no psi game by ${s.timingKey}`);
  }

  /** The cards the Runner is offered to access next, after any Corp choice. */
  function runnerAccessOptions(s: GameState): string[] {
    for (let i = 0; i < 6 && s.pendingChoice?.chooser === "corp"; i++) {
      s = take(s, { type: "choose_option", optionId: optionIds(s)[0]! });
    }
    return legalActions(s).flatMap((a) =>
      a.type === "access_card" ? [a.cardId] : [],
    );
  }

  it("Dedicated Neural Net: after the Corp wins the psi game on a Legwork run, the Corp picks 1 card each time the Runner goes to access a card in HQ, 3 times (ruling 1; outdated in that part, CR 7.3.4b: not a set of 3 that the Runner orders)", () => {
    let s = toPsi("legwork", 1);
    const picked: string[] = [];
    for (const card of ["ice-wall-1", "enigma-1", "hostile-takeover-1"]) {
      // The Runner still chooses to access a card in the Corp's hand...
      expect(s.pendingChoice).toBeNull();
      s = act(s, { type: "access_card", cardId: "hq:random-card" });
      // ...and the Corp, not chance, picks which of those left it is.
      expect(s.pendingChoice?.chooser).toBe("corp");
      expect(optionIds(s).sort()).toEqual(
        s.corp.hand
          .filter((id) => !picked.includes(id))
          .map((id) => `corp-hq-access:${id}`)
          .sort(),
      );
      s = take(s, {
        type: "choose_option",
        optionId: `corp-hq-access:${card}`,
      });
      picked.push(card);
      if (card !== "hostile-takeover-1") s = act(s, { type: "finish_access" });
    }
    s = act(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
    // Legwork allows 3 cards from HQ, so there is no 4th access.
    expect(runnerAccessOptions(s)).toEqual([]);
  });

  it("Dedicated Neural Net: control, when the psi bids match, the Runner accesses HQ at random as usual (ruling 1)", () => {
    const s = toPsi("legwork", 0);
    expect(s.pendingChoice?.chooser).not.toBe("corp");
    expect(runnerAccessOptions(s)).toEqual(["hq:random-card"]);
  });

  it("Dedicated Neural Net: has no effect on an Information Sifting run, the Runner accesses every card in the pile they chose (ruling 1; follow-up)", () => {
    let s = toPsi("information-sifting", 1);
    let corpPicked = false;
    for (let i = 0; i < 40 && s.timingKey !== "runner.actionPaw"; i++) {
      if (s.pendingChoice?.chooser === "corp") corpPicked = true;
      if (s.pendingChoice) {
        s = take(s, { type: "choose_option", optionId: optionIds(s)[0]! });
        continue;
      }
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "access_card") ??
        l.find((a) => a.type === "steal_agenda") ??
        l.find((a) => a.type === "finish_access") ??
        l.find((a) => a.type === "pass_window");
      if (!next) break;
      s = take(s, next);
    }
    expect(corpPicked).toBe(false);
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
  });
});

describe("Flower Sermon", () => {
  /**
   * Score Flower Sermon with `upgrade` installed (Daily Business Show in a
   * remote, or Jinja City Grid in the root of HQ) and rez it after the
   * Corp's draws for the turn. Returns at the Runner's first paid ability
   * window, where the Corp may use Flower Sermon before any draw this turn.
   */
  function sermonReady(
    upgrade: "daily-business-show" | "jinja-city-grid",
    rd: string[],
  ): GameState {
    let s = game({ hq: ["flower-sermon", upgrade], rd });
    s.corp.credits = 30; // enough to install, advance and rez; not what the test is about
    s = corpInstall(
      s,
      `${upgrade}-1`,
      upgrade === "jinja-city-grid" ? { root: "hq" } : "new",
    );
    s = installAndScore(s, "flower-sermon-1");
    s = rez(s, `${upgrade}-1`);
    s = toRunnerAction(s);
    return take(s, { type: "basic_gain_credit" });
  }

  const useSermon = (s: GameState) =>
    passUntil(
      s,
      (a) => a.type === "use_paid_ability" && a.cardId === "flower-sermon-1",
    );

  /** Answer every open choice with its first option. */
  function firstOptions(s: GameState): GameState {
    for (let i = 0; i < 12 && s.pendingChoice; i++) {
      s = take(s, { type: "choose_option", optionId: optionIds(s)[0]! });
    }
    return s;
  }

  it.skip("Flower Sermon: as the first draw of the turn with Daily Business Show rezzed, the Corp looks at 3, puts 1 on the bottom of R&D and draws 2 (ruling 1; filed, area 11, CR 1.2.1: Daily Business Show does not trigger on the ability's draw)", () => {
    let s = sermonReady("daily-business-show", ["hedge-fund", "hedge-fund"]);
    const top3 = s.corp.deck.slice(0, 3);
    const hq = s.corp.hand.length;
    s = firstOptions(useSermon(s));
    // Daily Business Show: "add 1 of them to the bottom of R&D".
    expect(top3).toContain(s.corp.deck[s.corp.deck.length - 1]);
    // Drew 2, then 1 card from HQ went on top of R&D.
    expect(s.corp.hand.length).toBe(hq + 1);
  });

  it("Flower Sermon: control, Daily Business Show puts a card on the bottom of R&D on the Corp's mandatory draw (ruling 1)", () => {
    let s = sermonReady("daily-business-show", ["hedge-fund", "hedge-fund"]);
    for (let i = 0; i < 40 && !s.pendingChoice; i++) {
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "basic_gain_credit") ??
        l.find((a) => a.type === "pass_window") ??
        l.find((a) => a.type === "discard_to_hand_size");
      if (!next) break;
      s = take(s, next);
    }
    expect(s.pendingChoice?.sourceId).toBe("daily-business-show-1");
    // The 2 cards drawn, offered for the bottom of R&D.
    const drawn = optionIds(s).map((id) => id.replace(/^dbs-bottom:/, ""));
    expect(drawn).toHaveLength(2);
    s = firstOptions(s);
    expect(s.corp.deck[s.corp.deck.length - 1]).toBe(drawn[0]);
  });

  it("Flower Sermon: when Jinja City Grid installs both drawn ice, the Corp must still put a card from HQ on top of R&D (ruling 1; follow-up)", () => {
    let s = sermonReady("jinja-city-grid", [
      "hedge-fund",
      "hedge-fund",
      "ice-wall",
      "enigma",
    ]);
    expect(s.corp.deck.slice(0, 2)).toEqual(["ice-wall-1", "enigma-1"]);
    const hqBefore = [...s.corp.hand];
    s = useSermon(s);
    // Jinja City Grid: "you may reveal it and install it protecting this
    // server"; the Corp accepts for both pieces of ice.
    for (
      let i = 0;
      i < 12 && s.pendingChoice?.sourceId !== "flower-sermon-1";
      i++
    ) {
      const ids = optionIds(s);
      const pick =
        ids.find((id) => id === "accept") ??
        ids.find((id) => id === "install-dest:hq") ??
        ids[0]!;
      s = take(s, { type: "choose_option", optionId: pick });
    }
    expect(serverOf(s, "ice-wall-1")).toBe("hq");
    expect(serverOf(s, "enigma-1")).toBe("hq");
    expect(s.pendingChoice?.sourceId).toBe("flower-sermon-1");
    s = firstOptions(s);
    expect(s.corp.hand).toHaveLength(hqBefore.length - 1);
    expect(hqBefore).toContain(s.corp.deck[0]);
  });
});
