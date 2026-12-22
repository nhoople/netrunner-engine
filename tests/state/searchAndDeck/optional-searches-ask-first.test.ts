/**
 * "You may search your deck" asks first whether to search, and only a
 * player who says yes looks at the deck. Expected values come from the
 * rules and the printed text only:
 *
 * - CR 4.1.5: "Each player's deck is a hidden zone." CR 8.7.1a: a player
 *   searching a hidden zone is "temporarily allowed to look at those cards
 *   until the search is complete, so long as they maintain that zone as
 *   hidden". So before the search starts nobody looks, and during it the
 *   other player and a spectator learn nothing (CR 10.2.2b).
 * - CR 9.6.9c: a player "may still decline any optional constituent
 *   effects". CR 9.6.9d and 9.3.6g: an ability is used once an optional part
 *   is carried out, so a declined "once per turn" ability is still there.
 * - CR 8.7.2d: a search with no criteria must find a card. CR 8.7.2e: a
 *   search with criteria may find nothing. CR 8.7.2b: a card found to be
 *   installed must be one that can be installed.
 * - CR 8.7.3: a searched deck is shuffled "whether or not any cards are
 *   found".
 *
 * Cards (printed text):
 * - Eminent Domain: "When you score this agenda, you may search R&D for 1
 *   card. ... Install and rez that card, ignoring all costs."
 * - Off the Books: "When your discard phase ends, you may remove 1 hosted
 *   agenda counter to search R&D for 1 card and reveal it. ... You may
 *   install that card, ignoring all costs. If you do not, add it to HQ."
 * - Logos: "Whenever the Corp scores an agenda, you may search your stack
 *   for a card and add it to your grip. Shuffle your stack."
 * - Ob Superheavy Logistics: "Once per turn → When you trash a rezzed card,
 *   except during installation, you may search R&D for 1 card with a
 *   printed rez cost exactly 1[credit] less than the trashed card's printed
 *   rez cost. Install and rez the card you found, ignoring credit costs."
 * - Editorial Division: "The first time each turn you take bad publicity,
 *   you may search R&D for 1 non-agenda black ops, gray ops, or liability
 *   card and reveal it. ... Add that card to HQ."
 *
 * Each game is set up by legal moves. The searched deck is made exactly the
 * cards named (`deck-00` on top, then `deck-01` ...) just before the event,
 * so two games compared differ only in what the deck holds.
 */
import { describe, expect, it } from "vitest";
import { evalEffect } from "../../../src/effects/eval.js";
import { fx } from "../../../src/effects/ir/fx.js";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import type { Side } from "../../../src/state/types/shared.js";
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
  score,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import { putCard, setZone, startRunAt } from "../../helpers/setup.js";
import {
  atRunnerAction,
  drive,
  must,
  optionIds,
} from "../../rulings/rulings-helpers.js";

/** An identity with no ability on scoring or on bad publicity. */
const PLAIN = "weyland-consortium-building-a-better-world";

/** Make `side`'s deck exactly `defs`, top first, as `deck-00`, `deck-01`, ... */
function dealDeck(s: GameState, side: Side, defs: readonly string[]): void {
  const zone = side === "corp" ? "corp:rd" : "runner:stack";
  const ids = defs.map(
    (def, i) =>
      putCard(s, def, zone, { id: `deck-${String(i).padStart(2, "0")}` }).id,
  );
  setZone(s, zone, ids);
}

/** Twelve R&D cards: `special` seventh, among cards no search here matches. */
function rdWith(special: string): string[] {
  const filler = ["hedge-fund", "beanstalk-royalties", "green-level-clearance"];
  return Array.from({ length: 12 }, (_, i) =>
    i === 6 ? special : filler[i % 3]!,
  );
}
const SPECIAL = "deck-06";

const others = (side: Side): Viewer[] => [
  side === "corp" ? "runner" : "corp",
  "spectator",
];
const deckOf = (s: GameState, side: Side) => [...s[side].deck];
const without = (ids: readonly string[], id: string) =>
  ids.filter((x) => x !== id);
function answer(s: GameState, optionId: string): GameState {
  expect(optionIds(s), "the open choice's options").toContain(optionId);
  return must(s, { type: "choose_option", optionId });
}

/** What `viewer` reads of the open choice: prompt, option ids and labels. */
function readChoice(s: GameState, viewer: Viewer): string {
  const c = engineIdView(s, viewer).pendingChoice;
  return JSON.stringify([c?.prompt, c?.options.map((o) => [o.id, o.label])]);
}

/** Some card of `side`'s deck is named, by id or title, in `text`. */
function cardsNamed(s: GameState, side: Side, text: string): string[] {
  return deckOf(s, side).filter(
    (id) => text.includes(id) || text.includes(s.cards[id]!.title),
  );
}

/** The open choice names no deck card to anyone, and the other seats read it as the chooser does. */
function expectOpenQuestion(s: GameState, side: Side, ids?: string[]): void {
  const choice = s.pendingChoice;
  expect(choice?.chooser, "a question is open for the searcher").toBe(side);
  expect(
    cardsNamed(s, side, readChoice(s, side)),
    "deck cards named in the question",
  ).toEqual([]);
  if (ids) expect(anyOrder(optionIds(s))).toEqual(anyOrder(ids));
  expect(choice!.options).toHaveLength(2);
  if (choice!.prompt !== undefined) expect(choice!.prompt).toMatch(/\w/);
  for (const o of choice!.options) expect(o.label).toMatch(/\w/);
  expect(readChoice(s, side)).toMatch(/search/i);
  for (const v of others(side)) {
    expect(readChoice(s, v), `${v} reads the question`).toBe(
      readChoice(s, side),
    );
  }
}
const expectSearchQuestion = (s: GameState, side: Side) => {
  expectOpenQuestion(s, side, ["search", "decline"]);
  const label = (id: string) =>
    s.pendingChoice!.options.find((o) => o.id === id)!.label;
  expect(label("search")).toMatch(/search/i);
  expect(label("decline")).toMatch(/not|no\b|decline/i);
};

/** The deck cards the open search offers, and whether it offers anything else. */
function offered(
  s: GameState,
  side: Side,
): { cards: string[]; other: string[] } {
  expect(s.pendingChoice?.chooser, "a search is open").toBe(side);
  const deck = deckOf(s, side);
  const ids = optionIds(s);
  for (const o of s.pendingChoice!.options) expect(o.label).toMatch(/\w/);
  return {
    cards: deck.filter((c) => ids.some((id) => id.includes(c))),
    other: ids.filter((id) => !deck.some((c) => id.includes(c))),
  };
}

/** Choose the option whose id carries `part` (a card or a server). */
function take(s: GameState, part: string): GameState {
  const id = optionIds(s).find((x) => x.includes(part));
  if (!id) throw new Error(`no option for ${part}: ${optionIds(s).join(", ")}`);
  return answer(s, id);
}

/** Choose the option whose label matches. */
function takeLabel(s: GameState, label: RegExp): GameState {
  const o = s.pendingChoice?.options.find((x) => label.test(x.label));
  if (!o)
    throw new Error(
      `no option ${label}: ${s.pendingChoice?.options.map((x) => x.label).join(" | ")}`,
    );
  return answer(s, o.id);
}

/** Answer the open search with the option that names no deck card. */
function findNothing(s: GameState, side: Side): GameState {
  const { other } = offered(s, side);
  expect(other, "one option finds nothing").toHaveLength(1);
  return answer(s, other[0]!);
}

/** `after` holds the same cards as `before` in a new order. */
function expectShuffled(after: readonly string[], before: readonly string[]) {
  expect([...after].sort()).toEqual([...before].sort());
  expect(after, "the deck's order").not.toEqual(before);
}

/** The other player and a spectator see the same game in `a` and `b`, and no deck card in the choice. */
function expectSameForOthers(a: GameState, b: GameState, side: Side): void {
  for (const s of [a, b]) expect(s.pendingChoice?.chooser).toBe(side);
  for (const v of others(side)) {
    for (const s of [a, b])
      expect(cardsNamed(s, side, readChoice(s, v)), v).toEqual([]);
    expect(getPublicView(b, v), v).toEqual(getPublicView(a, v));
  }
}

/** The titles `viewer` saw revealed in `s` since `from`. */
function revealed(from: GameState, s: GameState, viewer: Viewer): string[] {
  const seen = new Set(getPublicView(from, viewer).reveals.map((r) => r.seq));
  return getPublicView(s, viewer)
    .reveals.filter((r) => !seen.has(r.seq))
    .flatMap((r) => r.cards.map((c) => c.title));
}

describe("control: The Foundry already asks first (CR 8.7.1a, 8.7.2e, 8.7.3)", () => {
  /** The Corp rezzes Enigma, its first ice this turn; R&D holds no copy. */
  function rezzed(): GameState {
    let s = newGame({
      corpIdentity: "the-foundry-refining-the-process",
      hq: ["enigma"],
    });
    s = toRunnerAction(corpInstall(s, "enigma-1", { ice: "hq" }));
    dealDeck(s, "corp", rdWith("pad-campaign"));
    s = startRunAt(s, "hq", "approach_ice", 0);
    return must(s, { type: "rez_ice", cardId: "enigma-1" });
  }

  it("control: the question names no R&D card, and a search that finds nothing shuffles R&D", () => {
    const s = rezzed();
    expectSearchQuestion(s, "corp");
    const before = deckOf(s, "corp");
    const found = findNothing(answer(s, "search"), "corp");
    expectShuffled(deckOf(found, "corp"), before);
  });
});

describe("Eminent Domain asks whether to search R&D before showing any of it (CR 4.1.5, 8.7.1a)", () => {
  /** Eminent Domain scored on turn 2 with R&D exactly `rd`. */
  function scored(rd: string[]): GameState {
    let s = newGame({ corpIdentity: PLAIN, hq: ["eminent-domain"] });
    s = corpInstall(s, "eminent-domain-1", "new");
    s = advance(s, "eminent-domain-1");
    s = advance(s, "eminent-domain-1");
    s = advance(toCorpAction(endTurn(s)), "eminent-domain-1");
    dealDeck(s, "corp", rd);
    return score(s, "eminent-domain-1");
  }

  it("scoring it asks the Corp whether to search, naming no R&D card (CR 8.7.1a, 9.6.9c)", () => {
    expectSearchQuestion(scored(rdWith("pad-campaign")), "corp");
  });

  it("declining leaves R&D in the same order and installs nothing (CR 9.6.9c)", () => {
    const s0 = scored(rdWith("pad-campaign"));
    const before = deckOf(s0, "corp");
    const s = answer(s0, "decline");
    expect(deckOf(s, "corp")).toEqual(before);
    expect(s.pendingChoice).toBeNull();
  });

  it("searching offers the cards that can be installed and no operation; the pick is installed and rezzed for free and R&D is shuffled (CR 8.7.2b, 8.7.3)", () => {
    let s = scored(rdWith("pad-campaign"));
    const before = deckOf(s, "corp");
    const credits = s.corp.credits;
    s = answer(s, "search");
    expect(offered(s, "corp").cards).toEqual([SPECIAL]);
    expect(s.pendingChoice!.prompt).toMatch(/install and rez/i);
    s = take(s, SPECIAL);
    if (s.pendingChoice) s = take(s, "new_remote");
    expect(serverOf(s, SPECIAL)).toMatch(/^remote-/);
    expect(s.cards[SPECIAL]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits);
    expectShuffled(deckOf(s, "corp"), without(before, SPECIAL));
  });

  it("once it searches, the Corp must take a card while R&D holds one it can install: no option finds nothing (CR 8.7.2b, 8.7.2d)", () => {
    const one = answer(scored(rdWith("pad-campaign")), "search");
    expect(offered(one, "corp")).toEqual({ cards: [SPECIAL], other: [] });
    const two = answer(
      scored(["ice-wall", ...rdWith("pad-campaign")]),
      "search",
    );
    expect(offered(two, "corp").cards).toHaveLength(2);
    expect(offered(two, "corp").other).toEqual([]);
    expectSameForOthers(
      one,
      answer(scored(rdWith("hedge-fund")), "search"),
      "corp",
    );
  });

  it("the Runner and a spectator see the same question and the same search whether or not R&D holds a card to install (CR 10.2.2b)", () => {
    const a = scored(rdWith("pad-campaign"));
    const b = scored(rdWith("hedge-fund"));
    expectSameForOthers(a, b, "corp");
    expectSameForOthers(answer(a, "search"), answer(b, "search"), "corp");
  });

  it("with no card in R&D it can install, the search finds nothing, installs nothing and still shuffles R&D (CR 8.7.2b, 8.7.3)", () => {
    const s0 = scored(rdWith("hedge-fund"));
    const before = deckOf(s0, "corp");
    const search = answer(s0, "search");
    expect(offered(search, "corp").cards).toEqual([]);
    const s = findNothing(search, "corp");
    expect(s.pendingChoice).toBeNull();
    expect(s.servers).toEqual(s0.servers);
    expectShuffled(deckOf(s, "corp"), before);
  });
});

describe("Off the Books asks whether to remove a counter; the search it pays for is not optional (CR 8.7.2d, 9.6.9c)", () => {
  const OTB = "off-the-books-1";
  const REMOVE = /remove|search/i;

  /** Scored with 1 agenda counter on turn 2, then the discard phase ends. */
  function discardPhaseEnds(rd: string[]): GameState {
    let s = newGame({ corpIdentity: PLAIN, hq: ["off-the-books"] });
    s = corpInstall(s, OTB, "new");
    s = advance(advance(s, OTB), OTB);
    s = toCorpAction(endTurn(s));
    s = score(advance(advance(s, OTB), OTB), OTB);
    s = act(s, { type: "basic_gain_credit" });
    dealDeck(s, "corp", rd);
    s = drive(s, atRunnerAction);
    expect(s.pendingChoice?.sourceId).toBe(OTB);
    expect(s.cards[OTB]!.agendaCounters).toBe(1);
    return s;
  }

  /** The option that does not remove the counter. */
  function declineId(s: GameState): string {
    const rest = s.pendingChoice!.options.filter(
      (o) => !/remove/i.test(o.label),
    );
    expect(rest, "one option declines").toHaveLength(1);
    return rest[0]!.id;
  }

  it("the first question names no R&D card, and declining keeps the counter and R&D's order (CR 8.7.1a, 9.6.9c)", () => {
    let s = discardPhaseEnds(rdWith("pad-campaign"));
    expectOpenQuestion(s, "corp");
    const before = deckOf(s, "corp");
    s = answer(s, declineId(s));
    expect(s.cards[OTB]!.agendaCounters).toBe(1);
    expect(deckOf(s, "corp")).toEqual(before);
  });

  it("once the counter is removed the Corp must find a card: every R&D card is offered and nothing else (CR 8.7.2d)", () => {
    const s = takeLabel(discardPhaseEnds(rdWith("pad-campaign")), REMOVE);
    expect(s.cards[OTB]!.agendaCounters ?? 0).toBe(0);
    const { cards, other } = offered(s, "corp");
    expect(cards).toEqual(deckOf(s, "corp"));
    expect(other, "options that find no card").toEqual([]);
    expect(s.pendingChoice!.prompt).toMatch(/reveal.*install.*HQ/i);
  });

  it("with R&D empty the counter can still be removed: nothing is found and the turn passes (CR 8.7.3)", () => {
    const s0 = discardPhaseEnds([]);
    const s = takeLabel(s0, REMOVE);
    expect(s.cards[OTB]!.agendaCounters ?? 0).toBe(0);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toEqual(s0.corp.hand);
    expect(s.servers).toEqual(s0.servers);
    expect(deckOf(s, "corp")).toEqual([]);
    expect(atRunnerAction(drive(s, atRunnerAction))).toBe(true);
  });

  it("the found card is revealed and R&D shuffled, then the Corp adds it to HQ or installs it (CR 8.7.2c, 8.7.3)", () => {
    const s0 = takeLabel(discardPhaseEnds(rdWith("pad-campaign")), REMOVE);
    const before = deckOf(s0, "corp");
    const s = take(s0, SPECIAL);
    for (const v of ["corp", "runner", "spectator"] as const)
      expect(revealed(s0, s, v), v).toEqual(["PAD Campaign"]);
    expectShuffled(
      without(deckOf(s, "corp"), SPECIAL),
      without(before, SPECIAL),
    );
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice!.options).toHaveLength(2);
    expect(s.corp.hand).not.toContain(SPECIAL);
    expect(takeLabel(s, /HQ/).corp.hand).toContain(SPECIAL);
    let t = takeLabel(s, /install/i);
    if (t.pendingChoice) t = take(t, "new_remote");
    expect(serverOf(t, SPECIAL)).toMatch(/^remote-/);
  });

  it("a found operation cannot be installed, so it is revealed and goes to HQ with no further question (CR 8.7.2c, 10.2.3b)", () => {
    const s0 = takeLabel(discardPhaseEnds(rdWith("hostile-takeover")), REMOVE);
    const op = "deck-00";
    expect(s0.cards[op]!.title).toBe("Hedge Fund");
    const before = deckOf(s0, "corp");
    const s = take(s0, op);
    for (const v of ["corp", "runner", "spectator"] as const)
      expect(revealed(s0, s, v), v).toEqual(["Hedge Fund"]);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toContain(op);
    expectShuffled(deckOf(s, "corp"), without(before, op));
  });

  it("the Runner and a spectator see the same search whatever R&D holds, and it names no R&D card (CR 10.2.2b)", () => {
    const a = discardPhaseEnds(rdWith("pad-campaign"));
    const b = discardPhaseEnds(rdWith("hedge-fund"));
    expectSameForOthers(a, b, "corp");
    expectSameForOthers(takeLabel(a, REMOVE), takeLabel(b, REMOVE), "corp");
  });
});

describe("Logos asks whether to search the stack, then offers all of it (CR 8.7.1a, 8.7.2d)", () => {
  /** Twenty-six stack cards, `special` eleventh. */
  const stackWith = (special: string) =>
    Array.from({ length: 26 }, (_, i) =>
      i === 10 ? special : ["daily-casts", "corroder", "dirty-laundry"][i % 3]!,
    );
  const PICK = "deck-10";

  /** Logos installed on turn 1; the Corp scores Hostile Takeover on turn 2. */
  function corpScores(stack: string[]): GameState {
    let s = newGame({
      corpIdentity: PLAIN,
      hq: ["hostile-takeover"],
      grip: ["logos"],
    });
    s = endTurn(runnerInstall(toRunnerAction(s), "logos-1"));
    dealDeck(s, "runner", stack);
    return installAndScore(s, "hostile-takeover-1");
  }

  it("when the Corp scores, the Runner is asked whether to search, naming no stack card (CR 8.7.1a, 9.6.9c)", () => {
    expectSearchQuestion(corpScores(stackWith("femme-fatale")), "runner");
  });

  it("searching offers all 26 cards of the stack and no way to find nothing (CR 8.7.2d)", () => {
    const s = answer(corpScores(stackWith("femme-fatale")), "search");
    expect(deckOf(s, "runner")).toHaveLength(26);
    const { cards, other } = offered(s, "runner");
    expect(cards, "every stack card is offered").toEqual(deckOf(s, "runner"));
    expect(other, "options that find no card").toEqual([]);
    expect(s.pendingChoice!.prompt).toMatch(/add to your grip/i);
  });

  it("searching an empty stack finds nothing, and is still a search: Personality Profiles trashes a grip card (CR 8.7.5)", () => {
    const s0 = corpScores([]);
    putCard(s0, "personality-profiles", "corp:score", { id: "profiles" });
    putCard(s0, "sure-gamble", "runner:grip", { id: "in-grip" });
    const grip = s0.runner.hand.length;
    const no = answer(s0, "decline");
    expect(no.runner.hand).toHaveLength(grip);
    const s = answer(s0, "search");
    expect(s.pendingChoice).toBeNull();
    expect(deckOf(s, "runner")).toEqual([]);
    expect(s.runner.hand).toHaveLength(grip - 1);
    expect(s.runner.discardPile).toHaveLength(s0.runner.discardPile.length + 1);
  });

  it("the pick goes to the grip unrevealed and the stack is shuffled (CR 8.7.2c, 8.7.3)", () => {
    const s0 = answer(corpScores(stackWith("femme-fatale")), "search");
    const before = deckOf(s0, "runner");
    const s = take(s0, PICK);
    expect(s.runner.hand).toContain(PICK);
    expectShuffled(deckOf(s, "runner"), without(before, PICK));
    for (const v of others("runner")) {
      expect(revealed(s0, s, v), v).toEqual([]);
      expect(JSON.stringify(getPublicView(s, v)), v).not.toMatch(
        /femme.fatale/i,
      );
    }
  });

  it("the Corp and a spectator see the same question and search whatever the stack holds, and no stack card is named (CR 10.2.2b)", () => {
    const a = corpScores(stackWith("femme-fatale"));
    const b = corpScores(stackWith("corroder"));
    expectSameForOthers(a, b, "runner");
    expectSameForOthers(answer(a, "search"), answer(b, "search"), "runner");
  });

  it('declining adds nothing to the grip, and the stack is still shuffled: "Shuffle your stack." is its own instruction (CR 9.6.9c)', () => {
    const s0 = corpScores(stackWith("femme-fatale"));
    const before = deckOf(s0, "runner");
    const s = answer(s0, "decline");
    expect(s.runner.hand).toEqual(s0.runner.hand);
    expectShuffled(deckOf(s, "runner"), before);
  });
});

describe("Ob Superheavy Logistics asks whether to search R&D before showing any of it (CR 8.7.1a, 9.3.6g)", () => {
  const HT = "hostile-takeover-1";

  /**
   * Hostile Takeover and two rezzed Calibration Testings (printed rez cost 3;
   * "[trash]: Place 1 advancement counter on a card installed in the root of
   * this server") in one remote, R&D exactly `rd`. PAD Campaign has the
   * printed rez cost the search asks for, 2.
   */
  function built(rd: string[]): GameState {
    let s = newGame({
      corpIdentity: "ob-superheavy-logistics-extract-export-excel",
      hq: ["hostile-takeover", "calibration-testing", "calibration-testing"],
    });
    s.corp.credits = 10; // for two rezzes; where they came from is not the point
    s = corpInstall(s, HT, "new");
    const root = serverOf(s, HT);
    s = corpInstall(s, "calibration-testing-1", { root });
    s = corpInstall(s, "calibration-testing-2", { root });
    s = rez(rez(s, "calibration-testing-1"), "calibration-testing-2");
    dealDeck(s, "corp", rd);
    return s;
  }
  const trash = (s: GameState, n: 1 | 2) =>
    act(s, {
      type: "use_paid_ability",
      cardId: `calibration-testing-${n}`,
      abilityId: "calibration-adv",
    });
  /** Place the first Calibration Testing's counter, then trash the second. */
  const trashAgain = (s: GameState) => trash(take(s, HT), 2);

  it("trashing a rezzed card asks the Corp whether to search, naming no R&D card (CR 8.7.1a, 9.6.9c)", () => {
    expectSearchQuestion(trash(built(rdWith("pad-campaign")), 1), "corp");
  });

  it("the Runner and a spectator see the same question and search whether or not R&D holds a match (CR 8.7.2e, 10.2.2b)", () => {
    const a = trash(built(rdWith("pad-campaign")), 1);
    const b = trash(built(rdWith("hedge-fund")), 1);
    expectSearchQuestion(b, "corp");
    expectSameForOthers(a, b, "corp");
    expectSameForOthers(answer(a, "search"), answer(b, "search"), "corp");
  });

  it("declining keeps R&D's order and does not use the ability: a second rezzed card trashed that turn asks again (CR 9.6.9d, 9.3.6g)", () => {
    let s = trash(built(rdWith("pad-campaign")), 1);
    const before = deckOf(s, "corp");
    s = answer(s, "decline");
    expect(deckOf(s, "corp")).toEqual(before);
    s = trashAgain(s);
    expectSearchQuestion(s, "corp");
    expect(offered(answer(s, "search"), "corp").cards).toEqual([SPECIAL]);
  });

  it("searching and finding nothing shuffles R&D and uses the ability: a second trash does not ask (CR 8.7.2e, 8.7.3, 9.6.9d)", () => {
    let s = trash(built(rdWith("pad-campaign")), 1);
    const before = deckOf(s, "corp");
    s = findNothing(answer(s, "search"), "corp");
    expectShuffled(deckOf(s, "corp"), before);
    s = trashAgain(s);
    expect(s.corp.discardPile).toContain("calibration-testing-2");
    expect(s.pendingChoice?.sourceId).not.toBe(s.corp.identityId);
    expect(optionIds(s)).not.toContain("search");
  });

  it("the card found is installed and rezzed for no credits and R&D is shuffled (CR 8.7.3)", () => {
    let s = trash(built(rdWith("pad-campaign")), 1);
    const before = deckOf(s, "corp");
    const credits = s.corp.credits;
    s = take(answer(s, "search"), SPECIAL);
    if (optionIds(s).some((id) => id.includes("new_remote")))
      s = take(s, "new_remote");
    expect(serverOf(s, SPECIAL)).toMatch(/^remote-/);
    expect(s.cards[SPECIAL]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits);
    expectShuffled(deckOf(s, "corp"), without(before, SPECIAL));
  });
});

describe("Editorial Division: Ad Nihilum asks whether to search R&D before showing any of it (CR 8.7.1a, 9.6.9c)", () => {
  /** Too Big to Fail played ("take 1 bad publicity") with R&D exactly `rd`. */
  function badPublicity(rd: string[]): GameState {
    const s = newGame({
      corpIdentity: "editorial-division-ad-nihilum",
      hq: ["too-big-to-fail"],
    });
    dealDeck(s, "corp", rd);
    return play(s, "too-big-to-fail-1");
  }
  const match = () => badPublicity(rdWith("scorched-earth"));

  it("taking bad publicity asks the Corp whether to search, naming no R&D card (CR 8.7.1a)", () => {
    expectSearchQuestion(match(), "corp");
  });

  it("the Runner and a spectator see the same question and search whether or not R&D holds a match (CR 8.7.2e, 10.2.2b)", () => {
    const a = match();
    const b = badPublicity(rdWith("hedge-fund"));
    expectSearchQuestion(b, "corp");
    expectSameForOthers(a, b, "corp");
    expectSameForOthers(answer(a, "search"), answer(b, "search"), "corp");
  });

  it("a second question that comes up while the first is open waits its turn and is not lost (CR 9.6.9c)", () => {
    let s = match();
    const asked = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({
        kind: "may_search_rd_non_agenda_any_subtype_to_hq",
        subtypes: ["black ops", "gray ops", "liability"],
      }),
    );
    expect(asked).toEqual({ ok: true });
    expectSearchQuestion(s, "corp");
    s = answer(s, "decline");
    expectSearchQuestion(s, "corp");
    s = take(answer(s, "search"), SPECIAL);
    expect(s.corp.hand).toContain(SPECIAL);
    expect(s.pendingChoice).toBeNull();
  });

  it("declining keeps R&D's order and adds nothing to HQ (CR 9.6.9c)", () => {
    const s0 = match();
    const s = answer(s0, "decline");
    expect(deckOf(s, "corp")).toEqual(deckOf(s0, "corp"));
    expect(s.corp.hand).toEqual(s0.corp.hand);
  });

  it("the search may find nothing though R&D holds a match, and still shuffles R&D (CR 8.7.2e, 8.7.3)", () => {
    const s0 = answer(match(), "search");
    expect(offered(s0, "corp").cards).toEqual([SPECIAL]);
    const s = findNothing(s0, "corp");
    expectShuffled(deckOf(s, "corp"), deckOf(s0, "corp"));
    expect(s.corp.hand).toEqual(s0.corp.hand);
  });

  it("a found card is revealed to every seat and added to HQ, and R&D is shuffled (CR 8.7.2c, 8.7.3)", () => {
    const s0 = answer(match(), "search");
    const s = take(s0, SPECIAL);
    for (const v of ["corp", "runner", "spectator"] as const)
      expect(revealed(s0, s, v), v).toEqual(["Scorched Earth"]);
    expect(s.corp.hand).toContain(SPECIAL);
    expectShuffled(deckOf(s, "corp"), without(deckOf(s0, "corp"), SPECIAL));
  });
});
