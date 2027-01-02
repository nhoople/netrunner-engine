import type { GameState } from "../state/types/game.js";
import type { PendingEffectContinuation } from "../state/types/pendingChoices.js";
import { pendingAbilitiesWithStatus } from "../state/triggers/pendingAbilities.js";

function chainAfter(
  first: PendingEffectContinuation,
  later: PendingEffectContinuation,
): PendingEffectContinuation {
  if (!first.followedBy) return { ...first, followedBy: later };
  return { ...first, followedBy: chainAfter(first.followedBy, later) };
}

/** Queue `next` to run before any continuation already waiting. */
export function deferContinuationBefore(
  state: GameState,
  next: PendingEffectContinuation,
): void {
  const prior = state.pendingEffectContinuation;
  state.pendingEffectContinuation = prior ? chainAfter(next, prior) : next;
}

/** Queue `next` to run after any continuation already waiting. */
export function deferContinuationAfter(
  state: GameState,
  next: PendingEffectContinuation,
): void {
  const prior = state.pendingEffectContinuation;
  state.pendingEffectContinuation = prior ? chainAfter(prior, next) : next;
}

/** True while a paused window still has to resolve before a continuation. */
export function effectResolutionBlocked(state: GameState): boolean {
  return Boolean(
    state.pendingChoice ||
    state.pendingTrashProgram ||
    state.pendingSabotage ||
    state.pendingDamage ||
    state.pendingTags ||
    state.pendingExpose ||
    state.pendingTrashPrevent ||
    state.trashingTogether ||
    state.trace ||
    state.psi,
  );
}

/**
 * True while an ability of a reaction window is still resolving, so what comes
 * after the window waits (CR 9.2.8d): it asked a player something, or it
 * breaches a server (Raymond Flint), during a run or with none in progress.
 */
export function windowStillResolving(state: GameState): boolean {
  return (
    effectResolutionBlocked(state) ||
    Boolean(state.pendingStandaloneBreach && !state.run) ||
    Boolean(state.run?.pendingNestedBreach)
  );
}

/**
 * A breach an ability asked for begins: what waited behind it goes on only
 * once it is complete (CR 9.2.8d, 10.3.2), not when a question asked during
 * the breach is answered.
 */
export function holdUntilBreachEnds(state: GameState): void {
  const continuation = state.pendingEffectContinuation ?? null;
  const abilityIds = pendingAbilitiesWithStatus(state, "pending").map(
    (p) => p.id,
  );
  state.pendingEffectContinuation = null;
  state.heldUntilBreachEnds = { continuation, abilityIds };
}

/**
 * Whether an effect is still to be carried out, here or once the breach it
 * waits behind is complete.
 */
export function effectStillWaits(state: GameState): boolean {
  return Boolean(
    state.pendingEffectContinuation || state.heldUntilBreachEnds?.continuation,
  );
}

/** The breach is over: what waited for it may go on. */
export function releaseAfterBreach(state: GameState): void {
  const held = state.heldUntilBreachEnds;
  if (!held) return;
  state.heldUntilBreachEnds = null;
  // Stryker disable next-line ConditionalExpression: equivalent: with nothing held it would queue nothing after what already waits
  if (held.continuation) deferContinuationAfter(state, held.continuation);
}
