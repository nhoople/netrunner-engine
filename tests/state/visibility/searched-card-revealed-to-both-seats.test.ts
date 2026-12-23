/**
 * A card a search says to reveal is shown to both players and a spectator,
 * and nothing else of the hidden zone is; a facedown card in Archives stays
 * hidden while the Corp searches Archives; and Raman Rai reveals the drawn
 * card even when Archives holds no card to swap it with. Expected values
 * come from the rules and the printed text only:
 *
 * - CR 1.21.3: "To reveal a card is to show its front face to all players,
 *   then return it to its previous state." CR 10.2.3b: "Open information
 *   cannot be hidden from an opponent."
 * - CR 10.2.2a: hidden information includes "facedown cards in play or in
 *   Archives, cards in HQ or R&D, cards in the Runner's grip or stack".
 *   CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information."
 * - CR 1.2.4: "If an instruction does not include the words "if able," as
 *   much of that instruction as possible is carried out. Any parts of the
 *   instruction that are not possible to carry out are ignored."
 *
 * Cards (printed text):
 * - Djinn: "[click], 1[credit]: Search your stack for a virus program,
 *   reveal it, and add it to your grip. Shuffle your stack."
 * - Meeting of Minds: "Choose connection or virtual. You may search your
 *   stack for 1 resource with the chosen subtype and reveal it. Add that
 *   card to your grip."
 * - Replicator: "Whenever you install a piece of hardware (including
 *   Replicator), you may search your stack for another copy of that
 *   hardware, reveal it, and add it your grip. Shuffle your stack."
 * - Lily Lockwell: "[click], remove 1 tag: Search R&D for an operation,
 *   reveal it, and shuffle the rest of R&D. Add the operation to the top
 *   of R&D."
 * - Shannon Claire: "[trash]: Search R&D or Archives for an agenda and
 *   reveal it. Shuffle the rest of R&D if you searched it. Add the agenda
 *   to the bottom of R&D."
 * - Raman Rai: "Once per turn → When you draw a card, you may lose
 *   [click]. If you do, reveal that card and 1 card in Archives of the same
 *   type. Swap those cards."
 *
 * Form: each game is set up by legal moves (tests/helpers/game.ts); the
 * search or the draw is taken with one listed action at a time, as the
 * match host takes it.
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
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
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

/** Answer the open choice with the option whose label passes `pick`. */
function answer(s: GameState, pick: (label: string) => boolean): GameState {
  const option = s.pendingChoice?.options.find((o) => pick(o.label));
  if (!option) {
    throw new Error(
      `no such option at ${s.timingKey}: ${JSON.stringify(
        s.pendingChoice?.options.map((o) => o.label),
      )}`,
    );
  }
  return hostStep(s, { type: "choose_option", optionId: option.id });
}

function other(side: Side): Side {
  return side === "corp" ? "runner" : "corp";
}

/** Make `side`'s deck exactly `defs` (as `deck-0` and on), top first. */
function dealDeck(s: GameState, side: Side, defs: readonly string[]): void {
  const zone = side === "corp" ? "corp:rd" : "runner:stack";
  const ids = defs.map(
    (def, i) => putCard(s, def, zone, { id: `deck-${i}` }).id,
  );
  setZone(s, zone, ids);
}

/** The reveals `viewer` sees in `s` that it did not see in `from`. */
function newReveals(from: GameState, s: GameState, viewer: Viewer) {
  const seen = new Set(getPublicView(from, viewer).reveals.map((r) => r.seq));
  return getPublicView(s, viewer).reveals.filter((r) => !seen.has(r.seq));
}

/** Whether `view` names the card definition anywhere (its id or title). */
function names(view: PublicView, def: { defId: string; title: string }) {
  const text = JSON.stringify(view);
  return text.includes(def.defId) || text.includes(def.title);
}

interface RevealCase {
  card: string;
  searcher: Side;
  /** The card definition the search finds. */
  found: { defId: string; title: string };
  /** A card in the searcher's hand the other player never sees. */
  secret: { defId: string; title: string };
  /** The game just before the search starts. */
  before(): GameState;
  /** The game with the found card picked, from `before()`. */
  find(s: GameState): GameState;
  /** Whether the found card is where the printed text puts it. */
  took(s: GameState): boolean;
}

const SECRET_RUNNER = { defId: "inside-job", title: "Inside Job" };
const SECRET_CORP = {
  defId: "priority-requisition",
  title: "Priority Requisition",
};

/** Credits enough for each cost on the way; how the player came by them is not what the test is about. */
const PLENTY = 15;

const REVEAL_CASES: readonly RevealCase[] = [
  {
    card: "Djinn",
    searcher: "runner",
    found: { defId: "imp", title: "Imp" },
    secret: SECRET_RUNNER,
    before() {
      let s = newGame({ grip: ["djinn", "inside-job"] });
      dealDeck(s, "runner", [
        "corroder",
        "imp",
        "corroder",
        "sure-gamble",
        "diesel",
      ]);
      s = toRunnerAction(s);
      // Set directly: credits for Djinn's install and its ability.
      s.runner.credits = PLENTY;
      s = runnerInstall(s, "djinn-1");
      return toRunnerAction(s);
    },
    find(s) {
      s = hostStep(s, {
        type: "use_paid_ability",
        cardId: "djinn-1",
        abilityId: legalAbility(s, "djinn-1"),
      });
      return answer(s, (l) => l.includes("Imp"));
    },
    // "add it to your grip"
    took: (s) => s.runner.hand.includes("deck-1"),
  },
  {
    card: "Meeting of Minds",
    searcher: "runner",
    found: { defId: "kati-jones", title: "Kati Jones" },
    secret: SECRET_RUNNER,
    before() {
      let s = newGame({ grip: ["meeting-of-minds", "inside-job"] });
      dealDeck(s, "runner", [
        "daily-casts",
        "kati-jones",
        "daily-casts",
        "sure-gamble",
        "diesel",
      ]);
      s = toRunnerAction(s);
      // Set directly: credits for the play cost (4).
      s.runner.credits = PLENTY;
      return s;
    },
    find(s) {
      s = hostStep(s, { type: "play_event", cardId: "meeting-of-minds-1" });
      s = answer(s, (l) => /connection/i.test(l));
      for (let i = 0; i < 3 && s.pendingChoice?.chooser === "runner"; i++) {
        const named = s.pendingChoice.options.some((o) =>
          o.label.includes("Kati Jones"),
        );
        if (named) return answer(s, (l) => l.includes("Kati Jones"));
        // A question before the pick (whether to search): search.
        s = answer(s, (l) => !/decline|no|skip|don't/i.test(l));
      }
      throw new Error("Kati Jones was not offered");
    },
    // "Add that card to your grip."
    took: (s) => s.runner.hand.includes("deck-1"),
  },
  {
    card: "Replicator",
    searcher: "runner",
    found: { defId: "replicator", title: "Replicator" },
    secret: SECRET_RUNNER,
    before() {
      const s = newGame({ grip: ["replicator", "inside-job"] });
      dealDeck(s, "runner", [
        "sure-gamble",
        "replicator",
        "diesel",
        "sure-gamble",
        "diesel",
      ]);
      return toRunnerAction(s);
    },
    find(s) {
      s = hostStep(s, {
        type: "basic_install",
        cardId: "replicator-1",
        destination: { kind: "installed" },
      });
      for (let i = 0; i < 3 && s.pendingChoice?.chooser === "runner"; i++) {
        const options = s.pendingChoice.options;
        const pick = options.find((o) => o.label.includes("Replicator"));
        const go = options.find(
          (o) => !/decline|skip|don't|^no\b/i.test(o.label),
        );
        s = hostStep(s, {
          type: "choose_option",
          optionId: (pick ?? go)!.id,
        });
        if (s.cards["deck-1"]?.zone !== "runner:stack") return s;
      }
      return s;
    },
    // "add it [to] your grip"
    took: (s) => s.runner.hand.includes("deck-1"),
  },
  {
    card: "Lily Lockwell",
    searcher: "corp",
    found: { defId: "beanstalk-royalties", title: "Beanstalk Royalties" },
    secret: SECRET_CORP,
    before() {
      let s = newGame({ hq: ["lily-lockwell", "priority-requisition"] });
      // The rez draws the top three cards; the search finds the fourth.
      dealDeck(s, "corp", [
        "ice-wall",
        "pad-campaign",
        "ice-wall",
        "beanstalk-royalties",
        "pad-campaign",
        "ice-wall",
      ]);
      // Set directly: the Runner has a tag for the ability's cost to
      // remove; how it was given is not what this test is about.
      s.runner.tags = 1;
      s = corpInstall(s, "lily-lockwell-1", "new");
      s = rez(s, "lily-lockwell-1");
      return act(s, { type: "pass_window" });
    },
    find(s) {
      s = hostStep(s, {
        type: "use_paid_ability",
        cardId: "lily-lockwell-1",
        abilityId: legalAbility(s, "lily-lockwell-1"),
      });
      return answer(s, (l) => l.includes("Beanstalk Royalties"));
    },
    // "Add the operation to the top of R&D."
    took: (s) => s.corp.deck[0] === "deck-3",
  },
];

/** The id of `cardId`'s one listed paid ability. */
function legalAbility(s: GameState, cardId: string): string {
  const uses = legalActions(s).filter(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
  if (uses.length !== 1 || uses[0]!.type !== "use_paid_ability") {
    throw new Error(`${cardId}: ${uses.length} paid abilities listed`);
  }
  return uses[0]!.abilityId;
}

describe.each(REVEAL_CASES)(
  "$card: the card the search reveals is seen by both seats (CR 1.21.3, 10.2.3b)",
  (c) => {
    const otherSeat = other(c.searcher);
    const viewers: readonly Viewer[] = [otherSeat, "spectator"];

    it(`when the ${c.searcher === "corp" ? "Corp" : "Runner"} finds ${c.found.title} with ${c.card}, the ${otherSeat === "corp" ? "Corp" : "Runner"}'s view and a spectator's show it revealed`, () => {
      const before = c.before();
      const s = c.find(before);
      expect(c.took(s), `${c.found.title} is where the text puts it`).toBe(
        true,
      );
      for (const viewer of viewers) {
        const shown = newReveals(before, s, viewer).flatMap((r) => r.cards);
        expect(shown, viewer).toContainEqual(c.found);
      }
    });

    it(`the ${otherSeat === "corp" ? "Corp" : "Runner"} and a spectator do not see the other cards in the ${c.searcher === "corp" ? "Corp's HQ" : "Runner's grip"} (CR 10.2.2a)`, () => {
      const before = c.before();
      expect(
        before[c.searcher].hand.some(
          (id) => before.cards[id]?.defId === c.secret.defId,
        ),
        "the secret card is in the hand",
      ).toBe(true);
      const s = c.find(before);
      for (const viewer of viewers) {
        expect(names(getPublicView(s, viewer), c.secret), viewer).toBe(false);
      }
    });
  },
);

describe.each(
  REVEAL_CASES.filter(
    (c) => c.card === "Meeting of Minds" || c.card === "Replicator",
  ),
)(
  "$card: the reveal of the found card names the card that searched (CR 1.21.3)",
  (c) => {
    it(`when the Runner finds ${c.found.title} with ${c.card}, the Corp's view and a spectator's name ${c.card} as the source of its reveal, with ${c.found.title} in it`, () => {
      const before = c.before();
      const s = c.find(before);
      expect(c.took(s), `${c.found.title} is where the text puts it`).toBe(
        true,
      );
      for (const viewer of ["corp", "spectator"] as const) {
        // The first new reveal showing the found card is the search's
        // reveal; Meeting of Minds' later reveal from the grip comes after.
        const reveal = newReveals(before, s, viewer).find((r) =>
          r.cards.some((card) => card.defId === c.found.defId),
        );
        expect(reveal, `${viewer}: a reveal of ${c.found.title}`).toBeDefined();
        expect(reveal!.sourceTitle, viewer).toBe(c.card);
        expect(
          reveal!.cards.map((card) => card.title),
          viewer,
        ).toContain(c.found.title);
      }
    });
  },
);

/**
 * From the current point, play on passively (each click takes a credit,
 * the discard step is taken, each window is passed) and stop at the Corp's
 * next action or at a question for the Corp with more than one option.
 * A question for the Corp with one option is answered: with facedown
 * cards in Archives the engine opens a one-option "Continue" question at
 * the Corp's turn begin, where `toCorpAction` throws.
 */
function toCorpActionOrQuestion(s: GameState): GameState {
  for (let i = 0; i < 200; i++) {
    const choice = s.pendingChoice;
    if (choice?.chooser === "corp" && choice.options.length === 1) {
      s = hostStep(s, {
        type: "choose_option",
        optionId: choice.options[0]!.id,
      });
      continue;
    }
    if (choice?.chooser === "corp") return s;
    if (choice) return toCorpAction(s);
    if (s.activeSide === "corp" && s.timingKey === "corp.takeAction") {
      return s;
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

describe("Shannon Claire: searching Archives with facedown cards there (CR 10.2.2a, 10.2.2b)", () => {
  /**
   * Shannon Claire rezzed, with three facedown cards in Archives
   * (`arch-0` to `arch-2`, discarded to hand size at the end of turn 1;
   * the discard takes the cards last added, tests/helpers/game.ts), the
   * first of them `first`. R&D holds no agenda. In the paid ability
   * window after the Corp's first action of turn 2.
   */
  function build(first: string): GameState {
    let s = newGame({ hq: ["shannon-claire"] });
    dealDeck(s, "corp", ["hedge-fund", "ice-wall", "hedge-fund", "ice-wall"]);
    ["hedge-fund", "ice-wall", "hedge-fund", "ice-wall"].forEach((def, i) =>
      putCard(s, def, "corp:hq", { id: `filler-${i}` }),
    );
    [first, "hedge-fund", "ice-wall"].forEach((def, i) =>
      putCard(s, def, "corp:hq", { id: `arch-${i}` }),
    );
    s = corpInstall(s, "shannon-claire-1", "new");
    s = rez(s, "shannon-claire-1");
    s = toCorpActionOrQuestion(endTurn(s));
    if (s.pendingChoice) throw new Error("a Corp question is open");
    // A click for a credit, to the paid ability window after the action
    // (CR 8.1.1), where the trash ability is listed.
    return hostStep(s, { type: "basic_gain_credit" });
  }

  const AGENDA = "hostile-takeover";
  const NOT_AGENDA = "pad-campaign";

  it("control: the three cards are in Archives, facedown to the Runner", () => {
    const s = build(AGENDA);
    for (const id of ["arch-0", "arch-1", "arch-2"]) {
      expect(s.cards[id]?.zone, id).toBe("corp:archives");
      expect(
        getPublicView(s, "runner").opponent.discardPileFaceup,
      ).not.toContain(id);
    }
  });

  /** Use Shannon Claire's trash ability and choose Archives. */
  function searchArchives(first: string): {
    used: GameState;
    archives: GameState;
  } {
    const s = build(first);
    const used = hostStep(s, {
      type: "use_paid_ability",
      cardId: "shannon-claire-1",
      abilityId: "shannon-search",
    });
    const archives =
      used.pendingChoice?.chooser === "corp" &&
      used.pendingChoice.options.some((o) => /archives/i.test(o.label))
        ? answer(used, (l) => /archives/i.test(l))
        : used;
    return { used, archives };
  }

  it("the Runner's and a spectator's views of the Corp's search of Archives are the same whether a facedown card there is an agenda or not", () => {
    const withAgenda = searchArchives(AGENDA);
    const without = searchArchives(NOT_AGENDA);
    // The setup reaches the search: the Corp chose Archives and, with an
    // agenda there, is asked what to find.
    expect(withAgenda.archives).not.toBe(withAgenda.used);
    expect(withAgenda.archives.pendingChoice?.chooser).toBe("corp");
    for (const viewer of ["runner", "spectator"] as const) {
      expect(
        getPublicView(withAgenda.used, viewer),
        `${viewer}, after the ability is used`,
      ).toEqual(getPublicView(without.used, viewer));
      expect(
        getPublicView(withAgenda.archives, viewer),
        `${viewer}, once Archives is chosen`,
      ).toEqual(getPublicView(without.archives, viewer));
    }
  });
});

describe("Raman Rai: the drawn card is revealed when Archives holds no card of its type (CR 1.2.4, 1.21.3)", () => {
  /**
   * Raman Rai rezzed; the Corp's draw at the start of turn 2 draws
   * `drawn`. Archives holds Hedge Fund, faceup, played on turn 1. Returns
   * the game at Raman Rai's question after the draw.
   */
  function drawn(drawnDef: string): GameState {
    let s = newGame({ hq: ["raman-rai", "hedge-fund"] });
    dealDeck(s, "corp", [drawnDef, "pad-campaign", "pad-campaign"]);
    s = corpInstall(s, "raman-rai-1", "new");
    s = rez(s, "raman-rai-1");
    // Set directly: credits for Hedge Fund's play cost after the rez; how
    // the Corp came by them is not what the test is about.
    s.corp.credits = PLENTY;
    s = play(s, "hedge-fund-1");
    s = toCorpActionOrQuestion(endTurn(s));
    if (s.pendingChoice?.chooser !== "corp") {
      throw new Error(`Raman Rai's question did not open (${s.timingKey})`);
    }
    return s;
  }

  /** Lose the click: the option that is not a decline. */
  function loseClick(s: GameState): GameState {
    return answer(s, (l) => !/decline|don't|do not|skip|^no\b/i.test(l));
  }

  it("control: Archives holds Hedge Fund faceup and no ice", () => {
    const s = drawn("ice-wall");
    expect(s.cards["hedge-fund-1"]?.zone).toBe("corp:archives");
    expect(s.corp.discardPile.map((id) => s.cards[id]?.type)).not.toContain(
      "ice",
    );
  });

  it("when the Corp draws Ice Wall and loses the click, the Runner and a spectator see Ice Wall revealed, and nothing is swapped", () => {
    const s = drawn("ice-wall");
    const clicks = s.corp.clicks;
    const after = loseClick(s);
    expect(after.corp.clicks, "the click is lost").toBe(clicks - 1);
    for (const viewer of ["runner", "spectator"] as const) {
      const shown = newReveals(s, after, viewer).flatMap((r) => r.cards);
      expect(shown, viewer).toContainEqual({
        defId: "ice-wall",
        title: "Ice Wall",
      });
    }
    expect(after.cards["deck-0"]?.zone, "Ice Wall stays in HQ").toBe("corp:hq");
    expect(after.cards["hedge-fund-1"]?.zone, "Hedge Fund stays").toBe(
      "corp:archives",
    );
  });

  it("control: when the Corp draws Beanstalk Royalties and loses the click, both cards are revealed and swapped", () => {
    const s = drawn("beanstalk-royalties");
    const after = loseClick(s);
    let end = after;
    // A follow-up question picks the Archives card: Hedge Fund.
    if (end.pendingChoice?.chooser === "corp") {
      end = answer(end, (l) => l.includes("Hedge Fund"));
    }
    const shown = newReveals(s, end, "runner").flatMap((r) => r.cards);
    expect(shown).toContainEqual({
      defId: "beanstalk-royalties",
      title: "Beanstalk Royalties",
    });
    expect(shown).toContainEqual({ defId: "hedge-fund", title: "Hedge Fund" });
    expect(end.cards["deck-0"]?.zone).toBe("corp:archives");
    expect(end.cards["hedge-fund-1"]?.zone).toBe("corp:hq");
  });
});
