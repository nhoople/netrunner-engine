/**
 * Official rulings on operations, TL-rulings-3b batch operation-1 (CR audit
 * tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the expected values come
 * from the CR (v26.03) and the printed text, not from the engine. A pool of
 * credits or tags is set directly only where how it got there is not what the
 * test is about, and a comment says so.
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
import type { GameState } from "../../src/index.js";
import { setRng } from "../../src/state/rng.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";
import { drive, optionIds } from "./rulings-helpers.js";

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

/** A Corp identity whose one ability (bioroid strength) touches nothing here. */
const PLAIN_CORP = "haas-bioroid-stronger-together";

/** Hedge Funds under the dealt cards, so no run on R&D finds an agenda and the Corp does not deck out. */
const PAD = Array.from({ length: 12 }, () => "hedge-fund");

function game(cards: Deal = {}): GameState {
  return newGame({
    corpIdentity: PLAIN_CORP,
    ...cards,
    rd: [...(cards.rd ?? []), ...PAD],
  });
}

function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

/** Whether the Corp may play the operation `cardId` now. */
function playable(s: GameState, cardId: string): boolean {
  return legalActions(s).some(
    (a) => a.type === "play_operation" && a.cardId === cardId,
  );
}

/** The Runner runs the remote that holds the agenda `cardId` and steals it. */
function stealInstalled(s: GameState, cardId: string): GameState {
  s = startRun(s, serverOf(s, cardId), "breach", null);
  s = passRun(s);
  expect(s.runner.scoreArea).toContain(cardId);
  return s;
}

/** The Corp installs the agenda `cardId`, the Runner steals it; back at the Corp's action. */
function installAndLose(s: GameState, cardId: string): GameState {
  s = corpInstall(s, cardId, "new");
  return toCorpAction(stealInstalled(s, cardId));
}

const runnerScore = (s: GameState) =>
  getPublicView(s, "runner").self.scorePoints;

/** The card names (definition ids) of `ids`. */
const names = (s: GameState, ids: readonly string[]) =>
  ids.map((id) => s.cards[id]!.defId);

// ---------------------------------------------------------------------------
// Active Policing
// ---------------------------------------------------------------------------

describe("Active Policing (CR 9.3.6f, 5.7.1a)", () => {
  /** The Runner stole `agenda`; Active Policing is played and installs nothing. */
  function policing(agenda: string): GameState {
    let s = game({ hq: ["active-policing", agenda] });
    s = installAndLose(s, `${agenda}-1`);
    s = play(s, "active-policing-1");
    // The install is a "may".
    return choose(s, "choose-cards-done");
  }

  it("Active Policing: paying for its threat ability takes a second click on top of the first, for one turn only (ruling 1)", () => {
    // Vulnerability Audit is worth 3 points, so the threat level is 3.
    let s = policing("vulnerability-audit");
    expect(runnerScore(s)).toBe(3);
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["pay", "decline"]));
    const credits = s.corp.credits;
    s = choose(s, "pay");
    expect(s.corp.credits).toBe(credits - 2);
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(2);
    s = toRunnerAction(endTurn(s));
    expect(s.runner.clicks).toBe(4);
  });

  it("Active Policing: control, with the payment declined the Runner loses only one click (ruling 1)", () => {
    let s = policing("vulnerability-audit");
    const credits = s.corp.credits;
    s = choose(s, "decline");
    expect(s.corp.credits).toBe(credits);
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(3);
  });

  it("Active Policing: control, below threat 3 the payment is not offered and the Runner loses one click (ruling 1)", () => {
    // Hostile Takeover is worth 1 point.
    let s = policing("hostile-takeover");
    expect(runnerScore(s)).toBe(1);
    expect(s.pendingChoice).toBeNull();
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Armed Asset Protection
// ---------------------------------------------------------------------------

describe("Armed Asset Protection (CR 2.15.2, 1.4.4)", () => {
  const isFaceup = (s: GameState) =>
    Object.fromEntries(
      s.corp.discardPile.map((id) => [s.cards[id]!.defId, s.cards[id]!.faceup]),
    );

  /**
   * Turn 1: the Corp plays Hedge Fund and Beanstalk Royalties and discards
   * down to 5, the last dealt cards of `hq` among them. The Runner then
   * breaches Archives, which turns every card there faceup (CR 7.3.1), with
   * no credits, so NAPD Contract's additional cost cannot be paid and it
   * stays in Archives. Back at the Corp's action on turn 2.
   */
  function breachedArchives(hq: string[]): GameState {
    let s = game({
      hq: [
        "armed-asset-protection",
        "hedge-fund",
        "beanstalk-royalties",
        ...hq,
      ],
    });
    s = play(s, "hedge-fund-1");
    s = play(s, "beanstalk-royalties-1");
    s = toRunnerAction(s);
    s.runner.credits = 0; // so NAPD Contract cannot be stolen; not what the test is about
    s = passRun(startRun(s, "archives", "breach", null));
    return toCorpAction(s);
  }

  /** Play it with 5 credits and return the Corp's credits after. */
  function creditsAfter(s: GameState): number {
    s.corp.credits = 5; // a round number to count from
    return play(s, "armed-asset-protection-1").corp.credits;
  }

  it("Armed Asset Protection: each card type in faceup Archives counts once, all five Corp types giving 5 credits plus the agenda bonus (ruling 1)", () => {
    const s = breachedArchives([
      "enigma",
      "enigma",
      "enigma",
      "enigma",
      "napd-contract",
      "rashida-jaheem",
      "ice-wall",
      "sansan-city-grid",
    ]);
    // Two different operations, so the operation type is there more than once.
    expect(isFaceup(s)).toEqual({
      "napd-contract": true,
      "rashida-jaheem": true,
      "ice-wall": true,
      "sansan-city-grid": true,
      "hedge-fund": true,
      "beanstalk-royalties": true,
    });
    // 5 - 2 (play cost) + 3 + 5 types + 2 for the agenda.
    expect(creditsAfter(s)).toBe(13);
  });

  it("Armed Asset Protection: control, a facedown agenda adds neither its type nor the agenda bonus (ruling 1)", () => {
    let s = breachedArchives([
      "enigma",
      "enigma",
      "enigma",
      "napd-contract",
      "rashida-jaheem",
      "ice-wall",
      "sansan-city-grid",
    ]);
    // Turn 2: the Corp discards NAPD Contract, facedown, to its hand size.
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = drive(s, () => false);
    s = choose(s, "choose-card:napd-contract-1");
    s = toRunnerAction(s);
    while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    // The engine may stop as the Corp's turn begins with only "continue".
    s = drive(s, (x) => x.timingKey === "corp.takeAction");
    if (s.pendingChoice) s = toCorpAction(choose(s, "continue"));
    expect(isFaceup(s)).toEqual({
      "napd-contract": false,
      "rashida-jaheem": true,
      "ice-wall": true,
      "sansan-city-grid": true,
      "hedge-fund": true,
      "beanstalk-royalties": true,
    });
    // 5 - 2 (play cost) + 3 + 4 types.
    expect(creditsAfter(s)).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// Bring Them Home
// ---------------------------------------------------------------------------

describe("Bring Them Home (CR 4.2.3, 8.2.1a)", () => {
  /** A fixed stream of numbers in [0, 1) for a seed (mulberry32). */
  function stream(seed: number): () => number {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it("Bring Them Home: the two random grip cards go on top of the stack in a random order, which no player chooses (ruling 1)", () => {
    let s = game({
      hq: ["bring-them-home", "pad-campaign"],
      grip: ["sure-gamble", "diesel", "corroder", "kati-jones"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = startRun(s, serverOf(s, "pad-campaign-1"), "breach", null);
    s = act(s, { type: "access_card", cardId: "pad-campaign-1" });
    s = act(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    s = toCorpAction(s);
    const grip = [...s.runner.hand];
    const stack = [...s.runner.deck];
    expect(new Set(names(s, grip)).size).toBe(5);

    const orders = new Set<string>();
    const sets = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      setRng(stream(seed));
      const after = play(s, "bring-them-home-1");
      setRng(null);
      expect(after.pendingChoice).toBeNull();
      const top = names(after, after.runner.deck.slice(0, 2));
      expect(after.runner.hand).toHaveLength(3);
      expect(after.runner.deck.slice(2)).toEqual(stack);
      expect([...names(after, after.runner.hand), ...top].sort()).toEqual(
        names(s, grip).sort(),
      );
      // Both players are shown exactly those two cards.
      for (const seat of ["corp", "runner"] as const) {
        const reveal = getPublicView(after, seat).reveals.at(-1)!;
        expect(reveal.cards.map((c) => c.defId ?? "hidden").sort()).toEqual(
          [...top].sort(),
        );
      }
      orders.add(top.join(","));
      sets.add([...top].sort().join(","));
    }
    // All 10 pairs of 5 cards come up, each in both orders.
    expect(sets.size).toBe(10);
    expect(orders.size).toBe(20);
  });
});

// ---------------------------------------------------------------------------
// Business As Usual
// ---------------------------------------------------------------------------

describe("Business As Usual (CR 1.18.3, 9.12.6a, 9.12.6d)", () => {
  const counters = (s: GameState, id: string) =>
    s.cards[id]!.advancementCounters ?? 0;

  /** Place the advancement mode's counter on NGO Front and nowhere else. */
  function advanceNgo(s: GameState): GameState {
    s = choose(s, "adv-up-to:ngo-front-1");
    return optionIds(s).includes("adv-up-to-done")
      ? choose(s, "adv-up-to-done")
      : s;
  }

  it("Business As Usual: Reconstruction Contract is not a card the Corp can advance, so only NGO Front may get a counter (ruling 1)", () => {
    let s = game({
      hq: ["business-as-usual", "reconstruction-contract", "ngo-front"],
    });
    s = corpInstall(s, "reconstruction-contract-1", "new");
    s = rez(s, "reconstruction-contract-1");
    s = corpInstall(s, "ngo-front-1", "new");
    s = play(s, "business-as-usual-1");
    s = choose(s, "adv");
    expect(optionIds(s)).toContain("adv-up-to:ngo-front-1");
    expect(
      optionIds(s).filter((id) => id.includes("reconstruction-contract")),
    ).toEqual([]);
    s = advanceNgo(s);
    expect(s.pendingChoice).toBeNull();
    expect(counters(s, "ngo-front-1")).toBe(1);
    expect(counters(s, "reconstruction-contract-1")).toBe(0);
  });

  /**
   * NGO Front installed, Botulus on Ice Wall with its virus counter, and
   * `agenda` stolen last turn; Business As Usual is played.
   */
  function usual(agenda: string): GameState {
    let s = game({
      hq: ["business-as-usual", agenda, "ngo-front", "ice-wall"],
      grip: ["botulus"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "ngo-front-1", "new");
    s = corpInstall(s, `${agenda}-1`, "new");
    s = toRunnerAction(s);
    s = act(s, {
      type: "basic_install",
      cardId: "botulus-1",
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
    s = toCorpAction(stealInstalled(s, `${agenda}-1`));
    expect(s.cards["botulus-1"]!.virusCounters).toBeGreaterThan(0);
    s = play(s, "business-as-usual-1");
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["adv", "virus"]));
    return s;
  }

  /** The option other than declining, when the second mode is offered. */
  function takeOther(s: GameState): GameState {
    const others = optionIds(s).filter((id) => !id.startsWith("decline"));
    expect(optionIds(s)).toHaveLength(2);
    expect(others).toHaveLength(1);
    return choose(s, others[0]!);
  }

  it("Business As Usual: at threat 3 the Corp may resolve both of its bulleted modes, each once, in either order (ruling 2)", () => {
    // Advancement first.
    let s = advanceNgo(choose(usual("vulnerability-audit"), "adv"));
    expect(counters(s, "ngo-front-1")).toBe(1);
    expect(s.cards["botulus-1"]!.virusCounters).toBeGreaterThan(0);
    s = takeOther(s);
    if (s.pendingChoice) s = choose(s, optionIds(s)[0]!);
    expect(s.pendingChoice).toBeNull();
    expect(counters(s, "ngo-front-1")).toBe(1);
    expect(s.cards["botulus-1"]!.virusCounters ?? 0).toBe(0);

    // Virus counters first.
    s = choose(usual("vulnerability-audit"), "virus");
    expect(s.cards["botulus-1"]!.virusCounters ?? 0).toBe(0);
    expect(counters(s, "ngo-front-1")).toBe(0);
    s = advanceNgo(takeOther(s));
    expect(s.pendingChoice).toBeNull();
    expect(counters(s, "ngo-front-1")).toBe(1);
  });

  it("Business As Usual: control, below threat 3 only one of the two modes is resolved (ruling 2)", () => {
    const s = advanceNgo(choose(usual("hostile-takeover"), "adv"));
    expect(s.pendingChoice).toBeNull();
    expect(counters(s, "ngo-front-1")).toBe(1);
    expect(s.cards["botulus-1"]!.virusCounters).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Cultivate
// ---------------------------------------------------------------------------

describe("Cultivate (CR 8.3.3, 8.3.3b)", () => {
  const TOP = [
    "ice-wall",
    "enigma",
    "pad-campaign",
    "rashida-jaheem",
    "beanstalk-royalties",
  ];

  it.skip("Cultivate: the Runner sees one card trashed facedown, one added to HQ and three put back, but not which positions they came from or went to (ruling 1; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    // The first card is the Corp's mandatory draw.
    const start = game({ hq: ["cultivate"], rd: ["hedge-fund", ...TOP] });
    const deck = [...start.corp.deck];
    expect(names(start, deck.slice(0, 5))).toEqual(TOP);

    /** Every Runner view from playing Cultivate on, and the last state. */
    function cultivate(trash: string, toHq: string, arrange: string[]) {
      const views: string[] = [];
      let s = play(start, "cultivate-1");
      const see = () => views.push(JSON.stringify(getPublicView(s, "runner")));
      see();
      for (const id of [
        `cultivate-trash:${trash}-1`,
        `cultivate-hq:${toHq}-1`,
        ...arrange.map((c) => `rd-arrange:${c}-1`),
      ]) {
        s = choose(s, id);
        see();
      }
      expect(s.pendingChoice).toBeNull();
      return { s, views };
    }

    // The 3rd card trashed and the 5th added to HQ.
    const a = cultivate("pad-campaign", "beanstalk-royalties", [
      "rashida-jaheem",
      "ice-wall",
      "enigma",
    ]);
    // The 1st trashed, the 2nd added to HQ, and the rest left in order.
    const b = cultivate("ice-wall", "enigma", [
      "pad-campaign",
      "rashida-jaheem",
      "beanstalk-royalties",
    ]);

    // The Corp saw all 5, and each card went where the Corp put it.
    const looked = getPublicView(a.s, "corp").looks.at(-1)!.cards;
    expect(anyOrder(looked.map((c) => c.defId))).toEqual(anyOrder(TOP));
    expect(names(a.s, a.s.corp.deck.slice(0, 3))).toEqual([
      "rashida-jaheem",
      "ice-wall",
      "enigma",
    ]);
    expect(a.s.corp.deck.slice(3)).toEqual(deck.slice(5));
    expect(names(a.s, a.s.corp.hand)).toContain("beanstalk-royalties");
    const facedown = a.s.corp.discardPile.filter(
      (id) => !a.s.cards[id]!.faceup,
    );
    expect(names(a.s, facedown)).toEqual(["pad-campaign"]);

    // The Runner sees the counts change and none of the five cards.
    const before = getPublicView(start, "runner").opponent;
    const after = getPublicView(a.s, "runner");
    expect(after.opponent.deckCount).toBe(before.deckCount - 2);
    // Cultivate left HQ and one card came in.
    expect(after.opponent.handCount).toBe(before.handCount);
    expect(after.looks).toEqual([]);
    for (const view of a.views) {
      expect(view).not.toMatch(
        /Ice Wall|Enigma|PAD Campaign|Rashida|Beanstalk/,
      );
    }
    // Every step looks the same to the Runner whichever positions the Corp
    // used, so no view tells them apart.
    expect(a.views).toEqual(b.views);
  });
});

// ---------------------------------------------------------------------------
// Distributed Tracing
// ---------------------------------------------------------------------------

describe("Distributed Tracing (CR 1.17.3f)", () => {
  it("Distributed Tracing: Nightmare Archive added to the score area as an agenda was not stolen, so it cannot be played (ruling 1)", () => {
    let s = game({ hq: ["distributed-tracing", "nightmare-archive"] });
    s = corpInstall(s, "nightmare-archive-1", "new");
    s = startRun(s, serverOf(s, "nightmare-archive-1"), "breach", null);
    s = choose(passRun(s), "score-neg1");
    expect(s.runner.scoreArea).toEqual(["nightmare-archive-1"]);
    expect(runnerScore(s)).toBe(-1);
    s = toCorpAction(s);
    s.corp.credits = 5; // enough for the play cost
    expect(s.corp.clicks).toBe(3);
    expect(playable(s, "distributed-tracing-1")).toBe(false);
    expect(
      applyAction(s, {
        type: "play_operation",
        cardId: "distributed-tracing-1",
      }).ok,
    ).toBe(false);
    expect(s.runner.tags).toBe(0);
  });

  it("Distributed Tracing: control, after the Runner steals Hostile Takeover it can be played and gives 1 tag (ruling 1)", () => {
    let s = game({ hq: ["distributed-tracing", "hostile-takeover"] });
    s = installAndLose(s, "hostile-takeover-1");
    s.corp.credits = 5; // as above
    expect(playable(s, "distributed-tracing-1")).toBe(true);
    const before = snapshot(s);
    s = play(s, "distributed-tracing-1");
    expectStateDelta(before, s, {
      "corp.clicks": -2,
      "corp.credits": -3,
      "runner.tags": 1,
    });
  });
});

// ---------------------------------------------------------------------------
// End of the Line
// ---------------------------------------------------------------------------

describe("End of the Line (CR 1.9.4)", () => {
  /** MCA Informant is hosted on Kati Jones; the Corp's next turn. */
  function informed(): GameState {
    let s = game({
      hq: ["mca-informant", "end-of-the-line", "hypoxia"],
      grip: ["kati-jones", "sure-gamble", "diesel", "corroder"],
    });
    s = toRunnerAction(s);
    s = runnerInstall(s, "kati-jones-1");
    s = toCorpAction(s);
    // Hypoxia asks for a tagged Runner: it shows whether the Runner is.
    expect(playable(s, "hypoxia-1")).toBe(false);
    s = play(s, "mca-informant-1");
    s = choose(s, "host:kati-jones-1");
    s = toCorpAction(endTurn(toRunnerAction(s)));
    s.corp.credits = 10; // plenty; not what the test is about
    expect(s.runner.tags).toBe(0);
    expect(playable(s, "hypoxia-1")).toBe(true);
    return s;
  }

  it.skip("End of the Line: the tag MCA Informant makes the Runner count as having cannot be removed to pay for it (ruling 1; filed, area 11, CR 1.16.10b: playable with no tag that can be removed)", () => {
    const s = informed();
    expect(s.runner.hand).toHaveLength(4);
    expect(playable(s, "end-of-the-line-1")).toBe(false);
    expect(
      applyAction(s, { type: "play_operation", cardId: "end-of-the-line-1" })
        .ok,
    ).toBe(false);
  });

  it("End of the Line: control, with a real tag as well, that tag pays, 4 meat damage is done, and the Runner is still tagged (ruling 1)", () => {
    let s = informed();
    s.runner.tags = 1; // how it came is not what the test is about
    expect(playable(s, "end-of-the-line-1")).toBe(true);
    s = play(s, "end-of-the-line-1");
    expect(s.runner.tags).toBe(0);
    expect(s.runner.hand).toHaveLength(0);
    expect(s.runner.discardPile).toHaveLength(4);
    s = toCorpAction(s);
    expect(s.cards["mca-informant-1"]!.hostId).toBe("kati-jones-1");
    expect(playable(s, "hypoxia-1")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Heritage Committee
// ---------------------------------------------------------------------------

describe("Heritage Committee (CR 2.14.3)", () => {
  /** Play Heritage Committee and check it does all it prints, for its printed cost. */
  function heritage(s: GameState): void {
    const before = snapshot(s);
    expect(playable(s, "heritage-committee-1")).toBe(true);
    s = play(s, "heritage-committee-1");
    const drawn = before.corp.deck.slice(0, 3);
    for (const id of drawn) expect(s.corp.hand).toContain(id);
    // Put back a card that was in HQ all along.
    s = choose(s, "enigma-1");
    expect(s.pendingChoice).toBeNull();
    expect(names(s, s.corp.deck.slice(0, 1))).toEqual(["enigma"]);
    expectStateDelta(before, s, { "corp.credits": -1, "corp.clicks": -1 });
    expect(s.corp.deck).toHaveLength(before.corp.deck.length - 2);
    // One played, 3 drawn, 1 put back.
    expect(s.corp.hand).toHaveLength(before.corp.hand.length + 1);
    expect(s.corp.badPublicity).toBe(before.corp.badPublicity);
    expect(s.done).toBe(false);
  }

  it("Heritage Committee: it plays as normal once a Jinteki card has left the game and fewer than 6 are left (ruling 3)", () => {
    // Exactly 6 Jinteki cards that are not alliance cards.
    let s = game({
      hq: ["heritage-committee", ...Array(4).fill("enigma"), "snare"],
      rd: ["hedge-fund", "snare", "snare", ...Array(3).fill("precognition")],
      grip: ["archives-interface"],
    });
    s = toRunnerAction(s);
    expect(s.corp.discardPile).toContain("snare-1"); // discarded to hand size
    s = runnerInstall(s, "archives-interface-1");
    s = startRun(s, "archives", "breach", null);
    s = act(s, { type: "access_card", cardId: "snare-1" });
    const remove = optionIds(s).find((id) => id.startsWith("archives-rfg:"));
    s = choose(s, remove!);
    s = toCorpAction(s);
    expect(s.cards["snare-1"]!.zone).toBe("removed-from-game");
    heritage(s);
  });

  it.skip("Heritage Committee: it plays as normal after Genotyping removes itself from the game (ruling 3; filed, area 13, CR 4.1.2b: a card is in both the play area and removed from game)", () => {
    let s = game({
      hq: ["heritage-committee", "enigma", "genotyping"],
      rd: ["hedge-fund", "snare", "snare", ...Array(3).fill("precognition")],
    });
    s = play(s, "genotyping-1");
    s = choose(s, "choose-cards-done");
    expect(s.cards["genotyping-1"]!.zone).toBe("removed-from-game");
    heritage(toCorpAction(s));
  });
});

// ---------------------------------------------------------------------------
// Hypoxia
// ---------------------------------------------------------------------------

describe("Hypoxia (CR 5.7.1a, 5.7.1d, 1.11.3b)", () => {
  const austerity = {
    type: "use_paid_ability",
    cardId: "mca-austerity-policy-1",
    abilityId: "mca-place-power",
  } as const;

  /** MCA Austerity Policy is rezzed and the Runner has 1 tag. */
  function ready(): GameState {
    let s = game({
      hq: ["hypoxia", "mca-austerity-policy"],
      grip: ["sure-gamble", "diesel"],
    });
    s = corpInstall(s, "mca-austerity-policy-1", "new");
    s = rez(s, "mca-austerity-policy-1");
    s.runner.tags = 1; // how it came is not what the test is about
    return s;
  }

  /** The Runner's clicks at each step of their next turn up to their first action. */
  function clicksByStep(s: GameState): Array<[string, number]> {
    const seen: Array<[string, number]> = [];
    s = act(s, { type: "pass_window" });
    for (let i = 0; i < 60 && s.timingKey !== "runner.takeAction"; i++) {
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "pass_window") ??
        legal.find((a) => a.type === "discard_to_hand_size") ??
        legal.find((a) => a.type === "basic_gain_credit");
      const r = applyAction(s, next!);
      if (!r.ok) throw new Error(r.error);
      s = r.state;
      const view = getPublicView(s, "runner");
      if (view.activeSide === "runner")
        seen.push([view.timing.stepNumber, view.self.clicks]);
    }
    return seen;
  }

  it("Hypoxia: its lost allotted click and MCA Austerity Policy's lost click both count, leaving the Runner 2 clicks for their first action (ruling 1)", () => {
    let s = ready();
    const before = snapshot(s);
    s = act(s, austerity);
    expect(s.cards["mca-austerity-policy-1"]!.powerCounters).toBe(1);
    s = play(s, "hypoxia-1");
    expectStateDelta(before, s, { "runner.coreDamage": 1 });
    expect(s.cards["hypoxia-1"]!.zone).toBe("removed-from-game");
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(2);
  });

  it.skip("Hypoxia: the Runner has 3 clicks in the window before their turn formally begins, and MCA Austerity Policy takes 1 of them only then (ruling 1; filed, area 11, CR 5.7.1b, 5.7.1d: the click is already missing when clicks are gained)", () => {
    const steps = clicksByStep(play(act(ready(), austerity), "hypoxia-1"));
    // Steps 5.7.1b (before the turn begins) and 5.7.1e (after).
    const clicksAt = (step: string) => [
      ...new Set(steps.filter(([n]) => n === step).map(([, c]) => c)),
    ];
    expect(clicksAt("11.3_1_e")).toEqual([2]);
    expect(clicksAt("11.3_1_b")).toEqual([3]);
  });

  it("Hypoxia: control, either of the two alone leaves the Runner 3 clicks (ruling 1)", () => {
    expect(toRunnerAction(play(ready(), "hypoxia-1")).runner.clicks).toBe(3);
    expect(toRunnerAction(act(ready(), austerity)).runner.clicks).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// IP Enforcement
// ---------------------------------------------------------------------------

describe("IP Enforcement (CR 1.13.13, 1.16.2c, 1.16.1d, 2.5.1, 10.1.3, 1.17.1a, 3.2.2b)", () => {
  /**
   * Play IP Enforcement with X = `x` and install in a new remote. A choice
   * with one answer is made by the engine; `offered` lists every option
   * that was open to the Corp.
   */
  function enforce(s: GameState, x: number) {
    s.corp.credits = 20; // plenty; the play cost is not what the tests are about
    expect(playable(s, "ip-enforcement-1")).toBe(true);
    s = play(s, "ip-enforcement-1");
    const offered: string[] = [];
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      const ids = optionIds(s);
      offered.push(...ids);
      const next =
        ids.find((id) => id === `play-cost-x:${x}`) ??
        ids.find((id) => id.includes("new_remote")) ??
        ids[0]!;
      s = choose(s, next);
    }
    return { s, offered };
  }

  const card = (s: GameState, id: string) => s.cards[id]!;
  const REMOTE_ROOT = /^server:remote-\d+:root$/;

  it("IP Enforcement: an agenda it installs loses its agenda counter (ruling 1; CR 1.13.13)", () => {
    let s = game({ hq: ["ip-enforcement", "next-big-thing"] });
    s = installAndLose(s, "next-big-thing-1");
    expect(card(s, "next-big-thing-1").agendaCounters).toBe(1);
    s.runner.tags = 4; // how they came is not what the test is about
    s = enforce(s, 3).s;
    expect(card(s, "next-big-thing-1").zone).toMatch(REMOTE_ROOT);
    expect(card(s, "next-big-thing-1").agendaCounters ?? 0).toBe(0);
    expect(s.runner.tags).toBe(1);
    expect(card(s, "next-big-thing-1").advancementCounters).toBe(1);
  });

  it("IP Enforcement: control, Exchange of Information moves the same agenda between score areas with its counter still on it (ruling 1; CR 1.13.13)", () => {
    let s = game({
      hq: ["exchange-of-information", "next-big-thing", "hostile-takeover"],
    });
    s = toCorpAction(installAndScore(s, "hostile-takeover-1"));
    s = installAndLose(s, "next-big-thing-1");
    s.runner.tags = 1; // it asks for a tagged Runner
    s = play(s, "exchange-of-information-1");
    for (let i = 0; i < 3 && s.pendingChoice; i++)
      s = choose(s, optionIds(s)[0]!);
    expect(s.corp.scoreArea).toEqual(["next-big-thing-1"]);
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(card(s, "next-big-thing-1").agendaCounters).toBe(1);
  });

  it("IP Enforcement: with no tags the Corp may remove 0 and install an agenda with a printed value of 0 (ruling 2; CR 1.16.2c, 1.16.1d)", () => {
    let s = game({ hq: ["ip-enforcement", "domestic-sleepers"] });
    s = installAndLose(s, "domestic-sleepers-1");
    expect(s.runner.tags).toBe(0);
    s = enforce(s, 0).s;
    expect(s.runner.tags).toBe(0);
    expect(s.runner.scoreArea).toEqual([]);
    expect(card(s, "domestic-sleepers-1").zone).toMatch(REMOTE_ROOT);
    expect(card(s, "domestic-sleepers-1").advancementCounters ?? 0).toBe(0);
  });

  it("IP Enforcement: control, removing 0 of the Runner's 1 tag leaves them tagged, so the agenda gets 1 advancement counter (ruling 2; CR 1.16.2c)", () => {
    let s = game({ hq: ["ip-enforcement", "domestic-sleepers"] });
    s = installAndLose(s, "domestic-sleepers-1");
    s.runner.tags = 1; // how it came is not what the test is about
    s = enforce(s, 0).s;
    expect(s.runner.tags).toBe(1);
    expect(card(s, "domestic-sleepers-1").zone).toMatch(REMOTE_ROOT);
    expect(card(s, "domestic-sleepers-1").advancementCounters).toBe(1);
  });

  it.skip("IP Enforcement: Jeitinho in the score area has no printed agenda points, so it cannot be installed with X = 0 (ruling 3; filed, area 10, CR 8.1.4f: a scored Jeitinho is a Runner card marked rezzed)", () => {
    let s = game({
      hq: ["ip-enforcement", "domestic-sleepers"],
      grip: ["jeitinho"],
    });
    s = installAndLose(s, "domestic-sleepers-1");
    // The Runner's next turn: Jeitinho, then all three central servers.
    s = toRunnerAction(s);
    s = runnerInstall(s, "jeitinho-1");
    for (const serverId of ["hq", "rd", "archives"] as const) {
      s = act(s, { type: "basic_run", serverId });
      s = drive(s, (x) => !x.run);
    }
    s = drive(s, () => false);
    expect(s.pendingChoice?.sourceId).toBe("jeitinho-1");
    const add = s.pendingChoice!.options.find((o) =>
      /score area/i.test(o.label),
    );
    s = toCorpAction(choose(s, add!.id));
    expect(anyOrder(s.runner.scoreArea)).toEqual(
      anyOrder(["domestic-sleepers-1", "jeitinho-1"]),
    );
    const { s: after, offered } = enforce(s, 0);
    expect(offered.filter((id) => id.includes("jeitinho"))).toEqual([]);
    expect(after.runner.scoreArea).toEqual(["jeitinho-1"]);
    expect(card(after, "domestic-sleepers-1").zone).toMatch(REMOTE_ROOT);
  });

  /** The Runner stole Vulnerability Audit (3 points) last turn and has 3 tags. */
  function audited(): GameState {
    let s = game({
      hq: ["ip-enforcement", "active-policing", "vulnerability-audit"],
    });
    s = installAndLose(s, "vulnerability-audit-1");
    s.runner.tags = 3; // how they came is not what the test is about
    s.corp.credits = 20; // as in enforce
    expect(runnerScore(s)).toBe(3);
    return s;
  }

  it("IP Enforcement: the installed agenda no longer counts for the threat level, so Active Policing played next offers no threat payment (ruling 4; CR 1.17.1a, 3.2.2b)", () => {
    let s = enforce(audited(), 3).s;
    expect(card(s, "vulnerability-audit-1").zone).toMatch(REMOTE_ROOT);
    expect(runnerScore(s)).toBe(0);
    s = play(s, "active-policing-1");
    s = choose(s, "choose-cards-done");
    expect(s.pendingChoice).toBeNull();
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(3);
  });

  it("IP Enforcement: control, Active Policing played before it still finds threat level 3 and offers the payment (ruling 4; CR 1.17.1a)", () => {
    let s = play(audited(), "active-policing-1");
    s = choose(s, "choose-cards-done");
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["pay", "decline"]));
  });
});

// ---------------------------------------------------------------------------
// Key Performance Indicators
// ---------------------------------------------------------------------------

describe("Key Performance Indicators (CR 9.12.6b, 9.12.6c, 9.12.6d)", () => {
  it("Key Performance Indicators: the Corp picks its second mode only after the first resolves, so it can install ice it just drew (ruling 1)", () => {
    let s = game({
      hq: ["key-performance-indicators", "pad-campaign"],
      rd: ["hedge-fund", "ice-wall"],
    });
    expect(names(s, s.corp.hand)).not.toContain("ice-wall");
    s = play(s, "key-performance-indicators-1");
    s = choose(s, "draw-shuffle");
    // The first mode resolves in full before another is asked for.
    expect(s.corp.hand).toContain("ice-wall-1");
    const deck = s.corp.deck.length;
    s = choose(s, "choose-card:pad-campaign-1");
    expect(s.corp.hand).not.toContain("pad-campaign-1");
    expect(s.corp.deck).toHaveLength(deck + 1);
    // Now the second mode, without the one already resolved.
    expect(optionIds(s)).toContain("install-ice");
    expect(optionIds(s)).not.toContain("draw-shuffle");
    const credits = s.corp.credits;
    s = choose(s, "install-ice");
    if (optionIds(s).includes("choose-card:ice-wall-1"))
      s = choose(s, "choose-card:ice-wall-1");
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice).toEqual(["ice-wall-1"]);
    expect(s.corp.credits).toBe(credits);
    expect(s.pendingChoice).toBeNull();
  });

  it("Key Performance Indicators: the Corp may resolve the last listed mode first and an earlier one after it (ruling 1)", () => {
    let s = game({ hq: ["key-performance-indicators", "ngo-front"] });
    s = corpInstall(s, "ngo-front-1", "new");
    s = play(s, "key-performance-indicators-1");
    const credits = s.corp.credits;
    s = choose(s, "credits");
    expect(s.corp.credits).toBe(credits + 2);
    expect(s.cards["ngo-front-1"]!.advancementCounters ?? 0).toBe(0);
    expect(optionIds(s)).toContain("advance");
    expect(optionIds(s)).not.toContain("credits");
    s = choose(s, "advance");
    if (s.pendingChoice) {
      const ngo = optionIds(s).find((id) => id.includes("ngo-front-1"));
      s = choose(s, ngo!);
    }
    expect(s.cards["ngo-front-1"]!.advancementCounters).toBe(1);
    expect(s.pendingChoice).toBeNull();
  });
});
