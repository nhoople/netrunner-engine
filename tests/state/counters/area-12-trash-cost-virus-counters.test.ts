/**
 * Virus counters on a program whose own ability trashes it as a cost, while
 * the Corp's Skorpios opens a choice between that cost and the effect.
 * Written from the Comprehensive Rules and the printed cards alone:
 *
 * - CR 9.5.5: when the trigger cost of a paid ability uninstalls its source
 *   and its effects refer to counters hosted there, those counters are set
 *   aside as the cost is paid and "are still considered 'hosted' for purposes
 *   of this ability". "When the ability finishes resolving" any still set
 *   aside are trashed. Its first example is Fermenter: 4 counters, 8 credits.
 * - CR 4.8.3, 9.5.5: other abilities cannot interact with those counters.
 * - CR 1.12.1: a card that changes zones becomes a new object.
 * - Fermenter: "When you install this program and when your turn begins, place
 *   1 virus counter on this program. [click], [trash]: Gain 2[credit] for each
 *   hosted virus counter."
 * - Gorman Drip v1: "Whenever the Corp spends a [click] to draw 1 card or gain
 *   1[credit] (not through a card ability), place 1 virus counter on Gorman
 *   Drip v1. [click], [trash]: Gain 1[credit] for each virus counter on Gorman
 *   Drip v1."
 * - Incubator: "When your turn begins, place 1 virus counter on Incubator.
 *   [click], [trash]: Move all virus counters from Incubator to another
 *   installed virus program."
 * - Skorpios Defense Systems: "[interrupt] → Whenever 1 or more Runner cards
 *   would be trashed (from any location), set those cards aside instead of
 *   adding them to the heap. [...] You may remove 1 of them from the game.
 *   Then, add all of those cards that are still set aside to the heap."
 *
 * Every board is reached by legal moves from `newGame`; only credits are set
 * directly, for Incubator.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SKORPIOS = "skorpios-defense-systems-persuasive-power";
const FERMENTER = "fermenter-1";
const GORMAN = "gorman-drip-v1-1";

/**
 * Fermenter installed and holding `counters`: 1 as it is installed, then 1 as
 * each of the Runner's later turns begins.
 */
function fermenterWith(counters: number, corpIdentity?: string): GameState {
  let s = newGame({
    grip: ["fermenter"],
    ...(corpIdentity ? { corpIdentity } : {}),
  });
  s = runnerInstall(toRunnerAction(s), FERMENTER);
  for (let n = 1; n < counters; n++) s = endTurn(endTurn(s));
  return s;
}

/**
 * Gorman Drip v1 installed with the Runner's last click, then a Corp turn of
 * 3 clicks: `counters` of them draw a card or gain a credit, the others
 * install ice. The Runner has taken no action since installing it.
 */
function gormanWith(counters: number, corpIdentity?: string): GameState {
  const ice = ["ice-wall", "ice-wall"];
  let s = newGame({
    hq: ice,
    grip: ["gorman-drip-v1"],
    ...(corpIdentity ? { corpIdentity } : {}),
  });
  s = toRunnerAction(s);
  while (s.runner.clicks > 1) s = act(s, { type: "basic_gain_credit" });
  s = endTurn(runnerInstall(s, GORMAN));
  for (let n = 3; n > counters; n--) {
    s = corpInstall(s, `ice-wall-${n - counters}`, {
      ice: n === 3 ? "hq" : "rd",
    });
  }
  s = act(s, { type: "basic_draw" });
  return endTurn(s);
}

interface Program {
  title: string;
  cardId: string;
  abilityId: string;
  /** Printed: credits gained for each hosted virus counter. */
  perCounter: number;
  board: (counters: number, corpIdentity?: string) => GameState;
}

const PROGRAMS: Program[] = [
  {
    title: "Fermenter",
    cardId: FERMENTER,
    abilityId: "fermenter-cash",
    perCounter: 2,
    board: fermenterWith,
  },
  {
    title: "Gorman Drip v1",
    cardId: GORMAN,
    abilityId: "gorman-cash",
    perCounter: 1,
    board: gormanWith,
  },
];

const CASES = PROGRAMS.flatMap((program) =>
  [1, 2, 3].map((counters) => ({
    ...program,
    counters,
    credits: program.perCounter * counters,
  })),
);

const ANSWERS = [
  {
    answer: "removes it from the game",
    pick: (cardId: string) => `skorpios-rfg:${cardId}`,
    zone: "removed-from-game",
  },
  {
    answer: "lets it go to the heap",
    pick: () => "skorpios-heap",
    zone: "runner:heap",
  },
];

/** The virus counters on a card, as both players can count them. */
const virusOn = (s: GameState, cardId: string): number =>
  s.cards[cardId]!.virusCounters ?? 0;

/** Use the program's "[click], [trash]" ability. */
const cashIn = (s: GameState, cardId: string, abilityId: string): GameState =>
  act(s, { type: "use_paid_ability", cardId, abilityId });

/** The Corp's answer to Skorpios, which must be the choice now open. */
function corpAnswers(s: GameState, optionId: string): GameState {
  expect(s.pendingChoice?.chooser, "Skorpios asks the Corp").toBe("corp");
  return act(s, { type: "choose_option", optionId });
}

describe("virus counters on a program trashed to pay for its own ability (CR 9.5.5)", () => {
  describe.each(CASES)(
    "$title with $counters virus counter(s)",
    ({ cardId, abilityId, board, counters, credits }) => {
      it(`control: with no Skorpios the Runner gains ${credits} credits (CR 9.5.5)`, () => {
        const s = board(counters);
        expect(virusOn(s, cardId)).toBe(counters);
        const before = snapshot(s);
        const after = cashIn(s, cardId, abilityId);
        expect(after.pendingChoice).toBeNull();
        expectStateDelta(before, after, {
          "runner.credits": credits,
          "runner.clicks": -1,
          [`cards.${cardId}.zone`]: { to: "runner:heap" },
        });
        expect(virusOn(after, cardId)).toBe(0);
      });

      it.each(ANSWERS)(
        `the Runner gains ${credits} credits when the Corp, playing Skorpios, $answer (CR 9.5.5)`,
        ({ pick }) => {
          const s = board(counters, SKORPIOS);
          expect(virusOn(s, cardId)).toBe(counters);
          const before = snapshot(s);
          const asked = cashIn(s, cardId, abilityId);
          const after = corpAnswers(asked, pick(cardId));
          expectStateDelta(before, after, {
            "runner.credits": credits,
            "runner.clicks": -1,
          });
        },
      );

      it.each(ANSWERS)(
        "no counters are left on it once the ability has resolved and the Corp, playing Skorpios, $answer (CR 9.5.5, 1.12.1)",
        ({ pick, zone }) => {
          const s = board(counters, SKORPIOS);
          expect(virusOn(s, cardId)).toBe(counters);
          const asked = cashIn(s, cardId, abilityId);
          const after = toRunnerAction(corpAnswers(asked, pick(cardId)));
          expect(after.cards[cardId]!.zone).toBe(zone);
          expect(virusOn(after, cardId)).toBe(0);
        },
      );
    },
  );

  describe("Incubator moves its own counters, set aside as it is trashed to pay (CR 9.5.5)", () => {
    const INCUBATOR = "incubator-1";
    /** Incubator with 2 virus counters, one from each of two turns, beside these programs. */
    function incubatorBeside(programs: string[], corpIdentity?: string) {
      let s = toRunnerAction(
        newGame({
          grip: ["incubator", ...programs],
          ...(corpIdentity ? { corpIdentity } : {}),
        }),
      );
      // Set directly: what the programs cost is not the question.
      s.runner.credits = 20;
      for (const id of [INCUBATOR, ...programs.map((p) => `${p}-1`)]) {
        s = runnerInstall(s, id);
      }
      s = endTurn(endTurn(endTurn(endTurn(s))));
      expect(virusOn(s, INCUBATOR)).toBe(2);
      return s;
    }
    const move = (s: GameState) => cashIn(s, INCUBATOR, "incubator-move");
    const moveTo = (s: GameState, program: string) =>
      act(s, {
        type: "choose_option",
        optionId: `incubator-move:${program}`,
      });

    it("both go to Imp, the only other virus program", () => {
      const s = incubatorBeside(["imp"]);
      expect(virusOn(s, "imp-1")).toBe(2);
      const after = moveTo(move(s), "imp-1");
      expect(virusOn(after, "imp-1")).toBe(4);
      expect(virusOn(after, INCUBATOR)).toBe(0);
      expect(after.cards[INCUBATOR]!.zone).toBe("runner:heap");
    });

    it("the Runner chooses between Imp and Cache, and the other gets none", () => {
      const s = incubatorBeside(["imp", "cache"]);
      expect(virusOn(s, "cache-1")).toBe(3);
      const asked = move(s);
      expect(asked.pendingChoice).toMatchObject({
        chooser: "runner",
        options: [
          { label: "Move 2 virus to Imp" },
          { label: "Move 2 virus to Cache" },
        ],
      });
      const after = moveTo(asked, "cache-1");
      expect(virusOn(after, "cache-1")).toBe(5);
      expect(virusOn(after, "imp-1")).toBe(2);
      expect(after.resolvingSetAsideVirus).toBeUndefined();
    });

    it.each(ANSWERS)(
      "both go to Imp when the Corp, playing Skorpios, $answer",
      ({ pick }) => {
        const s = incubatorBeside(["imp"], SKORPIOS);
        const after = moveTo(corpAnswers(move(s), pick(INCUBATOR)), "imp-1");
        expect(virusOn(after, "imp-1")).toBe(4);
      },
    );

    it("with no other virus program they go back to the bank", () => {
      const after = move(incubatorBeside([]));
      expect(virusOn(after, INCUBATOR)).toBe(0);
      expect(after.resolvingSetAsideVirus).toBeUndefined();
    });
  });

  /** One Fermenter with 2 counters and a second, just installed, with 1. */
  function twoFermenters(corpIdentity?: string): GameState {
    const s = newGame({
      grip: ["fermenter", "fermenter"],
      ...(corpIdentity ? { corpIdentity } : {}),
    });
    const later = endTurn(
      endTurn(runnerInstall(toRunnerAction(s), "fermenter-1")),
    );
    const both = runnerInstall(later, "fermenter-2");
    expect(virusOn(both, "fermenter-1")).toBe(2);
    expect(virusOn(both, "fermenter-2")).toBe(1);
    return both;
  }

  it("control: with no Skorpios two Fermenters used in one turn each pay for their own counters (CR 9.5.5)", () => {
    const s = twoFermenters();
    const first = cashIn(s, "fermenter-1", "fermenter-cash");
    expectStateDelta(s, first, { "runner.credits": 4 });
    const second = cashIn(first, "fermenter-2", "fermenter-cash");
    expectStateDelta(first, second, { "runner.credits": 2 });
  });

  it("two Fermenters used in one turn against Skorpios each pay for their own counters (CR 9.5.5, 4.8.3)", () => {
    const s = twoFermenters(SKORPIOS);
    const first = corpAnswers(
      cashIn(s, "fermenter-1", "fermenter-cash"),
      "skorpios-heap",
    );
    expectStateDelta(s, first, { "runner.credits": 4 });
    // None was removed from the game yet this turn, so Skorpios asks again.
    const second = corpAnswers(
      cashIn(first, "fermenter-2", "fermenter-cash"),
      "skorpios-rfg:fermenter-2",
    );
    expectStateDelta(first, second, { "runner.credits": 2 });
  });
});
