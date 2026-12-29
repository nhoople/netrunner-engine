import { CR } from "../../timing/labels.js";
import { enterStep } from "../../timing/machine.js";
import { log } from "../setupAndEnd/createGame.js";
import type { Action } from "../types/actions.js";
import type { GameState } from "../types/game.js";
import type { RuleCite } from "../types/restrictions.js";

/**
 * Comet: "you may play another event (without spending a [click]) after the
 * first one resolves." The Runner said yes, and plays that event now, as part
 * of the ability: not later in the turn, and with no [click] left if need be.
 */

/** The Runner said yes, and is to play the second event now. */
export function playingSecondEvent(state: GameState): boolean {
  return (
    state.turn.cometFreeEvent === true &&
    state.timingKey === "runner.takeAction" &&
    !state.pendingChoice
  );
}

/** Why the Runner cannot do this while the second event is being played. */
export function secondEventRefusal(
  state: GameState,
  action: Action,
): { error: string; cites: RuleCite[] } | null {
  if (
    !playingSecondEvent(state) ||
    action.type === "play_event" ||
    action.type === "pass_window"
  ) {
    return null;
  }
  return {
    error: "The Runner is playing another event with Comet.",
    cites: [CR.playEvent],
  };
}

/**
 * The Runner plays no other event after all (CR 9.6.9c), and the first event's
 * action is complete. The engine never does this for them: that the grip holds no event
 * they can play is hidden from the Corp (CR 10.2.2a, 10.2.2b).
 */
export function passSecondEvent(state: GameState): void {
  state.turn.cometFreeEvent = false;
  log(state, "Comet — no other event is played.");
  enterStep(state, "runner.actionPaw");
}
