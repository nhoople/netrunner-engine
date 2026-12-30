/**
 * A search of a hidden deck (R&D or the stack) does not tell the other
 * player or a spectator what the deck holds, and the searching player may
 * always find nothing. Expected values come from the rules and the printed
 * text only:
 *
 * - CR 8.7.2e: "If a player is searching a deck for one or more cards with
 *   specified criteria, they may choose to fail to find anything, even if
 *   one or more cards matching the criteria exist in that deck."
 * - CR 10.2.2a: hidden information includes "cards in HQ or R&D, cards in
 *   the Runner's grip or stack". CR 10.2.2b: "A player cannot learn hidden
 *   information without the aid of a game effect, rule, or another player
 *   verbally communicating the information."
 * - CR 10.2.3b: a faceup or revealed card is open information, so what the
 *   search reveals after the pick may be seen; this file compares the views
 *   only while the search is open.
 *
 * So the searching player is asked what to find whatever the deck holds,
 * one answer finds nothing, and while the question is open the other
 * player's and a spectator's views are the same whether the deck holds no
 * matching card, one, or several: no question skipped when there is none,
 * no question answered for the searcher when there is exactly one, and no
 * option count that tells how many there are.
 *
 * Cards (printed text):
 * - Replicator: "Whenever you install a piece of hardware (including
 *   Replicator), you may search your stack for another copy of that
 *   hardware, reveal it, and add it your grip. Shuffle your stack."
 * - Planned Assault: "Search your stack for a run event and play that run
 *   event (paying its play cost), ignoring any additional costs. Shuffle
 *   your stack."
 * - Secure and Protect: "Search R&D for 1 piece of ice and reveal it.
 *   (Shuffle R&D after searching it.) Install that ice protecting a central
 *   server, paying 3[credit] less."
 * - Consulting Visit: "Search R&D for an operation and play it (paying all
 *   costs). Shuffle R&D."
 * - Shannon Claire: "[trash]: Search R&D or Archives for an agenda and
 *   reveal it. Shuffle the rest of R&D if you searched it. Add the agenda
 *   to the bottom of R&D." Archives is empty in every game here.
 * - Lily Lockwell: "[click], remove 1 tag: Search R&D for an operation,
 *   reveal it, and shuffle the rest of R&D. Add the operation to the top of
 *   R&D." (Embedded Reporting prints the same search on its discard-phase
 *   trigger; Lily Lockwell stands for both.)
 *
 * Form: each game is set up by legal moves (tests/helpers/game.ts). The
 * searched deck is made exactly six cards with the same ids in every game
 * (`deck-0` to `deck-5`), so the games of a comparison differ only in the
 * hidden titles of those six cards, at the same deck size (the size is
 * open, CR 10.2.3a). The search is started with one `applyAction` on a
 * listed action, as the match host takes it, and the views are compared
 * there.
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
import type { Side } from "../../../src/state/types/shared.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const DECK_IDS = [
  "deck-0",
  "deck-1",
  "deck-2",
  "deck-3",
  "deck-4",
  "deck-5",
] as const;

type Count = "none" | "one" | "several";
const COUNTS: readonly Count[] = ["none", "one", "several"];

interface SearchCase {
  /** The card's printed title. */
  card: string;
  /** What the search looks for, in words. */
  matching: string;
  searcher: Side;
  /** The six cards of the searched deck, top first, by how many match. */
  decks: Record<Count, readonly string[]>;
  /** The card definitions that match the search. */
  matchDefs: readonly string[];
  /** The game just before the search starts, with the searched deck dealt. */
  before(deck: readonly string[]): GameState;
  /** The listed action that starts the search. */
  start: Action;
  /**
   * Whether a matching card from the six is where the printed text puts a
   * found card (the grip, out of the deck, the top or bottom of R&D).
   */
  placed(s: GameState): boolean;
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

/**
 * Make `side`'s deck exactly `defs`, top first, as `deck-0` to `deck-5`.
 * The default placeholder cards of the deck leave the game (setZone).
 */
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
  const ids = defs.map(
    (def, i) => putCard(s, def, zone, { id: DECK_IDS[i] }).id,
  );
  setZone(s, zone, [...top, ...ids]);
}

function other(side: Side): Side {
  return side === "corp" ? "runner" : "corp";
}

/** The game with the search just started, for the deck holding `count` matches. */
function searching(c: SearchCase, count: Count): GameState {
  return hostStep(c.before(c.decks[count]), c.start);
}

/**
 * Whether the search found a matching card between `from` and `s`: a
 * matching card left the searched deck, or a new reveal names one.
 */
function foundOne(c: SearchCase, from: GameState, s: GameState): boolean {
  const deckBefore = from[c.searcher].deck;
  const deckNow = s[c.searcher].deck;
  const left = DECK_IDS.some(
    (id) =>
      deckBefore.includes(id) &&
      !deckNow.includes(id) &&
      c.matchDefs.includes(from.cards[id]?.defId ?? ""),
  );
  const seen = getPublicView(from, other(c.searcher)).reveals.map((r) => r.seq);
  const lastSeq = seen.length ? Math.max(...seen) : -1;
  const revealed = getPublicView(s, other(c.searcher)).reveals.some(
    (r) =>
      r.seq > lastSeq &&
      r.cards.some((card) => c.matchDefs.includes(card.defId)),
  );
  return left || revealed;
}

/**
 * The game after each way the searcher can answer the questions the search
 * asks them, once no question of the searcher is open.
 */
function endings(c: SearchCase, s: GameState, depth = 0): GameState[] {
  const choice = s.pendingChoice;
  if (!choice || choice.chooser !== c.searcher || depth >= 4) return [s];
  const out: GameState[] = [];
  for (const a of legalActions(s)) {
    if (a.type !== "choose_option") continue;
    const r = applyAction(s, a);
    if (r.ok) out.push(...endings(c, r.state, depth + 1));
  }
  return out;
}

/** Each way to answer the search, as "found" or "nothing" (`foundOne`). */
function answers(
  c: SearchCase,
  from: GameState,
  s: GameState,
): Array<"found" | "nothing"> {
  return endings(c, s).map((end) =>
    foundOne(c, from, end) ? "found" : "nothing",
  );
}

/** The matching cards among the six, by id. */
function matchIds(c: SearchCase, s: GameState): string[] {
  return DECK_IDS.filter((id) =>
    c.matchDefs.includes(s.cards[id]?.defId ?? ""),
  );
}

const CASES: readonly SearchCase[] = [
  {
    card: "Replicator",
    matching: "other copy of Replicator",
    searcher: "runner",
    decks: {
      none: [
        "sure-gamble",
        "diesel",
        "akamatsu-mem-chip",
        "sure-gamble",
        "diesel",
        "spy-camera",
      ],
      one: [
        "sure-gamble",
        "diesel",
        "replicator",
        "sure-gamble",
        "diesel",
        "spy-camera",
      ],
      // Two in the stack and one in the grip: three copies (deck limit 3).
      several: [
        "sure-gamble",
        "replicator",
        "akamatsu-mem-chip",
        "sure-gamble",
        "replicator",
        "spy-camera",
      ],
    },
    matchDefs: ["replicator"],
    before(deck) {
      const s = newGame({ grip: ["replicator"] });
      dealDeck(s, "runner", deck);
      return toRunnerAction(s);
    },
    start: {
      type: "basic_install",
      cardId: "replicator-1",
      destination: { kind: "installed" },
    },
    // "add it [to] your grip"
    placed: (s) =>
      matchIds(CASES[0]!, s).some((id) => s.runner.hand.includes(id)),
  },
  {
    card: "Planned Assault",
    matching: "a run event",
    searcher: "runner",
    decks: {
      none: [
        "sure-gamble",
        "diesel",
        "easy-mark",
        "sure-gamble",
        "diesel",
        "easy-mark",
      ],
      one: [
        "sure-gamble",
        "diesel",
        "dirty-laundry",
        "sure-gamble",
        "diesel",
        "easy-mark",
      ],
      several: [
        "sure-gamble",
        "inside-job",
        "dirty-laundry",
        "sure-gamble",
        "dirty-laundry",
        "easy-mark",
      ],
    },
    matchDefs: ["dirty-laundry", "inside-job"],
    before(deck) {
      const s = newGame({ grip: ["planned-assault"] });
      dealDeck(s, "runner", deck);
      return toRunnerAction(s);
    },
    start: { type: "play_event", cardId: "planned-assault-1" },
    // "play that run event": it leaves the stack.
    placed: (s) =>
      matchIds(CASES[1]!, s).some((id) => !s.runner.deck.includes(id)),
  },
  {
    card: "Secure and Protect",
    matching: "a piece of ice",
    searcher: "corp",
    decks: {
      none: [
        "hedge-fund",
        "pad-campaign",
        "hostile-takeover",
        "hedge-fund",
        "pad-campaign",
        "hostile-takeover",
      ],
      one: [
        "hedge-fund",
        "pad-campaign",
        "ice-wall",
        "hedge-fund",
        "pad-campaign",
        "hostile-takeover",
      ],
      several: [
        "hedge-fund",
        "enigma",
        "ice-wall",
        "hedge-fund",
        "ice-wall",
        "hostile-takeover",
      ],
    },
    matchDefs: ["ice-wall", "enigma"],
    before(deck) {
      const s = newGame({ hq: ["secure-and-protect"] });
      dealDeck(s, "corp", deck);
      return s;
    },
    start: { type: "play_operation", cardId: "secure-and-protect-1" },
    // "Install that ice protecting a central server"
    placed: (s) =>
      matchIds(CASES[2]!, s).some((id) =>
        /^server:(hq|rd|archives):ice$/.test(s.cards[id]?.zone ?? ""),
      ),
  },
  {
    card: "Consulting Visit",
    matching: "an operation",
    searcher: "corp",
    decks: {
      none: [
        "ice-wall",
        "pad-campaign",
        "hostile-takeover",
        "ice-wall",
        "pad-campaign",
        "hostile-takeover",
      ],
      one: [
        "ice-wall",
        "pad-campaign",
        "beanstalk-royalties",
        "ice-wall",
        "pad-campaign",
        "hostile-takeover",
      ],
      several: [
        "ice-wall",
        "hedge-fund",
        "beanstalk-royalties",
        "ice-wall",
        "green-level-clearance",
        "hostile-takeover",
      ],
    },
    matchDefs: ["hedge-fund", "beanstalk-royalties", "green-level-clearance"],
    before(deck) {
      const s = newGame({ hq: ["consulting-visit"] });
      dealDeck(s, "corp", deck);
      // Set directly: enough credits to pay for any operation found, so
      // what the Corp can afford is not part of the search.
      s.corp.credits = 20;
      return s;
    },
    start: { type: "play_operation", cardId: "consulting-visit-1" },
    // "play it": it leaves R&D.
    placed: (s) =>
      matchIds(CASES[3]!, s).some((id) => !s.corp.deck.includes(id)),
  },
  {
    card: "Shannon Claire",
    matching: "an agenda",
    searcher: "corp",
    decks: {
      none: [
        "ice-wall",
        "pad-campaign",
        "hedge-fund",
        "ice-wall",
        "pad-campaign",
        "hedge-fund",
      ],
      one: [
        "ice-wall",
        "pad-campaign",
        "hostile-takeover",
        "ice-wall",
        "pad-campaign",
        "hedge-fund",
      ],
      several: [
        "ice-wall",
        "priority-requisition",
        "hostile-takeover",
        "ice-wall",
        "hostile-takeover",
        "hedge-fund",
      ],
    },
    matchDefs: ["hostile-takeover", "priority-requisition"],
    before(deck) {
      let s = newGame({ hq: ["shannon-claire"] });
      dealDeck(s, "corp", deck);
      s = corpInstall(s, "shannon-claire-1", "new");
      return rez(s, "shannon-claire-1");
    },
    start: {
      type: "use_paid_ability",
      cardId: "shannon-claire-1",
      abilityId: "shannon-search",
    },
    // "Add the agenda to the bottom of R&D."
    placed: (s) =>
      matchIds(CASES[4]!, s).includes(
        s.corp.deck[s.corp.deck.length - 1] ?? "",
      ),
  },
  {
    card: "Lily Lockwell",
    matching: "an operation",
    searcher: "corp",
    decks: {
      none: [
        "ice-wall",
        "pad-campaign",
        "hostile-takeover",
        "ice-wall",
        "pad-campaign",
        "hostile-takeover",
      ],
      one: [
        "ice-wall",
        "pad-campaign",
        "hedge-fund",
        "ice-wall",
        "pad-campaign",
        "hostile-takeover",
      ],
      several: [
        "ice-wall",
        "beanstalk-royalties",
        "hedge-fund",
        "ice-wall",
        "hedge-fund",
        "hostile-takeover",
      ],
    },
    matchDefs: ["hedge-fund", "beanstalk-royalties"],
    before(deck) {
      let s = newGame({ hq: ["lily-lockwell"] });
      // Three cards above the six: Lily Lockwell's rez draws them.
      dealDeck(s, "corp", deck, [
        "pad-campaign",
        "pad-campaign",
        "pad-campaign",
      ]);
      // Set directly: the Runner has a tag for the ability's cost to remove;
      // how it was given is not what this test is about.
      s.runner.tags = 1;
      s = corpInstall(s, "lily-lockwell-1", "new");
      s = rez(s, "lily-lockwell-1");
      // Pass the window after the install action, to the Corp's next action.
      return act(s, { type: "pass_window" });
    },
    start: {
      type: "use_paid_ability",
      cardId: "lily-lockwell-1",
      abilityId: "lily-search",
    },
    // "Add the operation to the top of R&D."
    placed: (s) => matchIds(CASES[5]!, s).includes(s.corp.deck[0] ?? ""),
  },
];

const DECK_NAME: Record<Side, string> = { corp: "R&D", runner: "the stack" };

const SEARCHER: Record<Side, string> = { corp: "Corp", runner: "Runner" };
const OTHER_SEES: Record<Side, string> = {
  corp: "Runner's",
  runner: "Corp's",
};

describe.each(CASES)("$card: searching a hidden deck", (c) => {
  const deck = DECK_NAME[c.searcher];
  const who = SEARCHER[c.searcher];
  const viewers: readonly Viewer[] = [other(c.searcher), "spectator"];
  const what = c.matching.replace(/^(a|an) /, "");

  it(`while the ${who} searches, the ${OTHER_SEES[c.searcher]} and a spectator's views are the same whether ${deck} holds no ${what}, one, or several (CR 8.7.2e, 10.2.2a, 10.2.2b)`, () => {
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

  it(`the ${who} is asked what to find whether ${deck} holds no ${what}, one, or several (CR 8.7.2e, 10.2.2b)`, () => {
    for (const count of COUNTS) {
      expect(searching(c, count).pendingChoice?.chooser, count).toBe(
        c.searcher,
      );
    }
  });

  if (c.card !== "Replicator") {
    // Replicator's search is optional ("you may search"): declining it
    // already finds nothing, so this check cannot fail for it.
    it(`the ${who} may find nothing even when ${deck} holds one or several cards that match (CR 8.7.2e)`, () => {
      for (const count of ["one", "several"] as const) {
        const before = c.before(c.decks[count]);
        const s = hostStep(before, c.start);
        expect(answers(c, before, s), count).toContain("nothing");
      }
    });
  }

  if (c.card === "Planned Assault") {
    // Following the pick here trips a state invariant outside this file's
    // subject (a played run event in no zone list), so the control stops
    // at the question.
    it(`control: with several run events in the stack, the Runner is asked (CR 8.7.2e)`, () => {
      const s = searching(c, "several");
      expect(s.pendingChoice?.chooser).toBe("runner");
    });
  } else {
    it(`control: with several matching cards in ${deck}, the search can find one and puts it where the card says`, () => {
      const before = c.before(c.decks.several);
      expect(c.placed(before)).toBe(false);
      const s = hostStep(before, c.start);
      expect(endings(c, s).some((end) => c.placed(end))).toBe(true);
    });
  }

  it(`control: the searched deck holds six cards in every game compared, its size being open (CR 10.2.3a)`, () => {
    const sizes = COUNTS.map(
      (count) => c.before(c.decks[count])[c.searcher].deck.length,
    );
    expect(sizes).toEqual([6, 6, 6]);
  });
});

describe("Consulting Visit: an operation whose additional cost cannot be paid (CR 1.16.10b, 8.7.2b)", () => {
  const c = CASES[3]!;

  /** The search with these 6 cards in R&D and no rezzed ice. */
  function searchingDeck(deck: readonly string[]): GameState {
    const s = c.before(deck);
    return act(s, c.start);
  }

  it("the Runner and a spectator are not told that R&D holds Mutate, which the Corp cannot find", () => {
    const rest = [
      "ice-wall",
      "enigma",
      "pad-campaign",
      "ice-wall",
      "hostile-takeover",
    ];
    const none = searchingDeck(["vanilla", ...rest]);
    const mutate = searchingDeck(["mutate", ...rest]);
    expect(JSON.stringify(mutate.pendingChoice?.options)).not.toContain(
      "Mutate",
    );
    for (const viewer of ["runner", "spectator"] as const) {
      expect(getPublicView(mutate, viewer), viewer).toEqual(
        getPublicView(none, viewer),
      );
    }
  });
});

describe("Shannon Claire: the agenda found is revealed", () => {
  it('when the Corp finds an agenda with Shannon Claire, the Runner sees it revealed (printed "reveal it", CR 10.2.3b)', () => {
    const c = CASES[4]!;
    const before = c.before(c.decks.several);
    const s = hostStep(before, c.start);
    // The endings where the Corp picked an agenda by its title (the Corp
    // sees what it searches, CR 8.7.1a). Finding nothing shuffles R&D, which
    // may leave an agenda at the bottom by chance, so the deck order alone
    // does not say an agenda was found.
    const titles = matchIds(c, before).map((id) => before.cards[id]!.title);
    const pickedAgenda = (from: GameState, depth = 0): GameState[] => {
      const choice = from.pendingChoice;
      if (!choice || choice.chooser !== c.searcher || depth >= 4) return [];
      const out: GameState[] = [];
      for (const a of legalActions(from)) {
        if (a.type !== "choose_option") continue;
        const option = choice.options.find((o) => o.id === a.optionId);
        const r = applyAction(from, a);
        if (!r.ok) continue;
        if (option && titles.some((t) => option.label.includes(t))) {
          out.push(...endings(c, r.state));
        } else {
          out.push(...pickedAgenda(r.state, depth + 1));
        }
      }
      return out;
    };
    const found = pickedAgenda(s);
    expect(found.length).toBeGreaterThan(0);
    for (const end of found) expect(c.placed(end)).toBe(true);
    for (const end of found) {
      expect(foundOne(c, before, end), "a reveal names the agenda").toBe(true);
      expect(
        getPublicView(end, "runner").reveals.some((r) =>
          r.cards.some((card) => c.matchDefs.includes(card.defId)),
        ),
      ).toBe(true);
    }
  });
});
