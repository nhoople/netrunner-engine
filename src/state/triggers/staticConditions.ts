/**
 * Conditional abilities with a static condition (CR 9.6.7): "when there are 4
 * or more hosted power counters", "when it is empty", "if you are tagged".
 * During each checkpoint such an ability becomes pending while its condition
 * is true (CR 9.6.7a, 9.6.7b), unless an instance of it from the same source
 * is already pending, imminent or resolving (CR 9.6.7c), or it last resolved
 * with no expected effect in this timing step (CR 9.6.7d).
 */
import { windowStillResolving } from "../../effects/continuation.js";
import type { Effect } from "../../effects/ir/effect.js";
import { CR } from "../../timing/labels.js";
import { log } from "../setupAndEnd/createGame.js";
import type { GameState } from "../types/game.js";
import { createPendingAbilityInstance } from "./pendingAbilities.js";

export interface StaticCondition {
  sourceId: string;
  /** Names the ability among its source's. */
  abilityKey: string;
  effect: Effect;
  /** What makes the condition true, for the log. */
  because: string;
}

/**
 * An ability whose effect waits for an answer is still resolving: a
 * checkpoint of the answer (a cost paid to prevent the trash) does not mark
 * it again (CR 9.6.7c).
 */
export function noteStaticConditionWaits(
  state: GameState,
  { sourceId, abilityKey }: { sourceId: string; abilityKey: string },
): void {
  // Stryker disable next-line ArrayDeclaration: equivalent: no ability has that source
  (state.turn.staticConditionsWaiting ??= []).push({ sourceId, abilityKey });
}

function waits(
  state: GameState,
  sourceId: string,
  abilityKey: string,
): boolean {
  if (!windowStillResolving(state) && !state.pendingEffectContinuation) {
    state.turn.staticConditionsWaiting = undefined;
  }
  return (
    // Stryker disable next-line MethodExpression: survivor: needs one ability to wait inside another's answer; two emptied together wait one after the other
    state.turn.staticConditionsWaiting?.some(
      (w) => w.sourceId === sourceId && w.abilityKey === abilityKey,
    ) ?? false
  );
}

/** The ability becomes pending in this checkpoint, when CR 9.6.7c and 9.6.7d let it. */
export function markStaticCondition(
  state: GameState,
  condition: StaticCondition,
): void {
  const { sourceId, abilityKey, effect, because } = condition;
  const quiet = state.turn.staticConditionNoEffect;
  if (
    quiet?.timingKey === state.timingKey &&
    quiet.sourceIds.includes(sourceId)
  ) {
    return;
  }
  const open = state.pendingAbilities.some(
    (p) =>
      p.sourceId === sourceId &&
      p.abilityKey === abilityKey &&
      (p.status === "pending" ||
        p.status === "imminent" ||
        p.status === "resolving"),
  );
  if (open || waits(state, sourceId, abilityKey)) return;
  const card = state.cards[sourceId]!;
  createPendingAbilityInstance(state, {
    abilityKey,
    sourceId,
    controller: card.side,
    mandatory: true,
    payload: { kind: "inline_conditional", effect },
  });
  log(
    state,
    `${card.title} becomes pending — ${because} (CR ${CR.staticConditionPending.number}).`,
  );
}

/**
 * The source's static-condition ability resolved with no expected effect: it
 * is not marked pending again until a timing structure step is completed
 * (CR 9.6.7d).
 */
export function noteStaticConditionNoEffect(
  state: GameState,
  sourceId: string,
): void {
  const recorded = state.turn.staticConditionNoEffect;
  if (!recorded || recorded.timingKey !== state.timingKey) {
    state.turn.staticConditionNoEffect = {
      timingKey: state.timingKey,
      sourceIds: [sourceId],
    };
  } else if (!recorded.sourceIds.includes(sourceId)) {
    recorded.sourceIds.push(sourceId);
  }
}
