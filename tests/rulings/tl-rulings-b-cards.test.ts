/**
 * TL-rulings batch b: fourteen cards whose printed text an earlier back-fill
 * left untested. Each describe names the card and the CR rule its expected
 * values come from; each expected value comes from the printed text and the
 * CR, not from the engine. A test the engine plays wrong is an it.skip with
 * a `TL-rulings finding` comment naming the rule.
 *
 * Every game is set up by legal moves from `newGame`. The only state written
 * directly is a number in a player's pool (credits, tags), where how it got
 * there is not what the test is about; each one says so.
 */
import { describe, expect, it } from "vitest";
import { applyAction, getPublicView, legalActions } from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import type { Action } from "../../src/state/types/actions.js";
import type { ServerId } from "../../src/state/types/servers.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../helpers/game.js";
import { accessFromHq } from "../helpers/setup.js";
import { paidAbility } from "./rulings-helpers.js";
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";

const atRunnerAction = (s: GameState) =>
  s.timingKey === "runner.takeAction" && !s.run && !s.pendingChoice;

/** The open choice's option whose label contains `text`. */
function optionLabelled(s: GameState, text: string): string | undefined {
  return s.pendingChoice?.options.find((o) => o.label.includes(text))?.id;
}

/** Choose the open option whose id is `id` (it must be listed). */
function choose(s: GameState, id: string): GameState {
  return act(s, { type: "choose_option", optionId: id });
}

const DEFAULT_ORDER: Action["type"][] = [
  "access_card",
  "steal_agenda",
  "finish_access",
  "finish_breach",
  "continue_run",
  "accept_damage",
  "pass_window",
  "discard_to_hand_size",
];

/**
 * Play on with listed actions until `stop`: `prefer` picks first, then each
 * choice takes "decline" when offered (else its first option), and every
 * other step takes the first of DEFAULT_ORDER the engine lists (access,
 * steal, finish, go on, pass). Returns the cards accessed on the way, as the
 * engine names them to the Runner.
 */
function playOut(
  s: GameState,
  prefer: (s: GameState, legal: Action[]) => Action | undefined = () =>
    undefined,
  stop: (s: GameState) => boolean = atRunnerAction,
): { state: GameState; accessed: string[] } {
  const accessed: string[] = [];
  for (let i = 0; i < 200; i++) {
    if (stop(s)) return { state: s, accessed };
    const legal = legalActions(s);
    let next = prefer(s, legal);
    if (!next && s.pendingChoice) {
      const ids = s.pendingChoice.options.map((o) => o.id);
      next = {
        type: "choose_option",
        optionId: ids.includes("decline") ? "decline" : ids[0]!,
      };
    }
    next ??= DEFAULT_ORDER.map((t) => legal.find((a) => a.type === t)).find(
      Boolean,
    );
    if (!next) {
      throw new Error(
        `stuck at ${s.timingKey}: ${legal.map((a) => a.type).join(", ")}`,
      );
    }
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(`${next.type}: ${result.error}`);
    if (next.type === "access_card") {
      accessed.push(result.accessedCardId ?? next.cardId);
    }
    s = result.state;
  }
  throw new Error(`playOut: no stop at ${s.timingKey}`);
}

/** The Runner's basic run action on `server` (CR 6.1.1). */
function run(s: GameState, server: ServerId): GameState {
  return act(s, { type: "basic_run", serverId: server });
}

// ---------------------------------------------------------------------------
// 1. Counter Surveillance
// ---------------------------------------------------------------------------

describe("Counter Surveillance: X accesses for X credits, and no breach after (CR 7.1.10)", () => {
  /**
   * "[click], [trash]: Run any server. If successful, instead of breaching
   * the attacked server, pay X[credit] if able, where X is equal to the
   * number of tags you have. If you do, choose a number less than or equal
   * to X. Access that many cards in and/or in the root of the attacked
   * server."
   * CR 7.1.10: no random access limit on HQ or R&D, "and the procedure
   * ends once the designated number of cards have been chosen for access".
   */
  function counterSurveillance(
    server: "hq" | "rd",
    tags: number,
    count: number,
  ): { before: GameState; after: GameState; accessed: string[] } {
    let s = newGame({
      grip: ["counter-surveillance"],
      // The mandatory draw takes the first into HQ (newGame).
      rd: Array<string>(6).fill("hostile-takeover"),
      hq: server === "hq" ? Array<string>(3).fill("hostile-takeover") : [],
    });
    s = endTurn(s);
    s = toRunnerAction(runnerInstall(s, "counter-surveillance-1"));
    // Tags set directly: how the Runner got them is not under test.
    s.runner.tags = tags;
    const before = snapshot(s);
    s = act(s, paidAbility(s, "counter-surveillance-1")!);
    s = choose(s, `run:${server}`);
    const out = playOut(s, (x) => {
      if (optionLabelled(x, "Counter Surveillance"))
        return {
          type: "choose_option",
          optionId: optionLabelled(x, "Counter Surveillance")!,
        };
      const ids = x.pendingChoice?.options.map((o) => o.id) ?? [];
      if (ids.includes(`access:${count}`))
        return { type: "choose_option", optionId: `access:${count}` };
      return undefined;
    });
    return { before, after: out.state, accessed: out.accessed };
  }

  it("R&D with 2 tags, choosing 2: pays 2 and accesses (steals) the top 2 cards, then no more (CR 7.1.10)", () => {
    const { before, after, accessed } = counterSurveillance("rd", 2, 2);
    expect(accessed).toHaveLength(2);
    expectStateDelta(before, after, {
      "runner.credits": -2,
      "runner.scoreArea.length": 2,
      "corp.deck.length": -2,
    });
  });

  it("R&D with 2 tags, choosing 1: still pays X = 2 and accesses 1 card (CR 7.1.10)", () => {
    const { before, after, accessed } = counterSurveillance("rd", 2, 1);
    expect(accessed).toHaveLength(1);
    expectStateDelta(before, after, {
      "runner.credits": -2,
      "runner.scoreArea.length": 1,
      "corp.deck.length": -1,
    });
  });

  it("HQ with 1 tag: pays 1 and accesses 1 card, with no normal breach of HQ after it (CR 7.1.10)", () => {
    const { before, after, accessed } = counterSurveillance("hq", 1, 1);
    expect(accessed).toHaveLength(1);
    expectStateDelta(before, after, {
      "runner.credits": -1,
      "runner.scoreArea.length": 1,
      "corp.hand.length": -1,
    });
  });
});

// ---------------------------------------------------------------------------
// 2. Ansel 1.0
// ---------------------------------------------------------------------------

describe("Ansel 1.0: 'Lose [click]: Break 1 subroutine' marks it broken (CR 9.8.5, 9.8.7)", () => {
  /** The Runner encounters rezzed Ansel 1.0 on HQ with Daily Casts installed. */
  function encounterAnsel(): GameState {
    let s = newGame({ hq: ["ansel-1-0"], grip: ["daily-casts"] });
    s = corpInstall(s, "ansel-1-0-1", { ice: "hq" });
    // Credits set directly so the Corp can pay Ansel's rez cost.
    s.corp.credits = 10;
    s = endTurn(s);
    s = runnerInstall(s, "daily-casts-1");
    return startRun(s, "hq", "encounter_ice", 0, { rez: ["ansel-1-0-1"] });
  }

  it("breaking 'Trash 1 installed Runner card' costs a click, is not offered again, and the subroutine does not resolve (CR 9.8.5, 9.8.6, 9.8.7)", () => {
    let s = encounterAnsel();
    const breakFirst = legalActions(s).find(
      (a) => a.type === "break_bioroid_subroutine" && a.subIndex === 0,
    );
    expect(breakFirst).toBeDefined();
    const before = snapshot(s);
    s = act(s, breakFirst!);
    expectStateDelta(before, s, { "runner.clicks": -1 });
    expect(
      legalActions(s).some(
        (a) => a.type === "break_bioroid_subroutine" && a.subIndex === 0,
      ),
    ).toBe(false);
    s = playOut(s).state;
    expect(s.cards["daily-casts-1"]!.zone).toBe("runner:installed");
  });

  it("control: with no subroutine broken, 'Trash 1 installed Runner card' trashes Daily Casts (CR 9.8.7)", () => {
    const s = playOut(encounterAnsel()).state;
    expect(s.runner.discardPile).toContain("daily-casts-1");
  });
});

// ---------------------------------------------------------------------------
// 3. Cerebral Overwriter hosted on Full Immersion RecStudio
// ---------------------------------------------------------------------------

describe("Cerebral Overwriter hosted on Full Immersion RecStudio is installed, so accessing it offers the damage (CR 1.13.6a)", () => {
  /**
   * Cerebral Overwriter: "When the Runner accesses this asset while it is
   * installed, you may pay 3[credit] to do X core damage. X is equal to the
   * number of hosted advancement counters."
   * Full Immersion RecStudio: "can host up to 2 assets and/or agendas."
   * CR 1.13.6a: such a card "is permitted as an eligible installation
   * destination"; a card installed onto it is installed (CR 1.13.2).
   */
  function accessOverwriter(hosted: boolean): {
    before: GameState;
    after: GameState;
  } {
    let s = newGame({
      hq: ["full-immersion-recstudio", "cerebral-overwriter"],
      stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    // Credits set directly so the Corp can rez, install and advance.
    s.corp.credits = 20;
    let server: ServerId;
    if (hosted) {
      s = corpInstall(s, "full-immersion-recstudio-1", "new");
      s = rez(s, "full-immersion-recstudio-1");
      s = act(s, {
        type: "basic_install",
        cardId: "cerebral-overwriter-1",
        destination: {
          kind: "host_card",
          hostId: "full-immersion-recstudio-1",
        },
      } as Action);
      server = serverOf(s, "full-immersion-recstudio-1");
    } else {
      s = corpInstall(s, "cerebral-overwriter-1", "new");
      server = serverOf(s, "cerebral-overwriter-1");
    }
    s = advance(s, "cerebral-overwriter-1");
    s = startRun(s, server, "breach", null);
    const before = snapshot(s);
    s = act(s, { type: "access_card", cardId: "cerebral-overwriter-1" });
    const after = playOut(s, (x) => {
      const pay = optionLabelled(x, "Pay 3");
      return pay ? { type: "choose_option", optionId: pay } : undefined;
    }).state;
    return { before, after };
  }

  // TL-rulings finding: accessing Cerebral Overwriter while it is installed
  // hosted on Full Immersion RecStudio offers the Corp no "pay 3: do X core
  // damage"; a card installed onto a host is installed, CR 1.13.2, 1.13.6a.
  it.skip("hosted on RecStudio with 1 advancement counter: the Corp may pay 3 to do 1 core damage (CR 1.13.6a; filed, cut C)", () => {
    const { before, after } = accessOverwriter(true);
    expectStateDelta(before, after, {
      "corp.credits": -3,
      "runner.coreDamage": 1,
    });
  });

  it("control: installed in a remote root, the Corp may pay 3 to do 1 core damage", () => {
    const { before, after } = accessOverwriter(false);
    expectStateDelta(before, after, {
      "corp.credits": -3,
      "runner.coreDamage": 1,
    });
  });
});

// ---------------------------------------------------------------------------
// 4. Detente used by the Corp
// ---------------------------------------------------------------------------

describe("Detente: the Corp can use '[click], add 2 hosted cards to HQ' (CR 1.2.1, 9.5.2)", () => {
  /**
   * Detente: "The first time each turn you make a successful run on HQ, you
   * may host 1 card from HQ at random faceup on this hardware." and
   * "[click], add 2 hosted cards to HQ: The Runner may access 1 card in HQ
   * at random. Any player can use this ability." The card's text wins over
   * CR 9.5.2's default that a player uses only paid abilities they control
   * (CR 1.2.1).
   */
  it("after two HQ runs host 2 cards, the Corp spends a click to return them to HQ and the Runner may access 1 card", () => {
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["detente"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "detente-1");
    const hostOnRun = (x: GameState): Action | undefined => {
      const host = x.pendingChoice?.options.find((o) => o.id === "host");
      return host ? { type: "choose_option", optionId: "host" } : undefined;
    };
    s = playOut(run(s, "hq"), hostOnRun).state;
    s = endTurn(endTurn(s));
    s = playOut(run(s, "hq"), hostOnRun).state;
    expect(s.cards["detente-1"]!.hostedCardIds).toHaveLength(2);
    s = endTurn(s);

    expect(s.activeSide).toBe("corp");
    const corpUse = paidAbility(s, "detente-1");
    expect(corpUse).toBeDefined();
    const before = snapshot(s);
    s = act(s, corpUse!);
    expectStateDelta(before, s, {
      "corp.clicks": -1,
      "corp.hand.length": 2,
      "cards.detente-1.hostedCardIds": { to: [] },
    });
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain("access");
  });
});

// ---------------------------------------------------------------------------
// 5. Edward Kim: an operation accessed in Archives
// ---------------------------------------------------------------------------

describe("Edward Kim: Humanity's Hammer: an operation accessed in Archives is the first operation accessed (CR 7.4.1d)", () => {
  /**
   * "Trash the first operation you access each turn at no cost."
   * CR 7.4.1d: each card in Archives is a candidate, so an operation there
   * is accessed; it is the turn's first, and a later one in HQ is not.
   */
  function hqAfter(archivesFirst: boolean): GameState {
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund"],
      runnerIdentity: "edward-kim-humanitys-hammer",
    });
    s = play(s, "hedge-fund-1");
    s = endTurn(s);
    const notRandomHq = (_x: GameState, legal: Action[]) =>
      legal.find(
        (a) => a.type === "access_card" && a.cardId === "hedge-fund-1",
      );
    if (archivesFirst) {
      s = playOut(run(s, "archives"), notRandomHq).state;
      expect(s.corp.discardPile).toContain("hedge-fund-1");
    }
    s = playOut(run(s, "hq"), undefined, (x) =>
      legalActions(x).some((a) => a.type === "access_card"),
    ).state;
    s = accessFromHq(s, "hedge-fund-2");
    return playOut(s).state;
  }

  it("after accessing Hedge Fund in Archives, a Hedge Fund accessed in HQ the same turn stays in HQ", () => {
    const s = hqAfter(true);
    expect(s.corp.hand).toContain("hedge-fund-2");
    expect(s.corp.discardPile).not.toContain("hedge-fund-2");
  });

  it("control: with no Archives access, the Hedge Fund accessed in HQ is trashed", () => {
    const s = hqAfter(false);
    expect(s.corp.discardPile).toContain("hedge-fund-2");
  });
});

// ---------------------------------------------------------------------------
// 6. Mâché with Carnivore
// ---------------------------------------------------------------------------

describe("Mâché: trashing an accessed card with Carnivore places power counters (CR 7.1.5)", () => {
  /**
   * Mâché: "The first time you trash an accessed card each turn, you may
   * place power counters on Mâché equal to that card's trash cost."
   * Carnivore: "Access, once per turn → Trash 2 cards from your grip: Trash
   * the card you are accessing." Mâché's ruling: it "triggers when the
   * Runner trashes a card at the time of access".
   */
  it("Carnivore trashes the accessed PAD Campaign (trash cost 4): Mâché gets 4 power counters", () => {
    let s = newGame({
      hq: ["pad-campaign"],
      grip: ["carnivore", "mache", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = serverOf(s, "pad-campaign-1");
    s = endTurn(s);
    // Credits set directly so the Runner can install both cards.
    s.runner.credits = 10;
    s = runnerInstall(s, "carnivore-1");
    s = runnerInstall(s, "mache-1");
    s = startRun(s, server, "breach", null);
    s = act(s, { type: "access_card", cardId: "pad-campaign-1" });
    s = act(
      s,
      legalActions(s).find((a) => a.type === "access_trash_from_grip")!,
    );
    const out = playOut(s, (x) => {
      const ids = x.pendingChoice?.options.map((o) => o.id) ?? [];
      return ids.includes("place-power")
        ? { type: "choose_option", optionId: "place-power" }
        : undefined;
    }).state;
    expect(out.corp.discardPile).toContain("pad-campaign-1");
    expect(out.cards["mache-1"]!.powerCounters).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// 7. Dedicated Neural Net
// ---------------------------------------------------------------------------

describe("Dedicated Neural Net: the Corp chooses each HQ access from the cards in HQ at that time (CR 7.3.4b)", () => {
  /**
   * "If you and the Runner spent a different number of credits, you choose
   * which cards the Runner accesses from HQ for the remainder of this run."
   * CR 7.3.4b: "Whenever the Runner chooses to access a candidate from the
   * Corp's hand, instead of a candidate being chosen at random, the Corp
   * chooses 1 of those candidates." A card that left HQ is no candidate.
   */
  it("with Legwork (3 accesses) and bids that differ, the Corp picks each access, and a stolen agenda is not offered again", () => {
    let s = newGame({
      hq: ["dedicated-neural-net", "hostile-takeover", "pad-campaign"],
      grip: ["legwork"],
    });
    // Credits set directly so the Corp can install and advance its agenda.
    s.corp.credits = 10;
    s = installAndScore(s, "dedicated-neural-net-1");
    s = choose(s, "decline"); // Precision Design: take no card from Archives.
    s = endTurn(s);
    s = act(s, { type: "play_event", cardId: "legwork-1", serverId: "hq" });
    const corpPicks: Array<{ chooser: string; ids: string[] }> = [];
    const out = playOut(s, (x, legal) => {
      const bid =
        legal.find((a) => a.type === "psi_runner_bid" && a.amount === 1) ??
        legal.find((a) => a.type === "psi_corp_bid" && a.amount === 0);
      if (bid) return bid;
      const ids = x.pendingChoice?.options.map((o) => o.id) ?? [];
      const hqPicks = ids.filter((id) => id.startsWith("corp-hq-access:"));
      if (hqPicks.length === 0) return undefined;
      corpPicks.push({ chooser: x.pendingChoice!.chooser, ids: hqPicks });
      const takeover = hqPicks.find((id) => id.includes("hostile-takeover"));
      return { type: "choose_option", optionId: takeover ?? hqPicks[0]! };
    });
    expect(out.accessed).toHaveLength(3);
    expect(corpPicks).toHaveLength(3);
    expect(corpPicks.every((p) => p.chooser === "corp")).toBe(true);
    expect(corpPicks[0]!.ids).toContain("corp-hq-access:hostile-takeover-1");
    expect(out.state.runner.scoreArea).toContain("hostile-takeover-1");
    for (const later of corpPicks.slice(1)) {
      expect(later.ids).not.toContain("corp-hq-access:hostile-takeover-1");
    }
  });
});

// ---------------------------------------------------------------------------
// 8. Deep Dive
// ---------------------------------------------------------------------------

describe("Deep Dive: the 8 set-aside cards not stolen go back into R&D (CR 1.2.1)", () => {
  /**
   * "The Corp must set aside the top 8 cards of R&D faceup. Access 1 of
   * those cards. You may spend [click] to access another 1 of those cards.
   * Then, the Corp shuffles the set-aside cards into R&D."
   */
  it("after stealing 1 of the top 8, the other 7 are back in R&D with the cards below them, and none stay set aside", () => {
    const rd = [
      "hedge-fund", // drawn into HQ by the Corp's mandatory draw
      "hedge-fund",
      "hedge-fund",
      "hostile-takeover",
      ...Array<string>(7).fill("hedge-fund"),
    ];
    let s = newGame({ rd, grip: ["deep-dive"] });
    s = endTurn(s);
    // Clicks set directly: a fifth click keeps the Runner's turn going after
    // Deep Dive, so the Corp's next draw does not change R&D before the check.
    s.runner.clicks = 5;
    for (const server of ["hq", "rd", "archives"] as const) {
      s = playOut(run(s, server)).state;
    }
    const rdBefore = [...s.corp.deck];
    s = play(s, "deep-dive-1");
    const out = playOut(s, (x) => {
      const ids = x.pendingChoice?.options.map((o) => o.id) ?? [];
      const takeover = ids.find((id) => id.includes("hostile-takeover"));
      if (takeover) return { type: "choose_option", optionId: takeover };
      // Spend no click for a second access.
      const done = optionLabelled(x, "Do not access another");
      return done ? { type: "choose_option", optionId: done } : undefined;
    }).state;
    expect(out.runner.scoreArea).toContain("hostile-takeover-1");
    expect([...out.corp.deck].sort()).toEqual(
      rdBefore.filter((id) => id !== "hostile-takeover-1").sort(),
    );
    for (const id of rdBefore) {
      if (id === "hostile-takeover-1") continue;
      expect(out.cards[id]!.zone).toBe("corp:rd");
    }
  });
});

// ---------------------------------------------------------------------------
// 9. The Future Perfect
// ---------------------------------------------------------------------------

describe("The Future Perfect: no Psi Game when accessed while installed (CR 1.2.1)", () => {
  /**
   * "When the Runner accesses this agenda while it is not installed, play a
   * Psi Game. If the bids differ, the Runner cannot steal this agenda during
   * this access."
   */
  it("accessed in a remote root: the Runner steals it with no Psi Game", () => {
    let s = newGame({ hq: ["the-future-perfect"] });
    s = corpInstall(s, "the-future-perfect-1", "new");
    const server = serverOf(s, "the-future-perfect-1");
    s = startRun(s, server, "breach", null);
    s = act(s, { type: "access_card", cardId: "the-future-perfect-1" });
    const legal = legalActions(s);
    expect(legal.some((a) => a.type === "psi_runner_bid")).toBe(false);
    expect(legal).toContainEqual({
      type: "steal_agenda",
      cardId: "the-future-perfect-1",
    });
    s = act(s, { type: "steal_agenda", cardId: "the-future-perfect-1" });
    expect(s.runner.scoreArea).toContain("the-future-perfect-1");
  });

  it("control: accessed in HQ, a Psi Game is played before the Runner may steal it", () => {
    let s = newGame({ hq: ["the-future-perfect"] });
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "the-future-perfect-1");
    const legal = legalActions(s);
    expect(legal.some((a) => a.type === "psi_runner_bid")).toBe(true);
    expect(legal.some((a) => a.type === "steal_agenda")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 10. Account Siphon and Security Testing on the same run
// ---------------------------------------------------------------------------

describe("Account Siphon and Security Testing on one HQ run: one replacement applies (CR 9.9.11a, 6.7.4c)", () => {
  /**
   * Security Testing: "When your turn begins, you may choose a server. The
   * first time each turn you make a successful run on the chosen server,
   * instead of breaching it, gain 2[credit]."
   * Account Siphon: "Run HQ. If successful, instead of breaching HQ, you may
   * force the Corp to lose up to 5[credit], then you gain 2[credit] for each
   * credit lost and take 2 tags."
   * CR 9.9.11a: "a subsequent replacement effect can only be applied if the
   * effect it was to replace is still expected." CR 6.7.4c: an optional
   * instead-of-breach is decided at 6.9.5b; one the Runner does not carry
   * out leaves the breach expected.
   */
  function siphonRun(
    first: "security-testing" | "run-event",
    siphon: "breach" | "siphon:5",
  ): { before: GameState; after: GameState; accessed: string[] } {
    let s = newGame({
      hq: ["hostile-takeover", "hostile-takeover"],
      grip: ["security-testing", "account-siphon"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "security-testing-1");
    s = endTurn(s);
    // The Corp takes credits until the Runner's turn begins and Security
    // Testing asks for a server.
    s = playOut(
      s,
      (x, legal) =>
        x.activeSide === "corp"
          ? legal.find((a) => a.type === "basic_gain_credit")
          : undefined,
      (x) =>
        (x.pendingChoice?.options ?? []).some((o) => o.id === "st-server:hq"),
    ).state;
    s = choose(s, "st-server:hq");
    s = toRunnerAction(s);
    const before = snapshot(s);
    s = act(s, {
      type: "play_event",
      cardId: "account-siphon-1",
      serverId: "hq",
    });
    const out = playOut(s, (x) => {
      const ids = x.pendingChoice?.options.map((o) => o.id) ?? [];
      if (ids.includes(`replacement:${first}`))
        return { type: "choose_option", optionId: `replacement:${first}` };
      if (ids.some((id) => id.startsWith("siphon:")))
        return { type: "choose_option", optionId: siphon };
      return undefined;
    });
    return { before, after: out.state, accessed: out.accessed };
  }

  it("applying Security Testing first: the Runner gains 2, takes no tag and does not breach HQ", () => {
    const { before, after, accessed } = siphonRun("security-testing", "breach");
    expectStateDelta(before, after, { "runner.credits": 2 });
    expect(after.runner.tags).toBe(before.runner.tags);
    expect(after.corp.credits).toBe(before.corp.credits);
    expect(accessed).toEqual([]);
  });

  it("applying Account Siphon first and siphoning 5: Corp −5, Runner +10 and 2 tags, and Security Testing does not apply", () => {
    const { before, after, accessed } = siphonRun("run-event", "siphon:5");
    expectStateDelta(before, after, {
      "corp.credits": -5,
      "runner.credits": 10,
      "runner.tags": 2,
    });
    expect(accessed).toEqual([]);
  });

  // TL-rulings finding: after the Runner applies Account Siphon first and
  // declines its optional siphon, the engine breaches HQ; the breach is still
  // expected, so Security Testing's mandatory replacement must apply (gain 2,
  // no breach), CR 9.9.11a, 6.7.4c.
  it.skip("applying Account Siphon first and declining it: the breach is still expected, so Security Testing replaces it (gain 2, no breach; CR 9.9.11a, 6.7.4c; filed, cut C)", () => {
    const { before, after, accessed } = siphonRun("run-event", "breach");
    expectStateDelta(before, after, { "runner.credits": 2 });
    expect(after.runner.tags).toBe(before.runner.tags);
    expect(accessed).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 11. Holmegaard's trace
// ---------------------------------------------------------------------------

describe("Holmegaard: the Runner may spend credits on link before its trace resolves (CR 10.8.3)", () => {
  /**
   * Holmegaard: "Trace[4]. If successful, the Runner cannot access cards or
   * breach the attacked server for the remainder of this run."
   * CR 10.8.2: the Corp spends first; CR 10.8.3: "After the Corp spends
   * their credits, the Runner has the opportunity to spend credits to
   * establish their link strength." CR 10.8.4: link equal to or above the
   * trace strength makes it unsuccessful.
   */
  function runIntoHolmegaard(runnerCredits: number): {
    before: GameState;
    after: GameState;
    accessed: string[];
    linkOffered: boolean;
  } {
    let s = newGame({ hq: ["holmegaard", "hedge-fund"] });
    s = corpInstall(s, "holmegaard-1", { ice: "hq" });
    // Credits set directly: the Corp pays Holmegaard's rez cost of 7.
    s.corp.credits = 10;
    s = endTurn(s);
    // Credits set directly: what the Runner can spend on link is the test.
    s.runner.credits = runnerCredits;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["holmegaard-1"] });
    const before = snapshot(s);
    let linkOffered = false;
    const out = playOut(s, (_x, legal) => {
      const corpBoost = legal.find(
        (a) => a.type === "boost_trace" && a.credits === 0,
      );
      if (corpBoost) return corpBoost;
      if (legal.some((a) => a.type === "spend_link")) linkOffered = true;
      return (
        legal.find((a) => a.type === "spend_link" && a.amount === 4) ??
        legal.find((a) => a.type === "resolve_trace")
      );
    });
    return { before, after: out.state, accessed: out.accessed, linkOffered };
  }

  // TL-rulings finding: Holmegaard's trace resolves during the encounter
  // with no step for the Runner to spend credits on link; the Runner with 10
  // credits cannot make the trace fail, CR 10.8.3.
  it.skip("with 10 credits the Runner spends 4 on link, the trace fails and the Runner breaches HQ (CR 10.8.3, 10.8.4; filed, area 11)", () => {
    const { before, after, accessed, linkOffered } = runIntoHolmegaard(10);
    expect(linkOffered).toBe(true);
    expectStateDelta(before, after, { "runner.credits": -4 });
    expect(accessed).toHaveLength(1);
  });

  it("control: with no credits the trace (4 against link 0) succeeds and the Runner accesses nothing", () => {
    const { accessed } = runIntoHolmegaard(0);
    expect(accessed).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 12. Kitsune with an upgrade in the root of HQ
// ---------------------------------------------------------------------------

describe("Kitsune: its breach of HQ skips the root and starts with the chosen card (CR 1.2.1)", () => {
  /**
   * "You may choose 1 card in HQ. If you do, the Runner breaches HQ. During
   * this breach, the Runner cannot access cards in the root of HQ, and the
   * first card they access must be the chosen card. When the breach ends,
   * trash this ice."
   */
  it("with SanSan City Grid in HQ's root, the Runner accesses the chosen PAD Campaign, not the upgrade, and Kitsune is trashed after", () => {
    let s = newGame({
      hq: ["kitsune", "sansan-city-grid", "hedge-fund", "pad-campaign"],
    });
    s = corpInstall(s, "kitsune-1", { ice: "hq" });
    s = corpInstall(s, "sansan-city-grid-1", { root: "hq" });
    // Credits set directly so the Corp can rez Kitsune.
    s.corp.credits = 10;
    s = endTurn(s);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["kitsune-1"] });
    s = playOut(s, undefined, (x) =>
      (x.pendingChoice?.options ?? []).some((o) => o.id.startsWith("kitsune:")),
    ).state;
    expect(s.pendingChoice!.chooser).toBe("corp");
    s = choose(s, "kitsune:pad-campaign-1");
    const offered = legalActions(s).filter((a) => a.type === "access_card");
    expect(offered).not.toContainEqual({
      type: "access_card",
      cardId: "sansan-city-grid-1",
    });
    const first = applyAction(s, offered[0]!);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.accessedCardId).toBe("pad-campaign-1");
    s = playOut(
      first.state,
      undefined,
      (x) => x.run?.phase !== "encounter_ice",
    ).state;
    expect(s.corp.discardPile).toContain("kitsune-1");
  });
});

// ---------------------------------------------------------------------------
// 13. Mayfly
// ---------------------------------------------------------------------------

describe("Mayfly: strength 1, '1[credit]: +1 strength' (CR 3.9.5g)", () => {
  /**
   * Mayfly: strength 1. "Interface → 1[credit]: Break 1 subroutine." and
   * "1[credit]: +1 strength." CR 3.9.5g: an interface ability is usable only
   * if the icebreaker's strength is at least the encountered ice's.
   * Enigma has strength 2.
   */
  it("against Enigma (strength 2) Mayfly cannot break until it pumps once for 1 credit, then it can", () => {
    let s = newGame({ hq: ["enigma"], grip: ["mayfly"] });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    // Credits set directly so the Corp can rez Enigma.
    s.corp.credits = 10;
    s = endTurn(s);
    s = runnerInstall(s, "mayfly-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
    const breaks = (x: GameState) =>
      legalActions(x).filter(
        (a) => a.type === "break_subroutine" && a.breakerId === "mayfly-1",
      );
    expect(breaks(s)).toEqual([]);
    const before = snapshot(s);
    s = act(s, paidAbility(s, "mayfly-1")!);
    expectStateDelta(before, s, { "runner.credits": -1 });
    expect(breaks(s).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// 14. Virtuoso
// ---------------------------------------------------------------------------

describe("Virtuoso: the first successful run each turn on the mark (CR 7.3.5b)", () => {
  /**
   * "When your turn begins, identify your mark. (If you don't have a mark,
   * a random central server becomes your mark for this turn.) The first
   * time each turn you make a successful run on your mark, if that server
   * is HQ, access 1 additional card when you breach HQ. Otherwise, breach
   * HQ when the run ends."
   */
  function withMark(mark: "hq" | "rd"): GameState {
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["virtuoso"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "virtuoso-1");
    // The mark is random each turn: play whole turns until it is `mark`.
    for (let i = 0; i < 30; i++) {
      s = endTurn(endTurn(s));
      const seen = getPublicView(s, "runner").markServerId;
      expect(getPublicView(s, "corp").markServerId).toBe(seen);
      if (seen === mark) return s;
    }
    throw new Error(`the mark never became ${mark}`);
  }

  it("mark HQ: the first successful HQ run accesses 2 cards, the second run that turn 1", () => {
    let s = withMark("hq");
    const first = playOut(run(s, "hq"));
    expect(first.accessed).toHaveLength(2);
    s = first.state;
    const second = playOut(run(s, "hq"));
    expect(second.accessed).toHaveLength(1);
  });

  it("mark R&D: after the successful R&D run ends, the Runner breaches HQ (1 card from R&D, then 1 from HQ)", () => {
    const s = withMark("rd");
    const hq = [...s.corp.hand];
    const top = s.corp.deck[0];
    const out = playOut(run(s, "rd"));
    expect(out.accessed).toHaveLength(2);
    expect(out.accessed[0]).toBe(top);
    expect(hq).toContain(out.accessed[1]);
  });
});
