/**
 * Made-up names cast past tsc, which tests/repo/term-denylist.test.ts must
 * find (CR audit tool 1.20). Not imported by anything, and left out of the
 * term check's scan of the tree.
 */
import type { GameState } from "../../src/state/types/game.js";
import type { ZoneId } from "../../src/state/types/shared.js";

export function sampleCasts(state: GameState): void {
  // A zone the engine does not have (its hand zone is "corp:hq").
  state.cards["sample"]!.zone = "corp:hand" as unknown as ZoneId;
  // A run phase the engine does not have (its phase is "approach_ice").
  state.run = { attackedServerId: "hq", phase: "approach" } as never;
  // A server zone without its "server:" prefix.
  state.cards["ice"]!.zone = "hq:ice" as ZoneId;
}
