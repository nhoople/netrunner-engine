/**
 * Test helpers for the events a step records (TL-events). Engine code never
 * reads events (tests/state/events-guard.test.ts); tests do.
 */
import { takeEvents } from "../../src/state/events.js";
import type { GameEvent } from "../../src/state/types/events.js";
import type { GameState } from "../../src/state/types/game.js";

/**
 * The events recorded on `state` since it was made or last read, for a test
 * that calls a helper directly. A step's events come back from
 * `applyAction` instead.
 */
export function eventsOf(state: GameState): GameEvent[] {
  return takeEvents(state);
}

/**
 * Pending instances of `sourceId`'s abilities (with `abilityKey`, if given):
 * those waiting for the next checkpoint and those already pending
 * (CR 9.6.13c, 10.3.1a).
 */
export function pendingFrom(
  state: GameState,
  sourceId: string,
  abilityKey?: string,
): number {
  const key = (k: string) => abilityKey === undefined || k === abilityKey;
  const stored = state.turn.storedConditionalPending.filter(
    (m) => m.cardId === sourceId && key(m.abilityKey),
  ).length;
  const pending = state.pendingAbilities.filter(
    (p) => p.sourceId === sourceId && key(p.abilityKey),
  ).length;
  return stored + pending;
}

/** The events of one kind, in order. */
export function ofKind<K extends GameEvent["kind"]>(
  events: readonly GameEvent[],
  kind: K,
): Extract<GameEvent, { kind: K }>[] {
  return events.filter(
    (e): e is Extract<GameEvent, { kind: K }> => e.kind === kind,
  );
}
