/**
 * Event accesses tests/state/events-guard.test.ts must see: each line that
 * has one ends with a comment saying which kind. Not imported by anything.
 */
import {
  carryEvents,
  recordEvent,
  takeEvents,
} from "../../src/state/events.js";
import type { StepResult } from "../../src/state/types/actions.js";
import type { GameEvent } from "../../src/state/types/events.js";
import type { GameState } from "../../src/state/types/game.js";

export function sampleEvents(
  state: GameState,
  step: StepResult,
  one: GameEvent,
): unknown[] {
  recordEvent(state, { kind: "discard_card", card: "c" }); // record
  const taken = takeEvents(state); // read
  carryEvents(state, state); // read
  const listed = step.events; // read
  const { events } = step; // read
  const kind = one.kind; // read
  const first = taken[0]; // read
  const byName = one["kind"]; // read
  for (const e of events) void e; // read
  const notAStep = { events: ["something else"] };
  return [listed, kind, first, byName, notAStep.events];
}
