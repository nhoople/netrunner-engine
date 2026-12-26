import { creditUseOf } from "../keywordsAndCredits/creditSources.js";
/** End-the-run interrupt window helpers (Lucky Charm-class; CR 9.9.3a). */

import { log } from "../setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import type { GameState } from "../types/game.js";
import { canSpendCredits } from "../keywordsAndCredits/spendCredits.js";
import { CR } from "../../timing/labels.js";
import { mayBeDeclaredUnsuccessful } from "./run.js";
import {
  allocateEffectIdentity,
  applyActiveReplacementsAtInterruptOpen,
} from "../triggers/replacements.js";

/** True when Runner has a payable `end_the_run_interrupt` ability. */
export function hasPayableEndTheRunInterrupt(state: GameState): boolean {
  if (!state.turn.successfulHqRunThisTurn) return false;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card) continue;
    for (const ab of card.paidAbilities ?? []) {
      if (!ab.windows.includes("end_the_run_interrupt")) continue;
      if (
        ab.requiresSuccessfulHqRunThisTurn &&
        !state.turn.successfulHqRunThisTurn
      ) {
        continue;
      }
      const cost = ab.cost
        ? { ...ab.cost }
        : { clicks: ab.clickCost, credits: ab.creditCost };
      if ((cost.powerCounters ?? 0) > (card.powerCounters ?? 0)) continue;
      if ((cost.clicks ?? 0) > state.runner.clicks) continue;
      // Stryker disable ConditionalExpression,LogicalOperator: equivalent: no ability that prevents the end of a run costs credits
      if (
        !canSpendCredits(
          state,
          "runner",
          cost.credits ?? 0,
          creditUseOf(state, id),
        )
      )
        continue;
      // Stryker restore ConditionalExpression,LogicalOperator
      if (cost.rfgSelf && !state.runner.installed.includes(id)) continue;
      if (cost.trashSelf && !state.runner.installed.includes(id)) continue;
      return true;
    }
  }
  return false;
}

export function openPendingEndTheRun(
  state: GameState,
  sourceId: string,
  fromCorpCardAbility: boolean,
): void {
  const effectId = allocateEffectIdentity(state, "end-the-run");
  const expectedEffects = applyActiveReplacementsAtInterruptOpen(
    state,
    { endTheRun: true },
    effectId,
  );
  state.pendingEndTheRun = {
    sourceId,
    fromCorpCardAbility,
    expectedEffects,
  };
  log(
    state,
    `Pending end the run from ${sourceId} — interrupt PAW (CR ${CR.endTheRun.number}).`,
  );
}

/** Clear pending ETR without ending the run (Lucky Charm prevent). */
export function preventPendingEndTheRun(state: GameState): void {
  if (!state.pendingEndTheRun) return;
  if (state.pendingEndTheRun.expectedEffects) {
    state.pendingEndTheRun.expectedEffects.endTheRun = false;
  }
  log(state, `Prevent end the run (Corp card ability interrupted).`);
  state.pendingEndTheRun = null;
}

/** Apply pending ETR (accept / no prevent). */
export function acceptPendingEndTheRun(state: GameState): void {
  if (!state.pendingEndTheRun) return;
  state.pendingEndTheRun = null;
  endTheRunNow(state);
}

/**
 * The run ends (CR 6.1.4a, 6.9.6). It will be declared unsuccessful, unless
 * it already reached the Success Phase (CR 6.8.4a: Giordano Memorial
 * Field, or "End the run" on ice met during the breach) or is no run
 * (CR 6.1.4b: ice met during an access outside a run).
 */
export function endTheRunNow(state: GameState): void {
  const run = state.run;
  if (!run) return;
  run.endedTheRun = true;
  if (!mayBeDeclaredUnsuccessful(run)) {
    log(
      state,
      `End the run (CR ${CR.endTheRun.number}) — it is not declared unsuccessful (CR 6.8.4a, 6.1.4b).`,
    );
    return;
  }
  run.successful = false;
  log(state, `End the run (CR ${CR.endTheRun.number}) — run is unsuccessful.`);
}
