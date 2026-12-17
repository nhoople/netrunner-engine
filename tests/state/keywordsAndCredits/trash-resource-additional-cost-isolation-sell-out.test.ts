/**
 * Isolation and Sell Out: "As an additional cost to play this event, trash
 * 1 installed resource", written from the CR and the printed text alone.
 *
 * Isolation (play cost 2): "As an additional cost to play this event,
 * trash 1 installed resource. Gain 7[credit]."
 * Sell Out (play cost 1): "As an additional cost to play this event, trash
 * 1 installed resource. Gain 4[credit] and draw 2 cards."
 *
 * - CR 1.16.10: "A player must pay all additional costs along with any
 *   regular costs in order to initiate an effect." With no installed
 *   resource the event cannot be played (CR 1.16.1: "If a player cannot
 *   pay the full cost ... they cannot use the effect").
 * - CR 1.15.2b: the Runner, who pays, picks among valid cards only.
 * - CR 1.19.1: trashing moves a card to its owner's discard pile.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import { act, endTurn, newGame, runnerInstall } from "../../helpers/game.js";

/**
 * Runner turn 1 with `resources` installed and `event` in the grip, at 5
 * credits.
 */
function board(event: string, resources: readonly string[]): GameState {
  let s = newGame({ grip: [...resources, event] });
  s = endTurn(s);
  // Credits for the installs, then 5 to play with: how the Runner got them
  // is not under test.
  s.runner.credits = 10;
  for (const r of resources) s = runnerInstall(s, `${r}-1`);
  s.runner.credits = 5;
  return s;
}

const playEvent = (cardId: string) => ({ type: "play_event", cardId }) as const;

const zoneOf = (s: GameState, id: string) => s.cards[id]!.zone;

const EVENTS = [
  { title: "Isolation", id: "isolation", credits: 5 - 2 + 7, draws: 0 },
  { title: "Sell Out", id: "sell-out", credits: 5 - 1 + 4, draws: 2 },
] as const;

for (const event of EVENTS) {
  const cardId = `${event.id}-1`;
  describe(`${event.title}: trash 1 installed resource as an additional cost (CR 1.16.10, 1.15.2b)`, () => {
    it(`with only Daily Casts installed, Daily Casts is trashed with no choice and the Runner ends with ${event.credits} credits`, () => {
      const before = board(event.id, ["daily-casts"]);
      const grip = before.runner.hand.length;
      const s = act(before, playEvent(cardId));
      expect(s.pendingChoice).toBeNull();
      expect(zoneOf(s, "daily-casts-1")).toBe("runner:heap");
      expect(s.runner.discardPile).toEqual(["daily-casts-1", cardId]);
      expect(s.runner.credits).toBe(event.credits);
      expect(s.runner.hand).toHaveLength(grip - 1 + event.draws);
    });

    it(`with Daily Casts and Fan Site installed, the Runner is offered both, picks Fan Site, and Daily Casts stays; the Runner ends with ${event.credits} credits`, () => {
      const before = board(event.id, ["daily-casts", "fan-site"]);
      const grip = before.runner.hand.length;
      let s = act(before, playEvent(cardId));
      expect(s.pendingChoice?.chooser).toBe("runner");
      const options = s.pendingChoice!.options;
      expect(options).toHaveLength(2);
      const named = ["daily-casts-1", "fan-site-1"].filter((id) =>
        options.some((o) => o.id.includes(id)),
      );
      expect(anyOrder(named)).toEqual(
        anyOrder(["daily-casts-1", "fan-site-1"]),
      );

      const fanSite = options.find((o) => o.id.includes("fan-site-1"))!;
      s = act(s, { type: "choose_option", optionId: fanSite.id });
      expect(s.pendingChoice).toBeNull();
      expect(zoneOf(s, "fan-site-1")).toBe("runner:heap");
      expect(zoneOf(s, "daily-casts-1")).toBe("runner:installed");
      expect(anyOrder(s.runner.discardPile)).toEqual(
        anyOrder(["fan-site-1", cardId]),
      );
      expect(s.runner.credits).toBe(event.credits);
      expect(s.runner.hand).toHaveLength(grip - 1 + event.draws);
    });

    it("control: with no installed resource it cannot be played, and the credits and grip are unchanged", () => {
      const s = board(event.id, []);
      const grip = [...s.runner.hand];
      expect(s.timingKey).toBe("runner.takeAction");
      expect(
        legalActions(s).some(
          (a) => a.type === "play_event" && a.cardId === cardId,
        ),
      ).toBe(false);
      const refused = applyAction(s, playEvent(cardId));
      expect(refused.ok).toBe(false);
      expect(s.runner.credits).toBe(5);
      expect(s.runner.hand).toEqual(grip);
      expect(s.runner.hand).toContain(cardId);
    });
  });
}
