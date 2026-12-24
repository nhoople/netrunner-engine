/**
 * A look shows the faces to the player who looks and to no one else, only
 * while the ability resolves, and an offer to look shows nothing.
 *
 * - CR 1.21.2: the player who looks is allowed to see the front face, and
 *   looks "without showing it to the other player".
 * - CR 1.21.6: the card "remains visible to the relevant player(s) until the
 *   entire ability is finished resolving or the card moves".
 * - CR 4.1.5: each deck is a hidden zone, visible to neither player.
 *
 * What a view keeps of a finished look is its list of `looks`, the looker's
 * own memory of it; the rest of the view must name nothing by then.
 *
 * Motivation, the same offer for the Runner, is in
 * `tests/effects/visibility/tl-survivors-3a-deck-looks-runner.test.ts`, and
 * Chrysopoeian Skimming, where the Corp chooses before the Runner looks, in
 * `tests/effects/visibility/`.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { corpInstall, newGame, play, rez } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** A choice that opened: who chose, and between which options. */
interface Asked {
  chooser: string;
  options: string[];
}

/** The one passive action `walk` leaves to its caller, if any is due now. */
function idleAction(s: GameState): Action | undefined {
  if (s.pendingChoice) return undefined;
  const legal = legalActions(s);
  return legal.find(
    (a) =>
      a.type === "accept_damage" ||
      (a.type === "basic_gain_credit" && s.timingKey.endsWith(".takeAction")),
  );
}

/**
 * Play on passively until `stop`, spending spare clicks for credits and
 * preventing no damage, and answer the choices that open with `picks` in
 * order, each by its label. Fails on a choice past the last pick: the rules
 * give no player that choice there.
 */
function playOut(
  s: GameState,
  stop: (s: GameState) => boolean,
  picks: readonly RegExp[] = [],
  rez: readonly string[] = [],
): { s: GameState; asked: Asked[] } {
  const asked: Asked[] = [];
  const answer = (x: GameState) => {
    const { chooser, options } = x.pendingChoice!;
    const labels = options.map((o) => o.label);
    const pick = picks[asked.length];
    if (!pick) {
      expect.fail(
        `choice ${asked.length + 1} is one too many: the ${chooser} is asked at ${x.timingKey} to choose between ${labels.join(" / ")}`,
      );
    }
    asked.push({ chooser, options: labels });
    return options.find((o) => pick.test(o.label))?.id;
  };
  for (;;) {
    s = walk(s, (x) => x.done || stop(x) || !!idleAction(x), { answer, rez });
    if (s.done || stop(s)) return { s, asked };
    s = step(s, idleAction(s)!);
  }
}

const runnerActs = (s: GameState) =>
  s.timingKey === "runner.takeAction" && !s.pendingChoice;
const corpActs = (s: GameState) =>
  s.timingKey === "corp.takeAction" && !s.pendingChoice;
const asking = (s: GameState) => s.pendingChoice !== null;

/** The Corp identity that prints no ability of use here. */
const NO_TEXT = "the-syndicate-profit-over-principle";
const VIEWERS: Viewer[] = ["corp", "runner", "spectator"];

/** Which of `titles` a view names, by the title or by the card's id. */
function namesIn(view: PublicView, titles: string[]): string[] {
  const text = JSON.stringify(view);
  const id = (title: string) =>
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/-$/, "");
  return titles.filter((t) => text.includes(t) || text.includes(`"${id(t)}`));
}
const named = (s: GameState, viewer: Viewer, titles: string[]) =>
  namesIn(engineIdView(s, viewer), titles);
/** The same, without the lists of finished looks and reveals. */
const namedNow = (s: GameState, viewer: Viewer, titles: string[]) =>
  namesIn({ ...engineIdView(s, viewer), looks: [], reveals: [] }, titles);
/** The titles of each look the viewer's view holds. */
const looksOf = (s: GameState, viewer: Viewer) =>
  engineIdView(s, viewer).looks.map((l) => ({
    by: l.by,
    source: l.sourceTitle,
    cards: l.cards.map((c) => c.title),
  }));
const choose = (s: GameState, label: RegExp): GameState => {
  const option = s.pendingChoice!.options.find((o) => label.test(o.label));
  return step(s, { type: "choose_option", optionId: option!.id });
};

// "When your turn begins, you may look at the top card of the stack."
describe("Kala Ghoda Real TV: the Corp may look at the top card of the Runner's stack (CR 1.21.2, 4.1.5)", () => {
  const TITLES = ["Sure Gamble", "Dirty Laundry"];

  /** The offer at the start of the Corp's second turn. */
  function offered(): GameState {
    let s = newGame({
      corpIdentity: NO_TEXT,
      hq: ["kala-ghoda-real-tv"],
      stack: ["sure-gamble", "dirty-laundry"],
    });
    s = corpInstall(s, "kala-ghoda-real-tv-1", "new");
    s = playOut(rez(s, "kala-ghoda-real-tv-1"), runnerActs).s;
    return playOut(s, asking).s;
  }

  it("the offer goes to the Corp and shows no one the card (CR 1.21.2)", () => {
    const s = offered();
    expect(s.pendingChoice!.chooser).toBe("corp");
    expect(s.pendingChoice!.options).toHaveLength(2);
    for (const viewer of VIEWERS) {
      expect(named(s, viewer, TITLES)).toEqual([]);
      expect(looksOf(s, viewer)).toEqual([]);
    }
  });

  it("accepted, only the Corp learns the top card, which stays there; its owner does not (CR 1.21.2, 1.21.6)", () => {
    const start = offered();
    const s = playOut(choose(start, /[Ll]ook/), corpActs).s;
    expect(looksOf(s, "corp")).toEqual([
      { by: "corp", source: "Kala Ghoda Real TV", cards: ["Sure Gamble"] },
    ]);
    for (const viewer of ["runner", "spectator"] as const) {
      expect(named(s, viewer, TITLES)).toEqual([]);
      expect(looksOf(s, viewer)).toEqual([]);
    }
    expect(namedNow(s, "corp", TITLES)).toEqual([]);
    expect(s.runner.deck).toEqual(start.runner.deck);
    expect(s.corp.clicks).toBe(3);
  });

  it("declined, no one learns the card and the turn goes on (CR 9.1.6)", () => {
    const start = offered();
    const s = playOut(choose(start, /Decline/), corpActs).s;
    for (const viewer of VIEWERS) {
      expect(named(s, viewer, TITLES)).toEqual([]);
      expect(looksOf(s, viewer)).toEqual([]);
    }
    expect(s.runner.deck).toEqual(start.runner.deck);
    expect(s.corp.clicks).toBe(3);
  });
});

// "The Corp may look at the top 4 cards of R&D and arrange them in any order.
// Reveal the top 4 cards of R&D."
describe("Insight: the Runner's event has the Corp look and arrange, then shows the cards to both (CR 1.21.2, 1.21.6, 4.1.5)", () => {
  const TOP = ["Hedge Fund", "Ice Wall", "PAD Campaign", "Snare!"];
  const FIFTH = "Enigma";

  function played(): GameState {
    let s = newGame({
      corpIdentity: NO_TEXT,
      // The Corp's mandatory draw takes the first.
      rd: [
        "wall-of-static",
        "hedge-fund",
        "ice-wall",
        "pad-campaign",
        "snare",
        "enigma",
      ],
      grip: ["insight"],
    });
    s = playOut(s, runnerActs).s;
    return playOut(play(s, "insight-1"), asking).s;
  }

  it("the offer goes to the Corp and shows no one the cards (CR 1.21.2)", () => {
    const s = played();
    expect(s.pendingChoice!.chooser).toBe("corp");
    for (const viewer of VIEWERS) {
      expect(named(s, viewer, [...TOP, FIFTH])).toEqual([]);
    }
  });

  it("while the Corp arranges, only the Corp sees the four; then all see them in its order, and none after that (CR 1.21.2, 1.21.6)", () => {
    let s = played();
    const { deck } = s.corp;
    s = choose(s, /[Aa]rrange|[Ll]ook/);
    const order = [...TOP].reverse();
    for (const title of order) {
      if (!s.pendingChoice) break; // the last card has one place left
      expect(s.pendingChoice.chooser).toBe("corp");
      expect(named(s, "corp", [title, FIFTH])).toEqual([title]);
      expect(named(s, "runner", [...TOP, FIFTH])).toEqual([]);
      expect(named(s, "spectator", [...TOP, FIFTH])).toEqual([]);
      s = choose(s, new RegExp(title));
    }
    s = playOut(s, runnerActs).s;
    // Each of the four is a new object, so compare what card it is.
    expect(s.corp.deck.map((id) => s.cards[id]!.defId)).toEqual([
      "snare",
      "pad-campaign",
      "ice-wall",
      "hedge-fund",
      ...deck.slice(4).map((id) => s.cards[id]!.defId),
    ]);
    for (const viewer of VIEWERS) {
      const { reveals } = engineIdView(s, viewer);
      expect(reveals.flatMap((r) => r.cards.map((c) => c.title))).toEqual(
        order,
      );
      expect(namedNow(s, viewer, [...TOP, FIFTH])).toEqual([]);
      expect(named(s, viewer, [FIFTH])).toEqual([]);
    }
    expect(looksOf(s, "runner")).toEqual([]);
  });
});

// "Look at the top 10 cards of your stack. If any of those cards are programs,
// you may install one of them, lowering the install cost by 5. Trash the rest
// of those cards."
describe("Frantic Coding: the Runner looks at 10 and chooses among them (CR 1.21.2, 1.21.6)", () => {
  it("while the Runner chooses, only the Runner sees the ten; no one sees the eleventh, then or later (CR 1.21.2, 4.1.5)", () => {
    const start = playOut(
      newGame({
        corpIdentity: NO_TEXT,
        grip: ["frantic-coding"],
        stack: [
          "fermenter",
          "dirty-laundry",
          ...Array<string>(8).fill("sure-gamble"),
          "daily-casts",
        ],
      }),
      runnerActs,
    ).s;
    const ten = ["Fermenter", "Dirty Laundry", "Sure Gamble"];
    const { deck } = start.runner;
    let s = playOut(play(start, "frantic-coding-1"), asking).s;
    expect(s.pendingChoice!.chooser).toBe("runner");
    expect(looksOf(s, "runner")).toEqual([
      {
        by: "runner",
        source: "Frantic Coding",
        cards: ["Fermenter", "Dirty Laundry", ...Array(8).fill("Sure Gamble")],
      },
    ]);
    for (const viewer of ["corp", "spectator"] as const) {
      expect(named(s, viewer, ten)).toEqual([]);
      expect(looksOf(s, viewer)).toEqual([]);
    }
    s = playOut(choose(s, /Decline|None|[Dd]o not/), runnerActs).s;
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.deck).toEqual(deck.slice(10));
    for (const viewer of VIEWERS) {
      expect(named(s, viewer, ["Daily Casts"])).toEqual([]);
      // The ten are in the heap, which is open to all.
      expect(namedNow(s, viewer, ten)).toEqual(ten);
    }
  });
});
