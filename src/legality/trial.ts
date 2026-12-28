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
 * something first can change what the run costs (Reprise adding Ruhr Valley
 * to HQ), so it is enough that one answer leads to the run.
 */
export function eventCanRun(
  state: GameState,
  play: Action,
  serverId: ServerId,
): boolean {
  return withoutAsking(() => {
    const tried = applyActionCore(state, play);
    if (!tried.ok) return false;
    return !tried.state.pendingChoice || reachesRun(tried.state, serverId);
  });
}

/**
 * True when the run on `serverId` that `state` is on the way to has begun,
 * or its cost can be paid now, or after an answer to the open question.
 */
function reachesRun(
  state: GameState,
  serverId: ServerId,
  answers = 3,
): boolean {
  if (state.run || canPayToRun(state, serverId, {})) return true;
  // Stryker disable next-line ConditionalExpression,BooleanLiteral: survivor: it only bounds the search; no run event asks this many questions
  if (answers === 0) return false;
  // Stryker disable next-line ArrayDeclaration: equivalent: an answer to no question is refused
  return (state.pendingChoice?.options ?? []).some((option) => {
    const next = applyActionCore(state, {
      type: "choose_option",
      optionId: option.id,
    });
    // Stryker disable next-line ArithmeticOperator: survivor: it only bounds the search
    return next.ok && reachesRun(next.state, serverId, answers - 1);
  });
}
