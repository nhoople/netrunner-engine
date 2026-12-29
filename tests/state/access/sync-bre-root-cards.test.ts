/**
 * SYNC BRE's "access 1 fewer card" when the breached server has cards in its
 * root: one access comes off the breach's total, whichever card it is.
 *
 * - SYNC BRE: "[subroutine] Trace[2]. If successful, whenever the Runner
 *   breaches a server for the remainder of this run, they access 1 fewer
 *   card."
 * - No CR rule says how accessing fewer cards works. The verified ruling of
 *   2024-05-03 on the card's page (ruling 3) does, and Nathaniel decided on
 *   2026-12-22 to follow it on every server: the Runner picks accesses one at
 *   a time, from the server or its root in any order, and misses the last.
 * - The usual count: each card in the root is a candidate (CR 7.4.1a), and
 *   the Runner chooses 1 card from HQ or R&D (CR 7.3.5a), or more with
 *   "access additional cards" (CR 7.3.5b; The Maker's Eye: "access 2
 *   additional cards when you breach R&D").
 *
 * HQ and the top of R&D hold only Hostile Takeovers by the breach, so each
 * card accessed there is stolen (CR 7.2.3). The Runner trashes each card
 * they access in a root. So the score area and Archives show what was
 * accessed. The root cards, SanSan City Grid and PAD Campaign, do nothing
 * when accessed.
 *
 * The controls play the same game with 2 link: Trace[2] does not exceed it,
 * so the second subroutine's trace fails (CR 10.8.4) and nothing is missed.
 */
import { runnerLink } from "../../../src/state/keywordsAndCredits/link.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { HQ_RANDOM_CANDIDATE } from "../../../src/state/access/candidateZones.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { drive } from "../../rulings/rulings-helpers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SYNC_BRE = "sync-bre-1";
const GRID = "sansan-city-grid-1";
const PAD = "pad-campaign-1";
const EYE = "the-makers-eye-1";
/** In HQ from the start. */
const HQ_AGENDA = "hostile-takeover-1";
/** The top cards of R&D at the breach, top first (the Corp drew number 2). */
const RD = ["hostile-takeover-3", "hostile-takeover-4", "hostile-takeover-5"];

interface Board {
  /** The Runner has 2 link, so Trace[2] fails. */
  link?: boolean;
  /** SanSan City Grid is in the root of the central server. */
  grid?: boolean;
  /** The Runner runs R&D with The Maker's Eye. */
  makersEye?: boolean;
}

/** The card ids `legalActions` offers the Runner to access now. */
function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

const newBoard = (root: readonly string[]) =>
  newGame({
    hq: ["sync-bre", "hostile-takeover", ...root],
    rd: Array<string>(6).fill("hostile-takeover"),
    grip: ["the-makers-eye", "access-to-globalsec", "access-to-globalsec"],
  });

/**
 * From the end of the Corp's turn: the Runner runs `server`, the Corp rezzes
 * SYNC BRE on approach, its subroutines resolve, and the run goes on to the
 * Runner's first choice of a card to access, or to its end if there is none.
 */
function runPastSyncBre(
  s: GameState,
  server: ServerId,
  board: Board,
): GameState {
  s = endTurn(s);
  for (const id of s.corp.hand) {
    expect(s.cards[id]!.title).toBe("Hostile Takeover");
  }
  expect(s.corp.deck.slice(0, RD.length)).toEqual(RD);
  // Enough to trash each card accessed in a root; how the Runner got the
  // credits is not what this is about.
  s.runner.credits = 20;
  if (board.link) {
    s = runnerInstall(s, "access-to-globalsec-1");
    s = runnerInstall(s, "access-to-globalsec-2");
  }
  expect(runnerLink(s)).toBe(board.link ? 2 : 0);
  s = board.makersEye
    ? act(s, { type: "play_event", cardId: EYE, serverId: server })
    : act(s, { type: "basic_run", serverId: server });
  s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
  s = act(s, { type: "rez_ice", cardId: SYNC_BRE });
  s = drive(s, (x) => !x.run || accessOffers(x).length > 0);
  // The first subroutine, Trace[4], succeeds in every game here.
  expect(s.runner.tags).toBe(1);
  return s;
}

/** SYNC BRE protects HQ or R&D, with SanSan City Grid in the root if `grid`. */
function breachCentral(server: "hq" | "rd", board: Board): GameState {
  let s = newBoard(board.grid ? ["sansan-city-grid"] : []);
  s = corpInstall(s, SYNC_BRE, { ice: server });
  if (board.grid) s = corpInstall(s, GRID, { root: server });
  return runPastSyncBre(s, server, board);
}

/** SYNC BRE protects a remote with PAD Campaign and SanSan City Grid in its root. */
function breachRemote(board: Board): GameState {
  let s = corpInstall(
    newBoard(["pad-campaign", "sansan-city-grid"]),
    PAD,
    "new",
  );
  const remote = serverOf(s, PAD);
  s = corpInstall(s, GRID, { root: remote });
  s = corpInstall(s, SYNC_BRE, { ice: remote });
  return runPastSyncBre(s, remote, board);
}

/** Access a card in the root and trash it. */
function trashRootCard(s: GameState, cardId: string): GameState {
  s = act(s, { type: "access_card", cardId });
  return act(s, { type: "trash_accessed", cardId });
}

/** Access the top card of R&D and steal it. */
function stealFromRd(s: GameState, cardId: string): GameState {
  s = act(s, { type: "access_card", cardId });
  return act(s, { type: "steal_agenda", cardId });
}

/** Access a card from HQ, the draw falling on Hostile Takeover, and steal it. */
function stealFromHq(s: GameState): GameState {
  s = accessFromHq(s, HQ_AGENDA);
  return act(s, { type: "steal_agenda", cardId: HQ_AGENDA });
}

/**
 * The Runner is offered no more cards and the run ends. The cards they
 * accessed are exactly `stolen`, from HQ or R&D, and `trashed`, from the
 * root; any other card of the root in `missed` is still installed.
 */
function expectBreachOver(
  s: GameState,
  accessed: { stolen?: string[]; trashed?: string[]; missed?: string[] },
): void {
  expect(accessOffers(s)).toEqual([]);
  s = drive(s, (x) => !x.run);
  expect(s.run).toBeNull();
  expect(anyOrder(s.runner.scoreArea)).toEqual(anyOrder(accessed.stolen ?? []));
  for (const id of accessed.trashed ?? []) {
    expect(s.cards[id]!.zone).toBe("corp:archives");
  }
  for (const id of accessed.missed ?? []) {
    expect(s.cards[id]!.zone).toMatch(/^server:.+:root$/);
  }
}

describe("SYNC BRE: the Runner accesses 1 fewer card in HQ's breach, the upgrade in its root included (CR 7.3.5, 7.4.1a)", () => {
  it("SYNC BRE: with an upgrade in HQ's root, the Runner may access the card from HQ and miss the upgrade (CR 7.3.5a, 7.4.1a)", () => {
    let s = breachCentral("hq", { grid: true });
    expect(anyOrder(accessOffers(s))).toEqual(
      anyOrder([HQ_RANDOM_CANDIDATE, GRID]),
    );
    s = stealFromHq(s);
    expectBreachOver(s, { stolen: [HQ_AGENDA], missed: [GRID] });
  });

  it("SYNC BRE: with an upgrade in HQ's root, the Runner may access the upgrade and miss the card from HQ (CR 7.3.5a, 7.4.1a)", () => {
    let s = breachCentral("hq", { grid: true });
    s = trashRootCard(s, GRID);
    expectBreachOver(s, { trashed: [GRID] });
  });

  it("SYNC BRE: with no card in HQ's root, the Runner accesses no card (CR 7.3.5a)", () => {
    expectBreachOver(breachCentral("hq", {}), {});
  });

  it("control: when SYNC BRE's second trace fails, the Runner accesses the card from HQ and the upgrade in its root (CR 7.3.5a, 7.4.1a, 10.8.4)", () => {
    let s = breachCentral("hq", { grid: true, link: true });
    s = stealFromHq(s);
    s = trashRootCard(s, GRID);
    expectBreachOver(s, { stolen: [HQ_AGENDA], trashed: [GRID] });
  });
});

describe("SYNC BRE: the Runner accesses 1 fewer card in R&D's breach, the upgrade in its root included (CR 7.3.5, 7.4.1a)", () => {
  it("SYNC BRE: with an upgrade in R&D's root, the Runner may access the card from R&D and miss the upgrade (CR 7.3.5a, 7.4.1a)", () => {
    let s = breachCentral("rd", { grid: true });
    expect(anyOrder(accessOffers(s))).toEqual(anyOrder([RD[0]!, GRID]));
    s = stealFromRd(s, RD[0]!);
    expectBreachOver(s, { stolen: [RD[0]!], missed: [GRID] });
  });

  it("SYNC BRE: with an upgrade in R&D's root, the Runner may access the upgrade and miss the card from R&D (CR 7.3.5a, 7.4.1a)", () => {
    let s = breachCentral("rd", { grid: true });
    s = trashRootCard(s, GRID);
    expectBreachOver(s, { trashed: [GRID] });
  });

  it("SYNC BRE: with no card in R&D's root, the Runner accesses no card (CR 7.3.5a)", () => {
    expectBreachOver(breachCentral("rd", {}), {});
  });

  it("control: when SYNC BRE's second trace fails, the Runner accesses the card from R&D and the upgrade in its root (CR 7.3.5a, 7.4.1a, 10.8.4)", () => {
    let s = breachCentral("rd", { grid: true, link: true });
    s = stealFromRd(s, RD[0]!);
    s = trashRootCard(s, GRID);
    expectBreachOver(s, { stolen: [RD[0]!], trashed: [GRID] });
  });
});

describe("SYNC BRE and The Maker's Eye: the Runner accesses 3 cards in all, not 4, with an upgrade in R&D's root (CR 7.3.5b, 7.4.1a)", () => {
  const eye: Board = { grid: true, makersEye: true };

  it("SYNC BRE: with The Maker's Eye, the Runner may access 3 cards from R&D and miss the upgrade in its root (CR 7.3.5b, 7.4.1a)", () => {
    let s = breachCentral("rd", eye);
    for (const id of RD) {
      expect(anyOrder(accessOffers(s))).toEqual(anyOrder([id, GRID]));
      s = stealFromRd(s, id);
    }
    expectBreachOver(s, { stolen: RD, missed: [GRID] });
  });

  it("SYNC BRE: with The Maker's Eye, the Runner may access 2 cards from R&D, then the upgrade in its root, and no third card from R&D (CR 7.3.5b, 7.4.1a)", () => {
    let s = breachCentral("rd", eye);
    s = stealFromRd(s, RD[0]!);
    s = stealFromRd(s, RD[1]!);
    s = trashRootCard(s, GRID);
    expectBreachOver(s, { stolen: RD.slice(0, 2), trashed: [GRID] });
  });

  it("SYNC BRE: with The Maker's Eye, the Runner may access 1 card from R&D, the upgrade in its root, a second card from R&D, and no third (CR 7.3.5b, 7.4.1a)", () => {
    let s = breachCentral("rd", eye);
    s = stealFromRd(s, RD[0]!);
    s = trashRootCard(s, GRID);
    s = stealFromRd(s, RD[1]!);
    expectBreachOver(s, { stolen: RD.slice(0, 2), trashed: [GRID] });
  });

  it("SYNC BRE: during the last access of the total, each seat is still shown a candidate in the deck, so that it does not tell when the total runs out (CR 7.4.7a, 10.2.2b)", () => {
    let s = breachCentral("rd", eye);
    s = stealFromRd(s, RD[0]!);
    s = trashRootCard(s, GRID);
    // The third and last access; the random access limit of 3 has 1 left.
    s = act(s, { type: "access_card", cardId: RD[1]! });
    for (const seat of ["corp", "runner", "spectator"] as const) {
      const run = getPublicView(s, seat).run!;
      expect(run.accessCandidates, seat).toHaveLength(1);
      expect(
        run.accessCandidateZones?.map((c) => c.zone),
        seat,
      ).toEqual(["corp:rd"]);
    }
    s = act(s, { type: "steal_agenda", cardId: RD[1]! });
    expectBreachOver(s, { stolen: RD.slice(0, 2), trashed: [GRID] });
  });

  it("control: when SYNC BRE's second trace fails, The Maker's Eye accesses 3 cards from R&D and the upgrade in its root (CR 7.3.5b, 7.4.1a, 10.8.4)", () => {
    let s = breachCentral("rd", { ...eye, link: true });
    for (const id of RD) s = stealFromRd(s, id);
    s = trashRootCard(s, GRID);
    expectBreachOver(s, { stolen: RD, trashed: [GRID] });
  });
});

describe("SYNC BRE: the Runner accesses 1 fewer card in a remote server's breach and chooses which they miss (CR 7.4.1a)", () => {
  for (const [accessed, missed, what] of [
    [PAD, GRID, "the asset and miss the upgrade"],
    [GRID, PAD, "the upgrade and miss the asset"],
  ] as const) {
    it(`SYNC BRE: with 2 cards in a remote server's root, the Runner may access ${what} (CR 7.4.1a)`, () => {
      let s = breachRemote({});
      expect(anyOrder(accessOffers(s))).toEqual(anyOrder([PAD, GRID]));
      s = trashRootCard(s, accessed);
      expectBreachOver(s, { trashed: [accessed], missed: [missed] });
    });
  }

  it("control: when SYNC BRE's second trace fails, the Runner accesses both cards in the remote server's root (CR 7.4.1a, 10.8.4)", () => {
    let s = breachRemote({ link: true });
    s = trashRootCard(s, PAD);
    s = trashRootCard(s, GRID);
    expectBreachOver(s, { trashed: [PAD, GRID] });
  });
});
