import { CR } from "../../timing/labels.js";
import { log } from "../setupAndEnd/createGame.js";
import type { Action } from "../types/actions.js";
import type { GameState } from "../types/game.js";
import type { RuleCite } from "../types/restrictions.js";

/**
 * Comet: "you may play another event (without spending a [click]) after the
 * first one resolves." The Runner said yes, and plays that event now, as part
 * of the ability: not later in the turn, and with no [click] left if need be.
 */

/** Why the Runner cannot do this while the second event is being played. */
export function secondEventRefusal(
  state: GameState,
  action: Action,
): { error: string; cites: RuleCite[] } | null {
  if (
    !state.turn.cometFreeEvent ||
    state.timingKey !== "runner.takeAction" ||
    state.pendingChoice ||
    action.type === "play_event"
  ) {
    return null;
  }
  return {
    error: "The Runner is playing another event with Comet.",
    cites: [CR.playEvent],
  };
}

/** No event can be played, so the ability does nothing (CR 1.2.4). */
export function abandonSecondEvent(state: GameState): void {
  state.turn.cometFreeEvent = false;
  log(state, "Comet — no other event can be played; nothing happens.");
}
