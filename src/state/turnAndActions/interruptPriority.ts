import type { GameState } from "../types/game.js";
import type { Side } from "../types/shared.js";

/**
 * Whose turn it is in an interrupt window both players may act in. Every
 * such window (a subroutine about to be broken, damage) keeps this record
 * and passes through the functions here (CR 9.2.9c).
 */
export interface InterruptPriority {
  /**
   * Who holds priority: the active player first (CR 9.2.9c). Left out, the
   * active player.
   */
  priorityHolder?: Side;
  /**
   * The holder received priority from the other player's pass and has not
   * acted since: their pass closes the window (CR 9.2.9c).
   */
  passedTo?: boolean;
}

export function otherSide(side: Side): Side {
  return side === "corp" ? "runner" : "corp";
}

/** Who holds priority in an open interrupt window (CR 9.2.9c). */
export function interruptPriorityHolder(
  window: InterruptPriority,
  state: GameState,
): Side {
  return window.priorityHolder ?? state.activeSide;
}

/**
 * The holder passes. The other player receives priority; once a player who
 * received it from their opponent passes without acting, the window closes
 * (CR 9.2.9c). Returns true when this pass closes it.
 */
export function passInterruptPriority(
  window: InterruptPriority,
  state: GameState,
): boolean {
  if (window.passedTo) return true;
  window.priorityHolder = otherSide(interruptPriorityHolder(window, state));
  window.passedTo = true;
  return false;
}

/**
 * The holder acted, so they keep priority, and a pass by either player no
 * longer closes the window until the other has had it again (CR 9.2.9c).
 */
export function noteActWithInterruptPriority(
  window: InterruptPriority | null | undefined,
): void {
  if (window) window.passedTo = false;
}
