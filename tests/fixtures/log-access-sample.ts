/**
 * Log accesses tests/state/log-guard.test.ts must see: each line that has one
 * ends with a comment saying which kind. Not imported by anything.
 */
import type { GameState } from "../../src/state/types/game.js";

export function sampleLog(state: GameState, maybe?: GameState): string[] {
  state.log.push("a push"); // write
  state.log = []; // write
  maybe!.log.splice(0, 1); // write
  (state.log as string[]).length = 0; // write
  state["log"].unshift("by element access"); // write
  state.log[0] = "an item"; // write
  const count = state.log.length; // read
  const last = maybe?.log.at(-1); // read
  const { log } = state; // read
  const notAState = { log: ["a log on something else"] };
  return [String(count), String(last), ...log, ...notAState.log];
}
