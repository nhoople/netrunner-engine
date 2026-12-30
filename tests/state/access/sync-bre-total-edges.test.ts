/**
 * SYNC BRE takes one access off the breach's total: two edges of that total.
 *
 * SYNC BRE: "[subroutine] Trace[4]. If successful, give the Runner 1 tag."
 * and "[subroutine] Trace[2]. If successful, whenever the Runner breaches a
 * server for the remainder of this run, they access 1 fewer card."
 *
 * No CR rule covers accessing fewer cards. Decided by the project's owner
 * (2026-12-22): the 1 comes off the breach's total, root cards included, not
 * off the random access limit. The total is counted as the breach begins: the
 * cards the Runner may choose from HQ or R&D, plus the root. A card that enters during the breach and that the Runner may
 * access adds one access back, as it would without SYNC BRE.
 *
 * 1. Cards added to HQ during the breach. CR 7.3.5: the random access limit
 *    is set before the first access, "after which it will not change for the
 *    remainder of that breach". CR 7.4.6b: "If a card enters the Corp's hand
 *    during a breach of HQ while the random access limit has not yet been
 *    reached, that card becomes a candidate."
 *    The card enters by a scored Divested Trust: "Whenever the Runner steals
 *    another agenda, you may forfeit this agenda to gain 5[credit] and add the
 *    stolen agenda to HQ." It is a new object there (CR 1.12.3), so the
 *    Runner has not accessed it. Every card in HQ is an agenda, so the count
 *    does not depend on which card each random access falls on.
 * 2. Flagship: "During each run against this server, the Runner cannot access
 *    more than 1 card other than this upgrade." CR 7.4.2b: "as long as the
 *    Runner has accessed a card during the indicated run, they are
 *    prohibited from accessing other cards during that run". Its example has
 *    Otoroshi make that earlier access. So Flagship is the one card the
 *    Runner could access as the breach begins, and 1 less is 0.
 *
 * The controls differ only in the Runner's link: 2 copies of Access to
 * Globalsec ("+1[link]") make Trace[2] fail and Trace[4] still succeed
 * (CR 10.8.4: the trace strength must exceed the link strength).
 */
import { runnerLink } from "../../../src/state/keywordsAndCredits/link.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE,
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  score,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive, must, optionIds, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SYNC_BRE = "sync-bre-1";
const TRUST = "divested-trust-1";
const FLAGSHIP = "flagship-1";
const OTOROSHI = "otoroshi-1";
const PAD = "pad-campaign-1";
const HOKUSAI = "hokusai-grid-1";
const LINK_CARDS = ["access-to-globalsec", "access-to-globalsec"];

/** Whether SYNC BRE's second trace (Trace[2]) beats the Runner's link. */
type SecondTrace = "succeeds" | "fails";

/** The card ids `legalActions` offers the Runner to access now. */
function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

const listed = (s: GameState, type: Action["type"], cardId?: string) =>
  legalActions(s).find(
    (a) =>
      a.type === type &&
      (cardId === undefined || ("cardId" in a && a.cardId === cardId)),
  );

/** On the Runner's turn: 2 link, by the install action, to beat Trace[2]. */
function linkFor(s: GameState, second: SecondTrace): GameState {
  if (second === "fails") {
    s = runnerInstall(s, "access-to-globalsec-1");
    s = runnerInstall(s, "access-to-globalsec-2");
  }
  expect(runnerLink(s)).toBe(second === "fails" ? 2 : 0);
  return s;
}

/** Play the run on until the Corp may rez `iceId` on approach, and rez it. */
function rezOnApproach(s: GameState, iceId: string): GameState {
  s = drive(s, (x) => !!listed(x, "rez_ice", iceId) || !x.run);
  return must(s, { type: "rez_ice", cardId: iceId });
}

/** Play the run on past SYNC BRE to the breach's first access, or to its end. */
function toBreach(s: GameState): GameState {
  s = drive(s, (x) => accessOffers(x).length > 0 || !x.run);
  if (optionIds(s).join() === "breach") {
    s = pick(s, "breach");
    s = drive(s, (x) => accessOffers(x).length > 0 || !x.run);
  }
  // SYNC BRE's first trace always succeeds: its subroutines resolved.
  expect(s.runner.tags).toBe(1);
  return s;
}

/** What the Corp does when the Runner steals an agenda with Divested Trust scored. */
type Trust = "forfeit" | "decline";

/**
 * The Runner accesses the cards the breach offers until it offers none,
 * stealing agendas and leaving the rest, and the run ends. They take a card
 * from HQ before one in the root while HQ offers one. `trust` answers
 * Divested Trust's offer at each steal. Returns every card accessed.
 */
function accessAll(
  s: GameState,
  trust?: Trust,
): { s: GameState; accessed: string[] } {
  const accessed: string[] = [];
  for (let i = 0; i < 40; i++) {
    s = drive(
      s,
      (x) =>
        accessOffers(x).length > 0 || !!listed(x, "steal_agenda") || !x.run,
    );
    if (s.pendingChoice) {
      if (s.pendingChoice.sourceId !== TRUST || !trust) {
        throw new Error(`a choice opened: ${optionIds(s).join(", ")}`);
      }
      s = trust === "forfeit" ? forfeitTrust(s) : pick(s, "decline");
      continue;
    }
    if (!s.run) return { s, accessed };
    const steal = listed(s, "steal_agenda");
    if (steal) {
      s = must(s, steal);
      continue;
    }
    const offers = accessOffers(s);
    const cardId = offers.includes(HQ_RANDOM_CANDIDATE)
      ? HQ_RANDOM_CANDIDATE
      : offers[0]!;
    const result = applyAction(s, { type: "access_card", cardId });
    if (!result.ok) throw new Error(`access_card: ${result.error}`);
    accessed.push(result.accessedCardId ?? cardId);
    s = result.state;
  }
  throw new Error("the breach did not end");
}

/** The Corp forfeits Divested Trust: the stolen agenda goes to HQ. */
function forfeitTrust(s: GameState): GameState {
  const hq = s.corp.hand.length;
  const forfeit = optionIds(s).find((id) => id !== "decline");
  if (!forfeit) throw new Error("Divested Trust offers no forfeit");
  s = pick(s, forfeit);
  expect(s.corp.scoreArea).toEqual([]);
  expect(s.corp.hand).toHaveLength(hq + 1);
  return s;
}

/**
 * Divested Trust scored over 2 Corp turns, and `installs` made on the second
 * one; then the Runner's action, with 2 link installed if `second` fails.
 */
function trustScored(
  cards: { hq: string[]; rd: string[]; grip: string[] },
  second: SecondTrace,
  installs: (s: GameState) => GameState,
): GameState {
  let s = newGame({
    hq: ["divested-trust", ...cards.hq],
    rd: cards.rd,
    grip: [...cards.grip, ...LINK_CARDS],
  });
  // Set directly: how the Corp got the credits is not what this tests.
  s.corp.credits = 20;
  s = corpInstall(s, TRUST, "new");
  s = advance(s, TRUST);
  s = advance(s, TRUST);
  s = linkFor(toRunnerAction(endTurn(s)), second);
  s = toCorpAction(endTurn(s));
  s = advance(s, TRUST);
  s = score(s, TRUST);
  // The default Corp identity's own "you may" on a score, not used.
  expect(s.pendingChoice?.sourceId).toBe(s.corp.identityId);
  s = installs(pick(s, "decline"));
  expect(s.corp.scoreArea).toEqual([TRUST]);
  return toRunnerAction(endTurn(s));
}

/**
 * HQ holds 2 agendas, its root is empty and SYNC BRE protects it. The Runner
 * plays Legwork ("Run HQ. If successful, access 2 additional cards when you
 * breach HQ."), so the random access limit is 3 (CR 7.3.5a, 7.3.5b), and the
 * first access steals an agenda.
 */
function legworkBreach(second: SecondTrace, trust: Trust) {
  let s = trustScored(
    {
      hq: ["sync-bre"],
      // The Corp's two mandatory draws.
      rd: ["breaking-news", "breaking-news"],
      grip: ["legwork"],
    },
    second,
    (x) => corpInstall(x, SYNC_BRE, { ice: "hq" }),
  );
  s = act(s, { type: "play_event", cardId: "legwork-1", serverId: "hq" });
  s = toBreach(rezOnApproach(s, SYNC_BRE));
  expect(s.corp.hand).toHaveLength(2);
  expect(s.servers.hq!.root).toEqual([]);
  return accessAll(s, trust);
}

describe("SYNC BRE with a card added to HQ during the breach (CR 7.3.5, 7.4.6b)", () => {
  it("with 2 cards in HQ and a random access limit of 3, the agenda the Corp adds after the first steal gives one access back: the Runner accesses 2 cards, not 3 (CR 7.3.5, 7.4.6b)", () => {
    const { s, accessed } = legworkBreach("succeeds", "forfeit");
    expect(accessed).toHaveLength(2);
    expect(s.runner.scoreArea).toHaveLength(1);
    expect(s.corp.hand).toHaveLength(1);
  });

  it("control: with SYNC BRE's second trace failed, the same breach accesses 3 cards (CR 7.3.5b, 7.4.6b)", () => {
    const { s, accessed } = legworkBreach("fails", "forfeit");
    expect(accessed).toHaveLength(3);
    expect(s.runner.scoreArea).toHaveLength(2);
    expect(s.corp.hand).toHaveLength(0);
  });

  it("when no card enters HQ, the Runner accesses 1 of the 2 cards there (CR 7.3.5, 7.4.1b)", () => {
    const { s, accessed } = legworkBreach("succeeds", "decline");
    expect(accessed).toHaveLength(1);
    expect(s.runner.scoreArea).toHaveLength(1);
    expect(s.corp.hand).toHaveLength(1);
  });

  it("control: with SYNC BRE's second trace failed and no card entering HQ, the Runner accesses both cards there (CR 7.3.5b, 7.4.1b)", () => {
    const { s, accessed } = legworkBreach("fails", "decline");
    expect(accessed).toHaveLength(2);
    expect(s.runner.scoreArea).toHaveLength(2);
    expect(s.corp.hand).toHaveLength(0);
  });
});

/**
 * HQ holds 2 agendas, its root is empty and SYNC BRE protects it. The Runner
 * has HQ Interface installed ("Whenever you breach HQ, access 1 additional
 * card.") and takes the basic run action, so the random access limit is 2
 * (CR 7.3.5a, 7.3.5b): as many as the cards in HQ. The first access steals an
 * agenda and the Corp adds it to HQ.
 */
function hqInterfaceBreach(second: SecondTrace) {
  let s = trustScored(
    {
      hq: ["sync-bre"],
      // The Corp's two mandatory draws.
      rd: ["breaking-news", "breaking-news"],
      grip: ["hq-interface"],
    },
    second,
    (x) => corpInstall(x, SYNC_BRE, { ice: "hq" }),
  );
  s = runnerInstall(s, "hq-interface-1");
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = toBreach(rezOnApproach(s, SYNC_BRE));
  expect(s.corp.hand).toHaveLength(2);
  expect(s.servers.hq!.root).toEqual([]);
  return accessAll(s, "forfeit");
}

describe("SYNC BRE with a card added to HQ that the random access limit leaves no access for (CR 7.3.5, 7.4.6b)", () => {
  it("with 2 cards in HQ and a random access limit of 2, the agenda the Corp adds gives no access back: the Runner accesses 1 card (CR 7.3.5, 7.4.6b)", () => {
    const { s, accessed } = hqInterfaceBreach("succeeds");
    expect(accessed).toHaveLength(1);
    expect(s.runner.scoreArea).toHaveLength(0);
    expect(s.corp.hand).toHaveLength(2);
  });

  it("control: with SYNC BRE's second trace failed, the Runner accesses 2 cards, the limit, of the 3 there were in all (CR 7.3.5, 7.3.5b)", () => {
    const { s, accessed } = hqInterfaceBreach("fails");
    expect(accessed).toHaveLength(2);
    expect(s.runner.scoreArea).toHaveLength(1);
    expect(s.corp.hand).toHaveLength(1);
  });
});

/**
 * HQ holds 4 agendas and an unrezzed Hokusai Grid is in its root. The Runner
 * takes the basic run action, so the random access limit is 1 (CR 7.3.5a).
 * They choose the card in HQ first, steal it, and the Corp adds it to HQ.
 * Returns how many cards were accessed in HQ and in its root.
 */
function plainBreachWithUpgrade(second: SecondTrace) {
  let s = trustScored(
    {
      hq: ["sync-bre", "hokusai-grid", "breaking-news", "breaking-news"],
      // The Corp's two mandatory draws.
      rd: ["breaking-news", "hostile-takeover"],
      grip: [],
    },
    second,
    (x) =>
      corpInstall(corpInstall(x, SYNC_BRE, { ice: "hq" }), HOKUSAI, {
        root: "hq",
      }),
  );
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = toBreach(rezOnApproach(s, SYNC_BRE));
  expect(s.corp.hand).toHaveLength(4);
  expect(s.servers.hq!.root).toEqual([HOKUSAI]);
  const { accessed } = accessAll(s, "forfeit");
  const inRoot = accessed.filter((id) => id === HOKUSAI).length;
  return { inHq: accessed.length - inRoot, inRoot };
}

describe("SYNC BRE with a card added to HQ after the random access limit is reached (CR 7.3.5, 7.4.6b)", () => {
  it("the added card is no candidate and gives no access back: the Runner accesses the card they choose in HQ and not the upgrade in its root (CR 7.3.5, 7.4.6b)", () => {
    expect(plainBreachWithUpgrade("succeeds")).toEqual({ inHq: 1, inRoot: 0 });
  });

  it("control: with SYNC BRE's second trace failed, the Runner accesses one card in HQ and the upgrade, and not the added card (CR 7.3.5, 7.4.1a, 7.4.6b)", () => {
    expect(plainBreachWithUpgrade("fails")).toEqual({ inHq: 1, inRoot: 1 });
  });
});

/**
 * Flagship is rezzed in the root of `server`, protected by Otoroshi
 * (outermost) and SYNC BRE. In the run Otoroshi makes the Runner access PAD
 * Campaign in a remote, which they leave there; then SYNC BRE's traces
 * resolve, and the breach follows. Returns the cards accessed in the breach.
 */
function flagshipBreach(
  second: SecondTrace,
  server: "hq" | "rd" = "hq",
): string[] {
  let s = newGame({
    hq: ["flagship", "sync-bre", "otoroshi", "pad-campaign"],
    grip: LINK_CARDS,
  });
  // Set directly: how the Corp got the credits is not what this tests.
  s.corp.credits = 20;
  s = corpInstall(s, FLAGSHIP, { root: server });
  s = rez(s, FLAGSHIP);
  s = corpInstall(s, SYNC_BRE, { ice: server });
  s = corpInstall(s, OTOROSHI, { ice: server });
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, PAD, "new");
  s = linkFor(toRunnerAction(endTurn(s)), second);
  s = act(s, { type: "basic_run", serverId: server });

  s = rezOnApproach(s, OTOROSHI);
  s = drive(s, (x) => !x.run);
  s = act(s, { type: "choose_option", optionId: `otoroshi:${PAD}:3` });
  s = act(s, { type: "choose_option", optionId: "access-card" });
  // The Runner is accessing PAD Campaign (they may pay its trash cost).
  expect(listed(s, "trash_accessed", PAD)).toBeDefined();
  s = must(s, { type: "finish_access" });
  expect(serverOf(s, PAD)).not.toBe(server);

  s = toBreach(rezOnApproach(s, SYNC_BRE));
  expect(s.corp.hand.length).toBeGreaterThan(0);
  expect(s.cards[FLAGSHIP]!.rezzed).toBe(true);
  return accessAll(s).accessed;
}

describe("SYNC BRE when Flagship already stops every other access in HQ (CR 7.4.2, 7.4.2b)", () => {
  it("the Runner could access only Flagship, so with 1 fewer they access no card in the breach (CR 7.4.2b)", () => {
    expect(flagshipBreach("succeeds")).toEqual([]);
  });

  it("control: with SYNC BRE's second trace failed, the Runner accesses Flagship and nothing else in the breach (CR 7.4.2b, 7.4.1a)", () => {
    expect(flagshipBreach("fails")).toEqual([FLAGSHIP]);
  });

  it.skip("control: on R&D, the Runner accesses Flagship and not the top card of R&D (filed, area 11, CR 7.4.2b)", () => {
    expect(flagshipBreach("fails", "rd")).toEqual([FLAGSHIP]);
  });
});
