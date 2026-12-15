/**
 * Corp searches find only the cards they name, may find nothing, and
 * shuffle R&D only when R&D was searched (slice FX-mutation-leaks,
 * coverage tests written from the rules and the printed text alone).
 *
 * - A search looks at the zone for cards matching its criteria
 *   (CR 8.7.1, 8.7.1a), and a card found must match them (CR 8.7.2a).
 * - A player searching a deck may fail to find anything, even when a match
 *   exists (CR 8.7.2e).
 * - A deck that was searched is shuffled once the search is complete,
 *   whether or not anything was found, before the rest of the ability
 *   resolves (CR 8.7.3). Archives and HQ are not decks.
 * - A revealed card is shown to both players (CR 1.21.3); a card in R&D is
 *   facedown.
 *
 * The engine counts R&D shuffles in `state.rdShuffles` (undefined is 0).
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  score,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";

/** Make R&D hold exactly these new cards, top first (R&D is a starting zone). */
function rdHolds(s: GameState, defIds: readonly string[]): string[] {
  const ids = defIds.map((defId) => putCard(s, defId, "corp:rd").id);
  setZone(s, "corp:rd", ids);
  return ids;
}

const shuffles = (s: GameState) => s.rdShuffles ?? 0;

/** The card ids the open choice offers (options naming a card). */
function offeredCards(s: GameState): string[] {
  return (s.pendingChoice?.options ?? [])
    .map((o) => o.id)
    .filter((id) => id.startsWith("choose-card:"))
    .map((id) => id.slice("choose-card:".length));
}

/** The open choice's option that finds nothing. */
const FIND_NOTHING = "choose-cards-done";

function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

/** Titles the Runner's seat sees revealed after `before` (CR 1.21.3). */
function newlyRevealedToRunner(before: GameState, after: GameState): string[] {
  const seen = new Set(
    getPublicView(before, "runner").reveals.map((r) => r.seq),
  );
  return getPublicView(after, "runner")
    .reveals.filter((r) => !seen.has(r.seq))
    .flatMap((r) => r.cards.map((c) => c.title));
}

const sorted = (ids: readonly string[]) => [...ids].sort();

// ---------------------------------------------------------------------------
// Executive Search Firm
// ---------------------------------------------------------------------------

/**
 * Executive Search Firm installed and rezzed, R&D holding an executive
 * (Jackson Howard), a sysop (Bernice Mai), a character (Rashida Jaheem) and
 * three cards of none of those subtypes, the firm's search open.
 */
function firmSearching() {
  let s = newGame({ hq: ["executive-search-firm"] });
  s = corpInstall(s, "executive-search-firm-1", "new");
  s = rez(s, "executive-search-firm-1");
  const [executive, sysop, character, operation, ice, asset] = rdHolds(s, [
    "jackson-howard",
    "bernice-mai",
    "rashida-jaheem",
    "hedge-fund",
    "ice-wall",
    "pad-campaign",
  ]) as [string, string, string, string, string, string];
  const before = structuredClone(s);
  s = act(s, {
    type: "use_paid_ability",
    cardId: "executive-search-firm-1",
    abilityId: "executive-search-firm-search",
  });
  return {
    s,
    before,
    matching: [executive, sysop, character],
    other: [operation, ice, asset],
  };
}

describe("Executive Search Firm finds only an executive, sysop or character in R&D (CR 8.7.1, 8.7.2a, 8.7.2e, 8.7.3)", () => {
  it("offers exactly the executive, the sysop and the character in R&D, and finding nothing (CR 8.7.2a, 8.7.2e)", () => {
    const { s, matching } = firmSearching();
    expect(anyOrder(offeredCards(s))).toEqual(anyOrder(matching));
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain(FIND_NOTHING);
    expect(s.pendingChoice?.options).toHaveLength(matching.length + 1);
  });

  it("finding nothing moves no card and shuffles R&D once (CR 8.7.2e, 8.7.3)", () => {
    const { s: open, before } = firmSearching();
    const s = choose(open, FIND_NOTHING);
    expect(sorted(s.corp.deck)).toEqual(sorted(before.corp.deck));
    expect(s.corp.hand).toEqual(before.corp.hand);
    expect(shuffles(s) - shuffles(before)).toBe(1);
  });

  it.each([
    ["executive", 0],
    ["sysop", 1],
    ["character", 2],
  ] as const)(
    "finding the %s adds it to HQ, reveals it and shuffles R&D once (CR 8.7.3, 1.21.3)",
    (_, index) => {
      const { s: open, before, matching, other } = firmSearching();
      const found = matching[index]!;
      const s = choose(open, `choose-card:${found}`);
      expect(s.corp.hand).toContain(found);
      expect(s.corp.deck).not.toContain(found);
      expect(sorted(s.corp.deck)).toEqual(
        sorted([...matching.filter((id) => id !== found), ...other]),
      );
      expect(shuffles(s) - shuffles(before)).toBe(1);
      expect(newlyRevealedToRunner(open, s)).toContain(s.cards[found]!.title);
    },
  );
});

// ---------------------------------------------------------------------------
// Shannon Claire
// ---------------------------------------------------------------------------

/**
 * Shannon Claire installed and rezzed, R&D holding two agendas and two
 * other cards; the Corp trashes her to search and picks R&D.
 */
function shannonSearchingRd() {
  let s = newGame({ hq: ["shannon-claire"] });
  s = corpInstall(s, "shannon-claire-1", "new");
  s = rez(s, "shannon-claire-1");
  const [agenda, operation, otherAgenda, ice] = rdHolds(s, [
    "hostile-takeover",
    "hedge-fund",
    "priority-requisition",
    "ice-wall",
  ]) as [string, string, string, string];
  const before = structuredClone(s);
  s = act(s, {
    type: "use_paid_ability",
    cardId: "shannon-claire-1",
    abilityId: "shannon-search",
  });
  s = choose(s, "search-zone:rd");
  return {
    s,
    before,
    agendas: [agenda, otherAgenda],
    others: [operation, ice],
  };
}

/**
 * Archives holding an agenda (Hostile Takeover, trashed from a remote when
 * Shannon Claire is installed over it, CR 8.5.6) and an operation (Hedge
 * Fund, played); Shannon rezzed, trashed to search, Archives picked.
 */
function shannonSearchingArchives() {
  let s = newGame({ hq: ["shannon-claire", "hostile-takeover", "hedge-fund"] });
  rdHolds(s, ["ice-wall", "pad-campaign", "enigma"]);
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = corpInstall(s, "shannon-claire-1", {
    root: serverOf(s, "hostile-takeover-1"),
  });
  s = choose(s, "cost-card:hostile-takeover-1");
  s = play(s, "hedge-fund-1");
  s = rez(s, "shannon-claire-1");
  expect(s.corp.discardPile).toEqual(
    expect.arrayContaining(["hostile-takeover-1", "hedge-fund-1"]),
  );
  const before = structuredClone(s);
  s = act(s, {
    type: "use_paid_ability",
    cardId: "shannon-claire-1",
    abilityId: "shannon-search",
  });
  s = choose(s, "search-zone:archives");
  return { s, before, agenda: "hostile-takeover-1" };
}

describe("Shannon Claire finds only an agenda, in R&D or Archives, and shuffles R&D only when she searched it (CR 8.7.1, 8.7.2a, 8.7.2e, 8.7.3)", () => {
  it("searching R&D offers exactly the agendas in R&D, and finding nothing (CR 8.7.2a, 8.7.2e)", () => {
    const { s, agendas } = shannonSearchingRd();
    expect(anyOrder(offeredCards(s))).toEqual(anyOrder(agendas));
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain(FIND_NOTHING);
    expect(s.pendingChoice?.options).toHaveLength(agendas.length + 1);
  });

  it("searching R&D and finding nothing moves no card in R&D and shuffles R&D once (CR 8.7.2e, 8.7.3)", () => {
    const { s: open, before } = shannonSearchingRd();
    const s = choose(open, FIND_NOTHING);
    expect(sorted(s.corp.deck)).toEqual(sorted(before.corp.deck));
    expect(s.corp.hand).toEqual(before.corp.hand);
    expect(shuffles(s) - shuffles(before)).toBe(1);
  });

  // Found, not fixed (PR #1240): Shannon Claire's R&D search reorders the rest
  // of R&D when it finds an agenda but does not count it as a shuffle, so the
  // cards do not become new objects (CR 8.7.3, 1.12.3).
  it.skip("searching R&D and finding an agenda reveals it, shuffles R&D once and puts it facedown on the bottom of R&D (CR 8.7.3, 1.21.3) (filed, area 13)", () => {
    const { s: open, before, agendas, others } = shannonSearchingRd();
    const found = agendas[0]!;
    const s = choose(open, `choose-card:${found}`);
    expect(s.corp.deck.at(-1)).toBe(found);
    expect(s.cards[found]!.faceup).toBe(false);
    expect(sorted(s.corp.deck)).toEqual(sorted([...agendas, ...others]));
    expect(shuffles(s) - shuffles(before)).toBe(1);
    expect(newlyRevealedToRunner(open, s)).toContain(s.cards[found]!.title);
  });

  it("searching Archives offers the agenda there and not the operation or Shannon Claire herself (CR 8.7.1, 8.7.2a)", () => {
    const { s, agenda } = shannonSearchingArchives();
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["hedge-fund-1", "shannon-claire-1", agenda]),
    );
    expect(offeredCards(s)).toEqual([agenda]);
  });

  it("searching Archives and finding nothing moves no card and does not shuffle R&D (CR 8.7.3)", () => {
    const { s: open, before } = shannonSearchingArchives();
    const s = choose(open, FIND_NOTHING);
    expect(s.corp.deck).toEqual(before.corp.deck);
    expect(s.corp.discardPile).toContain("hostile-takeover-1");
    expect(shuffles(s)).toBe(shuffles(before));
  });

  it("searching Archives and finding the agenda puts it facedown on the bottom of R&D without shuffling R&D (CR 8.7.3, 1.21.3)", () => {
    const { s: open, before, agenda } = shannonSearchingArchives();
    const s = choose(open, `choose-card:${agenda}`);
    expect(s.corp.deck).toEqual([...before.corp.deck, agenda]);
    expect(s.cards[agenda]!.faceup).toBe(false);
    expect(s.corp.discardPile).not.toContain(agenda);
    expect(shuffles(s)).toBe(shuffles(before));
    expect(newlyRevealedToRunner(open, s)).toContain(s.cards[agenda]!.title);
  });
});

/**
 * Shannon Claire installed and rezzed, R&D holding exactly `rd` (top
 * first); the Corp trashes her to search. Archives then holds only
 * Shannon Claire herself, faceup. Returns the state with the choice of
 * zone open, before R&D is picked.
 */
function shannonTrashedWithRd(rd: readonly string[]) {
  let s = newGame({ hq: ["shannon-claire"] });
  s = corpInstall(s, "shannon-claire-1", "new");
  s = rez(s, "shannon-claire-1");
  rdHolds(s, rd);
  const before = structuredClone(s);
  s = act(s, {
    type: "use_paid_ability",
    cardId: "shannon-claire-1",
    abilityId: "shannon-search",
  });
  return { s, before };
}

const NO_AGENDA_RD = ["hedge-fund", "ice-wall", "pad-campaign", "enigma"];
const TWO_AGENDA_RD = [
  "hostile-takeover",
  "hedge-fund",
  "priority-requisition",
  "ice-wall",
];

/**
 * What the Runner's seat is told about the open choice: whether one is
 * open, who makes it, how many options it shows, and whether they are
 * hidden. Card ids in option ids and labels are left out, since cards
 * differ between setups only by which object they are.
 */
function runnerSeesOfChoice(s: GameState) {
  const choice = getPublicView(s, "runner").pendingChoice;
  if (!choice) return null;
  return {
    chooser: choice.chooser,
    optionCount: choice.options.length,
    optionCountHidden: choice.optionCountHidden ?? false,
    hiddenFromOpponent: choice.hiddenFromOpponent ?? false,
    look: choice.look ?? false,
    prompt: choice.prompt,
    optionIds: choice.options.map((o) =>
      o.id.startsWith("choose-card:") ? "choose-card:<card>" : o.id,
    ),
    optionLabels: choice.options.map((o) =>
      o.id.startsWith("choose-card:") ? "<card>" : o.label,
    ),
  };
}

describe("Shannon Claire searches R&D even when R&D holds no agenda, and the Runner cannot tell (CR 8.7.2e, 8.7.3, 10.2.2a)", () => {
  it("searching an R&D that holds no agenda still opens the search, with finding nothing offered (CR 8.7.2e, 10.2.2a)", () => {
    const { s: zoneOpen } = shannonTrashedWithRd(NO_AGENDA_RD);
    expect(zoneOpen.pendingChoice?.options.map((o) => o.id)).toContain(
      "search-zone:rd",
    );
    const s = choose(zoneOpen, "search-zone:rd");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain(FIND_NOTHING);
    expect(offeredCards(s)).toEqual([]);
  });

  it("control: searching an R&D that holds two agendas opens the search, with finding nothing offered (CR 8.7.2e)", () => {
    const { s: zoneOpen } = shannonTrashedWithRd(TWO_AGENDA_RD);
    expect(zoneOpen.pendingChoice?.options.map((o) => o.id)).toContain(
      "search-zone:rd",
    );
    const s = choose(zoneOpen, "search-zone:rd");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain(FIND_NOTHING);
    expect(offeredCards(s)).toHaveLength(2);
  });

  it("the Runner's view of the zone choice and of the R&D search is the same whether R&D holds no agenda or two (CR 10.2.2a, 8.7.2e)", () => {
    const { s: zoneNone } = shannonTrashedWithRd(NO_AGENDA_RD);
    const { s: zoneTwo } = shannonTrashedWithRd(TWO_AGENDA_RD);
    expect(runnerSeesOfChoice(zoneNone)).toEqual(runnerSeesOfChoice(zoneTwo));
    expect(zoneNone.pendingChoice?.options.map((o) => o.id)).toContain(
      "search-zone:rd",
    );
    const searchNone = choose(zoneNone, "search-zone:rd");
    const searchTwo = choose(zoneTwo, "search-zone:rd");
    const seesTwo = runnerSeesOfChoice(searchTwo);
    expect(seesTwo).not.toBeNull();
    expect(runnerSeesOfChoice(searchNone)).toEqual(seesTwo);
  });

  it("searching an R&D that holds no agenda and finding nothing moves no card in R&D and shuffles R&D once (CR 8.7.2e, 8.7.3)", () => {
    const { s: zoneOpen, before } = shannonTrashedWithRd(NO_AGENDA_RD);
    expect(zoneOpen.pendingChoice?.options.map((o) => o.id)).toContain(
      "search-zone:rd",
    );
    let s = choose(zoneOpen, "search-zone:rd");
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain(FIND_NOTHING);
    s = choose(s, FIND_NOTHING);
    expect(sorted(s.corp.deck)).toEqual(sorted(before.corp.deck));
    expect(s.corp.hand).toEqual(before.corp.hand);
    expect(shuffles(s) - shuffles(before)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Consulting Visit
// ---------------------------------------------------------------------------

/**
 * Consulting Visit played, R&D holding two operations and two other cards.
 * The Corp's credits are set to 10 so each operation is affordable (a
 * search followed by a play must find a card that can be played,
 * CR 8.7.2b); how they got there is not what the test is about.
 */
function consultingVisitSearching() {
  let s = newGame({ hq: ["consulting-visit"] });
  s.corp.credits = 10;
  const [hedgeFund, beanstalk, ice, asset] = rdHolds(s, [
    "hedge-fund",
    "beanstalk-royalties",
    "ice-wall",
    "jackson-howard",
  ]) as [string, string, string, string];
  const before = structuredClone(s);
  s = play(s, "consulting-visit-1");
  return {
    s,
    before,
    operations: [hedgeFund, beanstalk],
    others: [ice, asset],
  };
}

describe("Consulting Visit finds only an operation in R&D and shuffles R&D (CR 8.7.1, 8.7.2a, 8.7.2e, 8.7.3)", () => {
  it("offers exactly the operations in R&D, and finding nothing (CR 8.7.2a, 8.7.2e)", () => {
    const { s, operations } = consultingVisitSearching();
    expect(anyOrder(offeredCards(s))).toEqual(anyOrder(operations));
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain(FIND_NOTHING);
    expect(s.pendingChoice?.options).toHaveLength(operations.length + 1);
  });

  it("finding nothing moves no card in R&D and still shuffles R&D once (CR 8.7.2e, 8.7.3)", () => {
    const { s: open, before } = consultingVisitSearching();
    const s = choose(open, FIND_NOTHING);
    expect(sorted(s.corp.deck)).toEqual(sorted(before.corp.deck));
    expect(shuffles(s) - shuffles(before)).toBe(1);
    // Consulting Visit's own cost: 2 credits and 2 clicks (the play action and the additional click).
    expect(s.corp.credits).toBe(before.corp.credits - 2);
  });

  // Found, not fixed (PR #1240): Consulting Visit plays the operation it finds
  // without paying its cost, leaves it in the play area instead of trashing it,
  // and does not count the R&D shuffle (CR 8.7.2b, 8.6.1, 8.7.3).
  it.skip("finding Hedge Fund plays it, paying its 5 credits, and shuffles R&D once (CR 8.7.3) (filed, area 13)", () => {
    const { s: open, before, operations, others } = consultingVisitSearching();
    const hedgeFund = operations[0]!;
    let s = choose(open, `choose-card:${hedgeFund}`);
    // The engine asks the Corp to go on and resolve the found operation.
    s = choose(s, "resolve-op");
    // The action is over once the Corp is back at its next action.
    s = toCorpAction(s);
    // 10 - 2 (Consulting Visit) - 5 (Hedge Fund) + 9 (Hedge Fund) = 12.
    expect(s.corp.credits).toBe(before.corp.credits - 2 - 5 + 9);
    expect(s.corp.clicks).toBe(before.corp.clicks - 2);
    expect(s.corp.discardPile).toContain(hedgeFund);
    expect(sorted(s.corp.deck)).toEqual(sorted([operations[1]!, ...others]));
    expect(shuffles(s) - shuffles(before)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Lily Lockwell
// ---------------------------------------------------------------------------

/**
 * Lily Lockwell installed and rezzed (her rez draws the 3 cards on top of
 * R&D), R&D then holding two operations and two other cards, and her
 * search open. The Runner's 1 tag is set directly: how they got it is not
 * what the test is about.
 */
function lilySearching() {
  let s = newGame({ hq: ["lily-lockwell"] });
  const ids = rdHolds(s, [
    "enigma",
    "pad-campaign",
    "ice-wall",
    "hedge-fund",
    "jackson-howard",
    "beanstalk-royalties",
    "enigma",
  ]);
  s = corpInstall(s, "lily-lockwell-1", "new");
  s = rez(s, "lily-lockwell-1");
  const [, , , hedgeFund, asset, beanstalk, ice] = ids as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  expect(sorted(s.corp.deck)).toEqual(
    sorted([hedgeFund, asset, beanstalk, ice]),
  );
  s.runner.tags = 1;
  const before = structuredClone(s);
  s = act(s, {
    type: "use_paid_ability",
    cardId: "lily-lockwell-1",
    abilityId: "lily-search",
  });
  return {
    s,
    before,
    operations: [hedgeFund, beanstalk],
    others: [asset, ice],
  };
}

describe("Lily Lockwell finds only an operation in R&D, shuffles R&D, then puts it on top (CR 8.7.1, 8.7.2a, 8.7.2e, 8.7.3)", () => {
  it("offers exactly the operations in R&D, and finding nothing (CR 8.7.2a, 8.7.2e)", () => {
    const { s, operations } = lilySearching();
    expect(anyOrder(offeredCards(s))).toEqual(anyOrder(operations));
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain(FIND_NOTHING);
    expect(s.pendingChoice?.options).toHaveLength(operations.length + 1);
  });

  it("finding nothing moves no card and shuffles R&D once (CR 8.7.2e, 8.7.3)", () => {
    const { s: open, before } = lilySearching();
    const s = choose(open, FIND_NOTHING);
    expect(sorted(s.corp.deck)).toEqual(sorted(before.corp.deck));
    expect(s.corp.hand).toEqual(before.corp.hand);
    expect(shuffles(s) - shuffles(before)).toBe(1);
  });

  it("finding an operation reveals it, shuffles R&D once and leaves it the top card of R&D (CR 8.7.3, 1.21.3)", () => {
    const { s: open, before, operations, others } = lilySearching();
    const found = operations[1]!;
    const s = choose(open, `choose-card:${found}`);
    expect(s.corp.deck[0]).toBe(found);
    expect(sorted(s.corp.deck)).toEqual(sorted([...operations, ...others]));
    expect(s.cards[found]!.faceup).toBe(false);
    expect(shuffles(s) - shuffles(before)).toBe(1);
    expect(s.runner.tags).toBe(before.runner.tags - 1);
    expect(newlyRevealedToRunner(open, s)).toContain(s.cards[found]!.title);
  });
});

// ---------------------------------------------------------------------------
// Let Them Dream
// ---------------------------------------------------------------------------

type Zone = "hq" | "rd" | "archives";

/**
 * Let Them Dream scored on the Corp's third turn, its "may search" open.
 * Then HQ holds an agenda (Hostile Takeover) and three other cards, R&D an
 * agenda (Priority Requisition) and other cards, and Archives an agenda
 * (Project Atlas, installed and then trashed when PAD Campaign is installed
 * over it, CR 8.5.6) and an operation (Hedge Fund, played). The Corp's
 * credits are set to 20 for the advances and Hedge Fund; how they got
 * there is not what the test is about.
 */
function letThemDreamScored() {
  let s = newGame({
    hq: [
      "let-them-dream",
      "project-atlas",
      "hostile-takeover",
      "pad-campaign",
      "hedge-fund",
    ],
  });
  // Drawn at the start of turns 2 and 3: two of them; the rest stay in R&D.
  rdHolds(s, [
    "ice-wall",
    "enigma",
    "priority-requisition",
    "beanstalk-royalties",
    "jackson-howard",
  ]);
  s.corp.credits = 20;
  s = corpInstall(s, "let-them-dream-1", "new");
  s = advance(s, "let-them-dream-1");
  s = advance(s, "let-them-dream-1");
  s = toCorpAction(endTurn(s));
  s = advance(s, "let-them-dream-1");
  s = corpInstall(s, "project-atlas-1", "new");
  s = play(s, "hedge-fund-1");
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, "pad-campaign-1", {
    root: serverOf(s, "project-atlas-1"),
  });
  s = choose(s, "cost-card:project-atlas-1");
  s = advance(s, "let-them-dream-1");
  s = score(s, "let-them-dream-1");
  const agendaIn: Record<Zone, string> = {
    hq: "hostile-takeover-1",
    rd: "priority-requisition-1",
    archives: "project-atlas-1",
  };
  expect(s.corp.hand).toContain(agendaIn.hq);
  expect(s.corp.hand.length).toBeGreaterThan(1);
  expect(s.corp.deck).toContain(agendaIn.rd);
  expect(s.corp.deck.length).toBeGreaterThan(1);
  expect(s.corp.discardPile).toEqual(
    expect.arrayContaining([agendaIn.archives, "hedge-fund-1"]),
  );
  return { s, agendaIn };
}

function letThemDreamSearching(zone: Zone) {
  const { s: scored, agendaIn } = letThemDreamScored();
  const s = choose(scored, `search-${zone}`);
  return { s, before: scored, agendaIn };
}

describe("Let Them Dream finds only an agenda in the zone searched, and shuffles R&D only when it searched R&D (CR 8.7.1, 8.7.2a, 8.7.2e, 8.7.3)", () => {
  it.each(["hq", "rd", "archives"] as const)(
    "searching %s offers only the agenda in that zone (CR 8.7.1, 8.7.2a)",
    (zone) => {
      const { s, agendaIn } = letThemDreamSearching(zone);
      expect(offeredCards(s)).toEqual([agendaIn[zone]]);
    },
  );

  it.each([
    ["hq", 0],
    ["rd", 1],
    ["archives", 0],
  ] as const)(
    "searching %s and finding nothing moves no card, and shuffles R&D %i times (CR 8.7.2e, 8.7.3)",
    (zone, expectedShuffles) => {
      const { s: open, before } = letThemDreamSearching(zone);
      const s = choose(open, FIND_NOTHING);
      expect(s.corp.hand).toEqual(before.corp.hand);
      expect(s.corp.discardPile).toEqual(before.corp.discardPile);
      expect(sorted(s.corp.deck)).toEqual(sorted(before.corp.deck));
      expect(shuffles(s) - shuffles(before)).toBe(expectedShuffles);
    },
  );

  it.each([
    ["hq", "hq", 0],
    ["hq", "bottom", 0],
    ["rd", "hq", 1],
    ["rd", "bottom", 1],
    ["archives", "hq", 0],
    ["archives", "bottom", 0],
  ] as const)(
    "finding the agenda in %s and adding it to %s: it ends there, revealed, with R&D shuffled %i times (CR 8.7.3, 1.21.3)",
    (zone, destination, expectedShuffles) => {
      const { s: open, before, agendaIn } = letThemDreamSearching(zone);
      const found = agendaIn[zone];
      let s = choose(open, `choose-card:${found}`);
      const revealed = newlyRevealedToRunner(open, s);
      s = choose(
        s,
        destination === "hq" ? `agenda-hq:${found}` : `agenda-bottom:${found}`,
      );
      if (destination === "hq") {
        expect(s.corp.hand).toContain(found);
        expect(s.corp.deck).not.toContain(found);
      } else {
        expect(s.corp.deck.at(-1)).toBe(found);
        expect(s.cards[found]!.faceup).toBe(false);
        expect(s.corp.hand).not.toContain(found);
      }
      expect(s.corp.discardPile).not.toContain(found);
      expect(shuffles(s) - shuffles(before)).toBe(expectedShuffles);
      expect([...revealed, ...newlyRevealedToRunner(open, s)]).toContain(
        s.cards[found]!.title,
      );
      // Every other card stays where it was.
      const others = (ids: readonly string[]) =>
        sorted(ids.filter((id) => id !== found));
      expect(others(s.corp.hand)).toEqual(others(before.corp.hand));
      expect(others(s.corp.deck)).toEqual(others(before.corp.deck));
      expect(others(s.corp.discardPile)).toEqual(
        others(before.corp.discardPile),
      );
    },
  );
});

// ---------------------------------------------------------------------------
// Secure and Protect
// ---------------------------------------------------------------------------

describe("Secure and Protect finds only ice in R&D, shuffles R&D, and installs it protecting a central server for 3 credits less (CR 8.7.1, 8.7.2a, 8.7.2e, 8.7.3)", () => {
  /** R&D holding two ice and three other cards, Secure and Protect played. */
  function securing() {
    let s = newGame({ hq: ["secure-and-protect"] });
    const [enigma, operation, asset, iceWall, agenda] = rdHolds(s, [
      "enigma",
      "hedge-fund",
      "jackson-howard",
      "ice-wall",
      "hostile-takeover",
    ]) as [string, string, string, string, string];
    const before = structuredClone(s);
    s = play(s, "secure-and-protect-1");
    return {
      s,
      before,
      ice: [enigma, iceWall],
      others: [operation, asset, agenda],
    };
  }

  it("offers exactly the ice in R&D, and finding nothing (CR 8.7.2a, 8.7.2e)", () => {
    const { s, ice } = securing();
    expect(anyOrder(offeredCards(s))).toEqual(anyOrder(ice));
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain(FIND_NOTHING);
    expect(s.pendingChoice?.options).toHaveLength(ice.length + 1);
  });

  it("finding nothing moves no card in R&D and still shuffles R&D once (CR 8.7.2e, 8.7.3)", () => {
    const { s: open, before } = securing();
    const s = choose(open, FIND_NOTHING);
    expect(sorted(s.corp.deck)).toEqual(sorted(before.corp.deck));
    expect(shuffles(s) - shuffles(before)).toBe(1);
    for (const server of ["hq", "rd", "archives"] as const) {
      expect(s.servers[server].ice).toEqual(before.servers[server].ice);
    }
  });

  it("finding Enigma with 4 ice protecting HQ installs it protecting HQ for 4 - 3 = 1 credit, after one R&D shuffle (CR 8.7.3, 1.21.3)", () => {
    let s = newGame({
      hq: [
        "secure-and-protect",
        "ice-wall",
        "ice-wall",
        "ice-wall",
        "ice-wall",
      ],
    });
    const [, enigma, ...rest] = rdHolds(s, [
      "pad-campaign", // drawn at the start of turn 2
      "enigma",
      "hedge-fund",
      "jackson-howard",
    ]) as [string, string, string, string];
    // Turn 1: 3 ice protecting HQ, paying 0 + 1 + 2.
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "hq" });
    s = corpInstall(s, "ice-wall-3", { ice: "hq" });
    s = toCorpAction(endTurn(s));
    // Credits for the 4th ice's install cost of 3 and the rest; how the
    // Corp got them is not what the test is about.
    s.corp.credits = 10;
    s = corpInstall(s, "ice-wall-4", { ice: "hq" });
    expect(s.servers.hq.ice).toHaveLength(4);
    const before = structuredClone(s);
    s = play(s, "secure-and-protect-1");
    expect(offeredCards(s)).toEqual([enigma]);
    const open = s;
    s = choose(s, `choose-card:${enigma}`);
    const afterSearch = s;
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice).toHaveLength(5);
    expect(s.servers.hq.ice).toContain(enigma);
    expect(s.cards[enigma]!.zone).toBe("server:hq:ice");
    // 1 to play Secure and Protect, then an install cost of 4 (4 ice
    // already protecting HQ) paid 3 less.
    expect(s.corp.credits).toBe(before.corp.credits - 1 - (4 - 3));
    expect(shuffles(s) - shuffles(before)).toBe(1);
    expect(sorted(s.corp.deck)).toEqual(sorted(rest));
    expect([
      ...newlyRevealedToRunner(open, afterSearch),
      ...newlyRevealedToRunner(afterSearch, s),
    ]).toContain("Enigma");
  });

  it("finding nothing leaves no discount: the next ice installed protecting HQ pays its full install cost (CR 8.7.4)", () => {
    let s = newGame({
      hq: ["secure-and-protect", "ice-wall", "ice-wall"],
    });
    rdHolds(s, ["pad-campaign", "enigma", "hedge-fund"]);
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toCorpAction(endTurn(s));
    s = play(s, "secure-and-protect-1");
    s = choose(s, FIND_NOTHING);
    const before = structuredClone(s);
    s = corpInstall(s, "ice-wall-2", { ice: "hq" });
    expect(sorted(s.servers.hq.ice)).toEqual(["ice-wall-1", "ice-wall-2"]);
    // One ice already protects HQ: the install cost is 1, paid in full.
    expect(s.corp.credits).toBe(before.corp.credits - 1);
  });
});
