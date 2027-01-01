/**
 * The no-legal-move check: while the game waits for an answer, and once it
 * has one, some player can act, unless the game is over (CR 9.2.2, 9.2.4: a
 * timing structure goes on to its next step). A position that breaks this
 * is a stuck game: no move a player is offered goes on.
 *
 * A seat is offered only the moves that name it as their player
 * (`actorFor` in `src/legality/query.ts`), so a move that names nobody does
 * not count, and is a problem of its own.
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

/** What `state` waits for, the Runner's decisions about an accessed card among them (CR 7.2). */
const waitingFor = (state: GameState): string[] => [
  ...WAITING.filter((key) => state[key]),
  ...(state.run?.accessingCardId ? ["access"] : []),
];

/**
 * The problem when `after` waits for an answer, or an answer to what
 * `before` was waiting for led to it, and no player has a move there; or
 * when a move listed there names no player.
 */
export function noLegalMoveAfterAnswer(
  before: GameState,
  after: GameState,
): Problem | null {
  if (after.done || after.winner) return null;
  const waiting = waitingFor(after);
  const answered = waitingFor(before);
  if (waiting.length === 0 && answered.length === 0) return null;
  const { legal } = queryLegality(after);
  const nobodys = legal.filter((entry) => entry.actor === "system");
  if (nobodys.length > 0) {
    const types = [...new Set(nobodys.map((entry) => entry.action.type))];
    return {
      code: "MOVE_WITHOUT_PLAYER",
      id: after.activeSide,
      message: `no player is offered ${types.join(", ")} at ${after.timingKey}`,
      rules: PROBLEM_RULES.MOVE_WITHOUT_PLAYER,
    };
  }
  if (legal.length > 0) return null;
  const since =
    waiting.length > 0
      ? `while the ${waiting.join(", ")} waits for an answer`
      : `once the ${answered.join(", ")} was answered`;
  return {
    code: "NO_LEGAL_MOVE",
    id: after.activeSide,
    message: `no player has a legal move at ${after.timingKey} ${since}`,
    rules: PROBLEM_RULES.NO_LEGAL_MOVE,
  };
}
