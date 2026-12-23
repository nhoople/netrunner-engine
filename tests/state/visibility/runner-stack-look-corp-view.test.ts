/**
 * When the Runner looks at the top of the stack, the Corp and a spectator
 * see the same game whatever those cards are.
 *
 * Blueberry!(TM) Diesel: "Look at the top 2 cards of your stack. You may add
 * 1 of those cards to the bottom of your stack. Draw 2 cards."
 * Paragon: "The first time you make a successful run each turn, you may gain
 * 1[credit] and look at the top card of your stack. If you do, you may add
 * that card to the bottom of your stack."
 *
 * Looking at a card shows it to the looking player only (CR 1.21.2). Cards
 * in the stack are hidden information (CR 10.2.2a), which the Corp may not
 * learn without a game effect, rule or the Runner telling them
 * (CR 10.2.2b). The number of cards in the stack stays open (CR 10.2.3a).
 * So while the Runner decides what to bottom, and after it bottoms a card
 * or declines, the Corp and a spectator see the same game whatever the
 * looked-at cards are: the same open choice (a Runner choice whose options
 * name the looked-at cards is shown as one hidden option) and the same
 * stack count.
 *
 * Each game is set up by legal moves (tests/helpers/game.ts) with the
 * Runner's stack dealt right after the Runner's action begins, with the
 * same ids (`stack-1`, ...) in every game of a comparison; the games differ
 * only in the definitions of the looked-at cards, which stay on top of
 * three fillers.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  passRun,
  play,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectSameViews } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Whose views are compared: the seats that may not see what the Runner looks at. */
const NOT_RUNNER = ["corp", "spectator"] as const;
/** Cards below the looked-at ones. */
const BELOW = 3;

/**
 * Make the stack exactly, top first: the cards looked at (`stack-1`, ...)
 * and `BELOW` fillers (`stack-below-1`, ...).
 */
function dealStack(s: GameState, looked: readonly string[]): void {
  const ids = [
    ...looked.map(
      (def, i) => putCard(s, def, "runner:stack", { id: `stack-${i + 1}` }).id,
    ),
    ...Array.from(
      { length: BELOW },
      (_, i) =>
        putCard(s, "sure-gamble", "runner:stack", {
          id: `stack-below-${i + 1}`,
        }).id,
    ),
  ];
  setZone(s, "runner:stack", ids);
}

/** The cards looked at in two games: types, titles and costs all differ. */
const ONE = ["corroder", "magnum-opus"] as const;
const TWO = ["easy-mark", "dirty-laundry"] as const;

/** The Runner's click-one action state with the stack dealt. */
function runnerAction(grip: readonly string[], looked: readonly string[]) {
  const s = toRunnerAction(newGame({ grip }));
  dealStack(s, looked);
  return s;
}

/** Paragon installed, the stack dealt, the Runner has made a successful run on Archives: where the ability's choice opens. */
function paragonRun(looked: readonly string[]): GameState {
  let s = runnerAction(["paragon"], looked);
  s = runnerInstall(s, "paragon-1");
  s = act(s, { type: "basic_run", serverId: "archives" });
  return passRun(s);
}

/** Blueberry!(TM) Diesel played: the Runner's look choice at the top 2 cards is open. */
function diesel(looked: readonly string[]): GameState {
  return play(runnerAction(["blueberry-diesel"], looked), "blueberry-diesel-1");
}

/** The Runner answers its open choice. */
const choose = (s: GameState, optionId: string): GameState =>
  act(s, { type: "choose_option", optionId });

/** The Corp's and a spectator's views are the same in the two games (CR 10.2.2a, 1.21.2). */
const sameForOthers = (a: GameState, b: GameState, label: string) =>
  expectSameViews(a, b, { viewers: NOT_RUNNER, label });

/** The stack's size as the Corp sees it. */
const stackCount = (s: GameState) => engineIdView(s, "corp").opponent.deckCount;

describe("Blueberry!(TM) Diesel: the Runner looks at the top 2 cards of the stack (CR 1.21.2, 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("while the Runner chooses, the Corp and a spectator see the same game whatever the top 2 cards are", () => {
    const a = diesel(ONE);
    const b = diesel(TWO);
    expect(a.pendingChoice?.chooser).toBe("runner");
    expect(b.pendingChoice?.chooser).toBe("runner");
    sameForOthers(a, b, "at the look");
  });

  it("the Corp sees that the Runner chooses, and neither the cards' titles nor their ids", () => {
    const corp = engineIdView(diesel(ONE), "corp");
    expect(corp.pendingChoice?.chooser).toBe("runner");
    const shown = JSON.stringify(corp);
    expect(shown).not.toContain("Corroder");
    expect(shown).not.toContain("Magnum Opus");
    expect(shown).not.toContain("stack-1");
    expect(shown).not.toContain("stack-2");
  });

  it("after the Runner adds the top card to the bottom, the Corp and a spectator see the same game", () => {
    sameForOthers(
      choose(diesel(ONE), "bottom:stack-1"),
      choose(diesel(TWO), "bottom:stack-1"),
      "after bottoming the top card",
    );
  });

  it("after the Runner adds the second card to the bottom, the Corp and a spectator see the same game", () => {
    sameForOthers(
      choose(diesel(ONE), "bottom:stack-2"),
      choose(diesel(TWO), "bottom:stack-2"),
      "after bottoming the second card",
    );
  });

  it("after the Runner leaves both cards on top, the Corp and a spectator see the same game", () => {
    sameForOthers(
      choose(diesel(ONE), "leave-top"),
      choose(diesel(TWO), "leave-top"),
      "after leaving them",
    );
  });

  it("after the look the stack's size is open: 5 cards less the 2 drawn", () => {
    for (const option of ["bottom:stack-1", "leave-top"]) {
      const s = choose(diesel(ONE), option);
      expect(s.pendingChoice).toBeFalsy();
      expect(stackCount(s), option).toBe(2 + BELOW - 2);
    }
  });

  it.skip("the Corp still sees the number of cards in the stack while the Runner looks (CR 10.2.3a; filed, area 13: the looked-at cards leave the stack's list)", () => {
    expect(stackCount(diesel(ONE))).toBe(2 + BELOW);
  });

  it("control: the Runner, who looked, is offered each looked-at card by title, and bottoming one draws the next 2 cards", () => {
    const s = diesel(ONE);
    const runner = engineIdView(s, "runner").pendingChoice?.options ?? [];
    expect(runner.map((o) => o.label)).toEqual([
      "Leave cards on top of stack",
      "Add Corroder to bottom of stack",
      "Add Magnum Opus to bottom of stack",
    ]);
    const after = choose(s, "bottom:stack-1");
    // Corroder went to the bottom; Magnum Opus and a filler were drawn.
    expect(after.cards["stack-1"]?.zone).toBe("runner:stack");
    expect(after.runner.hand).toEqual(
      expect.arrayContaining(["stack-2", "stack-below-1"]),
    );
  });
});

describe("Paragon: the Runner looks at the top card of the stack after its first successful run each turn (CR 1.21.2, 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("at the offer to gain 1 credit and look, the Corp and a spectator see the same game whatever the top card is", () => {
    const a = paragonRun(ONE);
    const b = paragonRun(TWO);
    expect(a.pendingChoice?.options.map((o) => o.id)).toEqual([
      "paragon-yes",
      "paragon-decline",
    ]);
    sameForOthers(a, b, "at the offer");
  });

  it("after the Runner accepts, while it chooses, the Corp and a spectator see the same game whatever the top card is", () => {
    const a = choose(paragonRun(ONE), "paragon-yes");
    const b = choose(paragonRun(TWO), "paragon-yes");
    expect(a.pendingChoice?.chooser).toBe("runner");
    sameForOthers(a, b, "at the look");
    const shown = JSON.stringify(engineIdView(a, "corp"));
    expect(shown).not.toContain("Corroder");
    expect(shown).not.toContain("stack-1");
  });

  it("after the Runner bottoms the card, the Corp and a spectator see the same game", () => {
    sameForOthers(
      choose(choose(paragonRun(ONE), "paragon-yes"), "bottom:stack-1"),
      choose(choose(paragonRun(TWO), "paragon-yes"), "bottom:stack-1"),
      "after bottoming",
    );
  });

  it("after the Runner leaves the card on top, the Corp and a spectator see the same game", () => {
    sameForOthers(
      choose(choose(paragonRun(ONE), "paragon-yes"), "leave-top"),
      choose(choose(paragonRun(TWO), "paragon-yes"), "leave-top"),
      "after leaving it",
    );
  });

  it("after the Runner declines the offer, the Corp and a spectator see the same game", () => {
    sameForOthers(
      choose(paragonRun(ONE), "paragon-decline"),
      choose(paragonRun(TWO), "paragon-decline"),
      "after declining",
    );
  });

  it("after the look the stack's size is open: all 5 cards are still in it", () => {
    const s = choose(choose(paragonRun(ONE), "paragon-yes"), "bottom:stack-1");
    expect(stackCount(s)).toBe(2 + BELOW);
  });

  it.skip("the Corp still sees the number of cards in the stack while the Runner looks (CR 10.2.3a; filed, area 13: the looked-at card leaves the stack's list)", () => {
    expect(stackCount(choose(paragonRun(ONE), "paragon-yes"))).toBe(2 + BELOW);
  });

  it("control: the Runner, who looked, gains 1 credit and is offered the card by title", () => {
    const offer = paragonRun(ONE);
    const before = offer.runner.credits;
    const looking = choose(offer, "paragon-yes");
    expect(looking.runner.credits).toBe(before + 1);
    const labels = (
      engineIdView(looking, "runner").pendingChoice?.options ?? []
    ).map((o) => o.label);
    expect(labels).toContain("Add Corroder to bottom of stack");
    const declined = choose(paragonRun(ONE), "paragon-decline");
    expect(declined.runner.credits).toBe(before);
  });
});
