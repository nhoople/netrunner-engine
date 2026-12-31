/** Earth Station / Reduced Service / Cold Site: additional cost to initiate a run. */

import { abilitiesSuppressed } from "../continuous/abilities.js";
import { basicRunAdditionalCost } from "../continuous/currents.js";
import { canPayAll } from "../keywordsAndCredits/payability.js";
import type { CostSpec } from "../types/abilities.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type { ServerId } from "../types/servers.js";

export interface RunInitiateTax {
  credits: number;
  clicks: number;
  /**
   * Hired Help: Runner must forfeit a scored agenda to initiate this run
   * (unless successful HQ run this turn / Backup Plan ignore).
   */
  requireForfeitAgenda?: boolean;
}

/**
 * Additional credits the Runner must pay to initiate a run on `serverId`,
 * based on Corp identity face (Earth Station): an additional cost to run
 * (CR 6.3.2b, 1.16.10).
 */
export function additionalRunInitiateCredits(
  state: GameState,
  serverId: ServerId,
): number {
  return additionalRunInitiateTax(state, serverId).credits;
}

/**
 * Additional credits + clicks to initiate a run on `serverId`.
 * Sums Earth Station identity tax with rezzed root upgrades that have
 * `additionalRunInitiatePerPowerCounter` × hosted power counters
 * (Reduced Service / Cold Site Server) or flat `additionalRunInitiateClicks`
 * (Ruhr Valley). Blanked sources do not apply (CR 9.12.1d).
 */
export function additionalRunInitiateTax(
  state: GameState,
  serverId: ServerId,
): RunInitiateTax {
  // Always Have a Backup Plan: second run ignores additional costs to run.
  if (state.run?.backupPlanIgnoreAdditionalCosts) {
    return { credits: 0, clicks: 0 };
  }
  let credits = 0;
  let clicks = 0;
  let requireForfeitAgenda = false;

  const identityId = state.corp.identityId;
  if (!abilitiesSuppressed(state, identityId)) {
    const idCard = state.cards[identityId];
    const tax = idCard?.additionalRunInitiateCredits;
    if (tax) {
      const flipped = Boolean(idCard?.identityFlipped);
      if (!flipped && serverId === "hq" && (tax.hqUnflipped ?? 0) > 0) {
        credits += tax.hqUnflipped ?? 0;
      } else if (
        flipped &&
        state.servers[serverId]?.kind === "remote" &&
        (tax.remoteFlipped ?? 0) > 0
      ) {
        credits += tax.remoteFlipped ?? 0;
      }
    }
  }

  const server = state.servers[serverId];
  if (server) {
    for (const id of server.root) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (!card?.rezzed) continue;
      if (card.additionalRunInitiatePerPowerCounter) {
        const n = card.powerCounters ?? 0;
        if (n > 0) {
          const per = card.additionalRunInitiatePerPowerCounter;
          credits += (per.credits ?? 0) * n;
          clicks += (per.clicks ?? 0) * n;
        }
      }
      if (typeof card.additionalRunInitiateClicks === "number") {
        clicks += card.additionalRunInitiateClicks;
      }
      if (
        card.additionalRunCostTrashAgendaFromScoreUnlessSuccessfulHqThisTurn &&
        !state.turn.successfulHqRunThisTurn
      ) {
        requireForfeitAgenda = true;
      }
    }
  }

  return requireForfeitAgenda
    ? { credits, clicks, requireForfeitAgenda: true }
    : { credits, clicks };
}

/** The additional costs to run on `serverId`, as one cost (CR 6.3.2b). */
function costToRun(state: GameState, serverId: ServerId): CostSpec {
  const tax = additionalRunInitiateTax(state, serverId);
  return {
    clicks: tax.clicks,
    credits: tax.credits,
    forfeitAgenda: tax.requireForfeitAgenda,
  };
}

/**
 * The Runner can pay the additional costs to run on `serverId` together with
 * `cost`, what the action or ability that starts the run costs (CR 6.3.2b,
 * 1.16.10b).
 */
export function canPayToRun(
  state: GameState,
  serverId: ServerId,
  cost: CostSpec,
  source?: CardInstance,
): boolean {
  return canPayAll(state, "runner", [
    { cost, source },
    { cost: costToRun(state, serverId) },
  ]);
}

/**
 * What the basic action to run on `serverId` costs now, for a label: its
 * click, its additional costs, and the cost to run on that server. They count
 * even while the Runner is still to be asked whether they pay the additional
 * ones (`basicRunCostIsAsked`). `more` holds a cost that is not clicks or
 * credits, in words (CR 1.16.10b, 6.3.2b).
 */
export function runActionPrice(
  state: GameState,
  serverId: ServerId,
): { clicks: number; credits: number; more: string[] } {
  const action = basicRunAdditionalCost(state);
  const server = additionalRunInitiateTax(state, serverId);
  return {
    clicks: 1 + action.clicks + server.clicks,
    credits: action.credits + server.credits,
    more: server.requireForfeitAgenda
      ? ["trash 1 agenda from the score area"]
      : [],
  };
}

/** Running on `serverId` has an additional cost (CR 6.3.2b). */
export function hasCostToRun(state: GameState, serverId: ServerId): boolean {
  const cost = costToRun(state, serverId);
  // Stryker disable next-line ConditionalExpression: equivalent: it only skips trial plays that nothing can refuse
  return Boolean(cost.clicks || cost.credits || cost.forfeitAgenda);
}
