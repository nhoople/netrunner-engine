/**
 * Political Operative trashes 1 rezzed card whose trash cost equals the X
 * credits paid: only a rezzed card with that trash cost can be trashed, an
 * unrezzed copy cannot, and when two rezzed cards share that trash cost the
 * Runner chooses. Expected values come from the printed text and the
 * Comprehensive Rules (v26.03) alone.
 *
 * - Political Operative: "Install only if you made a successful run on HQ
 *   this turn. [trash], X[credit]: Trash 1 rezzed card with trash cost
 *   equal to X."
 * - PAD Campaign trash cost 4, Adonis Campaign trash cost 3, Caprice Nisei
 *   trash cost 1 (printed).
 * - CR 1.19.4: "The symbol {trash} represents trashing the object it appears
 *   on. It is used as a cost for certain abilities."
 * - CR 1.14.5: "Unless otherwise noted, the controller of an ability carries
 *   out its effects and makes any choices required."
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction."
 *
 * - CR 1.16.2c: "Before a player pays such a cost, they choose and announce a
 *   positive integer or 0 to be the value for X."
 *
 * The engine first offers the Runner each X that is the trash cost of a rezzed
 * card, then, when two rezzed cards share it, which one. Set up by legal actions: the Corp installs
 * PAD Campaign, Adonis Campaign and Caprice Nisei, each in a new remote, then
 * on its next turn a second PAD Campaign (left unrezzed) and, for the
 * control, a second Adonis Campaign, and rezzes all but the second PAD. On
 * the Runner's next turn they run HQ successfully, install Political
 * Operative and use it.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

const OPERATIVE = "political-operative-1";
const PAD = "pad-campaign-1";
const UNREZZED_PAD = "pad-campaign-2";
const ADONIS = "adonis-campaign-1";
const SECOND_ADONIS = "adonis-campaign-2";
const CAPRICE = "caprice-nisei-1";

/** Political Operative installed after a successful HQ run, 6 credits. */
function board(secondAdonis: boolean): GameState {
  let s = newGame({
    hq: [
      "pad-campaign",
      "adonis-campaign",
      "caprice-nisei",
      "pad-campaign",
      ...(secondAdonis ? ["adonis-campaign"] : []),
    ],
    grip: ["political-operative"],
  });
  s = corpInstall(s, PAD, "new");
  s = corpInstall(s, ADONIS, "new");
  s = corpInstall(s, CAPRICE, "new");
  s = endTurn(s);
  s = toCorpAction(s);
  s = corpInstall(s, UNREZZED_PAD, "new");
  if (secondAdonis) s = corpInstall(s, SECOND_ADONIS, "new");
  // Enough credits for every rez: set, not earned.
  s.corp.credits = 20;
  const rezzed = [
    PAD,
    ADONIS,
    CAPRICE,
    ...(secondAdonis ? [SECOND_ADONIS] : []),
  ];
  for (const id of rezzed) s = rez(s, id);
  s = toRunnerAction(s);
  s = startRun(s, "hq", "breach", null);
  s = passRun(s);
  s = toRunnerAction(s);
  s = runnerInstall(s, OPERATIVE);
  // 6 credits to pay X with: set, not earned.
  s.runner.credits = 6;
  for (const id of rezzed) expect(s.cards[id]!.rezzed).toBe(true);
  expect(s.cards[UNREZZED_PAD]!.rezzed).toBe(false);
  return s;
}

const offers = (s: GameState) => {
  expect(s.pendingChoice?.chooser).toBe("runner");
  return s.pendingChoice!.options.map((o) => o.id);
};

/** Use Political Operative for X; the values of X the Runner was offered. */
function useOperative(
  s: GameState,
  x: number,
): { s: GameState; offered: string[] } {
  s = act(s, {
    type: "use_paid_ability",
    cardId: OPERATIVE,
    abilityId: "political-operative-trash",
  });
  const offered = offers(s);
  // Nothing is paid until X is chosen.
  expect(s.runner.credits).toBe(6);
  expect(s.cards[OPERATIVE]!.zone).toBe("runner:installed");
  s = act(s, { type: "choose_option", optionId: `cost-x:${x}` });
  return { s, offered };
}

/** X may be any number the Runner can pay, 0 included (CR 1.16.2c). */
const EVERY_X = [0, 1, 2, 3, 4, 5, 6].map((x) => `cost-x:${x}`);

const installedIn = (s: GameState, id: string) =>
  expect(s.cards[id]!.zone).toBe(`server:${serverOf(s, id)}:root`);

describe(
  "Political Operative trashes 1 rezzed card with trash cost equal to X (card text, CR 1.19.4, 1.14.5, 1.15.2b)",
  { timeout: 60_000 },
  () => {
    it("X=4 trashes the rezzed PAD Campaign, not the unrezzed one, and leaves the Runner at 2 credits", () => {
      const start = board(false);
      const before = snapshot(start);
      const { s, offered } = useOperative(start, 4);
      expect(offered).toEqual(EVERY_X);
      expectStateDelta(before, snapshot(s), {
        "runner.credits": -4,
        [`cards.${PAD}.zone`]: { to: "corp:archives" },
      });
      expect(s.runner.credits).toBe(2);
      expect(s.cards[PAD]!.zone).toBe("corp:archives");
      expect(s.cards[OPERATIVE]!.zone).toBe("runner:heap");
      for (const id of [UNREZZED_PAD, ADONIS, CAPRICE]) installedIn(s, id);
    });

    it("control: X=3 with two rezzed Adonis Campaigns, the Runner chooses which one is trashed", () => {
      const start = board(true);
      const { s: chosen, offered } = useOperative(start, 3);
      expect(offered).toEqual(EVERY_X);
      // Both are paid before the card is chosen (CR 9.5.7c).
      expect(chosen.runner.credits).toBe(3);
      expect(chosen.cards[OPERATIVE]!.zone).toBe("runner:heap");
      expect(offers(chosen)).toEqual([`po:${ADONIS}`, `po:${SECOND_ADONIS}`]);
      const s = act(chosen, {
        type: "choose_option",
        optionId: `po:${SECOND_ADONIS}`,
      });
      expect(s.runner.credits).toBe(3);
      expect(s.cards[SECOND_ADONIS]!.zone).toBe("corp:archives");
      expect(s.cards[OPERATIVE]!.zone).toBe("runner:heap");
      for (const id of [PAD, UNREZZED_PAD, ADONIS, CAPRICE]) installedIn(s, id);
    });
  },
);
