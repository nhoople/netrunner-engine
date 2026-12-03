/**
 * The one writer of events (TL-events; the types are in `types/events.ts`).
 *
 * A step's events ride beside the game state, never inside it: they are kept
 * in a table keyed by the state object they were recorded on, which
 * `cloneState` does not copy. So:
 *
 * - A legality trial works on a copy (`applyTakes`, or `cloneState` then a
 *   helper). Its events stay with the copy and are dropped with it; the real
 *   state gets none.
 * - `applyAction` works on a copy too. When it takes the action, it hands
 *   the copy's events back with the new state (`takeEvents`) and clears
 *   them, so a state carries no events into the next step. When it refuses
 *   the action, the copy is dropped and the step returns none (CR 1.16.1).
 * - An action that resolves another action inside it (`applyActionCore`
 *   called during a step) continues on that one's copy, so the events so
 *   far move with it (`carryEvents`).
 *
 * No engine rule reads an event: only `applyAction` takes them, to return
 * them (tests/state/events-guard.test.ts fails on any other reader).
 */
import type { GameEvent } from "./types/events.js";
import type { GameState } from "./types/game.js";

const recorded = new WeakMap<GameState, GameEvent[]>();

/** Record that `event` happened in `state`. Called by the helper that did it. */
export function recordEvent(state: GameState, event: GameEvent): void {
  const list = recorded.get(state);
  if (list) list.push(event);
  else recorded.set(state, [event]);
}

/**
 * The events recorded on `state`, in order, which are then cleared from it.
 * Only `applyAction` calls this, to return a step's events.
 */
export function takeEvents(state: GameState): GameEvent[] {
  const list = recorded.get(state) ?? [];
  recorded.delete(state);
  return list;
}

/**
 * `to` continues the step that `from` was in (an action resolved inside an
 * action, on a copy): put `from`'s events before `to`'s. `from` keeps its
 * own, so a trial copy that is dropped takes nothing from it.
 */
export function carryEvents(from: GameState, to: GameState): void {
  if (from === to) return;
  const before = recorded.get(from);
  if (!before || before.length === 0) return;
  recorded.set(to, [...before, ...(recorded.get(to) ?? [])]);
}
