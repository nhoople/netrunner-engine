/**
 * A player looking at the top cards of a deck sees those cards and no deeper
 * ones, and nobody else sees any of them.
 *
 * CR 4.1.5: "A hidden zone is one where cards are not visible to either
 * player. Each player's deck is a hidden zone." CR 1.21.1a: "Cards in hidden
 * or secret zones ... are neither faceup nor facedown." CR 1.21.2: "When a
 * player looks at a card, they are allowed to see the front face of the card
 * even if the front face would not normally be visible to them. A player
 * should look at that card without showing it to the other player if it is
 * not normally visible to that player." Neither card is a search, which
 * would show the whole deck (CR 8.7.1).
 *
 * - Precognition (operation): "Look at the top 5 cards of R&D and arrange
 *   them in any order."
 * - Frantic Coding (event): "Look at the top 10 cards of your stack. If any
 *   of those cards are programs, you may install one of them, lowering the
 *   install cost by 5. Trash the rest of those cards."
 *
 * Every game is set up by legal moves (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  canSeeCard,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { anyOrder } from "../../helpers/choices.js";
import { act, newGame, play, toRunnerAction } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const VIEWERS: readonly Viewer[] = ["corp", "runner", "spectator"];

/** The cards of `ids` that `viewer` can see. */
const seen = (s: GameState, viewer: Viewer, ids: readonly string[]) =>
  ids.filter((id) => canSeeCard(s, id, viewer));

/** Titles in each look `viewer` has been told of. */
const looks = (s: GameState, viewer: Viewer) =>
  getPublicView(s, viewer).looks.map((l) => l.cards.map((c) => c.title));

/**
 * The first card of R&D goes to HQ on the Corp's mandatory draw; the next
 * five are Precognition's, and the last three lie deeper.
 */
const RD = [
  "hedge-fund",
  "ice-wall",
  "enigma",
  "pad-campaign",
  "restructure",
  "hostile-takeover",
  "palisade",
  "wall-of-static",
  "quandary",
];
const RD_TOP_5 = RD.slice(1, 6).map((x) => `${x}-1`);
const RD_TOP_5_TITLES = [
  "Ice Wall",
  "Enigma",
  "PAD Campaign",
  "Restructure",
  "Hostile Takeover",
];
const RD_DEEPER = RD.slice(6).map((x) => `${x}-1`);

const STACK = [
  "sure-gamble",
  "corroder",
  "gordian-blade",
  "daily-casts",
  "easy-mark",
  "diesel",
  "ninja",
  "dirty-laundry",
  "lucky-find",
  "earthrise-hotel",
  "parasite",
  "ice-carver",
  "express-delivery",
];
const STACK_TOP_10 = STACK.slice(0, 10).map((x) => `${x}-1`);
const STACK_DEEPER = STACK.slice(10).map((x) => `${x}-1`);

function board(): GameState {
  const s = newGame({
    hq: ["precognition"],
    rd: RD,
    grip: ["frantic-coding"],
    stack: STACK,
  });
  expect(s.corp.deck.slice(0, 8), "the top of R&D").toEqual([
    ...RD_TOP_5,
    ...RD_DEEPER,
  ]);
  expect(s.runner.deck.slice(0, STACK.length), "the top of the stack").toEqual([
    ...STACK_TOP_10,
    ...STACK_DEEPER,
  ]);
  return s;
}

/** No viewer sees any card in either deck. */
function expectDecksHidden(s: GameState) {
  for (const viewer of VIEWERS) {
    expect(seen(s, viewer, s.corp.deck), `${viewer}: R&D`).toEqual([]);
    expect(seen(s, viewer, s.runner.deck), `${viewer}: the stack`).toEqual([]);
  }
}

/** Every state `side` is asked something in, taking the first option each time. */
function choicesOf(s: GameState, side: "corp" | "runner"): GameState[] {
  const stops: GameState[] = [];
  while (s.pendingChoice?.chooser === side) {
    stops.push(s);
    if (stops.length > 20) throw new Error("the choices do not end");
    s = act(s, {
      type: "choose_option",
      optionId: s.pendingChoice.options[0]!.id,
    });
  }
  return [...stops, s];
}

describe("Precognition: the Corp sees the top 5 cards of R&D and no deeper card (CR 1.21.2, 4.1.5)", () => {
  it("control: before it is played, nobody sees a card in R&D or the stack (CR 4.1.5, 1.21.1a)", () => {
    expectDecksHidden(board());
  });

  it("while the Corp arranges, it sees the 5 cards it looks at and nothing deeper, and the Runner and a spectator see none of R&D", () => {
    const start = board();
    const all = [...start.corp.deck];
    const stops = choicesOf(play(start, "precognition-1"), "corp").slice(0, -1);
    expect(stops.length, "choices while arranging").toBeGreaterThan(0);
    stops.forEach((s, i) => {
      const at = `choice ${i + 1}`;
      expect(seen(s, "corp", all), `${at}: the Corp, R&D`).toEqual(RD_TOP_5);
      for (const viewer of ["runner", "spectator"] as const) {
        expect(seen(s, viewer, all), `${at}: ${viewer}, R&D`).toEqual([]);
      }
      for (const viewer of VIEWERS) {
        expect(
          seen(s, viewer, s.runner.deck),
          `${at}: ${viewer}, the stack`,
        ).toEqual([]);
      }
    });
  });

  it("the Corp's view reports a look at exactly those 5 cards; the Runner's and a spectator's report none (CR 1.21.2)", () => {
    const s = play(board(), "precognition-1");
    expect(looks(s, "corp")).toEqual([RD_TOP_5_TITLES]);
    expect(looks(s, "runner")).toEqual([]);
    expect(looks(s, "spectator")).toEqual([]);
  });

  it("once the cards are arranged, nobody sees a card in R&D or the stack (CR 4.1.5)", () => {
    const end = choicesOf(play(board(), "precognition-1"), "corp").at(-1)!;
    expect(end.pendingChoice).toBeNull();
    expect(
      anyOrder(end.corp.deck.slice(0, 5).map((id) => end.cards[id]!.title)),
      "the five cards back on top of R&D",
    ).toEqual(anyOrder(RD_TOP_5_TITLES));
    expectDecksHidden(end);
  });
});

describe("Frantic Coding: the Runner sees the top 10 cards of the stack and no deeper card (CR 1.21.2, 4.1.5)", () => {
  const played = () => play(toRunnerAction(board()), "frantic-coding-1");

  it("while the Runner chooses, they see the 10 cards they look at and nothing deeper, and the Corp and a spectator see none of the stack", () => {
    const s = played();
    expect(s.pendingChoice?.chooser).toBe("runner");
    const stack = [...s.runner.deck];
    expect(stack.slice(0, STACK.length), "the stack").toEqual([
      ...STACK_TOP_10,
      ...STACK_DEEPER,
    ]);
    expect(seen(s, "runner", stack), "the Runner, the stack").toEqual(
      STACK_TOP_10,
    );
    for (const viewer of ["corp", "spectator"] as const) {
      expect(seen(s, viewer, stack), `${viewer}, the stack`).toEqual([]);
    }
    for (const viewer of VIEWERS) {
      expect(seen(s, viewer, s.corp.deck), `${viewer}, R&D`).toEqual([]);
    }
  });

  it("the Runner's view reports a look at exactly those 10 cards; the Corp's and a spectator's report none (CR 1.21.2)", () => {
    const s = played();
    expect(looks(s, "runner")).toEqual([
      STACK_TOP_10.map((id) => s.cards[id]!.title),
    ]);
    expect(looks(s, "corp")).toEqual([]);
    expect(looks(s, "spectator")).toEqual([]);
  });

  it("once Corroder is installed and the other 9 are trashed, nobody sees a card in R&D or the stack (CR 4.1.5)", () => {
    const s = played();
    const corroder = s.pendingChoice?.options.find((o) =>
      o.id.includes("corroder-1"),
    );
    expect(corroder, "Corroder may be installed").toBeDefined();
    const end = act(s, { type: "choose_option", optionId: corroder!.id });
    expect(end.pendingChoice).toBeNull();
    expect(
      end.runner.deck.slice(0, STACK_DEEPER.length),
      "the top of the stack",
    ).toEqual(STACK_DEEPER);
    expectDecksHidden(end);
  });
});
