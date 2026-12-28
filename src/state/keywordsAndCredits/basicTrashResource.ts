/**
 * The Corp's basic action "[click], 2[credit]: Trash 1 resource" (CR 5.2.6g):
 * which resources it may trash, and everything it costs. The offer, the
 * question for the HQ cards, the payment and a table's label all read it here.
 */
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { facedownInstalledRunnerCard } from "../continuous/active.js";
import { runnerAbilityCarrierIds } from "../setupAndEnd/additionalIdentities.js";
import { agendaPointsFor } from "../turnAndActions/scoring.js";
import type { CostSpec } from "../types/abilities.js";
import type { GameState } from "../types/game.js";

/** The basic action's own credits, after an identity's reduction. */
function actionCredits(state: GameState): number {
  const identity = state.cards[state.corp.identityId];
  const reduction =
    identity?.identityFlipped &&
    !abilitiesSuppressed(state, state.corp.identityId)
      ? (identity.basicTrashResourceCreditReductionWhileFlipped ?? 0)
      : 0;
  return Math.max(0, 2 - reduction);
}

/** Additional credits from the Runner's installed cards (Wireless Net Pavilion). */
function additionalCredits(state: GameState): number {
  let extra = 0;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    extra += state.cards[id]?.basicTrashResourceAdditionalCostCredits ?? 0;
  }
  return extra;
}

/**
 * Cards from HQ the action costs on top. Manuel Lattes de Moura's own cost
 * (while his threat level is met) and Sebastião Souza Pessoa's for any
 * connection are separate additional costs, so both are paid (CR 1.16.10b).
 */
function additionalHqCards(state: GameState, targetId: string): number {
  const target = state.cards[targetId];
  if (!target) return 0;
  let cards = 0;
  const threat = target.threatBasicTrashAdditionalCostTrashHq;
  if (
    typeof threat === "number" &&
    !abilitiesSuppressed(state, targetId) &&
    Math.max(
      agendaPointsFor(state, "corp"),
      agendaPointsFor(state, "runner"),
    ) >= threat
  ) {
    cards += 1;
  }
  if ((target.subtypes ?? []).includes("connection")) {
    cards += runnerAbilityCarrierIds(state).filter(
      (id) =>
        Boolean(state.cards[id]?.connectionBasicTrashAdditionalCostTrashHq) &&
        !abilitiesSuppressed(state, id),
    ).length;
  }
  return cards;
}

/** The whole cost of trashing this resource with the basic action (CR 5.2.6g, 1.16.10b). */
export function basicTrashResourceCost(
  state: GameState,
  targetId: string,
): CostSpec {
  return {
    clicks: 1,
    credits: actionCredits(state) + additionalCredits(state),
    trashFromHq: additionalHqCards(state, targetId),
  };
}

/**
 * An installed card the Corp can see is a resource. A facedown card has no
 * card type (CR 8.1.4a), and the Corp may not learn what it is.
 */
export function isInstalledResource(state: GameState, cardId: string): boolean {
  return (
    state.cards[cardId]?.type === "resource" &&
    state.runner.installed.includes(cardId) &&
    !facedownInstalledRunnerCard(state, cardId)
  );
}

/** Jarogniew Mercs: "The Corp cannot trash this resource while there is another resource installed." */
export function resourceShieldedByAnother(
  state: GameState,
  targetId: string,
): boolean {
  return (
    Boolean(
      state.cards[targetId]?.corpCannotTrashWhileOtherResourceInstalled,
    ) &&
    !abilitiesSuppressed(state, targetId) &&
    state.runner.installed.some(
      (id) => id !== targetId && isInstalledResource(state, id),
    )
  );
}
