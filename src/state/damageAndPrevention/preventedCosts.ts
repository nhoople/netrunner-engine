/**
 * Costs that cannot be paid because a mandatory interrupt or static ability
 * would prevent part of them (CR 1.16.1b): a tag while Jesminder Sareen or
 * Dorm Computer prevents it, net damage while Guru Davinder does, any damage
 * while Leverage or The Noble Path does.
 */
import { abilitiesSuppressed } from "../continuous/abilities.js";
import type { GameState } from "../types/game.js";

/** Jesminder Sareen: the card that prevents 1 tag the first time each run. */
export function findPreventFirstTagEachRun(state: GameState): string | null {
  const idCard = state.cards[state.runner.identityId];
  if (
    idCard?.preventFirstTagEachRun &&
    !abilitiesSuppressed(state, idCard.id)
  ) {
    return idCard.id;
  }
  for (const rid of state.runner.installed) {
    if (abilitiesSuppressed(state, rid)) continue;
    if (state.cards[rid]?.preventFirstTagEachRun) return rid;
  }
  return null;
}

/**
 * The run during which the Runner would take tags, or null outside a run.
 * Jesminder Sareen prints "the first time each run you would take 1 or more
 * tags": the run records that first time, so a second run in the same turn
 * meets it again (CR 1.2.1, 9.9.5a).
 */
export function runForTags(state: GameState): GameState["run"] {
  return state.run && !state.run.isPostRunBreach ? state.run : null;
}

/**
 * Whether taking `amount` tags as a cost would be prevented, in whole or in
 * part, so that the cost cannot be paid (CR 1.16.1b). Tags that "cannot be
 * avoided" are not prevented (CR 1.2.2, 9.9.5).
 */
export function tagCostPrevented(
  state: GameState,
  amount: number,
  cannotBeAvoided: boolean,
): boolean {
  if (amount <= 0 || cannotBeAvoided) return false;
  if (state.run?.preventAllTagsThisRun) return true;
  const run = runForTags(state);
  return (
    run !== null &&
    !run.runnerWouldTakeTagsThisRun &&
    findPreventFirstTagEachRun(state) !== null
  );
}

/**
 * Whether damage suffered as a cost would be prevented, so that the cost
 * cannot be paid (CR 1.16.1b): all of it by Leverage and The Noble Path, net
 * damage by Guru Davinder.
 */
export function damageCostPrevented(
  state: GameState,
  type: "net" | "core",
  amount: number,
): boolean {
  if (amount <= 0) return false;
  if (state.turn.leveragePreventRunnerDamage) return true;
  if (state.run?.preventAllDamageThisRun) return true;
  return (
    type === "net" &&
    state.runner.installed.some(
      (id) =>
        state.cards[id]?.autoPreventNetOrMeatDamagePayOrTrash !== undefined &&
        !abilitiesSuppressed(state, id),
    )
  );
}
