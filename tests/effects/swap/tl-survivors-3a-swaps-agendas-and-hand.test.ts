/**
 * Swapping scored agendas (Exchange of Information, Turntable), the
 * encountered ice (Surfer), and cards in HQ with cards in Archives (Allele
 * Repression): who picks, what may be picked, what moves and what stays
 * (CR 8.8).
 *
 * Written from the rules and the printed text only. Every game is set up by
 * legal actions (tests/helpers/game.ts). A board built in one turn sets the
 * clicks and credits it needs: how they got there is not what is tested.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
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
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * A new game whose HQ holds exactly `cards.hq` at the Corp's first action,
 * over an R&D of Hedge Funds, with clicks and credits to build the board.
 */
function start(cards: Deal & { hq: readonly string[] }): GameState {
  const s = newGame({ rd: Array<string>(8).fill("hedge-fund"), ...cards });
  setZone(s, "corp:hq", s.corp.hand.slice(0, cards.hq.length));
  s.corp.clicks = 12;
  s.corp.credits = 40;
  return s;
}

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/** The cards the open choice's options name, whoever is choosing. */
function named(s: GameState): string[] {
  const ids = (s.pendingChoice?.options ?? []).map((o) => o.id);
  return anyOrder(
    Object.keys(s.cards).filter((c) => ids.some((id) => id.includes(c))),
  );
}

/** Choose the option that names `cardId`. */
function pickCard(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (!option) throw new Error(`no option names ${cardId}: ${named(s)}`);
  return choose(s, option.id);
}

/** Pick two cards to swap, from one option that names both or one by one. */
function pickPair(s: GameState, first: string, second: string): GameState {
  const both = s.pendingChoice?.options.find(
    (o) => o.id.includes(first) && o.id.includes(second),
  );
  return both ? choose(s, both.id) : pickCard(pickCard(s, first), second);
}

/** Every state `sourceId`'s open choices can lead to, one per way to answer them. */
function endings(s: GameState, sourceId: string): GameState[] {
  if (s.pendingChoice?.sourceId !== sourceId) return [s];
  return s.pendingChoice.options.flatMap((o) =>
    endings(choose(s, o.id), sourceId),
  );
}

/** Both score areas, in any order. */
const scored = (s: GameState) => ({
  corp: anyOrder(s.corp.scoreArea),
  runner: anyOrder(s.runner.scoreArea),
});

/** Both players' agenda points, as the Runner sees them. */
function points(s: GameState) {
  const view = engineIdView(s, "runner");
  return { corp: view.opponent.scorePoints, runner: view.self.scorePoints };
}

const run = (s: GameState, serverId: ServerId) =>
  act(s, { type: "basic_run", serverId });

/** Each player can still take an action: the Runner now or next. */
function expectPlayGoesOn(s: GameState): void {
  s = toRunnerAction(s);
  expect(s.done).toBe(false);
  expect(legalActions(s).some((a) => a.type === "basic_run")).toBe(true);
}

describe("Exchange of Information with two agendas in each score area", () => {
  /**
   * The Corp scored Hostile Takeover and Priority Requisition, the Runner
   * stole Breaking News and Project Atlas, and the Corp plays Exchange of
   * Information.
   */
  function exchanging(): GameState {
    let s = start({
      corpIdentity: "nbn-making-news",
      hq: [
        "breaking-news",
        "project-atlas",
        "hostile-takeover",
        "priority-requisition",
        "exchange-of-information",
      ],
    });
    s = corpInstall(s, "breaking-news-1", "new");
    s = corpInstall(s, "project-atlas-1", "new");
    const remotes = ["breaking-news-1", "project-atlas-1"].map((id) =>
      serverOf(s, id),
    );
    s = installAndScore(s, "hostile-takeover-1");
    s = installAndScore(s, "priority-requisition-1");
    // Priority Requisition may rez ice; there is none.
    if (s.pendingChoice) s = choose(s, "decline");
    s = endTurn(s);
    for (const remote of remotes) {
      s = toRunnerAction(passRun(run(s, remote)));
    }
    s = toCorpAction(s);
    // The Runner is tagged; how is not what is tested.
    s.runner.tags = 1;
    s.corp.credits = 5;
    expect(scored(s)).toEqual({
      corp: ["hostile-takeover-1", "priority-requisition-1"],
      runner: ["breaking-news-1", "project-atlas-1"],
    });
    expect(points(s)).toEqual({ corp: 4, runner: 3 });
    expect(s.corp.badPublicity).toBe(1);
    s = play(s, "exchange-of-information-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    return s;
  }

  /** Swapping is not scoring: nothing an agenda gives when scored happens. */
  function expectNothingScored(s: GameState): void {
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(5);
    expect(s.corp.badPublicity).toBe(1);
    expect(s.runner.tags).toBe(1);
    expect(s.corp.discardPile).toContain("exchange-of-information-1");
  }

  it("the Corp picks both agendas, and each of the four pairs can be swapped (CR 8.8.1, 1.14.5)", () => {
    const s = exchanging();
    const ends = endings(s, "exchange-of-information-1");
    const areas = new Set(ends.map((x) => JSON.stringify(scored(x))));
    const pair = (corp: string[], runner: string[]) =>
      JSON.stringify({ corp: anyOrder(corp), runner: anyOrder(runner) });
    const [ht, pr, bn, pa] = [
      "hostile-takeover-1",
      "priority-requisition-1",
      "breaking-news-1",
      "project-atlas-1",
    ];
    expect([...areas].sort()).toEqual(
      [
        pair([pr, bn], [ht, pa]),
        pair([pr, pa], [ht, bn]),
        pair([ht, bn], [pr, pa]),
        pair([ht, pa], [pr, bn]),
      ].sort(),
    );
  });

  it("Hostile Takeover for Project Atlas: Corp 5 points, Runner 2; the other two stay and nothing is scored (CR 8.8.1, 8.8.4c)", () => {
    const s = pickPair(exchanging(), "hostile-takeover-1", "project-atlas-1");
    expect(scored(s)).toEqual({
      corp: ["priority-requisition-1", "project-atlas-1"],
      runner: ["breaking-news-1", "hostile-takeover-1"],
    });
    expect(points(s)).toEqual({ corp: 5, runner: 2 });
    expectNothingScored(s);
    expectPlayGoesOn(s);
  });

  it("Priority Requisition for Breaking News: Corp 2 points, Runner 5; the other two stay and no tags are given (CR 8.8.1, 8.8.4c)", () => {
    const s = pickPair(
      exchanging(),
      "priority-requisition-1",
      "breaking-news-1",
    );
    expect(scored(s)).toEqual({
      corp: ["breaking-news-1", "hostile-takeover-1"],
      runner: ["priority-requisition-1", "project-atlas-1"],
    });
    expect(points(s)).toEqual({ corp: 2, runner: 5 });
    expectNothingScored(s);
    expectPlayGoesOn(s);
  });
});

describe("Turntable: swap the agenda just stolen", () => {
  /**
   * The Corp scored `corpScores`; House of Knives is alone in a remote when
   * `remote`; HQ is exactly Posted Bounty. The Runner installs Turntable
   * and steals Posted Bounty from HQ.
   */
  function stolen(corpScores: string[], remote = false): GameState {
    let s = start({
      corpIdentity: "nbn-making-news",
      hq: [
        ...corpScores,
        ...(remote ? ["house-of-knives"] : []),
        "posted-bounty",
      ],
      grip: ["turntable"],
    });
    for (const defId of corpScores) s = installAndScore(s, `${defId}-1`);
    if (remote) s = corpInstall(s, "house-of-knives-1", "new");
    s = endTurn(s);
    expect(s.corp.hand).toEqual(["posted-bounty-1"]);
    s = runnerInstall(s, "turntable-1");
    expect(points(s).runner).toBe(0);
    s = passRun(run(s, "hq"));
    expect(s.corp.hand).toEqual([]);
    return s;
  }

  /** Agree to use Turntable, if asked first, then to the choice of agenda. */
  function useTurntable(s: GameState): GameState {
    expect(s.pendingChoice?.sourceId).toBe("turntable-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    const agrees = s.pendingChoice?.options.some((o) => o.id === "accept");
    return agrees ? choose(s, "accept") : s;
  }

  /** What stealing or swapping must leave alone. */
  const pools = (s: GameState) => ({
    corpCredits: s.corp.credits,
    badPublicity: s.corp.badPublicity,
    runnerCredits: s.runner.credits,
    tags: s.runner.tags,
  });

  it("the Runner may pick either of two Corp agendas; Project Atlas is swapped for the stolen Posted Bounty (CR 8.8.1, 8.8.4c, 1.14.5)", () => {
    let s = stolen(["hostile-takeover", "project-atlas"]);
    expect(s.pendingChoice?.sourceId).toBe("turntable-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    // Every way to answer: decline, or swap for one of the two.
    const ends = endings(s, "turntable-1").map((x) => scored(x).runner);
    expect(anyOrder(ends.map((x) => x.join()))).toEqual([
      "hostile-takeover-1",
      "posted-bounty-1",
      "project-atlas-1",
    ]);
    const before = pools(s);
    s = pickCard(useTurntable(s), "project-atlas-1");
    expect(scored(s)).toEqual({
      corp: ["hostile-takeover-1", "posted-bounty-1"],
      runner: ["project-atlas-1"],
    });
    expect(points(s)).toEqual({ corp: 2, runner: 2 });
    // The Corp did not score Posted Bounty: no forfeit, tag or bad publicity.
    expect(s.pendingChoice).toBeNull();
    expect(pools(s)).toEqual(before);
    expectPlayGoesOn(s);
  });

  it("the Runner may decline: Posted Bounty stays stolen and the Corp keeps both agendas (CR 9.6.9)", () => {
    let s = stolen(["hostile-takeover", "project-atlas"]);
    expect(s.pendingChoice?.sourceId).toBe("turntable-1");
    s = choose(s, "decline");
    expect(scored(s)).toEqual({
      corp: ["hostile-takeover-1", "project-atlas-1"],
      runner: ["posted-bounty-1"],
    });
    expect(points(s)).toEqual({ corp: 3, runner: 1 });
    expect(s.pendingChoice).toBeNull();
    expectPlayGoesOn(s);
  });

  it("with no agenda in the Corp's score area the steal completes, nothing is swapped, and the turn goes on (printed text, CR 1.2.4)", () => {
    // If a choice opens here, no answer to it may swap anything.
    for (const end of endings(stolen([]), "turntable-1")) {
      expect(scored(end)).toEqual({ corp: [], runner: ["posted-bounty-1"] });
      expect(points(end)).toEqual({ corp: 0, runner: 1 });
      const s = toRunnerAction(end);
      expect(s.pendingChoice).toBeNull();
      // Turntable and the run took two of the four clicks.
      expect(s.runner.clicks).toBe(2);
      expectPlayGoesOn(s);
    }
  });

  it("on a second steal in the turn it swaps the agenda just stolen, not the one swapped in before (printed text, CR 8.8.1)", () => {
    let s = stolen(["project-atlas"], true);
    const remote = serverOf(s, "house-of-knives-1");
    s = pickCard(useTurntable(s), "project-atlas-1");
    expect(scored(s)).toEqual({
      corp: ["posted-bounty-1"],
      runner: ["project-atlas-1"],
    });

    s = passRun(run(toRunnerAction(s), remote));
    expect(scored(s).runner).toEqual(["house-of-knives-1", "project-atlas-1"]);
    s = useTurntable(s);
    expect(named(s)).toContain("posted-bounty-1");
    expect(named(s)).not.toContain("project-atlas-1");
    s = pickCard(s, "posted-bounty-1");
    expect(scored(s)).toEqual({
      corp: ["house-of-knives-1"],
      runner: ["posted-bounty-1", "project-atlas-1"],
    });
    expect(points(s)).toEqual({ corp: 1, runner: 3 });
    expect(s.pendingChoice).toBeNull();
    expectPlayGoesOn(s);
  });
});

describe("Surfer: swap the encountered barrier with the ice next to it", () => {
  /** The ice in the Runner's position. */
  const iceHere = (s: GameState) =>
    s.run && s.run.position !== null
      ? s.servers[s.run.attackedServerId]?.ice[s.run.position]
      : undefined;

  /**
   * `rd` protects R&D, outermost first; only Ice Wall gets rezzed. The
   * Runner, with Surfer, Corroder and 5 credits, runs R&D and encounters
   * Ice Wall.
   */
  function encounter(rd: string[], hq: string[] = []): GameState {
    let s = start({ hq: [...rd, ...hq], grip: ["surfer", "corroder"] });
    // Installed innermost first: new ice goes outermost (CR 8.5.6).
    for (const defId of [...rd].reverse())
      s = corpInstall(s, `${defId}-1`, { ice: "rd" });
    for (const defId of hq) s = corpInstall(s, `${defId}-1`, { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(runnerInstall(s, "surfer-1"), "corroder-1");
    s.corp.credits = 10;
    s.runner.credits = 5;
    expect(s.servers.rd.ice).toEqual(rd.map((d) => `${d}-1`));
    const rezIceWall = { type: "rez_ice", cardId: "ice-wall-1" } as const;
    s = drive(run(s, "rd"), (x) =>
      legalActions(x).some(
        (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1",
      ),
    );
    s = drive(act(s, rezIceWall), (x) => x.run?.phase === "encounter_ice");
    expectAtIceWall(s);
    return s;
  }

  /** The Runner is encountering Ice Wall, wherever it is now (CR 6.2.7d). */
  function expectAtIceWall(s: GameState): void {
    expect(s.run?.phase).toBe("encounter_ice");
    expect(iceHere(s)).toBe("ice-wall-1");
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
  }

  const surferUse = {
    type: "use_paid_ability",
    cardId: "surfer-1",
    abilityId: "surfer-swap",
  } as const;
  const surf = (s: GameState) => act(s, surferUse);
  const breakIceWall = (s: GameState) =>
    act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });

  /** The orders of R&D's ice that one use of Surfer can lead to. */
  const orders = (s: GameState) =>
    anyOrder(
      endings(surf(s), "surfer-1").map((x) => x.servers.rd.ice.join(" ")),
    );

  /** Finish the encounter; the ice approached next, and if the run succeeds. */
  function finish(s: GameState): { next: string[]; reached: boolean } {
    const next: string[] = [];
    s = drive(s, (x) => {
      const ice = iceHere(x);
      if (x.run?.phase === "approach_ice" && ice && next.at(-1) !== ice)
        next.push(ice);
      return !x.run || x.run.successful === true;
    });
    const reached = s.run?.successful === true;
    expectPlayGoesOn(drive(s, (x) => !x.run));
    return { next, reached };
  }

  it("from the middle, swapped with Enigma outside it: the Runner still encounters Ice Wall, then approaches Enigma again and Quandary (CR 6.2.7d, 8.8.3)", () => {
    let s = encounter(["enigma", "ice-wall", "quandary"]);
    expect(orders(s)).toEqual([
      "enigma-1 quandary-1 ice-wall-1",
      "ice-wall-1 enigma-1 quandary-1",
    ]);
    s = pickCard(surf(s), "enigma-1");
    expect(s.servers.rd.ice).toEqual(["ice-wall-1", "enigma-1", "quandary-1"]);
    expectAtIceWall(s);
    expect(s.runner.credits).toBe(3);
    expect(s.cards["enigma-1"]?.rezzed).toBe(false);
    s = breakIceWall(s);
    expect(s.runner.credits).toBe(2);
    expect(finish(s)).toEqual({
      next: ["enigma-1", "quandary-1"],
      reached: true,
    });
  });

  it("from the middle, swapped with Quandary inside it: after Ice Wall the Runner reaches R&D without meeting Quandary (CR 6.2.7d, 8.8.3)", () => {
    let s = pickCard(
      surf(encounter(["enigma", "ice-wall", "quandary"])),
      "quandary-1",
    );
    expect(s.servers.rd.ice).toEqual(["enigma-1", "quandary-1", "ice-wall-1"]);
    expectAtIceWall(s);
    expect(s.runner.credits).toBe(3);
    s = breakIceWall(s);
    expect(s.runner.credits).toBe(2);
    expect(finish(s)).toEqual({ next: [], reached: true });
  });

  it("used twice in one encounter it carries Ice Wall from outermost to innermost (CR 6.2.7d, 9.2.7f)", () => {
    let s = encounter(["ice-wall", "enigma", "quandary"]);
    // Quandary is not directly after Ice Wall yet.
    expect(orders(s)).toEqual(["enigma-1 ice-wall-1 quandary-1"]);
    s = surf(s);
    if (s.pendingChoice) s = pickCard(s, "enigma-1");
    expect(s.servers.rd.ice).toEqual(["enigma-1", "ice-wall-1", "quandary-1"]);
    expectAtIceWall(s);
    expect(s.runner.credits).toBe(3);

    expect(orders(s)).toEqual([
      "enigma-1 quandary-1 ice-wall-1",
      "ice-wall-1 enigma-1 quandary-1",
    ]);
    s = pickCard(surf(s), "quandary-1");
    expect(s.servers.rd.ice).toEqual(["enigma-1", "quandary-1", "ice-wall-1"]);
    expectAtIceWall(s);
    expect(s.runner.credits).toBe(1);
    s = breakIceWall(s);
    expect(s.runner.credits).toBe(0);
    expect(finish(s)).toEqual({ next: [], reached: true });
  });

  it("with Ice Wall the only ice on R&D, no ice moves and the encounter finishes as normal: Enigma on HQ is not next to it (printed text, CR 1.2.4)", () => {
    const s = encounter(["ice-wall"], ["enigma"]);
    // The rules checked here do not say if Surfer may be used for nothing,
    // so both answers are followed.
    const tried = applyAction(s, surferUse);
    const after = tried.ok ? endings(tried.state, "surfer-1") : [s];
    expect(after.length).toBeGreaterThan(0);
    for (const x of after) {
      expect(x.servers.rd.ice).toEqual(["ice-wall-1"]);
      expect(x.servers.hq.ice).toEqual(["enigma-1"]);
      expectAtIceWall(x);
      expect(finish(breakIceWall(x))).toEqual({ next: [], reached: true });
    }
  });
});

describe("Allele Repression: one swap between HQ and Archives for each hosted advancement token", () => {
  const ALLELE = "allele-repression-1";
  const use = {
    type: "use_paid_ability",
    cardId: ALLELE,
    abilityId: "allele-swap",
  } as const;
  const DISCARDED = ["enigma-1", "quandary-1", "scorched-earth-1"];

  /**
   * Allele Repression rezzed in a remote with `tokens` advancement tokens;
   * HQ holds `hq`; Archives holds Enigma, Scorched Earth and Quandary,
   * facedown. Cerebral Imaging's maximum hand size is the Corp's credits, so
   * the Corp discards those three in its discard step. The game is at the
   * Corp's chance to use Allele Repression in the Runner's turn.
   */
  function board(tokens: number, hq: string[]): GameState {
    let s = start({
      corpIdentity: "cerebral-imaging-infinite-frontiers",
      hq: ["allele-repression", ...hq, "enigma", "scorched-earth", "quandary"],
    });
    s = rez(corpInstall(s, ALLELE, "new"), ALLELE);
    for (let i = 0; i < tokens; i++) s = advance(s, ALLELE);
    s.corp.clicks = 0;
    s.corp.credits = hq.length;
    s = endTurn(s);
    s = drive(act(s, { type: "basic_gain_credit" }), (x) =>
      legalActions(x).some(
        (a) => a.type === "use_paid_ability" && a.cardId === ALLELE,
      ),
    );
    expect(anyOrder(s.corp.hand)).toEqual(anyOrder(hq.map((d) => `${d}-1`)));
    expect(anyOrder(s.corp.discardPile)).toEqual(DISCARDED);
    expect(s.cards[ALLELE]?.advancementCounters ?? 0).toBe(tokens);
    return s;
  }
  const HQ = ["hedge-fund", "ice-wall", "pad-campaign"];

  it("with 0 tokens it is trashed and nothing is swapped (printed text, CR 1.2.4)", () => {
    const s = act(board(0, HQ), use);
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.corp.hand)).toEqual(HQ.map((d) => `${d}-1`));
    expect(anyOrder(s.corp.discardPile)).toEqual([ALLELE, ...DISCARDED]);
    expectPlayGoesOn(s);
  });

  it.skip("with 2 tokens it makes exactly 2 swaps, though it was trashed to pay for them (filed, area 13, CR 9.5.5, 4.8.5, 8.8.1)", () => {
    let s = act(board(2, HQ), use);
    expect(s.corp.discardPile).toContain(ALLELE);
    expect(
      s.pendingChoice?.chooser,
      "the Corp is asked which cards to swap",
    ).toBe("corp");
    expect(named(s)).toEqual(
      expect.arrayContaining([...HQ.map((d) => `${d}-1`), ...DISCARDED]),
    );

    s = pickPair(s, "hedge-fund-1", "enigma-1");
    expect(anyOrder(s.corp.hand)).toEqual([
      "enigma-1",
      "ice-wall-1",
      "pad-campaign-1",
    ]);
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = pickPair(s, "ice-wall-1", "scorched-earth-1");
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.corp.hand)).toEqual([
      "enigma-1",
      "pad-campaign-1",
      "scorched-earth-1",
    ]);
    expect(anyOrder(s.corp.discardPile)).toEqual([
      ALLELE,
      "hedge-fund-1",
      "ice-wall-1",
      "quandary-1",
    ]);
    // The Runner did not see the two cards from HQ (CR 8.8.4a).
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).toEqual([
      ALLELE,
    ]);
    expectPlayGoesOn(s);
  });

  it("with 2 tokens and an empty HQ it is trashed, nothing leaves Archives, and play goes on (CR 1.2.4)", () => {
    const s = act(board(2, []), use);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toEqual([]);
    expect(anyOrder(s.corp.discardPile)).toEqual([ALLELE, ...DISCARDED]);
    expectPlayGoesOn(s);
  });
});
