/**
 * What the Runner paid for during an access: to trash the accessed card, to
 * steal it, or to host it. The abilities that met their condition as the cost
 * was paid resolve first (CR 1.16.3, 1.16.10c, 10.3.4; Shackleton Grid's
 * ruling 2). When one of them asks a player something, what was paid for
 * waits in `pendingPaidAccess`, and `goOnAfterAnswer` takes it up again.
 * An end of the run, a trace and a psi game make it wait too, but do not go
 * through `goOnAfterAnswer`: no card starts one of them from such a payment.
 */
import { effectResolutionBlocked } from "../../effects/continuation.js";
import { withCostCheckpoint } from "../../legality/checkpoints.js";
import type { GameState, PaidAccess } from "../types/game.js";
import { accessedCardMoved } from "./movedDuringAccess.js";

/** Something has to resolve before the game goes on, or the game is over. */
function effectsWaiting(state: GameState): boolean {
  return Boolean(
    state.done || state.pendingEndTheRun || effectResolutionBlocked(state),
  );
}

/** Pay, and resolve what paying started. True when what was paid for waits. */
export function payDuringAccess(
  state: GameState,
  openedBy: string,
  paid: PaidAccess,
  pay: () => void,
): boolean {
  withCostCheckpoint(state, openedBy, pay);
  state.pendingPaidAccess = paid;
  return effectsWaiting(state);
}

/**
 * What was paid for, to carry out now. Null when the card is no longer being
 * accessed: a card that moved while it waited is a new object (CR 1.12.1).
 */
export function takePaidAccess(state: GameState): PaidAccess | null {
  const paid = state.pendingPaidAccess!;
  state.pendingPaidAccess = undefined;
  // Stryker disable next-line ConditionalExpression,OptionalChaining: equivalent: no ability a payment triggers ends this access without moving the card
  if (state.run?.accessingCardId !== paid.cardId) return null;
  return accessedCardMoved(state, paid.cardId) ? null : paid;
}
