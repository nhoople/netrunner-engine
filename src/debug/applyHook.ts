/**
 * A debug hook that runs after each top-level `applyAction` that succeeds.
 * Tests use it to check state invariants after every action
 * (`tests/setup/invariants.ts`). Unset by default; the engine never sets it.
 */

import type { Action } from "../state/types/actions.js";
import type { GameEvent } from "../state/types/events.js";
import type { GameState } from "../state/types/game.js";

/**
 * `state` is the state `applyAction` returns, `events` the events of that
 * step, and `before` the state the action was applied to.
 */
export type ApplyHook = (
  state: GameState,
  action: Action,
  events: readonly GameEvent[],
  before: GameState,
) => void;

let hook: ApplyHook | null = null;

/** Set (or clear, with null) the hook. Returns the previous one. */
export function setApplyHook(next: ApplyHook | null): ApplyHook | null {
  const previous = hook;
  hook = next;
  return previous;
}

/** Called by `applyAction` with the state it returns and its events. */
export function runApplyHook(
  state: GameState,
  action: Action,
  events: readonly GameEvent[],
  before: GameState,
): void {
  if (hook) hook(state, action, events, before);
}
