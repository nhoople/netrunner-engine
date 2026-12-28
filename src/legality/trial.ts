/**
 * Costs and conditions that only the apply path computes in full: legality
 * asks apply instead of keeping its own copy.
 *
 * A rez cost has more than a dozen modifiers (CR 1.16.2a: Asteroid Belt's
 * advancement discount, Hernando Cortez, Watchdog, recurring credits, a
 * forfeit discount), and a steal can carry effect costs (SDS Drone
 * Deployment). A copy of that arithmetic in the candidate builder drifts
 * from apply, and a move apply takes but the list leaves out can never be
 * made at the table. So the candidate builder settles the move's shape
 * (the window, the target, rezzed or not) and this tries the move itself.
 */
import { applyActionCore } from "../actions/apply.js";
import { canPayToRun } from "../state/run/runInitiateTax.js";
import { withoutAsking } from "../state/keywordsAndCredits/creditChoice.js";
import type { Action } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { ServerId } from "../state/types/servers.js";

/**
 * True when apply takes `action` in `state`. Apply works on a copy, so
 * `state` is not changed (CR 1.16.1, 1.16.2a, 1.16.10b).
 */
export function applyTakes(state: GameState, action: Action): boolean {
  return withoutAsking(() => applyActionCore(state, action).ok);
}

/**
 * True when the run event `play` plays reaches its run on `serverId` with
 * every cost to run it paid. Those costs are paid when the server is
 * announced, after the event is paid for (CR 6.3.2b, 8.6.7b), so what the
 * Runner gains in between counts, and so do the event's own credits (Swift,
 * Early Bird, Aircheck; CR 8.6.7e, 8.6.7f, 1.10.4c). An event that asks
 * something first is weighed as it asks: no answer may lead to a cost the
 * Runner cannot pay (CR 1.16.10b).
 */
export function eventCanRun(
  state: GameState,
  play: Action,
  serverId: ServerId,
): boolean {
  return withoutAsking(() => {
    let tried = applyActionCore(state, play);
    // X is announced as the event is paid for (CR 1.16.2c).
    const x = tried.ok
      ? tried.state.pendingChoice?.options.find((o) =>
          o.id.startsWith("bribery-x:"),
        )
      : undefined;
    if (tried.ok && x) {
      tried = applyActionCore(tried.state, {
        type: "choose_option",
        optionId: x.id,
      });
    }
    if (!tried.ok) return false;
    const after = tried.state;
    const asks = Boolean(after.pendingChoice) && !after.run;
    return !asks || canPayToRun(after, serverId, {});
  });
}
