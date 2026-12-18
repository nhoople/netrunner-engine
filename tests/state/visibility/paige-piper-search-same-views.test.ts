/**
 * Paige Piper's search of the stack does not tell the Corp or a spectator
 * whether the stack holds copies of the installed card, and the Runner may
 * find nothing.
 *
 * - Paige Piper (resource): "The first time you install a card each turn
 *   (including Paige Piper), you may search your stack for any number of
 *   copies of that card and add them to your heap. Shuffle your stack."
 * - CR 8.7.2e: "If a player is searching a deck for one or more cards with
 *   specified criteria, they may choose to fail to find anything, even if
 *   one or more cards matching the criteria exist in that deck."
 * - CR 10.2.2a: hidden information includes "cards in the Runner's grip or
 *   stack". CR 10.2.2b: "A player cannot learn hidden information without
 *   the aid of a game effect, rule, or another player verbally
 *   communicating the information."
 * - CR 10.2.3a: the number of cards in the stack is open information, so
 *   the stack is six cards in (a) and (b).
 *
 * Form: games set up by legal moves (tests/helpers/game.ts). The grip is
 * exactly Paige Piper and Corroder; the stack is exactly six cards with
 * the same ids (`stack-1` to `stack-6`): (a) two of them Corroder, (b)
 * none. The Runner installs Paige Piper on turn 1 and declines its search;
 * on turn 2 the Runner installs Corroder, the first install of the turn,
 * and accepts the search.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const PAIGE = "paige-piper-1";
const CORRODER = "corroder-1";
const STACK = [
  "stack-1",
  "stack-2",
  "stack-3",
  "stack-4",
  "stack-5",
  "stack-6",
];
/** The Corroder copies in the stack in (a). */
const COPIES = ["stack-2", "stack-4"];

type Position = "a" | "b";

/** Turn 2, the Runner's first action, Paige Piper installed on turn 1. */
function build(position: Position): GameState {
  let s = newGame({ grip: ["paige-piper", "corroder"] });
  for (const id of STACK) {
    const corroder = position === "a" && COPIES.includes(id);
    putCard(s, corroder ? "corroder" : "sure-gamble", "runner:stack", { id });
  }
  setZone(s, "runner:grip", [PAIGE, CORRODER]);
  setZone(s, "runner:stack", STACK);
  s = toRunnerAction(s);
  s = runnerInstall(s, PAIGE);
  s = act(s, { type: "choose_option", optionId: "decline" });
  return toRunnerAction(endTurn(endTurn(s)));
}

/** Install Corroder and accept Paige Piper's search. */
function toSearch(s: GameState): GameState {
  s = runnerInstall(s, CORRODER);
  return act(s, { type: "choose_option", optionId: "accept" });
}

/**
 * Answer the search: pick each stack card in `pick` while it is offered,
 * then the option that picks no more cards. Then play on to the Runner's
 * next action.
 */
function finish(s: GameState, pick: readonly string[]): GameState {
  for (let i = 0; i < 6 && s.pendingChoice; i++) {
    const options = engineIdView(s, "runner").pendingChoice?.options ?? [];
    const names = (o: { id: string }) => /stack-\d/.test(o.id);
    const option =
      options.find((o) => pick.some((id) => o.id.includes(id))) ??
      options.find((o) => !names(o));
    if (!option) {
      throw new Error(
        `no option to answer: ${options.map((o) => o.id).join(", ")}`,
      );
    }
    s = act(s, { type: "choose_option", optionId: option.id });
  }
  return toRunnerAction(s);
}

/** A seat's whole view, the open choice's options in no particular order. */
function seen(view: PublicView) {
  const choice = view.pendingChoice;
  return {
    ...view,
    pendingChoice: choice
      ? {
          ...choice,
          options: [...choice.options]
            .map((o) => JSON.stringify(o))
            .sort()
            .map((o) => JSON.parse(o) as unknown),
        }
      : null,
  };
}

const OTHER_SEATS: readonly Viewer[] = ["corp", "spectator"];

describe("Paige Piper: the Corp and a spectator cannot tell whether the stack holds copies of the installed card (CR 10.2.2a, 10.2.2b, 10.2.3a, 8.7.2e)", () => {
  it("control: the positions look alike to the Corp before Corroder is installed: same stack and grip size (CR 10.2.3a)", () => {
    const open = (p: Position) => {
      const o = getPublicView(build(p), "corp").opponent;
      return [o.deckCount, o.handCount, o.clicks];
    };
    expect(open("a")).toEqual([6, 1, 4]);
    expect(open("b")).toEqual(open("a"));
  });

  it("control: in (a) the Runner is offered both Corroder copies in the stack (Paige Piper)", () => {
    const s = toSearch(build("a"));
    const options = engineIdView(s, "runner").pendingChoice?.options ?? [];
    for (const id of COPIES) {
      expect(
        options.some((o) => o.id.includes(id)),
        id,
      ).toBe(true);
    }
  });

  it("while the Runner searches the stack, the Corp and a spectator see the same thing whether it holds two Corroder (a) or none (b) (CR 10.2.2a, 10.2.2b)", () => {
    const a = toSearch(build("a"));
    const b = toSearch(build("b"));
    for (const viewer of OTHER_SEATS) {
      expect(
        seen(getPublicView(b, viewer)),
        `${viewer}: (b) no Corroder in the stack vs (a) two`,
      ).toEqual(seen(getPublicView(a, viewer)));
    }
  });

  it("in (a), the Runner picks both copies: they go to the heap and the stack is left with 4 cards (Paige Piper)", () => {
    const start = build("a");
    const before = snapshot(start);
    const s = finish(toSearch(start), COPIES);
    expectStateDelta(before, s, {
      "runner.deck.length": -2,
      "cards.stack-2.zone": { from: "runner:stack", to: "runner:heap" },
      "cards.stack-4.zone": { from: "runner:stack", to: "runner:heap" },
      [`cards.${CORRODER}.zone`]: { to: "runner:installed" },
    });
  });

  it("in (b), the Runner finds nothing: the stack keeps its 6 cards and Corroder is installed (Paige Piper; CR 8.7.2e)", () => {
    const start = build("b");
    const before = snapshot(start);
    const s = finish(toSearch(start), []);
    expectStateDelta(before, s, {
      [`cards.${CORRODER}.zone`]: { to: "runner:installed" },
    });
    expect(s.runner.deck).toHaveLength(6);
    expect(s.runner.discardPile).toEqual(before.runner.discardPile);
  });

  it("in (a), the Runner may choose to find nothing: both copies stay in the stack (CR 8.7.2e)", () => {
    const start = build("a");
    const s = finish(toSearch(start), []);
    expect(s.runner.deck).toHaveLength(6);
    for (const id of COPIES) expect(s.cards[id]?.zone, id).toBe("runner:stack");
  });
});
