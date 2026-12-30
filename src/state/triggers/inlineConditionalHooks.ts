/**
 * Flag-driven / synthesized Effect conditionals. Notes for 10.3.1a (phase 3).
 */
import type { Effect } from "../../effects/ir/effect.js";
import type { GameState } from "../types/game.js";
import type { Side } from "../types/shared.js";

export type InlineConditionalPendingMark = {
  cardId: string;
  abilityKey: string;
  controller: Side;
  mandatory: boolean;
  effect: Effect;
  logLine: string;
  /** Delayed / persistent abilities that outlive the source (CR 9.6.13c). */
  independentOfSource?: boolean;
  /**
   * The other player and spectators may not learn of this instance wherever
   * its source goes (the Shard question, CR 10.2.2a, 10.2.2b).
   */
  sourceHiddenFromOpponent?: boolean;
  /** Met as an encounter began; ending the run cancels it (CR 6.8.2b). */
  encounterBegins?: boolean;
};

/** Queue an inline Effect conditional for the next 10.3.1a checkpoint. */
export function noteInlineConditional(
  state: GameState,
  mark: InlineConditionalPendingMark,
): void {
  if (!state.turn.inlineConditionalPending) {
    state.turn.inlineConditionalPending = [];
  }
  const q = state.turn.inlineConditionalPending;
  if (
    q.some(
      (m) =>
        m.cardId === mark.cardId &&
        m.abilityKey === mark.abilityKey &&
        m.logLine === mark.logLine,
    )
  ) {
    return;
  }
  q.push(mark);
}

/** Whether an ability has met its condition since the last checkpoint. */
export function conditionsNoted(state: GameState): boolean {
  return (
    // Stryker disable next-line ArrayDeclaration,ConditionalExpression,EqualityOperator: equivalent: only the tag window asks, and with nothing noted its checkpoint does nothing and the tags are taken at once
    (state.turn.inlineConditionalPending ?? []).length > 0 ||
    // Stryker disable next-line ArrayDeclaration,ConditionalExpression,EqualityOperator: equivalent: only the tag window asks, and with nothing noted its checkpoint does nothing and the tags are taken at once
    (state.turn.storedConditionalPending ?? []).length > 0
  );
}
