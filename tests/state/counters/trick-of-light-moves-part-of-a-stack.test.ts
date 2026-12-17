/**
 * Trick of Light moves part of a card's advancement counters onto a card
 * that already has some.
 *
 * Trick of Light: "Choose 1 installed card you can advance. Move up to 2
 * advancement counters from 1 other card to the chosen card."
 *
 * - CR 1.15.2: "the player resolving that instruction must first choose the
 *   targets required by that instruction." The Corp plays Trick of Light, so
 *   the Corp chooses each card and the number.
 * - CR 1.18.3: "Agendas can always be advanced. If a card other than an
 *   agenda says that it "can be advanced" or that "you can advance" that
 *   card, the card can be advanced". Ice Wall: "You can advance this ice."
 *   PAD Campaign says no such thing.
 * - CR 1.18.2: moving an advancement counter "is not the same as advancing a
 *   card".
 *
 * The board is reached by legal moves over three Corp turns: Priority
 * Requisition in a remote advanced 3 times (it needs 5), Ice Wall protecting
 * HQ advanced once, PAD Campaign in another remote with no counter.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";

const TRICK = "trick-of-light-1";
const PRIO = "priority-requisition-1";
const WALL = "ice-wall-1";
const PAD = "pad-campaign-1";

/** The advancement counters on an installed card, as the Runner sees them. */
function countersOn(s: GameState, cardId: string): number {
  for (const server of engineIdView(s, "runner").servers) {
    for (const card of [...server.ice, ...server.root]) {
      if (card.id === cardId) return card.advancementCounters ?? 0;
    }
  }
  throw new Error(`${cardId} is not installed`);
}

/** The open choice's chooser and option ids, as each seat's view shows them. */
function asked(s: GameState) {
  const corp = engineIdView(s, "corp").pendingChoice;
  const runner = engineIdView(s, "runner").pendingChoice;
  return {
    corpChooser: corp?.chooser,
    runnerChooser: runner?.chooser,
    options: anyOrder(corp?.options.map((o) => o.id) ?? []),
  };
}

/** Pick the open choice's option whose id names `part`. */
function pick(s: GameState, part: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(part));
  if (!option) {
    throw new Error(
      `no option naming ${part}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: option.id });
}

/** The option ids of the open choice that name `cardId`. */
function naming(s: GameState, cardId: string): string[] {
  return (s.pendingChoice?.options ?? [])
    .map((o) => o.id)
    .filter((id) => id.includes(cardId));
}

/**
 * Turn 1: Priority Requisition in a new remote, Ice Wall protecting HQ,
 * Ice Wall advanced. Turn 2: PAD Campaign in a new remote, Priority
 * Requisition advanced twice. Turn 3: Priority Requisition advanced a third
 * time, then the Corp plays Trick of Light and chooses Ice Wall.
 */
function playTrickOntoIceWall(): GameState {
  let s = newGame({ hq: [PRIO, WALL, PAD, TRICK].map(defOf) });
  s = corpInstall(s, PRIO, "new");
  s = corpInstall(s, WALL, { ice: "hq" });
  s = advance(s, WALL);
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, PAD, "new");
  s = advance(s, PRIO);
  s = advance(s, PRIO);
  s = toCorpAction(endTurn(s));
  s = advance(s, PRIO);
  expect(countersOn(s, PRIO)).toBe(3);
  expect(countersOn(s, WALL)).toBe(1);
  expect(countersOn(s, PAD)).toBe(0);

  s = play(s, TRICK);
  // The chosen card: an installed card the Corp can advance (CR 1.18.3).
  const first = asked(s);
  expect(first.corpChooser).toBe("corp");
  expect(first.runnerChooser).toBe("corp");
  expect(naming(s, PAD), "PAD Campaign cannot be advanced").toEqual([]);
  expect(naming(s, WALL)).toHaveLength(1);
  expect(naming(s, PRIO)).toHaveLength(1);
  expect(first.options).toHaveLength(2);
  return pick(s, WALL);
}

function defOf(id: string): string {
  return id.replace(/-\d+$/, "");
}

describe("Trick of Light moves part of a stack onto a card that already has counters (CR 1.15.2, 1.18.2, 1.18.3)", () => {
  it("the Corp chooses Ice Wall, is asked for the source (only Priority Requisition: not Ice Wall itself, not PAD Campaign with no counters), is asked how many (1 or 2), picks 1: Ice Wall has 2 and Priority Requisition 2", () => {
    let s = playTrickOntoIceWall();

    // The card the counters come from: the Corp chooses it, and only a
    // card other than Ice Wall with counters to move is offered.
    const source = asked(s);
    expect(source.corpChooser).toBe("corp");
    expect(source.runnerChooser).toBe("corp");
    expect(source.options).toHaveLength(1);
    expect(naming(s, PRIO)).toHaveLength(1);
    expect(naming(s, WALL)).toEqual([]);
    expect(naming(s, PAD)).toEqual([]);
    s = pick(s, PRIO);

    // How many to move: "up to 2", and Priority Requisition has 3.
    const count = asked(s);
    expect(count.corpChooser).toBe("corp");
    expect(count.runnerChooser).toBe("corp");
    expect(count.options).toHaveLength(2);
    expect(naming(s, "1")).toHaveLength(1);
    expect(naming(s, "2")).toHaveLength(1);
    s = pick(s, "1");

    expect(s.pendingChoice).toBeNull();
    expect(countersOn(s, WALL)).toBe(2);
    expect(countersOn(s, PRIO)).toBe(2);
    expect(countersOn(s, PAD)).toBe(0);
    expect(engineIdView(s, "corp").self.discardPile).toContain(TRICK);
  });

  it("control: picking 2 leaves Ice Wall with 3 and Priority Requisition with 1 (CR 1.15.2)", () => {
    let s = playTrickOntoIceWall();
    s = pick(s, PRIO);
    s = pick(s, "2");

    expect(s.pendingChoice).toBeNull();
    expect(countersOn(s, WALL)).toBe(3);
    expect(countersOn(s, PRIO)).toBe(1);
    expect(countersOn(s, PAD)).toBe(0);
  });
});
