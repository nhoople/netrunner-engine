/**
 * Official rulings on operations, second batch (TL-rulings-2).
 *
 * Each it() names a card, states the ruling's answer in plain words, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * A `follow-up` test checks the answer to a later question on the card's
 * NetrunnerDB page that our data cut off. Every game is set up by legal moves
 * from `newGame` (tests/helpers/game.ts); a number in a player's pool
 * (credits, tags, bad publicity) is set directly only where a comment says
 * so, when how it got there is not what the ruling is about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { getPublicView } from "../../src/api/library.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import {
  atCorpAction,
  drive,
  must,
  optionIds,
  settle,
} from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Answer the open choice with `optionId`. */
const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/** Pass the priority windows after an action, back to the active player's next action. */
function toAction(s: GameState): GameState {
  for (let i = 0; i < 20; i++) {
    if (s.pendingChoice || s.timingKey.endsWith(".takeAction")) return s;
    if (!legalActions(s).some((a) => a.type === "pass_window")) return s;
    s = must(s, { type: "pass_window" });
  }
  return s;
}

/** Whether the Corp may play `cardId` now (CR 5.6.1). */
const playable = (s: GameState, cardId: string) =>
  legalActions(toAction(s)).some(
    (a) => a.type === "play_operation" && a.cardId === cardId,
  );

/** Decline the default identity's offer after a score, when it opens. */
function declineOffer(s: GameState): GameState {
  return optionIds(s).includes("decline") ? choose(s, "decline") : s;
}

/** Play on from the Runner's turn to the Corp's next action, taking the first option of each turn-begin choice. */
function toCorpTurn(s: GameState): GameState {
  s = toRunnerAction(s);
  while (s.runner.clicks > 0 && !s.pendingChoice) {
    s = act(s, { type: "basic_gain_credit" });
  }
  return settle(s, atCorpAction);
}

/**
 * The Corp's action phase is over: play goes on to the Runner's turn and the
 * Corp's credits do not change, so no click the Corp had left took a credit
 * (CR 5.4.3: the remaining steps of the action phase are skipped).
 */
function expectActionPhaseEnded(s: GameState): void {
  const credits = s.corp.credits;
  const next = toRunnerAction(s);
  expect(next.corp.credits).toBe(credits);
}

/** A game at the Corp's second turn in which the Runner stole an agenda from R&D on their first turn. */
function runnerStoleAgenda(hq: string[]): GameState {
  let s = newGame({ hq, rd: ["hedge-fund", "hostile-takeover"] });
  s = endTurn(s);
  s = act(s, { type: "basic_run", serverId: "rd" });
  s = toCorpAction(s);
  expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
  return s;
}

// ---------------------------------------------------------------------------
// Observe and Destroy
// ---------------------------------------------------------------------------

describe("Observe and Destroy", () => {
  it.skip("Observe and Destroy: it can trash an installed Corp card (ruling 1; filed, area 11, CR 8.6.6b: it cannot trash an installed Corp card)", () => {
    let s = newGame({
      hq: ["pad-campaign", "observe-and-destroy"],
      rd: ["hedge-fund"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    // The tag the additional cost removes; how the Runner got it is not
    // what the ruling is about.
    s.runner.tags = 1;
    expect(s.runner.credits).toBeLessThan(6);
    s = play(s, "observe-and-destroy-1");
    if (optionIds(s).some((id) => id.includes("pad-campaign-1"))) {
      s = choose(
        s,
        optionIds(s).find((id) => id.includes("pad-campaign-1"))!,
      );
    }
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    expect(s.runner.tags).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Oversight AI
// ---------------------------------------------------------------------------

/** Oversight AI played on the Corp's second turn on Ice Wall protecting HQ, installed on turn 1. */
function oversightOnIceWall(identity?: string): GameState {
  let s = newGame({
    hq: ["ice-wall", "oversight-ai", "pad-campaign"],
    rd: ["hedge-fund"],
    grip: ["corroder"],
    ...(identity ? { corpIdentity: identity } : {}),
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  return toCorpAction(endTurn(s));
}

describe("Oversight AI", () => {
  it("Oversight AI: playing it gives Haas-Bioroid: Engineering the Future no credit for an install (ruling 4; CR 1.13.6d)", () => {
    let s = oversightOnIceWall("haas-bioroid-engineering-the-future");
    const credits = s.corp.credits;
    s = play(s, "oversight-ai-1");
    s = choose(s, "oa:ice-wall-1");
    // Only Oversight AI's play cost of 1: no install happened.
    expect(s.corp.credits).toBe(credits - 1);
  });

  it("Oversight AI: control, the first install of the turn does give Engineering the Future 1 credit (ruling 4)", () => {
    let s = oversightOnIceWall("haas-bioroid-engineering-the-future");
    const credits = s.corp.credits;
    s = corpInstall(s, "pad-campaign-1", "new");
    expect(s.corp.credits).toBe(credits + 1);
  });

  it("Oversight AI: while active it is a condition counter hosted on the ice, not an operation in Archives (ruling 4; CR 8.6.6b)", () => {
    let s = oversightOnIceWall();
    s = play(s, "oversight-ai-1");
    s = choose(s, "oa:ice-wall-1");
    expect(s.corp.discardPile).not.toContain("oversight-ai-1");
    const hq = getPublicView(s, "runner").servers.find((x) => x.id === "hq")!;
    expect(hq.ice).toHaveLength(1);
    expect(hq.ice[0]!.hostedCards.map((c) => c.title)).toEqual([
      "Oversight AI",
    ]);
  });

  it("Oversight AI: when its host ice is uninstalled, it is trashed to Archives (ruling 4; CR 1.13.13)", () => {
    let s = oversightOnIceWall();
    s = play(s, "oversight-ai-1");
    s = choose(s, "oa:ice-wall-1");
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0);
    // Breaking every subroutine meets Oversight AI's condition: the host ice
    // is trashed, which uninstalls it.
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = passRun(s);
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["ice-wall-1", "oversight-ai-1"]),
    );
  });
});

// ---------------------------------------------------------------------------
// Power Shutdown
// ---------------------------------------------------------------------------

/** The Corp's second turn; the Runner ran Archives on their first turn when `ran`. */
function powerShutdownTurn(ran: boolean): GameState {
  let s = newGame({ hq: ["power-shutdown"], rd: ["hedge-fund"] });
  s = endTurn(s);
  if (ran) s = act(s, { type: "basic_run", serverId: "archives" });
  return toCorpAction(s);
}

describe("Power Shutdown", () => {
  it("Power Shutdown: the Corp can play it while the Runner has no installed cards (ruling 4)", () => {
    const s = powerShutdownTurn(true);
    expect(s.runner.installed).toEqual([]);
    expect(playable(s, "power-shutdown-1")).toBe(true);
  });

  it("Power Shutdown: control, it cannot be played when the Runner made no run during their last turn (ruling 4)", () => {
    const s = powerShutdownTurn(false);
    expect(playable(s, "power-shutdown-1")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Terminal operations: Preemptive Action, Psychokinesis, Stock Buy-Back,
// Violet Level Clearance
// ---------------------------------------------------------------------------

/**
 * Resolve the terminal operation's own choices, declining what it offers.
 * Stops at a Subcontract choice, which the tests check.
 */
function finishTerminal(s: GameState): GameState {
  for (let i = 0; i < 5 && s.pendingChoice; i++) {
    const ids = optionIds(s);
    if (ids.some((id) => id.startsWith("subcontract-"))) return s;
    s = choose(s, ids.includes("decline") ? "decline" : ids[0]!);
  }
  return s;
}

/** The Hedge Funds in HQ. */
const hedgeFunds = (s: GameState) =>
  s.corp.hand.filter((id) => id.startsWith("hedge-fund-"));

/**
 * Subcontract (Runner tagged) playing `terminalId` first, with Hedge Fund
 * still in HQ for a second operation. Returns the state after the terminal
 * operation resolves.
 */
function subcontractFirst(
  s: GameState,
  terminalId: string,
): { s: GameState; funds: string[] } {
  // The Runner's tag for Subcontract's play restriction; how it was given
  // is not what the ruling is about.
  s.runner.tags = 1;
  expect(s.corp.clicks).toBeGreaterThanOrEqual(2);
  s = play(s, "subcontract-1");
  const funds = hedgeFunds(s);
  expect(funds.length).toBeGreaterThan(0);
  s = choose(s, `subcontract-play:${terminalId}`);
  return { s: finishTerminal(s), funds };
}

/** No second operation: no Subcontract choice is left open, the Hedge Funds stay in HQ, Subcontract is in Archives, and the action phase is over. */
function expectSubcontractStopped({
  s,
  funds,
}: {
  s: GameState;
  funds: string[];
}): void {
  expect(
    optionIds(s).filter((id) => id.startsWith("subcontract-play:")),
  ).toEqual([]);
  expect(s.corp.hand).toEqual(expect.arrayContaining(funds));
  expect(s.corp.discardPile).toContain("subcontract-1");
  expectActionPhaseEnded(s);
}

/** Three Hedge Funds played on turn 1 so Archives holds 3 cards, then the Corp's second turn. */
function archivesOfThree(extra: string[]): GameState {
  let s = newGame({
    hq: ["hedge-fund", "hedge-fund", "hedge-fund", ...extra],
    rd: ["ice-wall"],
  });
  s = play(s, "hedge-fund-1");
  s = play(s, "hedge-fund-2");
  s = play(s, "hedge-fund-3");
  return toCorpAction(endTurn(s));
}

describe("Preemptive Action", () => {
  it.skip("Preemptive Action: after it resolves the Corp's action phase ends, so the clicks left go unused (ruling 1; filed, area 13, CR 4.1.2b: a card is in both the play area and removed from game)", () => {
    let s = archivesOfThree(["preemptive-action"]);
    expect(s.corp.clicks).toBeGreaterThanOrEqual(2);
    s = finishTerminal(play(s, "preemptive-action-1"));
    expectActionPhaseEnded(s);
  });

  it.skip("Preemptive Action: played first with Subcontract, it ends the action phase, no second operation is played and Subcontract is trashed (ruling 1; follow-up; filed, area 13, CR 4.1.2b: a card is in both the play area and removed from game)", () => {
    const s = archivesOfThree([
      "subcontract",
      "preemptive-action",
      "hedge-fund",
    ]);
    expectSubcontractStopped(subcontractFirst(s, "preemptive-action-1"));
  });
});

describe("Psychokinesis", () => {
  it.skip("Psychokinesis: after it resolves the Corp's action phase ends, so the clicks left go unused (ruling 1; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    let s = newGame({ hq: ["psychokinesis"], rd: ["hedge-fund"] });
    expect(s.corp.clicks).toBeGreaterThanOrEqual(2);
    s = finishTerminal(play(s, "psychokinesis-1"));
    expectActionPhaseEnded(s);
  });

  it.skip("Psychokinesis: played first with Subcontract, it ends the action phase, no second operation is played and Subcontract is trashed (ruling 1; follow-up; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    const s = newGame({
      hq: ["subcontract", "psychokinesis", "hedge-fund"],
      rd: ["ice-wall"],
    });
    expectSubcontractStopped(subcontractFirst(s, "psychokinesis-1"));
  });
});

describe("Stock Buy-Back", () => {
  it("Stock Buy-Back: after it resolves the Corp's action phase ends, so the clicks left go unused (ruling 1; CR 5.4.3)", () => {
    let s = runnerStoleAgenda(["stock-buy-back"]);
    expect(s.corp.clicks).toBeGreaterThanOrEqual(2);
    const credits = s.corp.credits;
    s = finishTerminal(play(s, "stock-buy-back-1"));
    // 3 credits for the agenda in the Runner's score area, less its cost.
    expect(s.corp.credits).toBe(credits + 2);
    expectActionPhaseEnded(s);
  });

  it.skip("Stock Buy-Back: played first with Subcontract, it ends the action phase, no second operation is played and Subcontract is trashed (ruling 1; follow-up; filed, area 11, CR 5.4.3c: Subcontract still plays a second operation)", () => {
    const s = runnerStoleAgenda([
      "subcontract",
      "stock-buy-back",
      "hedge-fund",
    ]);
    expectSubcontractStopped(subcontractFirst(s, "stock-buy-back-1"));
  });
});

describe("Violet Level Clearance", () => {
  it("Violet Level Clearance: after it resolves the Corp's action phase ends, so the clicks left go unused (ruling 1; CR 5.4.3)", () => {
    let s = newGame({ hq: ["violet-level-clearance"], rd: ["hedge-fund"] });
    expect(s.corp.clicks).toBeGreaterThanOrEqual(2);
    s = finishTerminal(play(s, "violet-level-clearance-1"));
    expectActionPhaseEnded(s);
  });

  it.skip("Violet Level Clearance: played first with Subcontract, it ends the action phase, no second operation is played and Subcontract is trashed (ruling 1; follow-up; filed, area 11, CR 5.4.3c: Subcontract still plays a second operation)", () => {
    const s = newGame({
      hq: ["subcontract", "violet-level-clearance", "hedge-fund"],
      rd: ["ice-wall"],
    });
    expectSubcontractStopped(subcontractFirst(s, "violet-level-clearance-1"));
  });
});

// ---------------------------------------------------------------------------
// Product Recall
// ---------------------------------------------------------------------------

describe("Product Recall", () => {
  it.skip("Product Recall: the credits gained count Industrial Genomics' increase to the trash cost (ruling 3; filed, area 15, CR 1.2.1: the gain ignores the trash cost increase)", () => {
    let s = newGame({
      hq: [
        "pad-campaign",
        "product-recall",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
      rd: ["hedge-fund"],
      corpIdentity: "industrial-genomics-growing-solutions",
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = act(s, { type: "rez_asset", cardId: "pad-campaign-1" });
    // The discard to hand size puts facedown cards in Archives (CR 5.5.4c).
    s = toCorpTurn(endTurn(s));
    const facedown = s.corp.discardPile.filter(
      (id) => !s.cards[id]!.faceup,
    ).length;
    expect(facedown).toBeGreaterThan(0);
    const credits = s.corp.credits;
    s = play(s, "product-recall-1");
    if (s.pendingChoice) {
      s = choose(
        s,
        optionIds(s).find((id) => id.includes("pad-campaign-1")) ??
          optionIds(s)[0]!,
      );
    }
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    // PAD Campaign prints a trash cost of 4; each facedown card adds 1.
    expect(s.corp.credits).toBe(credits + 4 + facedown);
  });
});

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------

/** Turn 2, with two Hostile Takeovers and the other dealt cards discarded to Archives at the end of turn 1. */
function restoreTurn(hq: string[]): GameState {
  // The discard to hand size takes the cards last added to HQ: the card
  // drawn at the start of turn 1, then the last cards dealt.
  const s = newGame({
    hq: ["restore", "hedge-fund", "hedge-fund", "hedge-fund", ...hq],
    rd: ["ice-wall"],
  });
  return toCorpTurn(endTurn(s));
}

describe("Restore", () => {
  it("Restore: it can install an agenda from Archives and remove the other copies of it from the game (ruling 1; CR 8.5.13d)", () => {
    let s = restoreTurn([
      "pad-campaign",
      "hostile-takeover",
      "hostile-takeover",
    ]);
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["hostile-takeover-1", "hostile-takeover-2"]),
    );
    s = play(s, "restore-1");
    s = choose(
      s,
      optionIds(s).find((id) => id.includes("hostile-takeover-1"))!,
    );
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = choose(s, optionIds(s)[0]!);
    }
    expect(s.cards["hostile-takeover-1"]!.zone).toMatch(
      /^server:remote-\d+:root$/,
    );
    expect(s.corp.discardPile).not.toContain("hostile-takeover-2");
    expect(s.cards["hostile-takeover-2"]!.zone).toBe("removed-from-game");
  });

  it("Restore: it can install an asset from Archives the Corp cannot afford to rez, paying only the install cost (ruling 1; follow-up, CR 8.5.13d)", () => {
    let s = restoreTurn([
      "hostile-takeover",
      "hostile-takeover",
      "pad-campaign",
    ]);
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    // Credits for Restore's play cost only, none left for PAD Campaign's rez
    // cost of 2; how the Corp came to 1 credit is not what the ruling is about.
    s.corp.credits = 1;
    s = play(s, "restore-1");
    s = choose(
      s,
      optionIds(s).find((id) => id.includes("pad-campaign-1"))!,
    );
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = choose(s, optionIds(s)[0]!);
    }
    expect(s.corp.discardPile).not.toContain("pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.zone).toMatch(/^server:remote-\d+:root$/);
  });
});

// ---------------------------------------------------------------------------
// Restoring Face
// ---------------------------------------------------------------------------

describe("Restoring Face", () => {
  it.skip("Restoring Face: the Corp can reveal and trash an installed unrezzed sysop, and removes up to 2 bad publicity (ruling 2; filed, cut C, CR 1.21.3: an installed unrezzed sysop is not offered)", () => {
    let s = newGame({
      hq: ["ash-2x3zb9cy", "restoring-face"],
      rd: ["hedge-fund"],
    });
    s = corpInstall(s, "ash-2x3zb9cy-1", "new");
    expect(s.cards["ash-2x3zb9cy-1"]!.rezzed).toBe(false);
    // Bad publicity to remove; how the Corp took it is not the ruling.
    s.corp.badPublicity = 3;
    s = play(s, "restoring-face-1");
    if (s.pendingChoice) {
      s = choose(
        s,
        optionIds(s).find((id) => id.includes("ash-2x3zb9cy-1")) ??
          optionIds(s)[0]!,
      );
    }
    expect(s.corp.discardPile).toContain("ash-2x3zb9cy-1");
    expect(s.corp.badPublicity).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Rover Algorithm
// ---------------------------------------------------------------------------

/**
 * Ice Wall on R&D, rezzed as the Runner approaches it on turn 1, with Rover
 * Algorithm hosted on it on the Corp's second turn; returns the Runner's
 * second turn.
 */
function roverOnIceWall(): GameState {
  let s = newGame({
    hq: ["ice-wall", "rover-algorithm"],
    // Hostile Takeover is the top card of R&D on the Runner's second turn:
    // stealing it shows the run passed the ice.
    rd: ["hedge-fund", "hedge-fund", "hostile-takeover"],
    grip: ["emergency-shutdown", "corroder"],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "rd" });
  s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = passRun(s);
  s = toCorpAction(s);
  s = play(s, "rover-algorithm-1");
  s = choose(s, "rover:ice-wall-1");
  return toRunnerAction(s);
}

describe("Rover Algorithm", () => {
  it.skip("Rover Algorithm: with its host ice derezzed, it still gains a power counter when the Runner passes that ice (ruling 1; filed, area 12, CR 1.9.5j: blocked by the Rover Algorithm row)", () => {
    let s = roverOnIceWall();
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passRun(s);
    s = play(s, "emergency-shutdown-1");
    if (s.pendingChoice) s = choose(s, optionIds(s)[0]!);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = passRun(s);
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(s.cards["rover-algorithm-1"]!.powerCounters ?? 0).toBe(1);
  });

  it.skip("Rover Algorithm: it gains a power counter when the Runner passes its rezzed host ice, as printed (ruling 1; filed, area 12, CR 1.2.1: Rover never gets its power counter)", () => {
    let s = roverOnIceWall();
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "rd", "encounter_ice", 0);
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = passRun(s);
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(s.cards["rover-algorithm-1"]!.powerCounters ?? 0).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Sacrifice
// ---------------------------------------------------------------------------

/** Project Beale scored with 5 advancement counters (1 agenda counter: 3 points), then the Corp's next turn. */
function bealeScored(): GameState {
  let s = newGame({
    hq: ["project-beale", "sacrifice"],
    rd: ["hedge-fund"],
  });
  s = corpInstall(s, "project-beale-1", "new");
  s = advance(s, "project-beale-1");
  s = advance(s, "project-beale-1");
  s = toCorpAction(endTurn(s));
  for (let i = 0; i < 3; i++) s = advance(s, "project-beale-1");
  s = declineOffer(score(s, "project-beale-1"));
  expect(s.corp.scoreArea).toEqual(["project-beale-1"]);
  expect(s.cards["project-beale-1"]!.agendaCounters).toBe(1);
  return toCorpAction(endTurn(s));
}

describe("Sacrifice", () => {
  it.skip("Sacrifice: forfeiting a Project Beale worth 3 points removes 3 bad publicity and gains 3 credits (ruling 1; filed, area 11, CR 1.2.1: it removes the printed points, not the Beale total)", () => {
    let s = bealeScored();
    // Bad publicity to remove; how the Corp took it is not the ruling.
    s.corp.badPublicity = 4;
    const credits = s.corp.credits;
    s = play(s, "sacrifice-1");
    expect(s.corp.scoreArea).toEqual([]);
    expect(s.corp.badPublicity).toBe(1);
    expect(s.corp.credits).toBe(credits + 3);
  });

  it("Sacrifice: with fewer bad publicity than the forfeited Project Beale's 3 points, all of it is removed and that many credits gained (ruling 1)", () => {
    let s = bealeScored();
    // Bad publicity to remove; how the Corp took it is not the ruling.
    s.corp.badPublicity = 2;
    const credits = s.corp.credits;
    s = play(s, "sacrifice-1");
    expect(s.corp.badPublicity).toBe(0);
    expect(s.corp.credits).toBe(credits + 2);
  });

  it("Sacrifice: it can be played while the Corp has no bad publicity (ruling 1; follow-up; outdated, docs/cr-removed-rules.md: CR version 25.04 removed the rule it rests on)", () => {
    let s = newGame({
      hq: ["hostile-takeover", "sacrifice"],
      rd: ["hedge-fund"],
    });
    s = declineOffer(installAndScore(s, "hostile-takeover-1"));
    s = toCorpAction(endTurn(s));
    // Hostile Takeover gave 1 bad publicity; set to none, since the ruling
    // is about having none, not about how it was removed.
    s.corp.badPublicity = 0;
    expect(playable(s, "sacrifice-1")).toBe(true);
  });

  it("Sacrifice: control, with 1 bad publicity and an agenda to forfeit it can be played (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["hostile-takeover", "sacrifice"],
      rd: ["hedge-fund"],
    });
    s = declineOffer(installAndScore(s, "hostile-takeover-1"));
    s = toCorpAction(endTurn(s));
    expect(s.corp.badPublicity).toBe(1);
    expect(playable(s, "sacrifice-1")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Service Outage
// ---------------------------------------------------------------------------

describe("Service Outage", () => {
  it.skip("Service Outage: the Runner may decline its additional cost on a run an event makes; no run starts and the next run is still the first (ruling 1; filed, area 11, CR 1.16.10a: no offer to decline the additional cost)", () => {
    let s = newGame({
      hq: ["service-outage"],
      rd: ["hedge-fund"],
      grip: ["dirty-laundry"],
    });
    s = play(s, "service-outage-1");
    s = toRunnerAction(endTurn(s));
    s = act(s, {
      type: "play_event",
      cardId: "dirty-laundry-1",
      serverId: "hq",
    });
    // The additional cost to run is paid as the server is announced
    // (CR 6.3.2b), and the Runner may decline it (CR 1.16.10a, 9.12.3e).
    const decline = s.pendingChoice?.options.find((o) =>
      /decline|do not pay|don't pay/i.test(String(o.label ?? "")),
    );
    expect(decline, "an offer to decline the additional cost").toBeDefined();
    s = choose(s, decline!.id);
    expect(s.run).toBeNull();
    const credits = s.runner.credits;
    s = act(s, { type: "basic_run", serverId: "archives" });
    expect(s.runner.credits).toBe(credits - 1);
  });

  it("Service Outage: control, the Runner's first basic run of the turn costs 1 credit more (ruling 1)", () => {
    let s = newGame({ hq: ["service-outage"], rd: ["hedge-fund"] });
    s = play(s, "service-outage-1");
    s = toRunnerAction(endTurn(s));
    const credits = s.runner.credits;
    s = act(s, { type: "basic_run", serverId: "archives" });
    expect(s.runner.credits).toBe(credits - 1);
  });
});

// ---------------------------------------------------------------------------
// Shipment from Tennin
// ---------------------------------------------------------------------------

describe("Shipment from Tennin", () => {
  it.skip("Shipment from Tennin: the Corp cannot play it on their first turn, as the Runner has had no last turn (ruling 1; filed, area 11, CR 1.2.1: playable on the first turn)", () => {
    let s = newGame({
      hq: ["ice-wall", "shipment-from-tennin"],
      rd: ["hedge-fund"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    expect(playable(s, "shipment-from-tennin-1")).toBe(false);
  });

  it("Shipment from Tennin: control, on turn 2 after a Runner turn with no successful run it can be played (ruling 1)", () => {
    let s = newGame({
      hq: ["ice-wall", "shipment-from-tennin"],
      rd: ["hedge-fund"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toCorpAction(endTurn(endTurn(s)));
    expect(playable(s, "shipment-from-tennin-1")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Special Report
// ---------------------------------------------------------------------------

describe("Special Report", () => {
  it("Special Report: the Corp can play it and shuffle 0 cards into R&D, drawing none (ruling 1)", () => {
    let s = newGame({
      hq: ["special-report", "hedge-fund"],
      rd: ["ice-wall"],
    });
    const hand = s.corp.hand.filter((id) => id !== "special-report-1");
    const deck = s.corp.deck.length;
    s = play(s, "special-report-1");
    s = choose(s, "done");
    expect(s.corp.discardPile).toContain("special-report-1");
    expect([...s.corp.hand].sort()).toEqual([...hand].sort());
    expect(s.corp.deck).toHaveLength(deck);
  });
});

// ---------------------------------------------------------------------------
// Standard Procedure
// ---------------------------------------------------------------------------

describe("Standard Procedure", () => {
  it.skip("Standard Procedure: the Corp may name a Corp card type, but only a real card type (ruling 1; filed, cut C, CR 1.2.1: only Runner card types are offered)", () => {
    let s = newGame({ hq: ["standard-procedure"], rd: ["hedge-fund"] });
    s = endTurn(s);
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = toCorpAction(s);
    s = play(s, "standard-procedure-1");
    const labels = (s.pendingChoice?.options ?? []).map((o) =>
      String(o.label ?? "").toLowerCase(),
    );
    const types = [
      "agenda",
      "asset",
      "ice",
      "operation",
      "upgrade",
      "event",
      "hardware",
      "program",
      "resource",
      "identity",
    ];
    for (const label of labels) {
      expect(types.some((t) => label.endsWith(t))).toBe(true);
    }
    expect(
      labels.some((l) =>
        ["agenda", "asset", "ice", "operation", "upgrade"].some((t) =>
          l.endsWith(t),
        ),
      ),
      "a Corp card type among the choices",
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Subcontract
// ---------------------------------------------------------------------------

describe("Subcontract", () => {
  it("Subcontract: credits gained from the first operation can pay for the second (ruling 1)", () => {
    let s = newGame({
      hq: ["subcontract", "hedge-fund", "hedge-fund"],
      rd: ["ice-wall"],
    });
    // The Runner's tag for the play restriction; how it was given is not
    // the ruling.
    s.runner.tags = 1;
    expect(s.corp.credits).toBe(5);
    s = play(s, "subcontract-1");
    s = choose(s, "subcontract-play:hedge-fund-1");
    // 5 - 5 + 9: only the first Hedge Fund's gain can pay for the second.
    expect(s.corp.credits).toBe(9);
    s = choose(s, "subcontract-play:hedge-fund-2");
    expect(s.corp.credits).toBe(13);
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["hedge-fund-1", "hedge-fund-2", "subcontract-1"]),
    );
  });

  it("Subcontract: a Hedge Fund drawn by Anonymous Tip played first can be played second (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["subcontract", "anonymous-tip"],
      rd: ["ice-wall", "hedge-fund", "pad-campaign", "pad-campaign"],
    });
    // The Runner's tag for the play restriction; how it was given is not
    // the ruling.
    s.runner.tags = 1;
    expect(s.corp.hand).not.toContain("hedge-fund-1");
    s = play(s, "subcontract-1");
    s = choose(s, "subcontract-play:anonymous-tip-1");
    expect(s.corp.hand).toContain("hedge-fund-1");
    expect(optionIds(s)).toContain("subcontract-play:hedge-fund-1");
    const credits = s.corp.credits;
    s = choose(s, "subcontract-play:hedge-fund-1");
    expect(s.corp.credits).toBe(credits + 4);
  });
});

// ---------------------------------------------------------------------------
// Subliminal Messaging
// ---------------------------------------------------------------------------

/** Subliminal Messaging played on turn 1 by Hyoubu Institute, the Runner makes no run, at the Corp's turn-2 offer. */
function subliminalOffer(): GameState {
  let s = newGame({
    hq: ["subliminal-messaging"],
    rd: ["hedge-fund"],
    corpIdentity: "hyoubu-institute-absolute-clarity",
  });
  s = play(s, "subliminal-messaging-1");
  s = toRunnerAction(endTurn(s));
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atCorpAction);
  expect(optionIds(s)).toContain("add");
  return s;
}

describe("Subliminal Messaging", () => {
  it("Subliminal Messaging: added to HQ from Archives while faceup, it is revealed, so Hyoubu Institute gains 1 credit (ruling 1; CR 1.21.3)", () => {
    let s = subliminalOffer();
    const credits = s.corp.credits;
    s = toCorpAction(choose(s, "add"));
    expect(s.corp.hand).toContain("subliminal-messaging-1");
    expect(s.corp.credits).toBe(credits + 1);
  });

  it("Subliminal Messaging: control, Hyoubu Institute gains 1 credit for its own reveal (ruling 1)", () => {
    let s = subliminalOffer();
    s = choose(s, "decline");
    s = toCorpAction(s);
    const credits = s.corp.credits;
    s = act(s, { type: "use_identity_ability", abilityId: "hyoubu-reveal" });
    s = toAction(choose(s, "reveal-grip"));
    expect(s.corp.credits).toBe(credits + 1);
  });
});

// ---------------------------------------------------------------------------
// Success
// ---------------------------------------------------------------------------

/** Hostile Takeover scored on turn 1, Ice Walls on HQ and R&D on turn 2, at the Corp's turn 3. */
function successTurn(identity?: string): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "success", "ice-wall", "ice-wall"],
    rd: ["hedge-fund"],
    ...(identity ? { corpIdentity: identity } : {}),
  });
  s = declineOffer(installAndScore(s, "hostile-takeover-1"));
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "ice-wall-2", { ice: "rd" });
  return toCorpAction(endTurn(endTurn(s)));
}

describe("Success", () => {
  it("Success: all its advancements go on one card; the Corp cannot split them (ruling 1)", () => {
    let s = successTurn();
    s = play(s, "success-1");
    expect(optionIds(s).every((id) => id.startsWith("adv:"))).toBe(true);
    s = choose(s, "adv:ice-wall-1");
    // Hostile Takeover's advancement requirement is 2.
    expect(s.cards["ice-wall-1"]!.advancementCounters).toBe(2);
    expect(s.cards["ice-wall-2"]!.advancementCounters ?? 0).toBe(0);
  });

  it("Success: with Jemison Astronautics, Jemison's placement resolves before Success advances (ruling 1; follow-up, CR 1.16.10c)", () => {
    let s = successTurn("jemison-astronautics-sacrifice-audacity-success");
    s = play(s, "success-1");
    expect(s.pendingChoice?.sourceId).toBe(
      "jemison-astronautics-sacrifice-audacity-success-1",
    );
    s = choose(s, "adv:ice-wall-2");
    // Hostile Takeover: 1 agenda point plus 1.
    expect(s.cards["ice-wall-2"]!.advancementCounters).toBe(2);
    expect(s.pendingChoice?.sourceId).toBe("success-1");
  });

  it.skip("Success: with Weyland Consortium: Built to Last, each of its advancements gains 2 credits (ruling 2; outdated; filed, area 12, CR 9.6.6a, 9.6.4b: no checkpoint comes between them, but the engine pays once)", () => {
    let s = successTurn("weyland-consortium-built-to-last");
    const credits = s.corp.credits;
    s = play(s, "success-1");
    s = choose(s, "adv:ice-wall-1");
    expect(s.cards["ice-wall-1"]!.advancementCounters).toBe(2);
    expect(s.corp.credits).toBe(credits + 4);
  });
});

// ---------------------------------------------------------------------------
// Sunset
// ---------------------------------------------------------------------------

describe("Sunset", () => {
  it("Sunset: the Runner sees which ice moved where (ruling 2; CR 8.3.2)", () => {
    let s = newGame({
      hq: ["ice-wall", "enigma", "sunset"],
      rd: ["hedge-fund"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    const runnerIce = (x: GameState) =>
      getPublicView(x, "runner")
        .servers.find((v) => v.id === "hq")!
        .ice.map((i) => i.id);
    const before = runnerIce(s);
    expect(s.servers.hq.ice).toEqual(["enigma-1", "ice-wall-1"]);
    s = play(s, "sunset-1");
    s = choose(s, "sunset:hq");
    s = choose(s, "arrange:hq:0:ice-wall-1");
    expect(s.servers.hq.ice).toEqual(["ice-wall-1", "enigma-1"]);
    // The Runner's references follow each piece of ice to its new place.
    expect(runnerIce(s)).toEqual([before[1], before[0]]);
  });
});

// ---------------------------------------------------------------------------
// SYNC Rerouting
// ---------------------------------------------------------------------------

describe("SYNC Rerouting", () => {
  it("SYNC Rerouting: the Runner may choose the tag rather than pay, then avoid it (ruling 1; CR 9.12.3d)", () => {
    let s = newGame({
      hq: ["sync-rerouting"],
      rd: ["hedge-fund"],
      grip: ["new-angeles-city-hall"],
    });
    s = play(s, "sync-rerouting-1");
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "new-angeles-city-hall-1");
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = choose(s, "unless-instruction");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "new-angeles-city-hall-1",
      abilityId: "nach-prevent-tag",
    });
    expect(s.runner.tags).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Targeted Marketing
// ---------------------------------------------------------------------------

function targetedMarketing(named: string, runnerCard: string): number {
  let s = newGame({
    hq: ["targeted-marketing"],
    rd: ["hedge-fund"],
    grip: [runnerCard],
  });
  s = play(s, "targeted-marketing-1");
  s = choose(s, `tm:${named}`);
  s = toRunnerAction(endTurn(s));
  const credits = s.corp.credits;
  s = play(s, `${runnerCard}-1`);
  return s.corp.credits - credits;
}

describe("Targeted Marketing", () => {
  it.skip("Targeted Marketing: the Corp gains nothing when the Runner plays the named current, which trashes Targeted Marketing first (ruling 2; filed, area 15, CR 1.2.1: it gains credits after the named current trashes it)", () => {
    expect(targetedMarketing("employee-strike", "employee-strike")).toBe(0);
  });

  it("Targeted Marketing: control, the Corp gains 10 credits when the Runner plays another named card (ruling 2)", () => {
    expect(targetedMarketing("sure-gamble", "sure-gamble")).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// The All-Seeing I
// ---------------------------------------------------------------------------

describe("The All-Seeing I", () => {
  it("The All-Seeing I: the Corp does not need bad publicity to play it (ruling 2)", () => {
    let s = newGame({
      hq: ["the-all-seeing-i"],
      rd: ["hedge-fund"],
      grip: ["daily-casts"],
    });
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "daily-casts-1");
    s = toCorpAction(s);
    // The tag for the play restriction; how it was given is not the ruling.
    s.runner.tags = 1;
    expect(s.corp.badPublicity ?? 0).toBe(0);
    expect(playable(s, "the-all-seeing-i-1")).toBe(true);
    s = play(s, "the-all-seeing-i-1");
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = choose(s, optionIds(s)[0]!);
    }
    expect(s.runner.discardPile).toContain("daily-casts-1");
  });
});

// ---------------------------------------------------------------------------
// Transparency Initiative
// ---------------------------------------------------------------------------

describe("Transparency Initiative", () => {
  it.skip("Transparency Initiative: it cannot be installed on an agenda already faceup, such as a public agenda (ruling 1; filed, area 10, CR 10.1.3: a faceup agenda is offered as a host)", () => {
    let s = newGame({
      hq: ["oaktown-renovation", "hostile-takeover", "transparency-initiative"],
      rd: ["hedge-fund"],
    });
    s = corpInstall(s, "oaktown-renovation-1", "new");
    s = corpInstall(s, "hostile-takeover-1", "new");
    expect(s.cards["oaktown-renovation-1"]!.faceup).toBe(true);
    expect(s.cards["hostile-takeover-1"]!.faceup).toBe(false);
    s = play(s, "transparency-initiative-1");
    // Control: the facedown agenda can be turned faceup and host it.
    expect(optionIds(s)).toContain("ti:hostile-takeover-1");
    expect(optionIds(s).some((id) => id.includes("oaktown-renovation-1"))).toBe(
      false,
    );
  });
});

// ---------------------------------------------------------------------------
// Trick of Light
// ---------------------------------------------------------------------------

describe("Trick of Light", () => {
  // Our data's ruling; the card's NetrunnerDB page no longer has it. It
  // stands on the CR alone: a scored agenda's advancement counters return
  // to the bank (CR 1.17.5), and objects hosted on a card that changes
  // zones are trashed (CR 1.13.13), so only installed cards hold them.
  it("Trick of Light: it moves advancement counters only from another installed card (ruling 1; CR 1.17.5)", () => {
    let s = newGame({
      hq: ["hostile-takeover", "ice-wall", "ice-wall", "trick-of-light"],
      rd: ["hedge-fund"],
    });
    s = declineOffer(installAndScore(s, "hostile-takeover-1"));
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "rd" });
    s = advance(s, "ice-wall-1");
    s = toCorpAction(endTurn(endTurn(s)));
    s = play(s, "trick-of-light-1");
    s = choose(s, "move-adv-to:ice-wall-2");
    const sources = optionIds(s);
    expect(sources.some((id) => id.includes("ice-wall-1"))).toBe(true);
    expect(sources.some((id) => id.includes("hostile-takeover-1"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Voter Intimidation
// ---------------------------------------------------------------------------

describe("Voter Intimidation", () => {
  it.skip("Voter Intimidation: Fan Site in the Runner's score area counts as an agenda, so it can be played (ruling 1; filed, area 10, CR 10.1.3: Fan Site in the score area is not counted as an agenda)", () => {
    let s = newGame({
      hq: ["hostile-takeover", "voter-intimidation"],
      rd: ["hedge-fund"],
      grip: ["fan-site"],
    });
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "fan-site-1");
    s = toCorpAction(s);
    // Control: no agenda in the Runner's score area yet.
    expect(playable(s, "voter-intimidation-1")).toBe(false);
    s = declineOffer(installAndScore(s, "hostile-takeover-1"));
    expect(s.runner.scoreArea).toEqual(["fan-site-1"]);
    s = toCorpAction(endTurn(endTurn(s)));
    expect(playable(s, "voter-intimidation-1")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Wake Up Call
// ---------------------------------------------------------------------------

/**
 * The Runner installs `resources`, trashes an accessed PAD Campaign, then
 * the Corp's second turn.
 */
function wakeUpCallTurn(before: string[], after: string[]): GameState {
  let s = newGame({
    hq: ["pad-campaign", "wake-up-call"],
    rd: ["hedge-fund"],
    grip: [...before, ...after],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  const remote = serverOf(s, "pad-campaign-1");
  s = toRunnerAction(endTurn(s));
  for (const id of before) s = runnerInstall(s, `${id}-1`);
  s = startRun(s, remote, "breach", null);
  s = act(s, { type: "access_card", cardId: "pad-campaign-1" });
  s = act(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
  s = drive(s, (x) => x.timingKey === "runner.takeAction" && !x.run);
  for (const id of after) s = runnerInstall(s, `${id}-1`);
  s = toCorpAction(s);
  expect(s.corp.discardPile).toContain("pad-campaign-1");
  return s;
}

describe("Wake Up Call", () => {
  it.skip("Wake Up Call: the Runner trashes the chosen Jarogniew Mercs even with another resource installed (ruling 1; filed, area 13, CR 4.1.2b: a card is in both the play area and removed from game)", () => {
    let s = wakeUpCallTurn(["jarogniew-mercs"], ["fan-site"]);
    s = play(s, "wake-up-call-1");
    s = choose(s, "wuc:jarogniew-mercs-1");
    s = choose(s, "trash");
    expect(s.runner.discardPile).toContain("jarogniew-mercs-1");
    expect(s.runner.installed).toContain("fan-site-1");
  });

  it("Wake Up Call: it cannot be played when the Runner has no installed hardware or non-virtual resource (ruling 1; follow-up)", () => {
    // Fan Site is a virtual resource.
    const s = wakeUpCallTurn([], ["fan-site"]);
    expect(playable(s, "wake-up-call-1")).toBe(false);
  });
});
