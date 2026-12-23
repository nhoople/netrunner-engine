/**
 * Official rulings on identities (CR audit tool 1.14, first batch).
 *
 * Each it() names a card, states the ruling's answer in plain words, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles. A
 * ruling the engine plays wrong is an it.skip naming the ruling and the CR
 * rule, filed under its area in the CR audit plan, not a fix here.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  evalEffect,
  legalActions,
  setupGame,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { passIdle } from "../../src/demo/passIdle.js";
import { fx } from "../../src/effects/ir/fx.js";
import { trashCard } from "../../src/state/hostingAndTrash/trash.js";
import { checkpointAfterInstruction } from "../../src/legality/checkpoints.js";
import { currentMark } from "../../src/state/keywordsAndCredits/keywords.js";
import { fireScoreOrStealSideEffects } from "../../src/actions/score.js";
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";
import { installCorpOnHost, putCard, setZone } from "../helpers/setup.js";
import {
  atCorpAction,
  atRunnerAction,
  corpTurn,
  drive,
  fresh,
  installIce,
  installRoot,
  installRunner,
  must,
  optionIds,
  paidAbility,
  pick,
  put,
  runnerTurn,
  setIdentity,
  stackRd,
  toCorpTurn,
  toHand,
  clearCorpHand,
  clearRd,
  serverOf,
} from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

// ---------------------------------------------------------------------------
// Weyland Consortium: Built to Last
// ---------------------------------------------------------------------------

describe("Weyland Consortium: Built to Last", () => {
  function weyland(): GameState {
    const s = corpTurn(fresh(), 5);
    setIdentity(s, "corp", "weyland-consortium-built-to-last");
    installRoot(s, "hostile-takeover", "ht-1", false);
    return s;
  }

  it("Weyland Consortium: Built to Last: advancing a card with no advancement counters gains 2 credits; advancing it again gains nothing (ruling 4)", () => {
    let s = weyland();
    const before = snapshot(s);
    s = must(s, { type: "advance", cardId: "ht-1" });
    // Advancing costs 1; the identity gives 2 back (CR 1.18.1).
    expectStateDelta(before, s, {
      "corp.credits": 1,
      "cards.ht-1.advancementCounters": 1,
    });
    // The paid ability window after the action closes before the next action (CR 5.6.2).
    s = drive(s, atCorpAction);
    const again = snapshot(s);
    s = must(s, { type: "advance", cardId: "ht-1" });
    expectStateDelta(again, s, {
      "corp.credits": -1,
      "cards.ht-1.advancementCounters": 1,
    });
  });

  it("Weyland Consortium: Built to Last: Seamless Launch places advancement counters without advancing, so the Corp gains nothing (ruling 2)", () => {
    let s = weyland();
    toHand(s, "corp", "seamless-launch", "sl-1");
    const before = snapshot(s);
    s = must(s, { type: "play_operation", cardId: "sl-1" });
    // The agenda is facedown: the Corp picks it (CR 10.2.2a).
    s = must(s, { type: "choose_option", optionId: "adv:ht-1" });
    // Seamless Launch costs 1; placing counters is not advancing (CR 1.18.2).
    expectStateDelta(before, s, {
      "corp.credits": -1,
      "cards.ht-1.advancementCounters": 2,
    });
  });

  it.skip("Weyland Consortium: Built to Last: each of Success's advancements gains 2 credits (ruling 3; outdated; filed, area 12, CR 9.6.6a, 9.6.4b: no checkpoint comes between them, but the engine pays once)", () => {
    let s = weyland();
    put(s, "priority-requisition", "pr-1", "corp:score");
    s.corp.scoreArea.push("pr-1");
    toHand(s, "corp", "success", "suc-1");
    const before = snapshot(s);
    s = must(s, { type: "play_operation", cardId: "suc-1" });
    while (s.pendingChoice) {
      const ids = optionIds(s);
      const pick =
        ids.find((id) => id.includes("pr-1")) ??
        ids.find((id) => id.includes("ht-1")) ??
        ids[0]!;
      s = must(s, { type: "choose_option", optionId: pick });
    }
    // Priority Requisition's requirement is 5: five advancements of a card that had
    // no counter at the checkpoint before them, 2 credits each.
    expectStateDelta(before, s, {
      "corp.credits": 10,
      "cards.ht-1.advancementCounters": 5,
    });
  });
});

// ---------------------------------------------------------------------------
// Jinteki: Personal Evolution
// ---------------------------------------------------------------------------

describe("Jinteki: Personal Evolution", () => {
  it("Jinteki: Personal Evolution: a Runner with an empty grip who steals their seventh agenda point wins before the net damage resolves (ruling 1; CR 1.7.1, 10.3.1c)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "corp", "jinteki-personal-evolution");
    for (const id of ["pr-a", "pr-b"]) {
      put(s, "priority-requisition", id, "runner:score");
      s.runner.scoreArea.push(id);
    }
    installRoot(s, "hostile-takeover", "ht-1", false);
    s = must(s, { type: "basic_run", serverId: serverOf(s, "ht-1") });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "steal_agenda"));
    s = must(s, { type: "steal_agenda", cardId: "ht-1" });
    // The Runner wins at the checkpoint after the steal (CR 1.7.1); the
    // pending net damage never resolves, so it is not a flatline.
    expect(s.done).toBe(true);
    expect(s.winner).toBe("runner");
    expect(s.winReason).toBe("runner_agenda");
  });
});

// ---------------------------------------------------------------------------
// Jinteki: Restoring Humanity
// ---------------------------------------------------------------------------

describe("Jinteki: Restoring Humanity", () => {
  it("Jinteki: Restoring Humanity: a card discarded to hand size at the end of the turn is the facedown card in Archives that gains 1 credit, since the gain comes after the hand size check (rulings 1, 2)", () => {
    let s = corpTurn(fresh(), 0);
    setIdentity(s, "corp", "jinteki-restoring-humanity");
    s.corp.discardPile = [];
    for (let i = 1; i <= 6; i++) toHand(s, "corp", "hedge-fund", `hf-${i}`);
    for (let i = 0; i < 3; i++) {
      s = drive(s, atCorpAction);
      s = must(s, { type: "basic_gain_credit" });
    }
    expect(s.corp.credits).toBe(3);
    s = drive(s, (x) =>
      legalActions(x).some((a) => a.type === "discard_to_hand_size"),
    );
    expect(s.corp.discardPile).toEqual([]);
    s = must(s, { type: "discard_to_hand_size", cardIds: ["hf-1"] });
    s = drive(s, (x) => x.activeSide === "runner");
    expect(s.corp.discardPile).toEqual(["hf-1"]);
    expect(s.cards["hf-1"]!.faceup).toBe(false);
    expect(s.corp.credits).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// Captain Padma Isbister: Intrepid Explorer
// ---------------------------------------------------------------------------

describe("Captain Padma Isbister: Intrepid Explorer", () => {
  it("Captain Padma Isbister: a card with 2 power counters has at least 1, so it can be charged to 3 (ruling 1)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "runner", "captain-padma-isbister-intrepid-explorer");
    installRunner(s, "propeller", "prop-1").powerCounters = 2;
    const before = snapshot(s);
    s = must(s, { type: "basic_run", serverId: "rd" });
    expect(optionIds(s)).toContain("charge");
    s = must(s, { type: "choose_option", optionId: "charge" });
    if (s.pendingChoice) {
      s = must(s, {
        type: "choose_option",
        optionId: optionIds(s).find((id) => id.includes("prop-1"))!,
      });
    }
    expectStateDelta(before, s, { "cards.prop-1.powerCounters": 1 });
  });
});

// ---------------------------------------------------------------------------
// Liza Talking Thunder: Prominent Legislator
// ---------------------------------------------------------------------------

describe("Liza Talking Thunder: Prominent Legislator", () => {
  it("Liza Talking Thunder: the Runner who prevents the tag still draws the 2 cards (ruling 1)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "runner", "liza-talking-thunder-prominent-legislator");
    installRunner(s, "decoy", "decoy-1");
    for (const id of s.runner.deck) delete s.cards[id];
    s.runner.deck = [];
    for (let i = 1; i <= 3; i++) {
      put(s, "sure-gamble", `sg-${i}`, "runner:stack");
      s.runner.deck.push(`sg-${i}`);
    }
    s.servers.hq.ice = [];
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "use_paid_ability" && a.cardId === "decoy-1",
      ),
    );
    const decoy = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "decoy-1",
    )!;
    s = must(s, decoy);
    s = drive(s, atRunnerAction);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.hand).toEqual(["sg-1", "sg-2"]);
  });
});

// ---------------------------------------------------------------------------
// NBN: Reality Plus
// ---------------------------------------------------------------------------

describe("NBN: Reality Plus", () => {
  /** The Corp's turn, Public Trail in HQ, the Runner ran last turn. */
  function realityPlus(): GameState {
    const s = corpTurn(fresh(), 10);
    setIdentity(s, "corp", "nbn-reality-plus");
    s.turn.successfulRunLastTurn = true;
    s.runner.credits = 0;
    toHand(s, "corp", "public-trail", "pt-1");
    toHand(s, "corp", "public-trail", "pt-2");
    return s;
  }

  it("NBN: Reality Plus: a tag given by Public Trail is the Runner taking a tag, so the Corp gains 2 credits (ruling 1)", () => {
    let s = realityPlus();
    s = must(s, { type: "play_operation", cardId: "pt-1" });
    s = drive(s, (x) => x.runner.tags > 0 && !x.pendingTags);
    expect(s.runner.tags).toBe(1);
    expect(optionIds(s)).toEqual(["gain2", "draw2"]);
    const before = snapshot(s);
    s = must(s, { type: "choose_option", optionId: "gain2" });
    expectStateDelta(before, s, { "corp.credits": 2 });
  });

  it("NBN: Reality Plus: a prevented tag is not taken, so it does not trigger; a tag taken later that turn does (rulings 2, 3)", () => {
    let s = realityPlus();
    installRunner(s, "decoy", "decoy-1");
    s = must(s, { type: "play_operation", cardId: "pt-1" });
    expect(s.pendingTags?.remaining).toBe(1);
    // Applied directly: the legal list leaves Decoy out while the Corp
    // holds priority (the finding under "Decoy" below).
    s = must(s, {
      type: "use_paid_ability",
      cardId: "decoy-1",
      abilityId: "decoy-prevent-tag",
    });
    s = drive(s, atCorpAction);
    expect(s.runner.tags).toBe(0);
    expect(s.pendingChoice).toBeNull();

    s = must(s, { type: "play_operation", cardId: "pt-2" });
    s = drive(s, (x) => x.runner.tags > 0 && !x.pendingTags);
    expect(s.runner.tags).toBe(1);
    expect(optionIds(s)).toEqual(["gain2", "draw2"]);
  });

  // Reality Plus draws the Snare! being accessed into HQ. A card that moves
  // while being accessed ends the access, so no trash is offered (CR 7.1.7).
  it("NBN: Reality Plus: a Snare! drawn into HQ by the tag's draw ends the access, so the Runner cannot trash it (ruling 4; CR 7.1.7)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "corp", "nbn-reality-plus");
    for (let i = 1; i <= 4; i++) toHand(s, "runner", "sure-gamble", `g-${i}`);
    stackRd(s, [
      ["snare", "sn-1"],
      ["hedge-fund", "hf-1"],
    ]);
    s = must(s, { type: "basic_run", serverId: "rd" });
    s = drive(s, () => false);
    s = pick(s, "pay");
    s = pick(s, "draw2");
    expect(s.corp.hand).toContain("sn-1");
    expect(
      legalActions(s).some(
        (a) => a.type === "trash_accessed" && a.cardId === "sn-1",
      ),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Esâ Afontov: Eco-Insurrectionist
// ---------------------------------------------------------------------------

describe("Esâ Afontov: Eco-Insurrectionist", () => {
  /** HQ and R&D hold exactly `hq` and `rd` facedown cards. */
  function corpPiles(s: GameState, hq: number, rd: number): void {
    for (const id of [...s.corp.hand, ...s.corp.deck]) delete s.cards[id];
    s.corp.hand = [];
    s.corp.deck = [];
    for (let i = 1; i <= hq; i++) toHand(s, "corp", "hedge-fund", `hq-${i}`);
    for (let i = 1; i <= rd; i++) {
      put(s, "hedge-fund", `rd-${i}`, "corp:rd");
      s.corp.deck.push(`rd-${i}`);
    }
  }

  /** Esâ suffers 1 core damage and chooses to draw and sabotage 2. */
  function sabotage(hq: number, rd: number): GameState {
    let s = runnerTurn(fresh());
    setIdentity(s, "runner", "esa-afontov-eco-insurrectionist");
    toHand(s, "runner", "sure-gamble", "grip-1");
    toHand(s, "runner", "sure-gamble", "grip-2");
    corpPiles(s, hq, rd);
    const dealt = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.coreDamage(1),
    );
    expect(dealt.ok).toBe(true);
    s = must(s, { type: "choose_option", optionId: "draw-sabotage" });
    expect(s.pendingSabotage?.amount).toBe(2);
    return s;
  }

  it("Esâ Afontov: the Corp chooses how many cards come from HQ without seeing R&D, then all are trashed at once and the R&D cards go facedown to Archives (ruling 1)", () => {
    let s = sabotage(3, 5);
    // The Corp names HQ cards only; R&D cards come from the top unseen.
    expect(Object.keys(s.pendingSabotage!)).not.toContain("rdCardIds");
    expect(s.reveals ?? []).toEqual([]);
    s = must(s, { type: "resolve_sabotage", hqCardIds: ["hq-1"] });
    expect(s.corp.hand).toEqual(["hq-2", "hq-3"]);
    expect(s.corp.deck).toHaveLength(4);
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["hq-1", "rd-1"]),
    );
    expect(s.cards["rd-1"]!.faceup).toBe(false);
    expect(s.reveals ?? []).toEqual([]);
  });

  it("Esâ Afontov: with 1 card in HQ, the Corp cannot trash only that card; the second comes from R&D (ruling 2)", () => {
    let s = sabotage(1, 5);
    s = must(s, { type: "resolve_sabotage", hqCardIds: ["hq-1"] });
    expect(s.corp.hand).toEqual([]);
    expect(s.corp.deck).toHaveLength(4);
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["hq-1", "rd-1"]),
    );
  });

  it("Esâ Afontov: with 1 card in R&D, the Corp cannot trash only that card; the second comes from HQ (ruling 3)", () => {
    const s = sabotage(3, 1);
    const short = applyAction(s, { type: "resolve_sabotage", hqCardIds: [] });
    expect(short.ok).toBe(false);
    const t = must(s, { type: "resolve_sabotage", hqCardIds: ["hq-2"] });
    expect(t.corp.hand).toEqual(["hq-1", "hq-3"]);
    expect(t.corp.deck).toEqual([]);
    expect(t.corp.discardPile).toEqual(
      expect.arrayContaining(["hq-2", "rd-1"]),
    );
  });

  it("Esâ Afontov: with 1 card in HQ and R&D together, the Corp trashes it (ruling 4)", () => {
    let s = sabotage(1, 0);
    s = must(s, { type: "resolve_sabotage", hqCardIds: ["hq-1"] });
    expect(s.corp.hand).toEqual([]);
    expect(s.corp.discardPile).toContain("hq-1");
    expect(s.pendingSabotage).toBeNull();
  });

  it("Esâ Afontov: the Corp trashes the sabotaged cards, so Demolisher gains the Runner nothing (ruling 5)", () => {
    let s = sabotage(3, 5);
    installRunner(s, "demolisher", "demo-1");
    const before = snapshot(s);
    s = must(s, { type: "resolve_sabotage", hqCardIds: ["hq-1", "hq-2"] });
    expectStateDelta(before, s, { "corp.hand.length": -2 });
    expect(s.runner.credits).toBe(before.runner.credits);
    // The Runner's own trash is still the first this turn: it gains 1.
    trashCard(s, "hq-3", { by: "runner" });
    checkpointAfterInstruction(s, "test");
    s = passIdle(s);
    expect(s.runner.credits).toBe(before.runner.credits + 1);
  });
});

// ---------------------------------------------------------------------------
// Nyusha "Sable" Sintashta: Symphonic Prodigy
// ---------------------------------------------------------------------------

describe('Nyusha "Sable" Sintashta: Symphonic Prodigy', () => {
  /** Play out the Corp's last click, through to the Runner's first action. */
  function toRunnerTurn(s: GameState): GameState {
    corpTurn(s, 5);
    s.corp.clicks = 1;
    s = must(s, { type: "basic_gain_credit" });
    s = drive(s, atRunnerAction);
    // Several turn-begin abilities: the Runner orders them (CR 9.2.8c).
    while (s.pendingChoice) {
      s = must(s, { type: "choose_option", optionId: optionIds(s)[0]! });
      s = drive(s, atRunnerAction);
    }
    return s;
  }

  function marks(s: GameState) {
    return s.lingeringEffects.filter((e) => !e.expired && e.kind === "mark");
  }

  it('Nyusha "Sable" Sintashta: a mark identified by Carpe Diem stays for the turn after the event leaves play (ruling 1)', () => {
    let s = runnerTurn(fresh());
    toHand(s, "runner", "carpe-diem", "cd-1");
    expect(currentMark(s)).toBeNull();
    s = must(s, { type: "play_event", cardId: "cd-1" });
    while (s.pendingChoice) {
      const decline = optionIds(s).find((id) => id === "decline");
      s = must(s, {
        type: "choose_option",
        optionId: decline ?? optionIds(s)[0]!,
      });
    }
    s = drive(s, atRunnerAction);
    expect(s.runner.discardPile).toContain("cd-1");
    expect(currentMark(s)).not.toBeNull();
  });

  it('Nyusha "Sable" Sintashta: installing a card that identifies a mark when the turn begins gives no mark this turn (ruling 2)', () => {
    let s = runnerTurn(fresh());
    toHand(s, "runner", "backstitching", "bs-1");
    s = must(s, {
      type: "basic_install",
      cardId: "bs-1",
      destination: { kind: "installed" },
    });
    s = drive(s, atRunnerAction);
    expect(s.runner.installed).toContain("bs-1");
    expect(currentMark(s)).toBeNull();
  });

  it('Nyusha "Sable" Sintashta: with several mark cards the first identification picks the mark for the turn and the others change nothing (ruling 3)', () => {
    let s = fresh();
    setIdentity(s, "runner", "nyusha-sable-sintashta-symphonic-prodigy");
    installRunner(s, "backstitching", "bs-1");
    installRunner(s, "info-bounty", "ib-1");
    s = toRunnerTurn(s);
    const mark = currentMark(s);
    expect(mark).not.toBeNull();
    expect(marks(s)).toHaveLength(1);
    toHand(s, "runner", "carpe-diem", "cd-1");
    s = must(s, { type: "play_event", cardId: "cd-1" });
    while (s.pendingChoice) {
      const decline = optionIds(s).find((id) => id === "decline");
      s = must(s, {
        type: "choose_option",
        optionId: decline ?? optionIds(s)[0]!,
      });
    }
    expect(currentMark(s)).toBe(mark);
    expect(marks(s)).toHaveLength(1);
  });

  it("Nyusha \"Sable\" Sintashta: the mark lasts only for the Runner's turn, so there is none on the Corp's turn (ruling 4)", () => {
    let s = fresh();
    setIdentity(s, "runner", "nyusha-sable-sintashta-symphonic-prodigy");
    s = toRunnerTurn(s);
    expect(currentMark(s)).not.toBeNull();
    s.runner.clicks = 1;
    s = must(s, { type: "basic_gain_credit" });
    s = drive(s, atCorpAction);
    expect(s.activeSide).toBe("corp");
    expect(currentMark(s)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Pravdivost Consulting: Political Solutions
// ---------------------------------------------------------------------------

describe("Pravdivost Consulting: Political Solutions", () => {
  /** A run on a remote holding `defId`, stopped at Pravdivost's choice. */
  function pravdivost(defId: string, id: string): GameState {
    let s = runnerTurn(fresh());
    setIdentity(s, "corp", "pravdivost-consulting-political-solutions");
    installRoot(s, defId, id, false);
    s = must(s, { type: "basic_run", serverId: serverOf(s, id) });
    s = drive(s, () => false);
    expect(s.pendingChoice?.chooser).toBe("corp");
    return s;
  }

  function place(s: GameState, id: string): GameState {
    s = must(s, { type: "choose_option", optionId: "place-adv" });
    // With one card the Corp can advance, it is the only target.
    if (!s.pendingChoice) return s;
    const option = optionIds(s).find((o) => o.includes(id));
    expect(option, `options: ${optionIds(s).join(", ")}`).toBeDefined();
    return must(s, { type: "choose_option", optionId: option! });
  }

  it("Pravdivost Consulting: the Corp may place the counter on the card the Runner is about to access (ruling 1)", () => {
    let s = pravdivost("hostile-takeover", "ht-1");
    s = place(s, "ht-1");
    expect(s.cards["ht-1"]!.advancementCounters).toBe(1);
    expect(s.run?.successful).toBe(true);
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "steal_agenda"));
    expect(s.run?.accessingCardId).toBe("ht-1");
    expect(s.cards["ht-1"]!.advancementCounters).toBe(1);
  });

  it("Pravdivost Consulting: after the counter is placed the run is already successful, so the Runner cannot jack out (ruling 2)", () => {
    let s = pravdivost("hostile-takeover", "ht-1");
    s = place(s, "ht-1");
    for (
      ;
      !legalActions(s).some(
        (a) => a.type === "access_card" || a.type === "steal_agenda",
      );
    ) {
      expect(legalActions(s).map((a) => a.type)).not.toContain("jack_out");
      const next = legalActions(s).find(
        (a) => a.type === "pass_window" || a.type === "continue_run",
      );
      if (!next) break;
      s = must(s, next);
    }
    expect(legalActions(s).map((a) => a.type)).not.toContain("jack_out");
  });

  it("Pravdivost Consulting: the Corp cannot use NGO Front with the new counter before the Runner breaches, since no paid ability window is left (ruling 3)", () => {
    let s = pravdivost("ngo-front", "ngo-1");
    s.cards["ngo-1"]!.rezzed = true;
    s.cards["ngo-1"]!.faceup = true;
    s = place(s, "ngo-1");
    expect(s.cards["ngo-1"]!.advancementCounters).toBe(1);
    const ngo = (x: GameState) =>
      legalActions(x).some(
        (a) => a.type === "use_paid_ability" && a.cardId === "ngo-1",
      );
    for (let i = 0; i < 20 && !s.run?.breaching; i++) {
      expect(ngo(s), s.timingKey).toBe(false);
      const next = legalActions(s).find(
        (a) => a.type === "pass_window" || a.type === "continue_run",
      );
      if (!next) break;
      s = must(s, next);
    }
    expect(s.run?.breaching).toBe(true);
    expect(s.cards["ngo-1"]!.zone).toMatch(/root$/);

    // Control: with a counter already on it, the Corp can use NGO Front in
    // a run's paid ability window.
    let c = runnerTurn(fresh());
    installRoot(c, "ngo-front", "ngo-1", true).advancementCounters = 1;
    c = must(c, { type: "basic_run", serverId: serverOf(c, "ngo-1") });
    for (let i = 0; i < 5 && !ngo(c); i++) {
      c = must(c, { type: "pass_window" });
    }
    expect(ngo(c)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Zahya Sadeghi: Versatile Smuggler
// ---------------------------------------------------------------------------

describe("Zahya Sadeghi: Versatile Smuggler", () => {
  // Otoroshi's "the Runner accesses that card" accesses it while the
  // subroutine resolves (CR 1.2.1, 7.1.1), so a jack-out afterwards does not
  // undo it and Zahya counts it (slice 8c).
  it("Zahya Sadeghi: a card accessed through Otoroshi counts even when the HQ run then ends unsuccessfully (ruling 2; CR 7.1.1)", () => {
    let s = runnerTurn(fresh(), 0);
    setIdentity(s, "runner", "zahya-sadeghi-versatile-smuggler");
    installIce(s, "otoroshi", "oto-1", "hq");
    installRoot(s, "pad-campaign", "pad-1", false);
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, () => false);
    // The subroutine resolves unbroken: 1 counter on PAD Campaign.
    s = must(s, { type: "choose_option", optionId: "otoroshi:pad-1:1" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "jack_out"));
    s = must(s, { type: "jack_out" });
    s = drive(
      s,
      (x) => optionIds(x).includes("zahya-gain") || atRunnerAction(x),
    );
    expect(optionIds(s)).toContain("zahya-gain");
  });

  // Filed under area 13: Zahya counts the repeat access (3 credits for 3
  // accesses), but Bacterial Programming's look-and-arrange leaves the
  // bottom card of R&D in zone "corp:rd" and out of `corp.deck` (the
  // invariant reports NO_ZONE), whatever the Corp chooses. Every card is in
  // exactly one zone (CR 4.1.2b).
  it.skip("Zahya Sadeghi: a card the Runner accesses again after Bacterial Programming rearranges R&D counts again (ruling 1; filed, area 13, CR 4.1.2b: Bacterial Programming leaves a card outside R&D's list)", () => {
    let s = runnerTurn(fresh(), 2);
    setIdentity(s, "runner", "zahya-sadeghi-versatile-smuggler");
    toHand(s, "runner", "the-makers-eye", "me-1");
    clearRd(s);
    stackRd(s, [
      ["pad-campaign", "pad-1"],
      ["bacterial-programming", "bp-1"],
      ["hedge-fund", "hf-1"],
      ["hedge-fund", "hf-2"],
    ]);
    s = must(s, { type: "play_event", cardId: "me-1", serverId: "rd" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "steal_agenda"));
    expect(s.run?.accessedCardIds).toEqual(["pad-1", "bp-1"]);
    s = must(s, { type: "steal_agenda", cardId: "bp-1" });
    s = pick(s, "accept");
    s = pick(s, "begin");
    s = pick(s, "keep-order");
    // The Corp puts PAD Campaign back on top: a new object (CR 1.12.3)
    // the Runner has not accessed this breach.
    while (optionIds(s).some((id) => id.startsWith("rd-arrange:"))) {
      s = must(s, { type: "choose_option", optionId: optionIds(s)[0]! });
    }
    const third = legalActions(s).find((a) => a.type === "access_card");
    expect(third && "cardId" in third && s.cards[third.cardId]!.title).toBe(
      "PAD Campaign",
    );
    s = drive(s, (x) => optionIds(x).includes("zahya-gain"));
    // 3 accesses, PAD Campaign twice: 3 credits.
    expect(
      s.pendingChoice?.options.find((o) => o.id === "zahya-gain")?.label,
    ).toMatch(/3/);
    const before = s.runner.credits;
    s = pick(s, "zahya-gain");
    expect(s.runner.credits).toBe(before + 3);
  });
});

// ---------------------------------------------------------------------------
// Reina Roja: Freedom Fighter
// ---------------------------------------------------------------------------

describe("Reina Roja: Freedom Fighter", () => {
  /** A run on HQ, at the approach to unrezzed Tithonium. */
  function approachTithonium(corpCredits: number, reina = true): GameState {
    let s = runnerTurn(fresh());
    if (reina) setIdentity(s, "runner", "reina-roja-freedom-fighter");
    installIce(s, "tithonium", "tith-1", "hq", false);
    put(s, "hostile-takeover", "ag-1", "corp:score");
    s.corp.scoreArea.push("ag-1");
    s.corp.credits = corpCredits;
    s = must(s, { type: "basic_run", serverId: "hq" });
    return drive(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "rez_ice" && a.cardId === "tith-1",
      ),
    );
  }

  /** Rez Tithonium by forfeiting the agenda in the Corp's score area. */
  function rezByForfeit(s: GameState): GameState {
    s = must(s, { type: "rez_ice", cardId: "tith-1" });
    if (optionIds(s).includes("rez-forfeit-discount")) {
      s = must(s, { type: "choose_option", optionId: "rez-forfeit-discount" });
    }
    if (s.pendingChoice) {
      s = must(s, {
        type: "choose_option",
        optionId: optionIds(s).find((id) => id.includes("ag-1"))!,
      });
    }
    return s;
  }

  // Tithonium's "forfeit an agenda instead of paying its rez cost" pays the
  // whole rez cost, increases included: an alternate payment, not a
  // discount (CR 1.2.1, 1.16.2e).
  it("Reina Roja: rezzing the first ice of the turn by forfeiting an agenda for Tithonium costs no extra credit, since the increase is to the rez cost and not an additional cost (ruling 1; CR 1.16.2e)", () => {
    // Without Reina, a Corp with 0 credits rezzes Tithonium by forfeiting.
    const c = rezByForfeit(approachTithonium(0, false));
    expect(c.cards["tith-1"]!.rezzed).toBe(true);
    expect(c.corp.scoreArea).not.toContain("ag-1");

    const s = rezByForfeit(approachTithonium(0));
    expect(s.cards["tith-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(0);
    expect(s.corp.scoreArea).not.toContain("ag-1");
  });
});

// ---------------------------------------------------------------------------
// Quetzal: Free Spirit
// ---------------------------------------------------------------------------

describe("Quetzal: Free Spirit", () => {
  it("Quetzal: Free Spirit: the break is a paid ability, used in the encounter's paid ability window for 0 credits, once per turn (ruling 1)", () => {
    let s = runnerTurn(fresh(), 0);
    setIdentity(s, "runner", "quetzal-free-spirit");
    installIce(s, "ice-wall", "iw-inner", "hq");
    installIce(s, "ice-wall", "iw-outer", "hq");
    const quetzal = (x: GameState) =>
      legalActions(x).find(
        (a) => "abilityId" in a && a.abilityId === "quetzal-break",
      );
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => x.run?.encounter?.iceId === "iw-outer" && !!quetzal(x));
    expect(s.timingKey).toMatch(/encounter/);
    s = must(s, quetzal(s)!);
    expect(s.runner.credits).toBe(0);
    // The broken "End the run." does not resolve: the run reaches the
    // inner barrier.
    s = drive(s, (x) => x.run?.encounter?.iceId === "iw-inner");
    expect(s.run?.endedTheRun).toBe(false);
    // Once per turn: not offered against the second barrier.
    for (let i = 0; i < 4 && s.run?.encounter?.iceId === "iw-inner"; i++) {
      expect(quetzal(s)).toBeUndefined();
      const pass = legalActions(s).find((a) => a.type === "pass_window");
      if (!pass) break;
      s = must(s, pass);
    }
  });
});

// ---------------------------------------------------------------------------
// Ayla "Bios" Rahim: Simulant Specialist
// ---------------------------------------------------------------------------

describe('Ayla "Bios" Rahim: Simulant Specialist', () => {
  it('Ayla "Bios" Rahim: the cards are set aside before the starting hand is drawn, so a mulligan leaves them alone (ruling 1; CR 1.6.1a, 1.6.6)', () => {
    const deck = (side: string, defId: string, n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `${side}-${i}`, defId }));
    let s = setupGame({
      corp: {
        identityId: "haas-bioroid-engineering-the-future",
        cards: deck("c", "hedge-fund", 44),
      },
      runner: {
        identityId: "ayla-bios-rahim-simulant-specialist",
        cards: deck("r", "sure-gamble", 45),
      },
      random: () => 0.5,
    });
    // After the shuffle and before any starting hand (ruling 1): 6 set
    // aside, and the Runner chooses 2 to shuffle back, one at a time.
    expect(s.timingKey).toBe("opening.identitySetup");
    expect(s.runner.setAside).toHaveLength(6);
    expect(s.runner.hand).toHaveLength(0);
    expect(s.corp.hand).toHaveLength(0);
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = pick(s, "setup-shuffle-back");
    s = pick(s, "setup-shuffle-back");
    expect(s.timingKey).toBe("opening.corpMulligan");
    expect(s.runner.setAside).toHaveLength(4);
    expect(s.runner.hand).toHaveLength(5);
    expect(s.runner.deck).toHaveLength(36);
    for (const id of s.runner.setAside ?? []) {
      expect(s.cards[id]!.zone).toBe("runner:set-aside");
      expect(s.cards[id]!.faceup).toBe(false);
    }
    s = must(s, { type: "keep_starting_hand" });
    expect(s.timingKey).toBe("opening.runnerMulligan");
    const aside = [...(s.runner.setAside ?? [])];
    s = must(s, { type: "mulligan" });
    expect(s.runner.setAside).toEqual(aside);
    expect(s.runner.hand).toHaveLength(5);
    expect(s.runner.deck).toHaveLength(36);
  });

  it('Ayla "Bios" Rahim: set-aside cards are not installed, so Endless Hunger cannot trash them (ruling 2)', () => {
    const s = runnerTurn(fresh());
    setIdentity(s, "runner", "ayla-bios-rahim-simulant-specialist");
    for (const id of ["sa-1", "sa-2"]) {
      put(s, "sure-gamble", id, "runner:set-aside");
    }
    s.runner.setAside = ["sa-1", "sa-2"];
    installRunner(s, "endless-hunger", "eh-1");
    installRunner(s, "daily-casts", "dc-1");
    const r = evalEffect(
      { state: s, sourceId: "eh-1" },
      fx.do({ kind: "break_etr_subroutine_trash_installed" }),
    );
    expect(r.ok).toBe(true);
    expect(optionIds(s)).toEqual(["eh:dc-1"]);
  });
});

// ---------------------------------------------------------------------------
// René "Loup" Arcemont: Party Animal
// ---------------------------------------------------------------------------

describe('René "Loup" Arcemont: Party Animal', () => {
  // Loup's gain and draw follow any trash of an accessed card, Carnivore's
  // included. The ruling adds the order: Carnivore's cost and
  // trash resolve in full before Loup's ability resolves (CR 9.3.2b).
  it('René "Loup" Arcemont: the Runner trashes the 2 grip cards for Carnivore before Loup\'s draw, then gains 1 credit and draws 1 (ruling 1; CR 9.3.2b)', () => {
    let s = runnerTurn(fresh(), 0);
    setIdentity(s, "runner", "rene-loup-arcemont-party-animal");
    installRunner(s, "carnivore", "carn-1");
    toHand(s, "runner", "sure-gamble", "g-1");
    toHand(s, "runner", "diesel", "g-2");
    for (const id of s.runner.deck) delete s.cards[id];
    s.runner.deck = [];
    put(s, "corroder", "top-1", "runner:stack");
    s.runner.deck.push("top-1");
    clearCorpHand(s);
    toHand(s, "corp", "pad-campaign", "pad-1");
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) =>
      legalActions(x).some((a) => a.type === "access_trash_from_grip"),
    );
    s = must(s, { type: "access_trash_from_grip" });
    for (const id of ["g-1", "g-2"]) {
      if (optionIds(s).includes(`cost-card:${id}`)) {
        s = must(s, { type: "choose_option", optionId: `cost-card:${id}` });
      }
    }
    s = drive(s, atRunnerAction);
    expect(s.corp.discardPile).toContain("pad-1");
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["g-1", "g-2"]),
    );
    // Loup draws the stack's top card into an empty grip.
    expect(s.runner.hand).toEqual(["top-1"]);
    expect(s.runner.credits).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Ob Superheavy Logistics: Extract. Export. Excel.
// ---------------------------------------------------------------------------

describe("Ob Superheavy Logistics: Extract. Export. Excel.", () => {
  /** The Corp's turn with Ob Superheavy and a rezzed `defId` in a remote. */
  function ob(defId: string, credits = 0): GameState {
    const s = corpTurn(fresh(), credits);
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRoot(s, defId, "trashed-1", true);
    return s;
  }

  /** The Corp trashes `id`, and the checkpoint after it runs. */
  function corpTrashes(s: GameState, id: string): GameState {
    trashCard(s, id, { by: "corp" });
    checkpointAfterInstruction(s, "test");
    return passIdle(s);
  }

  it("Ob Superheavy Logistics: trashing a card with rez cost 0 finds nothing, still shuffles R&D, and uses the ability for the turn (ruling 2)", () => {
    let s = ob("sandburg");
    stackRd(s, [["ice-wall", "iw-1"]]);
    const logStart = s.log.length;
    s = corpTrashes(s, "trashed-1");
    s = pick(s, "search");
    expect(optionIds(s).filter((id) => id.startsWith("choose-card:"))).toEqual(
      [],
    );
    while (s.pendingChoice) {
      s = must(s, { type: "choose_option", optionId: optionIds(s).at(-1)! });
    }
    expect(s.log.slice(logStart).join("\n")).toMatch(/shuffl/i);
    expect(s.turn.obSuperheavyUsedThisTurn).toBe(true);
    expect(s.corp.deck).toContain("iw-1");
  });

  it("Ob Superheavy Logistics: the found ice is installed ignoring its install cost (ruling 6)", () => {
    let s = ob("pad-campaign");
    installIce(s, "ice-wall", "iw-hq", "hq");
    stackRd(s, [["ice-wall", "iw-1"]]);
    s = corpTrashes(s, "trashed-1");
    s = pick(s, "search");
    s = must(s, { type: "choose_option", optionId: "choose-card:iw-1" });
    // Behind 1 piece of ice on HQ, the install cost would be 1 credit.
    s = must(s, {
      type: "choose_option",
      optionId: optionIds(s).find((id) => id.includes("hq"))!,
    });
    expect(s.servers.hq.ice).toContain("iw-1");
    expect(s.cards["iw-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(0);
  });

  it("Ob Superheavy Logistics: an agenda has no rez cost, so the search never finds one (ruling 9)", () => {
    let s = ob("pad-campaign");
    stackRd(s, [
      ["hostile-takeover", "ht-1"],
      ["ice-wall", "iw-1"],
    ]);
    s = corpTrashes(s, "trashed-1");
    s = pick(s, "search");
    const found = optionIds(s).filter((id) => id.startsWith("choose-card:"));
    expect(found).toContain("choose-card:iw-1");
    expect(found).not.toContain("choose-card:ht-1");
  });

  it("Ob Superheavy Logistics: a unique card trashed by the uniqueness rule is trashed by the game, not the Corp, so the ability does not trigger (ruling 10)", () => {
    let s = ob("the-twins");
    installRoot(s, "the-twins", "twins-2", true);
    stackRd(s, [["ice-wall", "iw-1"]]);
    checkpointAfterInstruction(s, "test");
    s = passIdle(s);
    const trashed = ["trashed-1", "twins-2"].filter((id) =>
      s.corp.discardPile.includes(id),
    );
    expect(trashed).toHaveLength(1);
    expect(s.pendingChoice).toBeNull();
    expect(s.turn.obSuperheavyUsedThisTurn ?? false).toBe(false);
  });

  it("Ob Superheavy Logistics: after Border Control's trash cost is paid, the Ob search resolves before the run ends, so a found Anemone's rez ability can trigger (ruling 1)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installIce(s, "border-control", "bc-1", "hq");
    stackRd(s, [["anemone", "an-1"]]);
    toHand(s, "corp", "hedge-fund", "hq-1");
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => !!paidAbility(x, "bc-1"));
    s = must(s, paidAbility(s, "bc-1")!);
    // Border Control (printed rez 4) finds Anemone (3), installed on HQ.
    s = pick(s, "search");
    s = pick(s, "an-1");
    s = pick(s, "install-dest:hq");
    expect(s.cards["an-1"]!.rezzed).toBe(true);
    expect(s.run).not.toBeNull();
    expect(optionIds(s)).toContain("trash-hq-net");
  });

  it("Ob Superheavy Logistics: trashing Rashida Jaheem is a cost, so R&D is shuffled before Rashida's 3 cards are drawn (ruling 3)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRoot(s, "rashida-jaheem", "rj-1");
    s = toCorpTurn(s);
    const start = s.log.length;
    s = pick(s, "accept");
    s = pick(s, "search");
    // Ob's search finds nothing (R&D holds no 0-cost card; CR 8.7.2e).
    if (optionIds(s).includes("choose-cards-done")) {
      s = pick(s, "choose-cards-done");
    }
    s = drive(s, atCorpAction);
    const log = s.log.slice(start);
    const shuffled = log.findIndex((l) => /shuffle R&D/.test(l));
    const drew = log.findIndex((l) => /corp draws 3/.test(l));
    expect(shuffled).toBeGreaterThanOrEqual(0);
    expect(drew).toBeGreaterThan(shuffled);
  });

  // The rez procedure checks Daily Quest's rez restriction
  // (`rezOnlyDuringCorpTurn`) for every rez, so the Ob install installs it
  // unrezzed on the Runner's turn (CR 1.2.1, 1.2.2, 8.5.13d).
  it("Ob Superheavy Logistics: Daily Quest found outside the Corp's action phase is installed but stays unrezzed (ruling 4; CR 1.2.2)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRoot(s, "pad-campaign", "pad-1");
    stackRd(s, [["daily-quest", "dq-1"]]);
    s = corpTrashes(s, "pad-1");
    s = pick(s, "search");
    s = pick(s, "dq-1");
    if (s.pendingChoice) s = pick(s, "new_remote");
    expect(s.cards["dq-1"]!.zone).toMatch(/^server:remote/);
    expect(s.cards["dq-1"]!.rezzed).toBe(false);
  });

  it("Ob Superheavy Logistics: a card trashed for Azef Protocol's additional cost finds Malapert Data Vault, installed in Azef's root in time to trigger on the score (ruling 5)", () => {
    let s = corpTurn(fresh(), 5);
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRoot(s, "azef-protocol", "azef-1", false).advancementCounters = 3;
    const azef = serverOf(s, "azef-1");
    installIce(s, "ice-wall", "iw-1", azef);
    installRoot(s, "pad-campaign", "pad-1");
    stackRd(s, [
      ["malapert-data-vault", "mdv-1"],
      ["hedge-fund", "hf-1"],
    ]);
    s.timingKey = "corp.actionPaw";
    s = must(s, { type: "score_agenda", cardId: "azef-1" });
    if (s.pendingChoice) s = pick(s, "pad-1");
    s = pick(s, "search");
    s = pick(s, "mdv-1");
    // The upgrade is hidden, so Azef's root is offered as "choose what to
    // trash there first"; the Corp trashes nothing (CR 8.5.6, 10.2.2a).
    s = pick(s, `install-dest-trash:${azef}`);
    s = pick(s, "choose-cards-done");
    expect(s.cards["mdv-1"]!.zone).toBe(`server:${azef}:root`);
    s = drive(s, () => false);
    expect(s.corp.scoreArea).toContain("azef-1");
    // Malapert's search is offered for the score from its root.
    expect(s.pendingChoice?.sourceId).toBe("mdv-1");
    expect(optionIds(s)).toContain("search");
  });

  it("Ob Superheavy Logistics: rezzing the found ice ignores Tread Lightly's +3 and Hernando Cortez's credit cost (ruling 7)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRunner(s, "hernando-cortez", "hc-1");
    installRoot(s, "pad-campaign", "pad-1");
    toHand(s, "runner", "tread-lightly", "tl-1");
    stackRd(s, [["ice-wall", "iw-1"]]);
    s = must(s, { type: "play_event", cardId: "tl-1", serverId: "hq" });
    s.corp.credits = 10;
    s = corpTrashes(s, "pad-1");
    s = pick(s, "search");
    s = pick(s, "iw-1");
    s = pick(s, "install-dest:rd");
    expect(s.cards["iw-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(10);
  });

  it("Ob Superheavy Logistics: a rezzed card trashed while installing another card does not trigger it (ruling 8)", () => {
    let s = corpTurn(fresh(), 5);
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRoot(s, "pad-campaign", "pad-1");
    toHand(s, "corp", "pad-campaign", "pad-2");
    stackRd(s, [["ice-wall", "iw-1"]]);
    s = must(s, {
      type: "basic_install",
      cardId: "pad-2",
      destination: {
        kind: "remote_root",
        serverId: serverOf(s, "pad-1"),
      },
    });
    while (s.pendingChoice && optionIds(s).some((id) => id.includes("pad-1"))) {
      s = pick(s, "pad-1");
    }
    expect(s.corp.discardPile).toContain("pad-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.turn.obSuperheavyUsedThisTurn).toBe(false);
  });

  it("Ob Superheavy Logistics: Archer's forfeit is not a credit cost, so the Corp may decline it and Archer stays unrezzed (ruling 11)", () => {
    let s = corpTurn(fresh(), 5);
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    put(s, "hostile-takeover", "ag-1", "corp:score");
    s.corp.scoreArea.push("ag-1");
    // Funhouse is ice: it protects R&D.
    installIce(s, "funhouse", "fh-1", "rd");
    stackRd(s, [["archer", "ar-1"]]);
    s = corpTrashes(s, "fh-1");
    s = pick(s, "search");
    s = pick(s, "ar-1");
    s = pick(s, "install-dest:hq");
    expect(s.cards["ar-1"]!.zone).toBe("server:hq:ice");
    // The forfeit is offered, not taken for the Corp.
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = pick(s, "decline");
    expect(s.cards["ar-1"]!.rezzed).toBe(false);
    expect(s.corp.scoreArea).toContain("ag-1");
  });

  it("Ob Superheavy Logistics: ice installed after Envelopment trashes itself mid-encounter is outward from the Runner, who never approaches it (ruling 12)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    s.servers.hq.ice = [];
    installIce(s, "envelopment", "env-1", "hq").powerCounters = 0;
    stackRd(s, [["border-control", "bc-1"]]);
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => !!x.pendingChoice);
    // Envelopment (printed rez 5) trashes itself and finds Border Control (4).
    s = pick(s, "search");
    s = pick(s, "bc-1");
    s = pick(s, "install-dest:hq");
    expect(s.servers.hq.ice).toEqual(["bc-1"]);
    // The Runner passes Envelopment's former position and goes on to the
    // server: Border Control is never approached or encountered.
    const start = s.log.length;
    for (let i = 0; i < 40 && s.run; i++) {
      expect(s.run.encounter?.iceId).not.toBe("bc-1");
      const next = legalActions(s).find(
        (a) => a.type === "pass_window" || a.type === "continue_run",
      );
      if (!next) break;
      s = must(s, next);
    }
    const log = s.log.slice(start).join("\n");
    expect(log).not.toMatch(/Approach ice Border Control/);
    expect(log).toMatch(/Run successful/);
  });

  it("Ob Superheavy Logistics: after trashing Alexa Belsky the search runs before HQ is shuffled into R&D, so it cannot find an HQ card (ruling 13)", () => {
    let s = corpTurn(fresh(), 5);
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRoot(s, "alexa-belsky", "ab-1");
    clearCorpHand(s);
    toHand(s, "corp", "rashida-jaheem", "rj-1");
    clearRd(s);
    stackRd(s, [["hedge-fund", "hf-1"]]);
    s.runner.credits = 0;
    s.timingKey = "corp.actionPaw";
    s = must(s, paidAbility(s, "ab-1")!);
    s = pick(s, "search");
    // Alexa (printed rez 1) looks for rez 0: Rashida is still in HQ, so
    // Ob's search can only find nothing (CR 8.7.2e).
    expect(optionIds(s)).toEqual(["choose-cards-done"]);
    s = pick(s, "choose-cards-done");
    // The Runner pays nothing to keep cards in HQ.
    s = pick(s, "alexa:0");
    s = drive(s, atCorpAction);
    expect(s.corp.deck).toContain("rj-1");
    expect(s.cards["rj-1"]!.zone).toBe("corp:rd");
  });

  it("Ob Superheavy Logistics: trashing Daruma lets the Corp install a card before the swap, and then swap that new card (ruling 14)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRoot(s, "hostile-takeover", "ht-1", false);
    const ht = serverOf(s, "ht-1");
    put(s, "daruma", "dar-1", `server:${ht}:root`);
    s.servers[ht]!.root.push("dar-1");
    s.cards["dar-1"]!.rezzed = true;
    s.cards["dar-1"]!.faceup = true;
    stackRd(s, [["rashida-jaheem", "rj-1"]]);
    s = must(s, { type: "basic_run", serverId: serverOf(s, "ht-1") });
    s = drive(s, (x) => optionIds(x).includes("trash-swap"));
    s = pick(s, "trash-swap");
    // Daruma (printed rez 1) finds Rashida Jaheem (0) for a new remote.
    s = pick(s, "search");
    s = pick(s, "rj-1");
    s = pick(s, "new_remote");
    expect(s.cards["rj-1"]!.rezzed).toBe(true);
    expect(optionIds(s).some((id) => id.includes("rj-1"))).toBe(true);
  });

  // Filed under area 11: choosing Azef Protocol's root for the found asset
  // is refused ("Only an agenda installed in a server root can be
  // scored"), so the Corp cannot pick it. The install is legal; after the
  // checkpoint the score finds no installed Azef and does nothing
  // (CR 9.11.1a, 1.17.3).
  it.skip("Ob Superheavy Logistics: an asset found while paying Azef Protocol's cost and installed in its root trashes Azef, so it is not scored (ruling 15; filed, area 11, CR 9.11.1a: the install is refused because the score then fails)", () => {
    let s = corpTurn(fresh(), 5);
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRoot(s, "azef-protocol", "azef-1", false).advancementCounters = 3;
    installIce(s, "ice-wall", "iw-1", serverOf(s, "azef-1"));
    installRoot(s, "pad-campaign", "pad-1");
    stackRd(s, [["alexa-belsky", "ab-1"]]);
    s.timingKey = "corp.actionPaw";
    s = must(s, { type: "score_agenda", cardId: "azef-1" });
    if (s.pendingChoice) s = pick(s, "pad-1");
    s = pick(s, "search");
    s = pick(s, "ab-1");
    // Installing the asset there trashes Azef Protocol (CR 8.5.11).
    s = pick(s, "install-dest:remote-azef-1");
    s = drive(s, atCorpAction);
    expect(s.cards["ab-1"]!.zone).toBe("server:remote-azef-1:root");
    expect(s.corp.scoreArea).not.toContain("azef-1");
    expect(s.corp.discardPile).toContain("azef-1");
  });

  // Filed under area 11: when Ob opens a choice in the checkpoint after a
  // [trash] cost, the paid ability's effect resolves at once, before the
  // search and install, and reads the trashed card (no counters, no root).
  // The checkpoint's reaction window resolves Ob in full first
  // (CR 9.11.1a, 10.3.2).
  it.skip("Ob Superheavy Logistics: trashing Reconstruction Contract, the Corp may move its counters onto the card Ob just installed (ruling 27; filed, area 11, CR 9.11.1a: the effect resolves before Ob's search)", () => {
    let s = corpTurn(fresh(), 5);
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRoot(s, "reconstruction-contract", "rc-1").advancementCounters = 2;
    installRoot(s, "hostile-takeover", "ht-1", false);
    stackRd(s, [["paper-wall", "pw-1"]]);
    s.timingKey = "corp.actionPaw";
    s = must(s, paidAbility(s, "rc-1")!);
    s = pick(s, "search");
    // Reconstruction Contract (printed rez 1) finds Paper Wall (0).
    s = pick(s, "pw-1");
    s = pick(s, "install-dest:hq");
    s = pick(s, "pw-1");
    s = drive(s, atCorpAction);
    expect(s.cards["pw-1"]!.advancementCounters).toBeGreaterThan(0);
  });

  // Filed with ruling 16: the effect finds Calibration Testing "not in a
  // server root" and resolves before Ob installs (CR 9.11.1a, 10.3.2).
  it("Ob Superheavy Logistics: trashing Calibration Testing, the Corp may install a card in its root and place the counter on it, since 'this server' is the one it was in (ruling 26)", () => {
    let s = corpTurn(fresh(), 5);
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRoot(s, "calibration-testing", "ct-1");
    const ct = serverOf(s, "ct-1");
    installIce(s, "ice-wall", "iw-1", ct);
    stackRd(s, [["pad-campaign", "pad-1"]]);
    s.timingKey = "corp.actionPaw";
    s = must(s, paidAbility(s, "ct-1")!);
    // Calibration Testing (printed rez 3) finds PAD Campaign (2).
    s = pick(s, "search");
    s = pick(s, "pad-1");
    s = pick(s, ct);
    if (s.pendingChoice) s = pick(s, "pad-1");
    s = drive(s, atCorpAction);
    expect(s.cards["pad-1"]!.zone).toBe(`server:${ct}:root`);
    expect(s.cards["pad-1"]!.advancementCounters).toBe(1);
  });

  it("Ob Superheavy Logistics: trashing Reconstruction Contract alone in the attacked server ends that server, so Ob cannot install into its root (ruling 18)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRoot(s, "reconstruction-contract", "rc-1");
    installRoot(s, "hostile-takeover", "ht-1", false);
    stackRd(s, [["rashida-jaheem", "rj-1"]]);
    const rc = serverOf(s, "rc-1");
    s = must(s, { type: "basic_run", serverId: rc });
    s = drive(s, (x) => !!paidAbility(x, "rc-1"));
    s = must(s, paidAbility(s, "rc-1")!);
    // Reconstruction Contract (printed rez 1) finds Rashida Jaheem (0).
    s = pick(s, "search");
    s = pick(s, "rj-1");
    expect(s.servers[rc]).toBeUndefined();
    expect(optionIds(s).some((id) => id.includes(rc))).toBe(false);
    s = pick(s, "new_remote");
    expect(s.cards["rj-1"]!.zone).toMatch(/^server:remote/);
    // The run on the server that ceased to exist ends (CR 4.6.8e).
    s = drive(s, atRunnerAction);
    expect(s.run).toBeNull();
  });

  it("Ob Superheavy Logistics: Rashida Jaheem installed by a Svyatogor Excavator trash at turn begin missed that trigger, so it cannot be used that turn (ruling 19)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRoot(s, "svyatogor-excavator", "sv-1");
    installRoot(s, "malapert-data-vault", "mdv-1");
    stackRd(s, [["rashida-jaheem", "rj-1"]]);
    s = toCorpTurn(s);
    while (s.pendingChoice && !optionIds(s).some((id) => id.includes("rj-1"))) {
      const ids = optionIds(s);
      s = must(s, {
        type: "choose_option",
        optionId:
          ids.find((id) => id.includes("mdv-1")) ??
          ids.find((id) => id === "accept") ??
          ids[0]!,
      });
    }
    // Svyatogor trashed Malapert (printed rez 1): Ob finds Rashida (0).
    s = pick(s, "rj-1");
    s = pick(s, "new_remote");
    expect(s.cards["rj-1"]!.rezzed).toBe(true);
    s = drive(s, atCorpAction);
    expect(s.cards["rj-1"]!.zone).toMatch(/^server:remote/);
    expect(s.corp.discardPile).not.toContain("rj-1");
  });

  it("Ob Superheavy Logistics: R&D is shuffled when Spin Doctor is found, before it is installed and draws 2 (ruling 21)", () => {
    let s = corpTurn(fresh(), 5);
    setIdentity(s, "corp", "ob-superheavy-logistics-extract-export-excel");
    installRoot(s, "malapert-data-vault", "mdv-1");
    stackRd(s, [["spin-doctor", "sd-1"]]);
    s = corpTrashes(s, "mdv-1");
    const start = s.log.length;
    s = pick(s, "search");
    s = pick(s, "sd-1");
    if (s.pendingChoice) s = pick(s, "new_remote");
    s = drive(s, atCorpAction);
    const log = s.log.slice(start);
    const shuffled = log.findIndex((l) => /shuffle R&D/.test(l));
    const drew = log.findIndex((l) => /corp draws 2/.test(l));
    expect(shuffled).toBeGreaterThanOrEqual(0);
    expect(drew).toBeGreaterThan(shuffled);
  });
});

// ---------------------------------------------------------------------------
// Tāo Salonga: Telepresence Magician
// ---------------------------------------------------------------------------

describe("Tāo Salonga: Telepresence Magician", () => {
  // Fixed in area 3 (`swapCards`): the Runner stays with the encountered
  // ice and the run goes on from its new position (CR 6.2.7d).
  it("Tāo Salonga: swapping the ice being encountered to another server moves the Runner and the run with it (ruling 1; CR 6.2.7d)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "runner", "tao-salonga-telepresence-magician");
    s.servers.hq.ice = [];
    s.servers.rd.ice = [];
    installIce(s, "ice-wall", "iw-hq", "hq");
    installIce(s, "enigma", "en-rd", "rd");
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => x.run?.encounter?.iceId === "iw-hq");
    // An agenda stolen mid-encounter: the steal's side effects fire here.
    put(s, "hostile-takeover", "ht-1", "runner:score");
    s.runner.scoreArea.push("ht-1");
    fireScoreOrStealSideEffects(s, "ht-1", "steal");
    s = passIdle(s);
    s = pick(s, "tenma:iw-hq");
    s = pick(s, "tenma:en-rd");
    expect(s.servers.rd.ice).toEqual(["iw-hq"]);
    expect(s.run?.attackedServerId).toBe("rd");
    expect(s.run?.encounter?.iceId).toBe("iw-hq");
  });

  // Fixed in area 3: ice installed on Awakening Center is installed ice, and
  // only a bioroid the Runner can see may take its place (CR 8.8.2).
  it("Tāo Salonga: ice hosted on Awakening Center can be swapped with a rezzed bioroid protecting a server, not with other ice (ruling 2; CR 8.8.2)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "runner", "tao-salonga-telepresence-magician");
    s.servers.hq.ice = [];
    s.servers.rd.ice = [];
    installRoot(s, "awakening-center", "ac-1");
    installCorpOnHost(s, "ansel-1-0", "ac-1", { id: "ansel-1" });
    installIce(s, "bran-1-0", "bran-1", "hq");
    installIce(s, "ice-wall", "iw-1", "rd");
    installIce(s, "ravana-1-0", "rav-1", "archives", false);
    put(s, "hostile-takeover", "ht-1", "runner:score");
    s.runner.scoreArea.push("ht-1");
    fireScoreOrStealSideEffects(s, "ht-1", "steal");
    s = passIdle(s);
    s = pick(s, "tenma:ansel-1");
    const partners = optionIds(s);
    expect(partners.some((id) => id.includes("bran-1"))).toBe(true);
    expect(partners.some((id) => id.includes("iw-1"))).toBe(false);
    expect(partners.some((id) => id.includes("rav-1"))).toBe(false);
  });
});

describe("Tāo Salonga: Telepresence Magician (onto Awakening Center)", () => {
  // Decided 2026-12-07: ice swapped onto Awakening Center is in no run
  // position, so the encounter with it ends and the run goes on to the
  // Movement Phase from the same position (CR 6.2.7c).
  it("swapping the ice being encountered onto Awakening Center ends the encounter, and the run goes on from the same position (CR 6.2.7c)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "runner", "tao-salonga-telepresence-magician");
    setZone(s, "server:hq:ice", []);
    setZone(s, "server:rd:ice", []);
    installRoot(s, "awakening-center", "ac-1");
    installCorpOnHost(s, "ansel-1-0", "ac-1", { id: "ansel-1" });
    installIce(s, "bran-1-0", "bran-1", "hq");
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => x.run?.encounter?.iceId === "bran-1");
    const position = s.run!.position;
    putCard(s, "hostile-takeover", "runner:score", { id: "ht-1" });
    fireScoreOrStealSideEffects(s, "ht-1", "steal");
    s = passIdle(s);
    s = pick(s, "tenma:bran-1");
    s = pick(s, "tenma:ansel-1");
    expect(s.servers.hq.ice).toEqual(["ansel-1"]);
    expect(s.cards["bran-1"]!.hostId).toBe("ac-1");
    expect(s.run?.attackedServerId).toBe("hq");
    expect(s.run?.position).toBe(position);
    expect(s.run?.encounter?.iceUninstalled ?? true).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Sportsmetal: Go Big or Go Home
// ---------------------------------------------------------------------------

describe("Sportsmetal: Go Big or Go Home", () => {
  // Already filed under area 10 (jnet): Sportsmetal never triggers, since
  // `fireOnAgendaScoredOrStolen` is never passed the Corp identity
  // (CR 9.3.7c). The ruling: after the draw, the Runner goes on with the
  // top card of R&D they have not accessed.
  it.skip("Sportsmetal: after the Corp draws 2 off a mid-breach steal, the Runner goes on accessing the new top card of R&D (ruling 1; filed, area 10, CR 9.3.7c: Sportsmetal never triggers)", () => {
    let s = runnerTurn(fresh(), 2);
    setIdentity(s, "corp", "sportsmetal-go-big-or-go-home");
    toHand(s, "runner", "the-makers-eye", "me-1");
    stackRd(s, [
      ["hostile-takeover", "ht-1"],
      ["hedge-fund", "hf-1"],
      ["hedge-fund", "hf-2"],
      ["pad-campaign", "pad-1"],
    ]);
    s = must(s, { type: "play_event", cardId: "me-1", serverId: "rd" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "steal_agenda"));
    s = must(s, { type: "steal_agenda", cardId: "ht-1" });
    s = pick(s, "draw");
    expect(s.corp.hand).toEqual(expect.arrayContaining(["hf-1", "hf-2"]));
    const next = legalActions(s).find((a) => a.type === "access_card");
    expect(next && "cardId" in next && next.cardId).toBe("pad-1");
  });
});

// ---------------------------------------------------------------------------
// Found while testing the rulings above (not a ruling)
// ---------------------------------------------------------------------------

describe("Carnivore", () => {
  // Carnivore's printed ability names no server, so it trashes a card
  // accessed in a remote server too (CR 1.2.1, 7.1.4; slice 8c).
  it("the Runner may use Carnivore on a card accessed in a remote server (CR 1.2.1, 7.1.4)", () => {
    let s = runnerTurn(fresh(), 0);
    installRunner(s, "carnivore", "carn-1");
    toHand(s, "runner", "sure-gamble", "g-1");
    toHand(s, "runner", "diesel", "g-2");
    installRoot(s, "pad-campaign", "pad-1", false);
    s = must(s, { type: "basic_run", serverId: serverOf(s, "pad-1") });
    s = drive(s, (x) => x.run?.accessingCardId === "pad-1");
    expect(legalActions(s)).toContainEqual({ type: "access_trash_from_grip" });
  });
});

describe("Decoy", () => {
  // Fixed in FX-legal-moves: queryLegality refused the Runner's tag
  // interrupt with "The other player has priority" while the Corp held
  // priority in its paid ability window. Interrupt windows give both players
  // priority (CR 9.2.9c).
  it("the Runner is offered Decoy against a tag the Corp gives on its own turn (CR 9.2.9c, 9.2.9d)", () => {
    let s = corpTurn(fresh(), 5);
    s.turn.successfulRunLastTurn = true;
    s.runner.credits = 0;
    toHand(s, "corp", "public-trail", "pt-1");
    installRunner(s, "decoy", "decoy-1");
    s = must(s, { type: "play_operation", cardId: "pt-1" });
    expect(s.pendingTags?.remaining).toBe(1);
    expect(legalActions(s)).toContainEqual({
      type: "use_paid_ability",
      cardId: "decoy-1",
      abilityId: "decoy-prevent-tag",
    });
  });
});

describe("Tāo Salonga: Telepresence Magician (swap choices)", () => {
  // Fixed in area 3: Tāo's text lets the Runner swap any 2 installed pieces
  // of ice, chosen one at a time (CR 1.2.1, 8.8.1).
  it("the Runner may swap any 2 installed pieces of ice, not only the first one (CR 1.2.1, 8.8.1)", () => {
    let s = runnerTurn(fresh());
    setIdentity(s, "runner", "tao-salonga-telepresence-magician");
    s.servers.hq.ice = [];
    s.servers.rd.ice = [];
    installIce(s, "ice-wall", "iw-hq", "hq");
    installIce(s, "ice-wall", "iw-rd", "rd");
    installIce(s, "enigma", "en-arc", "archives");
    put(s, "hostile-takeover", "ht-1", "runner:score");
    s.runner.scoreArea.push("ht-1");
    fireScoreOrStealSideEffects(s, "ht-1", "steal");
    s = passIdle(s);
    s = pick(s, "tenma:iw-rd");
    expect(optionIds(s)).toContain("tenma:en-arc");
    s = pick(s, "tenma:en-arc");
    expect(s.servers.rd.ice).toEqual(["en-arc"]);
    expect(s.servers.archives.ice).toEqual(["iw-rd"]);
  });
});
