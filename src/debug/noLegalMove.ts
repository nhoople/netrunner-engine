/**
 * The no-legal-move check: once an open choice or interrupt window is
 * answered, some player can act, unless the game is over (CR 9.2.2, 9.2.4: a
 * timing structure goes on to its next step). A position that breaks this
 * is a stuck game: no action the engine lists moves it on.
 *
 * This module only reports, as `src/debug/invariants.ts` does. Tests run it
 * after every `applyAction` through `setApplyHook` (see
 * `tests/setup/invariants.ts`), and its finding goes in the same baseline.
 */
import { queryLegality } from "../legality/query.js";
import type { GameState } from "../state/types/game.js";
import { PROBLEM_RULES, type Problem } from "./invariants.js";

/** What a player answers before play goes on: a choice, a window, a bid. */
const WAITING = [
  "pendingChoice",
  "pendingCost",
  "pendingDamage",
  "pendingTags",
  "pendingTrashProgram",
  "pendingSabotage",
  "pendingExpose",
  "pendingTrashPrevent",
  "pendingEndTheRun",
  "pendingSubroutineBreak",
  "trace",
  "psi",
] as const satisfies readonly (keyof GameState)[];

/** The problem when an answer to what `before` was waiting for left `after` stuck. */
export function noLegalMoveAfterAnswer(
  before: GameState,
  after: GameState,
): Problem | null {
  if (after.done || after.winner) return null;
  const answered = WAITING.filter((key) => before[key]);
  if (answered.length === 0) return null;
  if (queryLegality(after).legal.length > 0) return null;
  return {
    code: "NO_LEGAL_MOVE",
    id: after.activeSide,
    message: `no player has a legal move at ${after.timingKey} once the ${answered.join(", ")} was answered`,
    rules: PROBLEM_RULES.NO_LEGAL_MOVE,
  };
}
