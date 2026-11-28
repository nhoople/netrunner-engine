/**
 * Hand-built state that tests/repo/hand-built-state.ts must see, and writes
 * it must not count, for the scanner check in
 * tests/repo/hand-built-state.test.ts. Not imported by anything.
 */
import type { GameState } from "../../src/state/types/game.js";
import type { RunState } from "../../src/state/types/run.js";

declare function runState(server: string): RunState;

export function sampleSetup(state: GameState, saved: RunState): void {
  // A run object written by hand, over several lines.
  state.run = {
    ...saved,
    phase: "encounter",
  };
  // A run object from a local factory.
  state.run = runState("hq");
  // A run object through a cast.
  (state as { run: RunState | null }).run = saved;
  // A card's zone written by hand, through an element access and Object.assign.
  state.cards["sample"]!.zone = "corp:hq";
  state.cards["sample"]!["zone"] = "corp:rd";
  Object.assign(state.cards["sample"]!, { zone: "corp:archives" as const });
  // Ending a run, comparing a zone, and a local zone are not counted.
  state.run = null;
  if (state.cards["other"]!.zone === "corp:hq") state.run = undefined as never;
  const zone = "corp:hq";
  void zone;
}
