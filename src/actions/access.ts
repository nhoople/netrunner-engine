/**
 * Helpers the access procedure (`state/access/accessCard.ts`) and the
 * breach use: Heliamphora's host instead of an Archives access, The Future
 * Perfect's and Lakshmi Smartfabrics' "cannot steal", Cupellation's and Film
 * Critic's host, and the additional costs to steal an agenda (CR 1.16.10).
 */
import type { CostPart } from "../state/keywordsAndCredits/payability.js";
import { markNotRezzed } from "../state/rez/active.js";
import { log } from "../state/setupAndEnd/createGame.js";
import {
  abilitiesSuppressed,
  installedAbilitiesActive,
} from "../state/continuous/abilities.js";
import { evalEffect } from "../effects/eval.js";
import { costAsPayment } from "../effects/keywordsAndCredits/paidOptions.js";
import { stealAdditionalCreditsFromActiveLockdowns } from "../state/continuous/lockdowns.js";
import type { ApplyResult } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import type { ServerId } from "../state/types/servers.js";
import type { Effect } from "../effects/ir/effect.js";
import { hostCard } from "../state/hostingAndTrash/host.js";

function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
}

function ok(state: GameState): ApplyResult {
  return { ok: true, state };
}

/**
 * The Future Perfect: "the Runner cannot steal this agenda during this
 * access" after differing bids. Lakshmi Smartfabrics: "The Runner cannot
 * steal copies of that agenda for the remainder of this turn": a copy is
 * any card with that title (CR 10.1.5). Steal legality, the steal itself and the steal step
 * all read this (CR 1.2.2: "cannot" takes precedence).
 */
export function stealForbiddenThisAccess(
  state: GameState,
  cardId: string | null | undefined,
): boolean {
  if (!cardId) return false;
  if (state.run?.stealForbiddenAccessCardId === cardId) return true;
  const defId = state.cards[cardId]?.defId;
  return Boolean(
    defId && state.turn.bfCannotStealAgendaDefIds?.includes(defId),
  );
}

/** Host a Corp card faceup on a Runner program (not installed). */
export function hostCorpCardFaceupOn(
  state: GameState,
  hostId: string,
  cardId: string,
): void {
  const host = state.cards[hostId]!;
  const card = state.cards[cardId]!;
  // Hosted without being installed, faceup (CR 1.13.2a, 1.13.7b).
  if (!hostCard(state, card.id, hostId, { faceup: true })) return;
  markNotRezzed(card);
  log(state, `${host.title} hosts ${card.title} faceup (not installed).`);
}

function stealAdditionalCosts(
  state: GameState,
  serverId: string,
  agendaId?: string,
): Effect[] {
  const out: Effect[] = [];
  if (agendaId && !abilitiesSuppressed(state, agendaId)) {
    const agendaCost = state.cards[agendaId]?.stealAdditionalCost;
    if (agendaCost) out.push(agendaCost);
  }
  const server = state.servers[serverId as ServerId];
  if (!server) return out;
  for (const id of server.root) {
    const c = state.cards[id];
    if (!c?.stealAdditionalCostFromProtectingServer) continue;
    if (!installedAbilitiesActive(state, id)) continue;
    out.push(c.stealAdditionalCostFromProtectingServer);
  }
  return out;
}

/** Sum of stealAdditionalCreditsWhileRezzed from rezzed Corp cards + currents. */
function stealAdditionalCreditsTotal(state: GameState): number {
  let total = 0;
  for (const server of Object.values(state.servers)) {
    for (const id of [...server.root, ...server.ice]) {
      if (abilitiesSuppressed(state, id)) continue;
      const c = state.cards[id];
      if (!c?.rezzed) continue;
      total += c.stealAdditionalCreditsWhileRezzed ?? 0;
    }
  }
  for (const c of Object.values(state.cards)) {
    if (c.zone !== "corp:play-area") continue;
    if (abilitiesSuppressed(state, c.id)) continue;
    total += c.stealAdditionalCreditsWhileRezzed ?? 0;
  }
  return total + stealCreditsFromRunnerCards(state);
}

/** What the Runner's own installed cards ask to steal an agenda (The Source). */
export function stealCreditsFromRunnerCards(state: GameState): number {
  let total = 0;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    total += state.cards[id]?.stealAdditionalCreditsWhileRezzed ?? 0;
  }
  return total;
}

/** Red Herrings-class: credits from root upgrades protecting the steal server. */
function stealAdditionalCreditsFromProtectingServerRoot(
  state: GameState,
  serverId: string | undefined,
): number {
  if (!serverId) return 0;
  const server = state.servers[serverId as keyof typeof state.servers];
  if (!server) return 0;
  let total = 0;
  for (const id of server.root) {
    if (!installedAbilitiesActive(state, id)) continue;
    total += state.cards[id]!.stealAdditionalCreditsFromProtectingServer ?? 0;
  }
  return total;
}

export function stealAdditionalCreditsForAgenda(
  state: GameState,
  agendaId: string,
  serverId: string,
): number {
  const agenda = state.cards[agendaId];
  const stealServer =
    serverId ??
    state.run?.attackedServerId ??
    (agenda?.zone.startsWith("server:")
      ? agenda.zone.split(":")[1]
      : undefined);
  let scoredFragment = 0;
  for (const id of state.corp.scoreArea) {
    if (abilitiesSuppressed(state, id)) continue;
    const per =
      state.cards[id]?.whileScoredStealAdditionalCreditsPerAdvancement;
    if (typeof per === "number" && per > 0) {
      scoredFragment += per * (agenda?.advancementCounters ?? 0);
    }
  }
  const selfSteal =
    agenda && !abilitiesSuppressed(state, agendaId)
      ? (agenda.stealAdditionalCredits ?? 0)
      : 0;
  return (
    selfSteal +
    stealAdditionalCreditsTotal(state) +
    stealAdditionalCreditsFromProtectingServerRoot(state, stealServer) +
    stealAdditionalCreditsFromActiveLockdowns(state, agendaId) +
    scoredFragment
  );
}

/** The clicks an agenda's own text adds to its steal (CR 1.16.10). */
export function stealAdditionalClicks(
  state: GameState,
  agendaId: string,
): number {
  return abilitiesSuppressed(state, agendaId)
    ? 0
    : (state.cards[agendaId]!.stealAdditionalClicks ?? 0);
}

/**
 * Every additional cost to steal the agenda (CR 1.16.10), for `canPayAll`:
 * the steal is offered, and carried out, only when the Runner can pay them
 * all at once (CR 1.16.10b). Empty when it costs nothing.
 */
export function stealCostParts(
  state: GameState,
  agendaId: string,
  serverId: string,
): CostPart[] {
  // Whistleblower: "steal it, ignoring all costs", its additional costs
  // among them (CR 1.16.5c).
  const named = state.run?.whistleblowerNamedTitle;
  if (named && state.cards[agendaId]!.title === named) return [];
  const clicks = stealAdditionalClicks(state, agendaId);
  const credits = stealAdditionalCreditsForAgenda(state, agendaId, serverId);
  const parts: CostPart[] = [];
  if (clicks > 0 || credits > 0) parts.push({ cost: { clicks, credits } });
  for (const effect of stealAdditionalCosts(state, serverId, agendaId)) {
    parts.push({ effect, sourceId: agendaId });
  }
  return parts;
}

/**
 * The costs with their net damage added up: costs paid at the same time are
 * one payment, so Obokata Protocol's 4 and Ben Musashi's 2 are 6 at once, and
 * no card drawn between them can be trashed (CR 1.16.10b).
 */
function sufferedTogether(costs: Effect[]): Effect[] {
  const out: Effect[] = [];
  let damage = 0;
  for (const cost of costs) {
    // Stryker disable next-line ConditionalExpression: equivalent: every additional cost to steal at the pin is one `do`
    if (cost.op === "do" && cost.action.kind === "net_damage") {
      damage += cost.action.amount;
    } else {
      out.push(cost);
    }
  }
  // Stryker disable next-line ConditionalExpression: equivalent: 0 net damage does nothing (`dealDamage`)
  if (damage === 0) return out;
  return [{ op: "do", action: { kind: "net_damage", amount: damage } }, ...out];
}

export function payStealAdditionalCosts(
  state: GameState,
  agendaId: string,
  serverId: string,
): ApplyResult {
  // Not stopped by a cost that asks the Runner to choose cards (Degree Mill):
  // the steal follows that choice, so the other costs are paid, or the steal
  // refused, before it is made (CR 1.16.10b).
  for (const eff of sufferedTogether(
    stealAdditionalCosts(state, serverId, agendaId),
  )) {
    const ctx = { state, sourceId: agendaId };
    // Stryker disable next-line StringLiteral: equivalent: the payer matters only for a loss of credits, and no additional cost to steal is one
    const r = evalEffect(ctx, costAsPayment(ctx, eff, "runner"));
    // Stryker disable next-line ConditionalExpression: equivalent: a steal goes ahead only when `canPayAll` says every cost can be paid
    if (!r.ok) return fail(r.error, r.cites);
  }
  return ok(state);
}
