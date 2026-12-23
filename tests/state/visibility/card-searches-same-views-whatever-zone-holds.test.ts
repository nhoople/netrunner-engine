/**
 * Three card searches (Executive Search Firm, Tyson Observatory, Let Them
 * Dream) ask the searching player whatever the searched zone holds, let
 * them find nothing in a deck, show the other player and a spectator the
 * same game whether the zone holds no matching card, one or several, shuffle
 * the searched deck, and reveal and place the card found. Expected values
 * come from the rules and the printed text only:
 *
 * - CR 8.7.1a: "If a player is instructed to search a hidden or secret
 *   zone, they are temporarily allowed to look at those cards until the
 *   search is complete, so long as they maintain that zone as hidden or
 *   secret as necessary to the other player."
 * - CR 8.7.2e: "If a player is searching a deck for one or more cards with
 *   specified criteria, they may choose to fail to find anything, even if
 *   one or more cards matching the criteria exist in that deck."
 * - CR 8.7.3: "Once a search through a deck is complete, whether or not any
 *   cards are found, the deck must be immediately reshuffled".
 * - CR 10.2.2a: hidden information includes "facedown cards in play or in
 *   Archives, cards in HQ or R&D, cards in the Runner's grip or stack".
 *   CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information."
 * - CR 1.21.3: "To reveal a card is to show its front face to all players".
 *
 * Cards (printed text):
 * - Executive Search Firm: "[click]: Search R&D for an executive, sysop, or
 *   character, reveal it, and add it to HQ. Shuffle R&D."
 * - Tyson Observatory: "[click], [click]: Search your stack for a piece of
 *   hardware, reveal it, and add it to your grip. Shuffle your stack."
 * - Let Them Dream: "When you score this agenda, you may search HQ, R&D, or
 *   Archives for 1 agenda and reveal it. (Shuffle R&D after searching it.)
 *   Add that agenda to HQ or the bottom of R&D."
 *
 * Form: each game is set up by legal moves (tests/helpers/game.ts). The
 * searched zone's cards that differ between games have the same ids in
 * every game (`zone-0` and on), so the games of a comparison differ only in
 * the hidden titles of those cards, at the same zone sizes (open, CR
 * 10.2.3a). Let Them Dream's agendas reach Archives facedown by the Corp's
 * discard to hand size (CR 5.5.4c). The search starts with one listed
 * action (for Let Them Dream, the Corp's choice of zone to search after the
 * score), and the views are compared there, before the searcher answers.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Side, ZoneId } from "../../../src/state/types/shared.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  score,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ZONE_IDS = [
  "zone-0",
  "zone-1",
  "zone-2",
  "zone-3",
  "zone-4",
  "zone-5",
] as const;

type Count = "none" | "one" | "several";
const COUNTS: readonly Count[] = ["none", "one", "several"];

interface SearchCase {
  /** The card and the zone searched, in words. */
  name: string;
  /** The zone searched, in words. */
  zone: string;
  /** What the search looks for, in words. */
  matching: string;
  searcher: Side;
  /** The deck searched, when the zone is a deck (CR 8.7.2e, 8.7.3). */
  deck?: Side;
  /** The searched zone's varying cards, by how many match. */
  cards: Record<Count, readonly string[]>;
  /** The card definitions that match the search. */
  matchDefs: readonly string[];
  /** The game just before the search starts, with the zone dealt. */
  before(defs: readonly string[]): GameState;
  /** The listed action that starts the search. */
  start(s: GameState): Action;
  /**
   * Whether `id` is where the printed text puts a found card. Let Them
   * Dream's two destinations are checked in their own tests below.
   */
  placed?: (s: GameState, id: string) => boolean;
}

/** One move as the match host takes it, nothing answered for either player. */
function hostStep(s: GameState, action: Action): GameState {
  const listed = legalActions(s).some(
    (a) => JSON.stringify(a) === JSON.stringify(action),
  );
  if (!listed) {
    throw new Error(
      `${JSON.stringify(action)} is not listed at ${s.timingKey}`,
    );
  }
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

function other(side: Side): Side {
  return side === "corp" ? "runner" : "corp";
}

/** Put `defs` into `zone` as `zone-0` and on, after any cards there. */
function putZoneCards(s: GameState, zone: ZoneId, defs: readonly string[]) {
  return defs.map((def, i) => putCard(s, def, zone, { id: ZONE_IDS[i] }).id);
}

/** Make `side`'s deck exactly `above` then `defs` (as `zone-0` and on), top first. */
function dealDeck(
  s: GameState,
  side: Side,
  defs: readonly string[],
  above: readonly string[] = [],
): void {
  const zone = side === "corp" ? "corp:rd" : "runner:stack";
  const top = above.map(
    (def, i) => putCard(s, def, zone, { id: `top-${i}` }).id,
  );
  setZone(s, zone, [...top, ...putZoneCards(s, zone, defs)]);
}

/** The game with the search just started, for the zone holding `count` matches. */
function searching(c: SearchCase, count: Count): GameState {
  const s = c.before(c.cards[count]);
  return hostStep(s, c.start(s));
}

/** The varying cards that match the search, by id. */
function matchIds(c: SearchCase, s: GameState): string[] {
  return ZONE_IDS.filter((id) =>
    c.matchDefs.includes(s.cards[id]?.defId ?? ""),
  );
}

/** The reveals the other player sees in `s` that are not in `from`. */
function newReveals(c: SearchCase, from: GameState, s: GameState) {
  const seen = new Set(
    getPublicView(from, other(c.searcher)).reveals.map((r) => r.seq),
  );
  return getPublicView(s, other(c.searcher)).reveals.filter(
    (r) => !seen.has(r.seq),
  );
}

/**
 * Whether the search found a matching card between `from` and `s`: a
 * matching card moved, or a new reveal names one.
 */
function foundOne(c: SearchCase, from: GameState, s: GameState): boolean {
  const moved = matchIds(c, from).some(
    (id) => from.cards[id]?.zone !== s.cards[id]?.zone,
  );
  const deck = c.deck ? s[c.deck].deck : [];
  const deckBefore = c.deck ? from[c.deck].deck : [];
  const leftDeck = matchIds(c, from).some(
    (id) => deckBefore.includes(id) && !deck.includes(id),
  );
  const revealed = newReveals(c, from, s).some((r) =>
    r.cards.some((card) => c.matchDefs.includes(card.defId)),
  );
  return moved || leftDeck || revealed;
}

/**
 * The game after each way the searcher can answer the questions the search
 * asks them, once no question of the searcher is open. `only` keeps the
 * answers through an option whose label passes it.
 */
function endings(
  c: SearchCase,
  s: GameState,
  only?: (label: string) => boolean,
  depth = 0,
): GameState[] {
  const choice = s.pendingChoice;
  if (!choice || choice.chooser !== c.searcher || depth >= 4) {
    return only ? [] : [s];
  }
  const out: GameState[] = [];
  for (const a of legalActions(s)) {
    if (a.type !== "choose_option") continue;
    const r = applyAction(s, a);
    if (!r.ok) continue;
    const label = choice.options.find((o) => o.id === a.optionId)?.label;
    out.push(
      ...(only && label !== undefined && only(label)
        ? endings(c, r.state, undefined, depth + 1)
        : endings(c, r.state, only, depth + 1)),
    );
  }
  return out;
}

/** The endings where the searcher picked a matching card by its title. */
function pickedEndings(c: SearchCase, before: GameState, s: GameState) {
  const titles = matchIds(c, before).map((id) => before.cards[id]!.title);
  return endings(c, s, (label) => titles.some((t) => label.includes(t)));
}

/**
 * The game after each way the searcher can answer the search's questions,
 * with the labels of the options taken on the way.
 */
function labeledEndings(
  c: SearchCase,
  s: GameState,
  labels: readonly string[] = [],
): Array<{ labels: readonly string[]; end: GameState }> {
  const choice = s.pendingChoice;
  if (!choice || choice.chooser !== c.searcher || labels.length >= 4) {
    return [{ labels, end: s }];
  }
  const out: Array<{ labels: readonly string[]; end: GameState }> = [];
  for (const a of legalActions(s)) {
    if (a.type !== "choose_option") continue;
    const r = applyAction(s, a);
    if (!r.ok) continue;
    const label = choice.options.find((o) => o.id === a.optionId)?.label ?? "";
    out.push(...labeledEndings(c, r.state, [...labels, label]));
  }
  return out;
}

/** The order of the varying cards still in the searched deck. */
function deckOrder(c: SearchCase, s: GameState): string[] {
  return s[c.deck!].deck.filter((id) =>
    (ZONE_IDS as readonly string[]).includes(id),
  );
}

const ESF_CASE: SearchCase = {
  name: "Executive Search Firm",
  zone: "R&D",
  matching: "executive, sysop or character",
  searcher: "corp",
  deck: "corp",
  cards: {
    none: [
      "hedge-fund",
      "ice-wall",
      "pad-campaign",
      "hedge-fund",
      "ice-wall",
      "pad-campaign",
    ],
    one: [
      "hedge-fund",
      "ice-wall",
      "jackson-howard",
      "hedge-fund",
      "ice-wall",
      "pad-campaign",
    ],
    several: [
      "hedge-fund",
      "mr-stone",
      "jackson-howard",
      "hedge-fund",
      "jackson-howard",
      "pad-campaign",
    ],
  },
  matchDefs: ["jackson-howard", "mr-stone"],
  before(defs) {
    let s = newGame({ hq: ["executive-search-firm"] });
    dealDeck(s, "corp", defs);
    s = corpInstall(s, "executive-search-firm-1", "new");
    s = rez(s, "executive-search-firm-1");
    return toCorpAction(hostStep(s, { type: "pass_window" }));
  },
  start: () => ({
    type: "use_paid_ability",
    cardId: "executive-search-firm-1",
    abilityId: "executive-search-firm-search",
  }),
  // "add it to HQ"
  placed: (s, id) => s.corp.hand.includes(id),
};

const TYSON_CASE: SearchCase = {
  name: "Tyson Observatory",
  zone: "the stack",
  matching: "piece of hardware",
  searcher: "runner",
  deck: "runner",
  cards: {
    none: [
      "sure-gamble",
      "diesel",
      "daily-casts",
      "sure-gamble",
      "diesel",
      "daily-casts",
    ],
    one: [
      "sure-gamble",
      "diesel",
      "spy-camera",
      "sure-gamble",
      "diesel",
      "daily-casts",
    ],
    several: [
      "sure-gamble",
      "akamatsu-mem-chip",
      "spy-camera",
      "sure-gamble",
      "spy-camera",
      "daily-casts",
    ],
  },
  matchDefs: ["spy-camera", "akamatsu-mem-chip"],
  before(defs) {
    let s = newGame({ grip: ["tyson-observatory"] });
    dealDeck(s, "runner", defs);
    s = toRunnerAction(s);
    s = runnerInstall(s, "tyson-observatory-1");
    return toRunnerAction(s);
  },
  start: () => ({
    type: "use_paid_ability",
    cardId: "tyson-observatory-1",
    abilityId: "tyson-search-hardware",
  }),
  // "add it to your grip"
  placed: (s, id) => s.runner.hand.includes(id),
};

type DreamZone = "HQ" | "R&D" | "Archives";

/**
 * From the Runner's action, play on passively to the Corp's next action as
 * `toCorpAction` does (each click takes a credit, the discard step is
 * taken, each window is passed),
 * answering a Corp question with a single option on the way. With
 * facedown cards in Archives the engine opens a one-option "Continue"
 * question at the Corp's turn begin, which `toCorpAction` does not answer.
 */
function toCorpActionAnswering(s: GameState): GameState {
  for (let i = 0; i < 200; i++) {
    const choice = s.pendingChoice;
    if (choice?.chooser === "corp" && choice.options.length === 1) {
      s = hostStep(s, {
        type: "choose_option",
        optionId: choice.options[0]!.id,
      });
      continue;
    }
    if (choice) return toCorpAction(s);
    if (s.activeSide === "corp" && s.timingKey === "corp.takeAction") {
      return toCorpAction(s);
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return toCorpAction(s);
    s = hostStep(s, next);
  }
  throw new Error(`the Corp's action was not reached (at ${s.timingKey})`);
}

const NO_AGENDA = ["hedge-fund", "ice-wall", "pad-campaign"] as const;

/**
 * The Corp scores Let Them Dream on its second turn, with the zone
 * `searched` holding `defs` as `zone-0` and on; the other zones hold no
 * agenda. Returns the game with the score's question open.
 *
 * - HQ: four cards put into HQ (with the Corp's default card, five: no
 *   discard to hand size).
 * - R&D: R&D made a filler card (drawn on turn 2) above the varying cards.
 * - Archives: four filler cards then the varying ones put into HQ; the
 *   Corp's discard to hand size at the end of turn 1 discards the cards
 *   last added (tests/helpers/game.ts), the varying ones, facedown.
 */
function scoredDream(searched: DreamZone, defs: readonly string[]): GameState {
  let s = newGame({ hq: ["let-them-dream"] });
  if (searched === "HQ") {
    putZoneCards(s, "corp:hq", defs);
  } else if (searched === "R&D") {
    dealDeck(s, "corp", defs, ["hedge-fund"]);
  } else {
    [...NO_AGENDA, "hedge-fund"].forEach((def, i) =>
      putCard(s, def, "corp:hq", { id: `filler-${i}` }),
    );
    putZoneCards(s, "corp:hq", defs);
  }
  if (searched !== "R&D") {
    // R&D without an agenda, the same in every game; the top card is
    // drawn on turn 2.
    dealDeck(s, "corp", [], [...NO_AGENDA, "hedge-fund"]);
  }
  s = corpInstall(s, "let-them-dream-1", "new");
  s = advance(s, "let-them-dream-1");
  s = advance(s, "let-them-dream-1");
  s = toCorpActionAnswering(endTurn(s));
  s = advance(s, "let-them-dream-1");
  s = advance(s, "let-them-dream-1");
  return score(s, "let-them-dream-1");
}

const ZONE_LABEL: Record<DreamZone, RegExp> = {
  HQ: /\bHQ\b/,
  "R&D": /\bR&?D\b/,
  Archives: /archives/i,
};

/** The Corp's answer to the score's question that searches `zone`. */
function searchZoneAction(s: GameState, zone: DreamZone): Action {
  const option = s.pendingChoice?.options.find(
    (o) => ZONE_LABEL[zone].test(o.label) && !/decline/i.test(o.label),
  );
  if (!option) throw new Error(`no option to search ${zone} was offered`);
  return { type: "choose_option", optionId: option.id };
}

function dreamCase(zone: DreamZone): SearchCase {
  const cards: Record<Count, readonly string[]> =
    zone === "HQ" || zone === "Archives"
      ? {
          none: ["hedge-fund", "ice-wall", "enigma"],
          one: ["hedge-fund", "hostile-takeover", "enigma"],
          several: [
            "priority-requisition",
            "hostile-takeover",
            "hostile-takeover",
          ],
        }
      : {
          none: [
            "hedge-fund",
            "ice-wall",
            "pad-campaign",
            "hedge-fund",
            "ice-wall",
            "pad-campaign",
          ],
          one: [
            "hedge-fund",
            "ice-wall",
            "hostile-takeover",
            "hedge-fund",
            "ice-wall",
            "pad-campaign",
          ],
          several: [
            "hedge-fund",
            "priority-requisition",
            "hostile-takeover",
            "hedge-fund",
            "hostile-takeover",
            "pad-campaign",
          ],
        };
  return {
    name: `Let Them Dream searching ${zone}`,
    zone,
    matching: "agenda",
    searcher: "corp",
    ...(zone === "R&D" ? { deck: "corp" as const } : {}),
    cards,
    matchDefs: ["hostile-takeover", "priority-requisition"],
    before: (defs) => scoredDream(zone, defs),
    start: (s) => searchZoneAction(s, zone),
  };
}

const CASES: readonly SearchCase[] = [
  ESF_CASE,
  TYSON_CASE,
  dreamCase("HQ"),
  dreamCase("R&D"),
  dreamCase("Archives"),
];

const SEAT_NAME: Record<Side, string> = { corp: "Corp", runner: "Runner" };

describe.each(CASES)("$name", (c) => {
  const who = SEAT_NAME[c.searcher];
  const otherSeat = SEAT_NAME[other(c.searcher)];
  const viewers: readonly Viewer[] = [other(c.searcher), "spectator"];

  it(`the ${who} is asked what to find whether ${c.zone} holds no ${c.matching}, one, or several (CR 8.7.1a, 10.2.2a)`, () => {
    for (const count of COUNTS) {
      expect(searching(c, count).pendingChoice?.chooser, count).toBe(
        c.searcher,
      );
    }
  });

  it(`while the ${who} searches, the ${otherSeat}'s and a spectator's views are the same whether ${c.zone} holds no ${c.matching}, one, or several (CR 10.2.2a, 10.2.2b)`, () => {
    const none = searching(c, "none");
    for (const count of ["one", "several"] as const) {
      const s = searching(c, count);
      for (const viewer of viewers) {
        expect(getPublicView(s, viewer), `${viewer}, ${count}`).toEqual(
          getPublicView(none, viewer),
        );
      }
    }
  });

  it(`while the ${who} searches, their own view lists each ${c.matching} in ${c.zone}, with one or several there (CR 8.7.1a)`, () => {
    for (const count of ["one", "several"] as const) {
      const before = c.before(c.cards[count]);
      const s = hostStep(before, c.start(before));
      const labels =
        getPublicView(s, c.searcher).pendingChoice?.options.map(
          (o) => o.label,
        ) ?? [];
      const titles = matchIds(c, before).map((id) => before.cards[id]!.title);
      for (const title of new Set(titles)) {
        const copies = titles.filter((t) => t === title).length;
        expect(
          labels.filter((l) => l.includes(title)).length,
          `${count}: options naming ${title}`,
        ).toBeGreaterThanOrEqual(copies);
      }
    }
  });

  if (c.deck) {
    it(`the ${who} may find nothing even when ${c.zone} holds one or several of them (CR 8.7.2e)`, () => {
      for (const count of ["one", "several"] as const) {
        const before = c.before(c.cards[count]);
        const s = hostStep(before, c.start(before));
        const found = endings(c, s).map((end) =>
          foundOne(c, before, end) ? "found" : "nothing",
        );
        expect(found, count).toContain("nothing");
      }
    });

    it(`${c.zone} is shuffled after the search when it holds nothing to find (CR 8.7.3)`, () => {
      const before = c.before(c.cards.none);
      const s = hostStep(before, c.start(before));
      const ends = endings(c, s);
      expect(ends.length).toBeGreaterThan(0);
      for (const end of ends) {
        expect(deckOrder(c, end)).not.toEqual(deckOrder(c, before));
      }
    });

    it(`${c.zone} is shuffled after the search when the ${who} finds a card (CR 8.7.3)`, () => {
      const before = c.before(c.cards.several);
      const s = hostStep(before, c.start(before));
      const ends = pickedEndings(c, before, s);
      expect(ends.length).toBeGreaterThan(0);
      for (const end of ends) {
        const left = deckOrder(c, before).filter((id) =>
          deckOrder(c, end).includes(id),
        );
        expect(deckOrder(c, end)).not.toEqual(left);
      }
    });
  }

  it(`the card the ${who} finds is revealed to the ${otherSeat} (CR 1.21.3)`, () => {
    const before = c.before(c.cards.several);
    const s = hostStep(before, c.start(before));
    const ends = pickedEndings(c, before, s);
    expect(ends.length).toBeGreaterThan(0);
    for (const end of ends) {
      const revealed = newReveals(c, before, end).flatMap((r) =>
        r.cards.filter((card) => c.matchDefs.includes(card.defId)),
      );
      expect(revealed.length, "a reveal names the card found").toBe(1);
    }
  });

  const placed = c.placed;
  if (placed) {
    it(`the card the ${who} finds goes where the card says`, () => {
      const before = c.before(c.cards.several);
      const s = hostStep(before, c.start(before));
      const ends = pickedEndings(c, before, s);
      expect(ends.length).toBeGreaterThan(0);
      for (const end of ends) {
        const moved = matchIds(c, before).filter(
          (id) => end.cards[id]!.zone !== before.cards[id]!.zone,
        );
        expect(moved.length, "one matching card moved").toBe(1);
        expect(placed(end, moved[0]!), "it is where the text puts it").toBe(
          true,
        );
      }
    });
  }

  it(`control: ${c.zone} holds the same number of cards in every game compared, its size being open (CR 10.2.3a)`, () => {
    const sizes = COUNTS.map((count) => {
      const s = c.before(c.cards[count]);
      return ZONE_IDS.filter((id) => s.cards[id]).map(
        (id) => s.cards[id]!.zone,
      );
    });
    expect(sizes[1]).toEqual(sizes[0]);
    expect(sizes[2]).toEqual(sizes[0]);
  });
});

describe("Let Them Dream: the Corp's choice when the agenda is scored", () => {
  const ZONES: readonly DreamZone[] = ["HQ", "R&D", "Archives"];

  it('control: the Corp may search HQ, R&D or Archives, or decline ("you may search"), whatever they hold (CR 8.7.4)', () => {
    for (const zone of ZONES) {
      for (const count of COUNTS) {
        const c = dreamCase(zone);
        const s = c.before(c.cards[count]);
        expect(s.pendingChoice?.chooser, `${zone}, ${count}`).toBe("corp");
        const labels = s.pendingChoice!.options.map((o) => o.label);
        for (const z of ZONES) {
          expect(
            labels.some((l) => ZONE_LABEL[z].test(l) && !/decline/i.test(l)),
            `${zone}, ${count}: search ${z} offered`,
          ).toBe(true);
        }
        expect(
          labels.some((l) => /decline|don't|do not|no search/i.test(l)),
          `${zone}, ${count}: decline offered`,
        ).toBe(true);
      }
    }
  });

  it("control: the Runner's and a spectator's views of that choice are the same whatever HQ, R&D and Archives hold (CR 10.2.2a)", () => {
    for (const zone of ZONES) {
      const c = dreamCase(zone);
      const none = c.before(c.cards.none);
      for (const count of ["one", "several"] as const) {
        const s = c.before(c.cards[count]);
        for (const viewer of ["runner", "spectator"] as const) {
          expect(
            getPublicView(s, viewer),
            `${zone}, ${viewer}, ${count}`,
          ).toEqual(getPublicView(none, viewer));
        }
      }
    }
  });

  for (const zone of ZONES) {
    it(`the agenda found in ${zone} is revealed and goes to HQ or to the bottom of R&D, as the Corp chooses (printed text, CR 1.21.3)`, () => {
      const c = dreamCase(zone);
      const before = c.before(c.cards.several);
      const s = hostStep(before, c.start(before));
      const titles = matchIds(c, before).map((id) => before.cards[id]!.title);
      const picks = labeledEndings(c, s).filter(({ labels }) =>
        labels.some((l) => titles.some((t) => l.includes(t))),
      );
      const toBottom = picks.filter(({ labels }) =>
        labels.some((l) => /bottom/i.test(l)),
      );
      const toHq = picks.filter(
        ({ labels }) =>
          !labels.some((l) => /bottom/i.test(l)) &&
          labels.some((l) => /\bHQ\b/.test(l)),
      );
      expect(
        toBottom.length,
        "an answer puts it at the bottom of R&D",
      ).toBeGreaterThan(0);
      expect(toHq.length, "an answer adds it to HQ").toBeGreaterThan(0);
      const revealedDef = (end: GameState) => {
        const defs = newReveals(c, before, end).flatMap((r) =>
          r.cards
            .filter((card) => c.matchDefs.includes(card.defId))
            .map((card) => card.defId),
        );
        expect(defs.length, "a reveal names the agenda found").toBe(1);
        return defs[0];
      };
      for (const { end } of toHq) {
        const def = revealedDef(end);
        expect(
          matchIds(c, before).some(
            (id) => end.cards[id]!.defId === def && end.corp.hand.includes(id),
          ),
          "the agenda revealed is in HQ",
        ).toBe(true);
      }
      for (const { end } of toBottom) {
        const def = revealedDef(end);
        const bottom = end.corp.deck.at(-1) ?? "";
        expect(
          `${end.cards[bottom]?.defId} ${matchIds(c, before).includes(bottom)}`,
          "the bottom card of R&D is the agenda revealed",
        ).toBe(`${def} true`);
      }
    });
  }

  it("control: the agendas discarded to Archives are facedown, out of the Runner's view (CR 10.2.2a)", () => {
    const c = dreamCase("Archives");
    const s = c.before(c.cards.several);
    for (const id of ZONE_IDS.slice(0, 3)) {
      expect(s.cards[id]?.zone, id).toBe("corp:archives");
    }
    const faceup = getPublicView(s, "runner").opponent.discardPileFaceup;
    for (const id of ZONE_IDS.slice(0, 3)) expect(faceup).not.toContain(id);
  });
});
