/**
 * Several additional costs to steal one agenda are suffered as one payment,
 * and only then do the abilities they set off resolve (CR 1.16.10b, 1.16.3).
 *
 * - Obokata Protocol: "As an additional cost to steal Obokata Protocol, the
 *   Runner must suffer 4 net damage."
 * - Ben Musashi: "Persistent: As an additional cost to steal an agenda from
 *   this server or its root, the Runner must suffer 2 net damage."
 * - I've Had Worse: "Whenever I've Had Worse is trashed by taking net or meat
 *   damage, draw 3 cards."
 *
 * CR 1.16.10b: "A player must pay all additional costs simultaneously with
 * the cost that is being added to, even if multiple cards or abilities are
 * adding separate additional costs. [...] After all costs have been paid,
 * abilities that meet their trigger conditions from the paying of any of
 * those costs, such as I've Had Worse or Order of Sol, can then resolve as
 * applicable." CR 1.16.3: "After a player pays a cost, a checkpoint occurs."
 *
 * So with 6 cards in the grip, all 6 go to the heap, and the 3 cards I've Had
 * Worse draws are drawn after the last of the damage: none can be trashed by
 * it.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { seedRng } from "../../../src/state/rng.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const OBOKATA = "obokata-protocol-1";
const PLAIN = "hostile-takeover-1";
const BEN = "ben-musashi-1";
const WORSE = "ive-had-worse-1";
/** The top of the stack: what I've Had Worse draws, then the card under it. */
const DRAWN = ["sure-gamble-1", "sure-gamble-2", "sure-gamble-3"];
const NEXT = "diesel-1";
const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);

const steal = (cardId: string): Action => ({ type: "steal_agenda", cardId });

/**
 * The Runner accesses `agenda` in the root of a remote, beside a rezzed Ben
 * Musashi if `ben`, with exactly `grip` cards in the grip: I've Had Worse and
 * Easy Marks.
 */
function accessing(agenda: string, ben: boolean, grip: number): GameState {
  let s = newGame({
    hq: ["obokata-protocol", "hostile-takeover", "ben-musashi"],
    grip: ["ive-had-worse", ...Array<string>(grip - 1).fill("easy-mark")],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble", "diesel"],
  });
  // Only these cards: the default board deals the Runner one of its own.
  setZone(s, "runner:grip", [
    WORSE,
    ...Array.from({ length: grip - 1 }, (_, i) => `easy-mark-${i + 1}`),
  ]);
  s = corpInstall(s, agenda, "new");
  const remote = serverOf(s, agenda);
  if (ben) {
    s = corpInstall(s, BEN, { root: remote });
    s = rez(s, BEN);
  }
  s = startRun(toRunnerAction(s), remote, "breach", null);
  s = act(s, { type: "access_card", cardId: agenda });
  expect(s.runner.hand).toHaveLength(grip);
  expect(s.runner.deck.slice(0, 4)).toEqual([...DRAWN, NEXT]);
  return s;
}

/** The state after stealing `agenda` with the random draws of `seed`, the run over. */
function stealWithSeed(at: GameState, agenda: string, seed: number): GameState {
  const s = structuredClone(at);
  seedRng(s, seed);
  return toRunnerAction(act(s, steal(agenda)));
}

describe("Stealing Obokata Protocol beside Ben Musashi is one payment of 6 net damage (CR 1.16.10b, 1.16.3)", () => {
  it("all 6 grip cards are in the heap and the 3 cards I've Had Worse draws are all still in the grip, whichever order the cards are trashed in (CR 1.16.10b)", () => {
    const at = accessing(OBOKATA, true, 6);
    const paid = [...at.runner.hand];
    expect(paid).toHaveLength(6);
    const results = SEEDS.map((seed) => {
      const s = stealWithSeed(at, OBOKATA, seed);
      return {
        seed,
        grip: anyOrder(s.runner.hand),
        heap: anyOrder(s.runner.discardPile),
        topOfStack: s.runner.deck[0],
      };
    });
    expect(results).toEqual(
      SEEDS.map((seed) => ({
        seed,
        grip: anyOrder(DRAWN),
        heap: anyOrder(paid),
        topOfStack: NEXT,
      })),
    );
  });

  it("control: the agenda is in the Runner's score area once the 6 damage is suffered (CR 1.16.10b, 1.17.3d)", () => {
    const at = accessing(OBOKATA, true, 6);
    expect(legalActions(at)).toContainEqual(steal(OBOKATA));
    const s = stealWithSeed(at, OBOKATA, 1);
    expect(s.runner.scoreArea).toEqual([OBOKATA]);
    expect(s.done).toBeFalsy();
  });

  it("control: a Runner who declines to pay keeps the grip and does not steal the agenda (CR 1.16.10a)", () => {
    const at = accessing(OBOKATA, true, 6);
    const s = toRunnerAction(act(at, { type: "finish_access" }));
    expect(anyOrder(s.runner.hand)).toEqual(anyOrder(at.runner.hand));
    expect(s.runner.discardPile).toEqual(at.runner.discardPile);
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.corp.scoreArea).toEqual([]);
    expect(s.cards[OBOKATA]!.zone).toBe(at.cards[OBOKATA]!.zone);
  });
});

describe("One additional cost to steal is suffered on its own (CR 1.16.10, 1.16.3)", () => {
  it.each([
    {
      name: "Obokata Protocol alone costs 4",
      agenda: OBOKATA,
      ben: false,
      n: 4,
    },
    {
      name: "Hostile Takeover beside Ben Musashi costs 2",
      agenda: PLAIN,
      ben: true,
      n: 2,
    },
  ])(
    "control: $name net damage, and the 3 cards I've Had Worse draws stay in the grip (CR 1.16.10)",
    ({ agenda, ben, n }) => {
      const at = accessing(agenda, ben, n);
      const paid = [...at.runner.hand];
      for (const seed of SEEDS) {
        const s = stealWithSeed(at, agenda, seed);
        expect(anyOrder(s.runner.discardPile)).toEqual(anyOrder(paid));
        expect(anyOrder(s.runner.hand)).toEqual(anyOrder(DRAWN));
        expect(s.runner.scoreArea).toEqual([agenda]);
      }
    },
  );

  it.each([
    { name: "Obokata Protocol alone", agenda: OBOKATA, ben: false, n: 4 },
    {
      name: "Hostile Takeover beside Ben Musashi",
      agenda: PLAIN,
      ben: true,
      n: 2,
    },
  ])(
    "control: stealing $name takes $n of 6 cards from the grip (CR 1.16.10)",
    ({ agenda, ben, n }) => {
      const at = accessing(agenda, ben, 6);
      // Find an order that leaves I've Had Worse in the grip, so no draw
      // hides the count.
      const s = SEEDS.map((seed) => stealWithSeed(at, agenda, seed)).find((x) =>
        x.runner.hand.includes(WORSE),
      )!;
      expectStateDelta(snapshot(at), s, {
        "runner.hand.length": -n,
        "runner.discardPile.length": n,
        "runner.scoreArea": { from: [], to: [agenda] },
      });
    },
  );
});
