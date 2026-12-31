/**
 * Spending one click of the active player.
 */
import { activePlayer } from "../state/setupAndEnd/createGame.js";
import { spendClicks } from "../state/turnAndActions/clickHooks.js";
import type { ApplyResult } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import { CR } from "../timing/labels.js";
import { withCostCheckpoint } from "../legality/checkpoints.js";

function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
}

/** Spend `count` clicks of the active player as one cost, or say why not. */
function spendClick(state: GameState, count = 1): ApplyResult | null {
  if (activePlayer(state).clicks < count) {
    return fail("No unspent clicks.", [CR.spendClicks, CR.actionPhase]);
  }
  spendClicks(state, state.activeSide, count, { forAction: true });
  return null;
}

/**
 * Pay the click cost of a basic action, then the
 * checkpoint that follows any paid cost, before the action's effect
 * (CR 1.16.3, 10.3.4, 9.11.1a). `count` clicks are one cost: Enhanced Login
 * Protocol's extra click is paid with the run's own, and so is what `also`
 * pays, such as the credits of the action (CR 1.16.10b).
 */
export function spendActionClicks(
  state: GameState,
  openedBy: string,
  count = 1,
  also?: () => void,
): ApplyResult | null {
  let bad: ApplyResult | null = null;
  withCostCheckpoint(state, openedBy, () => {
    bad = spendClick(state, count);
    // Stryker disable next-line ConditionalExpression: equivalent: an action that cannot pay its clicks was refused before this
    if (!bad) also?.();
  });
  return bad;
}
