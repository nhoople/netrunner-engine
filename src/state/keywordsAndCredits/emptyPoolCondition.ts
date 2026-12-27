/** Dadiana Chacon's static condition: "Whenever you have 0[credit]" (CR 9.6.7). */
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import { createPendingAbilityInstance } from "../triggers/pendingAbilities.js";
import type { GameState } from "../types/game.js";
import { CR } from "../../timing/labels.js";
import { creditsInPool } from "./spendCredits.js";

// Stryker disable next-line StringLiteral: equivalent: the key is only compared with itself
const EMPTY_POOL_KEY = "empty_credit_pool";

/**
 * At a checkpoint, an ability whose static condition is true becomes pending,
 * unless an instance of it is pending already (CR 9.6.7a-c). A payment ends
 * with a checkpoint (CR 1.16.3), so paying the last credit is enough.
 */
export function markEmptyCreditPool(state: GameState): void {
  if (creditsInPool(state, "runner") !== 0) return;
  for (const id of state.runner.installed) {
    const card = state.cards[id]!;
    const damage = card.trashSelfAndMeatDamageWhenCreditsZero;
    if (!damage || abilitiesSuppressed(state, id)) continue;
    const open = state.pendingAbilities.some(
      (p) =>
        p.sourceId === id &&
        p.abilityKey === EMPTY_POOL_KEY &&
        (p.status === "pending" ||
          p.status === "imminent" ||
          p.status === "resolving"),
    );
    if (open) continue;
    createPendingAbilityInstance(state, {
      abilityKey: EMPTY_POOL_KEY,
      sourceId: id,
      controller: "runner",
      mandatory: true,
      payload: {
        kind: "inline_conditional",
        effect: {
          op: "seq",
          effects: [
            { op: "do", action: { kind: "trash_self" } },
            { op: "do", action: { kind: "meat_damage", amount: damage } },
          ],
        },
      },
    });
    log(
      state,
      `${card.title} becomes pending — the Runner has 0¢ (CR ${CR.staticConditionPending.number}).`,
    );
  }
}
