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
 * The engine offers the Runner each rezzed card at its trash cost, so
 * choosing a card is choosing X. Set up by legal actions: the Corp installs
 * PAD Campaign, Adonis Campaign and Caprice Nisei, each in a new remote, then
 * on its next turn a second PAD Campaign (left unrezzed) and, for the
 * control, a second Adonis Campaign, and rezzes all but the second PAD. On
 * the Runner's next turn they run HQ successfully, install Political
 * Operative and use it.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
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

/** Use Political Operative; the card ids the Runner is offered to trash. */
function useOperative(s: GameState): { s: GameState; offered: string[] } {
  s = act(s, {
    type: "use_paid_ability",
    cardId: OPERATIVE,
    abilityId: "political-operative-trash",
  });
  expect(s.pendingChoice?.chooser).toBe("runner");
  const offered = s
    .pendingChoice!.options.map((o) => o.id)
    .filter((id) => id !== "po:decline");
  return { s, offered };
}

const installedIn = (s: GameState, id: string) =>
  expect(s.cards[id]!.zone).toBe(`server:${serverOf(s, id)}:root`);

describe(
  "Political Operative trashes 1 rezzed card with trash cost equal to X (card text, CR 1.19.4, 1.14.5, 1.15.2b)",
  { timeout: 60_000 },
  () => {
    it("X=4 trashes the rezzed PAD Campaign, not the unrezzed one, and leaves the Runner at 2 credits", () => {
      const start = board(false);
      const { s: chosen, offered } = useOperative(start);
      expect(anyOrder(offered)).toEqual(
        anyOrder([`po:${PAD}`, `po:${ADONIS}`, `po:${CAPRICE}`]),
      );
      const labels = chosen.pendingChoice!.options.map((o) => o.label);
      expect(labels).toContain("Pay 4¢: trash PAD Campaign");
      expect(labels).toContain("Pay 3¢: trash Adonis Campaign");
      expect(labels).toContain("Pay 1¢: trash Caprice Nisei");

      const before = snapshot(start);
      const s = act(chosen, { type: "choose_option", optionId: `po:${PAD}` });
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
      const { s: chosen, offered } = useOperative(start);
      expect(anyOrder(offered)).toEqual(
        anyOrder([
          `po:${PAD}`,
          `po:${ADONIS}`,
          `po:${SECOND_ADONIS}`,
          `po:${CAPRICE}`,
        ]),
      );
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
