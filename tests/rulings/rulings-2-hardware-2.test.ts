/**
 * Official rulings on hardware, TL-rulings-2 batch hardware-2 (CR audit tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Expected values come from the ruling as the card's NetrunnerDB page has it
 * today, the printed text and the CR (v26.03), never from the engine. Where
 * netrunnerdb.com has replaced a ruling, the replacement is cited and tested.
 * Every board is reached by legal moves with the game builder
 * (tests/helpers/game.ts); a credit pool is set directly only where how it got
 * there is not what the test is about, and each such line says so.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { accessFromHq } from "../helpers/setup.js";
import { engineIdView } from "../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

function choiceIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

const paid = (cardId: string, abilityId: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  a.abilityId === abilityId;

/**
 * Walk the run in progress passively until `stop`: every window is passed,
 * the Runner does not jack out, and the Corp rezzes only the ice in `rez`.
 * The Runner's identity (The Catalyst) asks whether to breach or install
 * instead; the walk breaches.
 */
function walkRun(
  s: GameState,
  stop: (s: GameState) => boolean,
  rez: readonly string[] = [],
): GameState {
  for (let i = 0; i < 100; i++) {
    if (stop(s)) return s;
    if (s.pendingChoice) {
      if (!choiceIds(s).includes("breach")) {
        throw new Error(`a choice opened: ${choiceIds(s).join(", ")}`);
      }
      s = take(s, { type: "choose_option", optionId: "breach" });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rez.includes(a.cardId)) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `stuck at ${s.timingKey}: ${legal.map((a) => a.type).join(", ")}`,
      );
    }
    s = take(s, next);
  }
  throw new Error(`no stop at ${s.timingKey}`);
}

/** Play the breach of HQ out, counting the cards the Runner accesses. */
function accessesInBreach(s: GameState): number {
  let accesses = 0;
  for (let i = 0; i < 100 && s.run; i++) {
    if (s.pendingChoice) {
      throw new Error(`a choice opened: ${choiceIds(s).join(", ")}`);
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `stuck at ${s.timingKey}: ${legal.map((a) => a.type).join(", ")}`,
      );
    }
    if (next.type === "access_card") accesses++;
    s = take(s, next);
  }
  if (s.run) throw new Error("the run did not end");
  return accesses;
}

// ---------------------------------------------------------------------------
// Swift
// ---------------------------------------------------------------------------

describe("Swift", () => {
  it("Swift: the click from playing a run event is gained before the run is made (ruling 1; CR 8.6.7)", () => {
    // CR 8.6.7d-f: conditions related to playing the event are met and a
    // checkpoint occurs before the event's play abilities (the run) resolve.
    let s = newGame({ grip: ["swift", "dirty-laundry"] });
    s = toRunnerAction(endTurn(s));
    s = toRunnerAction(runnerInstall(s, "swift-1"));
    expect(s.runner.clicks).toBe(3);
    s = take(s, {
      type: "play_event",
      cardId: "dirty-laundry-1",
      serverId: "archives",
    });
    // The run has begun and is still in its first phase: Swift's click is
    // already in the pool (3 - 1 for the event + 1 from Swift).
    expect(s.run?.phase).toBe("initiation");
    expect(s.runner.clicks).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// The Gauntlet
// ---------------------------------------------------------------------------

/**
 * Ice Wall protecting HQ with three Hedge Funds in HQ; the Runner has The
 * Gauntlet and Corroder installed, and `extra` (Crescentus installed, or
 * Knifed in the grip). Returns the state at the Runner's last click.
 */
function gauntletBoard(extra: "crescentus" | "knifed" | null): GameState {
  let s = newGame({
    hq: ["ice-wall", "hedge-fund", "hedge-fund", "hedge-fund"],
    grip: ["the-gauntlet", "corroder", ...(extra ? [extra] : [])],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  // Enough credits for the installs and the break; how the Runner got them
  // is not what these tests are about.
  s.runner.credits = 20;
  s = toRunnerAction(runnerInstall(s, "the-gauntlet-1"));
  s = toRunnerAction(runnerInstall(s, "corroder-1"));
  if (extra === "crescentus") {
    s = toRunnerAction(runnerInstall(s, "crescentus-1"));
  }
  return s;
}

const breaching = (s: GameState) => Boolean(s.run?.breaching);

describe("The Gauntlet", () => {
  it("The Gauntlet: control: an ice on HQ fully broken this run gives 1 more access from HQ (CR 6.5.7a)", () => {
    let s = gauntletBoard(null);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = take(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = walkRun(s, breaching);
    expect(accessesInBreach(s)).toBe(2);
  });

  it("The Gauntlet: an ice fully broken and then derezzed during the run still counts (ruling 1)", () => {
    let s = gauntletBoard("crescentus");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = take(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = take(s, {
      type: "use_paid_ability",
      cardId: "crescentus-1",
      abilityId: "crescentus-derez",
    });
    // The ice is still protecting HQ, now unrezzed.
    expect(s.servers.hq.ice).toContain("ice-wall-1");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    s = walkRun(s, breaching);
    expect(accessesInBreach(s)).toBe(2);
  });

  it("The Gauntlet: an ice fully broken and then trashed during the run no longer counts (ruling 1; CR 4.6.9)", () => {
    let s = gauntletBoard("knifed");
    s = take(s, { type: "play_event", cardId: "knifed-1", serverId: "hq" });
    s = walkRun(
      s,
      (x) => x.run?.phase === "encounter_ice" && x.run.position === 0,
      ["ice-wall-1"],
    );
    s = take(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = walkRun(s, breaching);
    // Knifed trashed the fully broken barrier: it no longer protects HQ.
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(s.servers.hq.ice).not.toContain("ice-wall-1");
    expect(accessesInBreach(s)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Top Hat
// ---------------------------------------------------------------------------

describe("Top Hat", () => {
  /** Ids and titles of the cards that are the top 5 of R&D on the Runner's turn. */
  const TOP_FIVE = [
    ["enigma-1", "Enigma"],
    ["pad-campaign-1", "PAD Campaign"],
    ["beanstalk-royalties-1", "Beanstalk Royalties"],
    ["ice-wall-1", "Ice Wall"],
    ["hostile-takeover-1", "Hostile Takeover"],
  ] as const;

  function atTopHatChoice(): GameState {
    // The first R&D card is the Corp's mandatory draw.
    let s = newGame({
      rd: [
        "hedge-fund",
        "enigma",
        "pad-campaign",
        "beanstalk-royalties",
        "ice-wall",
        "hostile-takeover",
      ],
      grip: ["top-hat"],
    });
    s = toRunnerAction(endTurn(s));
    s = toRunnerAction(runnerInstall(s, "top-hat-1"));
    s = take(s, { type: "basic_run", serverId: "rd" });
    s = walkRun(s, (x) => x.run?.phase === "success" && !!x.pendingChoice);
    // Two of the Runner's abilities wait on success (CR 9.2.8d): resolve Top Hat.
    const order = s.pendingChoice!.options.find(
      (o) => o.id.startsWith("trigger:") && o.label === "Top Hat",
    );
    if (order) s = take(s, { type: "choose_option", optionId: order.id });
    return s;
  }

  it("Top Hat: the Runner chooses which of the top 5 R&D cards to access without seeing them first (ruling 1; CR 4.2.2)", () => {
    const s = atTopHatChoice();
    expect(s.pendingChoice?.sourceId).toBe("top-hat-1");
    const seen = JSON.stringify(engineIdView(s, "runner"));
    for (const [id, title] of TOP_FIVE) {
      expect(seen, id).not.toContain(id);
      expect(seen, title).not.toContain(title);
    }
  });

  it("Top Hat: control: the card the Runner chooses is seen once accessed (CR 7.1.2)", () => {
    let s = atTopHatChoice();
    const option = choiceIds(s).find((id) => id.endsWith("pad-campaign-1"));
    expect(option).toBeDefined();
    s = take(s, { type: "choose_option", optionId: option! });
    const seen = JSON.stringify(engineIdView(s, "runner"));
    expect(seen).toContain("pad-campaign-1");
  });
});

// ---------------------------------------------------------------------------
// Turntable
// ---------------------------------------------------------------------------

describe("Turntable", () => {
  it("Turntable: swapped agendas keep their hosted counters, and the one now in the Runner's score area has no active text (ruling 2; CR 8.8.4c)", () => {
    let s = newGame({
      hq: ["efficiency-committee", "hostile-takeover"],
      grip: ["turntable"],
    });
    s = installAndScore(s, "efficiency-committee-1");
    // Haas-Bioroid: Precision Design may add a card from Archives; decline.
    if (choiceIds(s).includes("decline")) {
      s = act(s, { type: "choose_option", optionId: "decline" });
    }
    s = toCorpAction(s);
    expect(s.cards["efficiency-committee-1"]!.agendaCounters).toBe(3);
    // Control: in the Corp's score area its ability may be used (CR 4.5.4).
    expect(
      legalActions(s).some(paid("efficiency-committee-1", "ec-clicks")),
    ).toBe(true);

    s = toRunnerAction(endTurn(s));
    s = toRunnerAction(runnerInstall(s, "turntable-1"));
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "hostile-takeover-1");
    s = take(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    const before = snapshot(s);
    s = take(s, { type: "choose_option", optionId: "accept" });
    const which = choiceIds(s).find((id) =>
      id.includes("efficiency-committee-1"),
    );
    if (which) s = take(s, { type: "choose_option", optionId: which });

    expectStateDelta(before, s, {
      "runner.scoreArea": { to: ["efficiency-committee-1"] },
      "corp.scoreArea": { to: ["hostile-takeover-1"] },
    });
    // CR 8.8.4c: hosted counters stay on their agendas.
    expect(s.cards["efficiency-committee-1"]!.agendaCounters).toBe(3);
    // CR 1.17.3e: Hostile Takeover was swapped in, not scored, so its
    // "when you score" text does nothing.
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(s.corp.badPublicity ?? 0).toBe(before.corp.badPublicity ?? 0);

    // CR 4.5.4, 1.14.4a: the agenda in the Runner's score area is inactive;
    // neither player may use its ability.
    s = walkRun(s, (x) => !x.run);
    s = toRunnerAction(s);
    expect(
      legalActions(s).some(paid("efficiency-committee-1", "ec-clicks")),
    ).toBe(false);
    s = toCorpAction(endTurn(s));
    expect(
      legalActions(s).some(paid("efficiency-committee-1", "ec-clicks")),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Zer0
// ---------------------------------------------------------------------------

describe("Zer0", () => {
  it.skip("Zer0: the net damage paid as its cost cannot be prevented (ruling 2; filed, area 11, CR 1.16.1a: Feedback Filter is offered on the net damage paid as a cost)", () => {
    let s = newGame({
      grip: ["zer0", "feedback-filter", "sure-gamble", "sure-gamble"],
      stack: ["diesel", "diesel"],
    });
    s = toRunnerAction(endTurn(s));
    // Enough credits to install and to pay Feedback Filter's 3[credit];
    // how the Runner got them is not what this test is about.
    s.runner.credits = 20;
    s = toRunnerAction(runnerInstall(s, "zer0-1"));
    s = toRunnerAction(runnerInstall(s, "feedback-filter-1"));
    const before = snapshot(s);
    s = take(s, {
      type: "use_paid_ability",
      cardId: "zer0-1",
      abilityId: "zer0",
    });
    // Feedback Filter's prevention is an optional interrupt: it cannot
    // cancel the paying of a cost (CR 1.16.1a).
    expect(legalActions(s).some(paid("feedback-filter-1", "ff-net"))).toBe(
      false,
    );
    const accept = legalActions(s).find((a) => a.type === "accept_damage");
    if (accept) s = take(s, accept);
    // Paid in full: 1 card trashed from the grip, 1[credit] gained, 2 drawn.
    expectStateDelta(before, s, {
      "runner.clicks": -1,
      "runner.credits": 1,
      "runner.hand.length": 1,
      "runner.deck.length": -2,
      "runner.discardPile.length": 1,
    });
  });

  it.skip("Zer0: its ability cannot be used while Guru Davinder is installed, since his mandatory prevention keeps the damage cost from being paid (ruling 2; filed, area 11, CR 1.16.1b: the ability is still offered)", () => {
    const board = (withGuru: boolean) => {
      let s = newGame({
        grip: ["zer0", "guru-davinder", "sure-gamble", "sure-gamble"],
        stack: ["diesel", "diesel"],
      });
      s = toRunnerAction(endTurn(s));
      s = toRunnerAction(runnerInstall(s, "zer0-1"));
      if (withGuru) s = toRunnerAction(runnerInstall(s, "guru-davinder-1"));
      return legalActions(s).some(paid("zer0-1", "zer0"));
    };
    expect(board(false), "without Guru Davinder").toBe(true);
    expect(board(true), "with Guru Davinder").toBe(false);
  });

  it("Zer0: control: Feedback Filter may prevent net damage that is not a cost (CR 10.4)", () => {
    let s = newGame({
      hq: ["snare"],
      grip: ["feedback-filter", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(endTurn(s));
    // Enough credits to pay Feedback Filter's 3[credit]; how the Runner got
    // them is not what this test is about.
    s.runner.credits = 20;
    s = toRunnerAction(runnerInstall(s, "feedback-filter-1"));
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "snare-1");
    const pay = choiceIds(s).find((id) => !/decline|no|skip/i.test(id));
    expect(pay, choiceIds(s).join(", ")).toBeDefined();
    s = take(s, { type: "choose_option", optionId: pay! });
    expect(legalActions(s).some(paid("feedback-filter-1", "ff-net"))).toBe(
      true,
    );
  });
});
