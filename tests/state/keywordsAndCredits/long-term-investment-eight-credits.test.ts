/**
 * Long-Term Investment has its take ability only while at least 8 credits
 * are on it, written from the CR and the printed text alone.
 *
 * - Long-Term Investment (asset): "When your turn begins, place 2[credit] on
 *   Long-Term Investment. If there are at least 8[credit] on Long-Term
 *   Investment, it gains '[click]: Take any number of credits from Long-Term
 *   Investment.'"
 * - CR 9.1.9: a static ability can make an object gain an ability; without
 *   it the object has none to use.
 * - CR 9.5.1, 9.5.2a: a paid ability whose cost begins with [click] is an
 *   action, used by paying that cost.
 *
 * Rezzed on the Corp's turn 1, it holds 2 credits on turn 2 and 2 more on
 * each turn after: 8 on turn 5.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { CR } from "../../../src/timing/labels.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const LTI = "long-term-investment-1";
const HOSTED = `cards.${LTI}.hostedCredits`;

/** The Corp's first action of the turn that began by bringing it to `credits`. */
function withHosted(credits: number): GameState {
  let s = newGame({
    hq: ["long-term-investment"],
    // Enough cards in R&D for the Corp's draws over the turns played.
    rd: Array<string>(10).fill("hedge-fund"),
  });
  s = corpInstall(s, LTI, "new");
  s = rez(s, LTI);
  for (let held = 0; held < credits; held += 2) s = toCorpAction(endTurn(s));
  expect(s.cards[LTI]!.hostedCredits).toBe(credits);
  expect(s.corp.clicks).toBe(3);
  return s;
}

/** The listed actions that use Long-Term Investment. */
const uses = (s: GameState): Action[] =>
  legalActions(s).filter(
    (a) => a.type === "use_paid_ability" && a.cardId === LTI,
  );

/** The number of credits an option's label names. */
const amountOf = (label: string) => Number(/\d+/.exec(label)?.[0]);

/** The Corp uses the ability and takes `amount` credits, then is at its next action. */
function take(s: GameState, amount: number): GameState {
  s = act(s, uses(s)[0]!);
  const option = s.pendingChoice?.options.find(
    (o) => amountOf(o.label) === amount,
  );
  expect(option, `an option to take ${amount}`).toBeDefined();
  s = act(s, { type: "choose_option", optionId: option!.id });
  return toCorpAction(s);
}

describe("Long-Term Investment: no take ability below 8 hosted credits (card text; CR 1.2.1, 9.1.9)", () => {
  for (const credits of [2, 4, 6]) {
    it(`with ${credits}[credit] on it, no legal action uses it (CR 9.5.1)`, () => {
      expect(uses(withHosted(credits))).toEqual([]);
    });

    it(`with ${credits}[credit] on it, using the ability it has at 8 is refused and the [click] is not spent (CR 9.5.1)`, () => {
      const atEight = uses(withHosted(8));
      expect(atEight.length).toBeGreaterThan(0);
      const s = withHosted(credits);
      const before = snapshot(s);
      for (const action of atEight) {
        const result = applyAction(s, action);
        expect(result.ok, JSON.stringify(action)).toBe(false);
        if (!result.ok) {
          expect(result.error).toBe(
            "Long-Term Investment does not have that ability now.",
          );
          expect(result.cites).toEqual([CR.staticGrant]);
        }
        expect(s.corp.clicks).toBe(before.corp.clicks);
        expect(s.corp.credits).toBe(before.corp.credits);
        expect(s.cards[LTI]!.hostedCredits).toBe(credits);
      }
    });
  }
});

describe('Long-Term Investment: at 8 or more hosted credits it has one "[click]: Take any number of credits" (card text; CR 1.2.1, 9.1.9, 9.5.2a)', () => {
  it("the turn it reaches 8[credit] as the turn begins, it has exactly one take ability", () => {
    expect(uses(withHosted(8))).toHaveLength(1);
  });

  it("with 10[credit] on it, it still has exactly one take ability", () => {
    expect(uses(withHosted(10))).toHaveLength(1);
  });

  it("control: using it spends the [click] and asks the Corp how many, any number up to all 8", () => {
    const s = withHosted(8);
    const asked = act(s, uses(s)[0]!);
    expect(asked.corp.clicks).toBe(s.corp.clicks - 1);
    const choice = engineIdView(asked, "corp").pendingChoice;
    expect(choice?.chooser).toBe("corp");
    expect(choice?.sourceId).toBe(LTI);
    for (const o of choice!.options) expect(o.label).toMatch(/^take \d+/i);
    // Taking 0 is a number too; the text does not settle whether it is
    // offered, so it is left out of the comparison.
    const amounts = choice!.options
      .map((o) => amountOf(o.label))
      .filter((n) => n !== 0)
      .sort((a, b) => a - b);
    expect(amounts).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  for (const amount of [1, 3, 8]) {
    it(`control: taking ${amount} moves ${amount}[credit] from it to the Corp's credit pool for 1 [click]`, () => {
      const s = withHosted(8);
      expectStateDelta(s, take(s, amount), {
        "corp.credits": amount,
        "corp.clicks": -1,
        [HOSTED]: -amount,
      });
    });
  }
});

describe("Long-Term Investment: the take ability follows the credits on it (card text; CR 9.1.9)", () => {
  it("after taking 1 of 8, 7 are left and it has no take ability; the next turn brings it to 9 and it has one again", () => {
    let s = take(withHosted(8), 1);
    expect(s.cards[LTI]!.hostedCredits).toBe(7);
    expect(s.corp.clicks).toBe(2);
    expect(uses(s)).toEqual([]);

    s = toCorpAction(endTurn(s));
    expect(s.cards[LTI]!.hostedCredits).toBe(9);
    expect(uses(s)).toHaveLength(1);
  });

  it("after taking 2 of 10, 8 are left and it can be used again that turn; taking those 8 leaves it without the ability", () => {
    let s = take(withHosted(10), 2);
    expect(s.cards[LTI]!.hostedCredits).toBe(8);
    expect(uses(s)).toHaveLength(1);
    s = take(s, 8);
    expect(s.cards[LTI]!.hostedCredits).toBe(0);
    expect(s.corp.clicks).toBe(1);
    expect(uses(s)).toEqual([]);
  });
});
