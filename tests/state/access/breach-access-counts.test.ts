/**
 * How many cards a breach accesses, at its edges.
 *
 * CR 7.3.5: the random access limit counts the cards the Runner chooses from
 * HQ or R&D. CR 7.3.5b: "access additional cards" raises it for one breach.
 * CR 7.4.5, 7.4.6: a card that leaves the breached server ceases to be a
 * candidate, and one that enters it may become one.
 *
 * SYNC BRE's second subroutine: "Trace[2]. If successful, whenever the Runner
 * breaches a server for the remainder of this run, they access 1 fewer card."
 * One access comes off the breach's total, root cards included, and the
 * Runner chooses which card they miss (decision 2026-12-22). The tests fire
 * that instruction by itself: sync-bre-root-cards.test.ts plays the ice.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  CR,
  crDataPresent,
  fx,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { evalEffect } from "../../../src/effects/eval.js";
import {
  candidatesNow,
  countAddedRootCandidate,
} from "../../../src/state/access/access.js";
import { HQ_RANDOM_CANDIDATE } from "../../../src/state/access/candidateZones.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import { moveCard } from "../../../src/state/zones.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { walk, type WalkOptions } from "../../helpers/walk.js";
import { must, optionIds, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const GRID = "manta-grid-1";
const HEDGE = "hedge-fund-1";

/** The card ids `legalActions` offers the Runner to access now. */
const offers = (s: GameState): string[] =>
  legalActions(s).flatMap((a) => (a.type === "access_card" ? [a.cardId] : []));

const choosing = (s: GameState) => !s.pendingChoice && offers(s).length > 0;

/** The cards the Corp has discarded so far leave the game. */
function emptyArchives(s: GameState): void {
  for (const id of [...s.corp.discardPile])
    moveCard(s, id, "removed-from-game");
}

/** SYNC BRE's second subroutine resolves in the run in progress. */
function syncBre(s: GameState): GameState {
  const { id } = putCard(s, "sync-bre", "removed-from-game");
  evalEffect(
    { state: s, sourceId: id },
    fx.do({ kind: "breach_reduce_access_remainder_of_run", amount: 1 }),
  );
  return s;
}

/** The Runner's basic run on `server`, with SYNC BRE's subroutine resolved. */
const syncBreRun = (s: GameState, server: ServerId) =>
  syncBre(act(s, { type: "basic_run", serverId: server }));

/**
 * The Runner accesses cards until the run ends, those in `first` before any
 * other, trashing or stealing none. Returns every card accessed.
 */
function accessAll(
  s: GameState,
  first: readonly string[] = [],
  options: WalkOptions = {},
): { s: GameState; accessed: string[] } {
  const accessed: string[] = [];
  for (let i = 0; i < 20; i++) {
    s = walk(s, (x) => choosing(x) || !x.run, options);
    if (!s.run) return { s, accessed };
    const cardId = first.find((id) => offers(s).includes(id)) ?? offers(s)[0]!;
    const result = applyAction(s, { type: "access_card", cardId });
    if (!result.ok) throw new Error(result.error);
    accessed.push(result.accessedCardId ?? cardId);
    s = result.state;
  }
  throw new Error("the breach did not end");
}

/** On the Runner's turn: Manta Grid in the root of `server`, `hq` in HQ. */
function board(
  server: ServerId,
  deal: { hq: string[]; rd?: string[]; grip?: string[] },
): GameState {
  // The first card of R&D is the Corp's mandatory draw.
  const s = newGame({ ...deal, hq: ["manta-grid", ...deal.hq] });
  s.runner.credits = 20;
  return endTurn(corpInstall(s, GRID, { root: server }));
}

describe("SYNC BRE when it leaves the Runner no access (CR 7.3.5)", () => {
  it("with 1 card in HQ and none in its root, Rip Deal has no access to replace: the Runner is not asked, and their heap stays as it is", () => {
    let s = endTurn(newGame({ hq: ["hedge-fund"], grip: ["rip-deal"] }));
    for (const id of s.corp.hand.filter((x) => x !== HEDGE)) {
      trashCard(s, id, { by: "corp" });
    }
    const heap = putCard(s, "sure-gamble", "runner:heap").id;
    s.runner.credits = 10;
    s = act(s, { type: "play_event", cardId: "rip-deal-1", serverId: "hq" });
    // `walk` throws on any choice: none opens.
    const played = accessAll(syncBre(s));
    expect(played.accessed).toEqual([]);
    expect(played.s.cards[heap]!.zone).toBe("runner:heap");
  });

  it("with The Maker's Eye, 1 card in R&D and more in HQ, the Runner accesses nothing: the cards in HQ do not count (CR 7.3.5)", () => {
    const play = (withSyncBre: boolean) => {
      let s = newGame({
        hq: ["hedge-fund", "hedge-fund", "hedge-fund"],
        grip: ["the-makers-eye"],
      });
      s = endTurn(s);
      for (const id of [...s.corp.deck]) trashCard(s, id, { by: "corp" });
      const top = putCard(s, "pad-campaign", "corp:rd").id;
      expect(s.corp.hand.length).toBeGreaterThanOrEqual(3);
      s = act(s, {
        type: "play_event",
        cardId: "the-makers-eye-1",
        serverId: "rd",
      });
      return { top, ...accessAll(withSyncBre ? syncBre(s) : s) };
    };
    expect(play(true).accessed).toEqual([]);
    // Control: without SYNC BRE, the 1 card there is.
    const { top, accessed } = play(false);
    expect(accessed).toEqual([top]);
  });
});

describe("cards that enter or leave under SYNC BRE (CR 7.4.5, 7.4.6d)", () => {
  it("in Archives, an upgrade the Runner trashes from the root into Archives is a new candidate, and adds one access (CR 7.4.6d, 1.12.1)", () => {
    const play = (trash: boolean) => {
      let s = board("archives", { hq: ["hedge-fund"] });
      emptyArchives(s);
      trashCard(s, HEDGE, { by: "corp" });
      s = walk(syncBreRun(s, "archives"), choosing);
      expect(anyOrder(offers(s))).toEqual(anyOrder([GRID, HEDGE]));
      s = must(s, { type: "access_card", cardId: GRID });
      s = must(
        s,
        trash
          ? { type: "trash_accessed", cardId: GRID }
          : { type: "finish_access" },
      );
      return accessAll(s).accessed.length;
    };
    // 2 candidates less 1: the upgrade was that access.
    expect(play(false)).toBe(0);
    expect(play(true)).toBe(1);
  });

  it("on HQ, when a counted hand card leaves before it is accessed, the access it leaves unused is not taken from another card (CR 7.3.5, 7.4.5)", () => {
    let s = board("hq", {
      hq: ["hedge-fund", "ice-wall"],
      grip: ["hq-interface"],
    });
    for (const id of s.corp.hand.filter((x) => !/^hedge|^ice-w/.test(x))) {
      trashCard(s, id, { by: "corp" });
    }
    expect(s.corp.hand).toHaveLength(2);
    s = runnerInstall(s, "hq-interface-1");
    s = walk(syncBreRun(s, "hq"), choosing);
    // 2 cards in HQ and the upgrade, less 1: 2 accesses.
    s = must(s, { type: "access_card", cardId: GRID });
    trashCard(s, HEDGE, { by: "corp" });
    s = must(s, { type: "finish_access" });
    expect(accessAll(s).accessed).toEqual(["ice-wall-1"]);
  });

  it("an upgrade in HQ's root that Adrian Seis' psi game lets no one access is not counted: with 1 other card to access, the Runner accesses none (CR 7.4.2)", () => {
    let s = newGame({ hq: ["adrian-seis", "hedge-fund", "hedge-fund"] });
    s = corpInstall(s, "adrian-seis-1", { root: "hq" });
    s = endTurn(s);
    s = syncBreRun(s, "hq");
    evalEffect(
      { state: s, sourceId: "adrian-seis-1" },
      fx.do({
        kind: "restrict_run_access",
        mode: "forbid_source",
        cardIdsFromSource: true,
      } as Parameters<typeof fx.do>[0]),
    );
    expect(accessAll(s).accessed).toEqual([]);
  });
});

describe("Heliamphora hosts a card instead of an access (CR 7.4.3)", () => {
  it("under SYNC BRE that uses one of Archives' accesses: with 3 cards there, the Runner hosts 1 and accesses 1", () => {
    let s = newGame({ hq: ["hedge-fund"], grip: ["heliamphora"] });
    s = endTurn(s);
    emptyArchives(s);
    for (let i = 0; i < 3; i++) putCard(s, "ice-wall", "corp:archives");
    s = runnerInstall(s, "heliamphora-1");
    s = walk(syncBreRun(s, "archives"), choosing);
    const [hosted] = offers(s);
    s = must(s, { type: "access_card", cardId: hosted! });
    s = pick(s, "heliamphora-host:");
    expect(s.cards[hosted!]!.hostId).toBe("heliamphora-1");
    expect(accessAll(s).accessed).toHaveLength(1);
  });
});

describe("the last candidate leaves the breached server during an access (CR 7.4.5)", () => {
  it("the breach is over when that access ends: the Runner has nothing to choose (CR 7.3.4)", () => {
    let s = newGame({ hq: ["manta-grid", "manta-grid", "pad-campaign"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = /^server:(.+):root$/.exec(
      s.cards["pad-campaign-1"]!.zone,
    )![1] as ServerId;
    s = corpInstall(s, GRID, { root: server });
    s = endTurn(s);
    s = walk(act(s, { type: "basic_run", serverId: server }), choosing);
    s = must(s, { type: "access_card", cardId: "pad-campaign-1" });
    trashCard(s, GRID, { by: "corp" });
    s = must(s, { type: "finish_access" });
    expect(s.timingKey).not.toBe("breach.awaitAccess");
    expect(s.run?.breaching ?? false).toBe(false);
    expect(s.cards[GRID]!.zone).toBe("corp:archives");
  });
});

describe("the breach goes on while a candidate remains (CR 7.3.4)", () => {
  it("the Runner may not finish a breach with a card left to access, and the refusal cites the rule for a card in the root (CR 7.4.1a)", () => {
    let s = board("hq", { hq: ["hedge-fund"] });
    s = walk(act(s, { type: "basic_run", serverId: "hq" }), choosing);
    const result = applyAction(s, { type: "finish_breach" });
    expect(result).toMatchObject({
      ok: false,
      error: "Candidates remain.",
      cites: [CR.remoteCandidates],
    });
  });

  it("on HQ, when the last card in the hand leaves while the Runner chooses, no card in HQ is offered and they may finish (CR 7.4.5)", () => {
    let s = endTurn(newGame({ hq: ["hedge-fund"] }));
    s = walk(act(s, { type: "basic_run", serverId: "hq" }), choosing);
    expect(offers(s)).toEqual([HQ_RANDOM_CANDIDATE]);
    for (const id of [...s.corp.hand]) trashCard(s, id, { by: "corp" });
    expect(offers(s)).toEqual([]);
    expect(applyAction(s, { type: "finish_breach" }).ok).toBe(true);
  });
});

describe("a breach's total is counted only where an effect lowers it (CR 7.3.5)", () => {
  it("a breach of HQ or R&D with nothing accessing fewer cards keeps no total, before or after an upgrade enters the root", () => {
    for (const server of ["hq", "rd"] as const) {
      let s = board(server, { hq: ["hedge-fund"] });
      s = walk(act(s, { type: "basic_run", serverId: server }), choosing);
      expect(s.run!.accessTotalLeft).toBeUndefined();
      expect(s.run!.reducedZoneAccessesLeft).toBeUndefined();
      countAddedRootCandidate(s.run!);
      expect(s.run!.accessTotalLeft).toBeUndefined();
      expect(s.run!.randomAccessLimit).toBe(1);
    }
  });

  it("the number chosen for Counter Surveillance does not grow when a card is added (CR 7.1.10)", () => {
    let s = board("hq", {
      hq: ["hedge-fund"],
      grip: ["counter-surveillance"],
    });
    s.runner.tags = 2;
    s = runnerInstall(s, "counter-surveillance-1");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "counter-surveillance-1",
      abilityId: "counter-surveillance-run",
    });
    s = walk(pick(s, "run:hq"), choosing, {
      answer: (x) =>
        x.pendingChoice!.options.find(
          (o) => o.id === "access:2" || o.label === "Counter Surveillance",
        )?.id,
    });
    expect(s.run!.accessTotalLeft).toBe(2);
    countAddedRootCandidate(s.run!);
    expect(s.run!.accessTotalLeft).toBe(2);
  });

  it("with no run there is no candidate (CR 7.4.1)", () => {
    const s = newGame();
    expect(s.run).toBeNull();
    expect(candidatesNow(s)).toEqual({ accessCandidates: [] });
    expect(optionIds(s)).toEqual([]);
  });
});
