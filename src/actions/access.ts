/**
 * Helpers the access procedure (`state/access/accessCard.ts`) and the
 * breach use: Heliamphora's host instead of an Archives access, The Future
 * Perfect's and Lakshmi Smartfabrics' "cannot steal", Cupellation's and Film
 * Critic's host, and the additional costs to steal an agenda (CR 1.16.10).
 */
import { markNotRezzed } from "../state/rez/active.js";
import { log } from "../state/setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import { evalEffect } from "../effects/eval.js";
import { removeCardFromCurrentZone } from "../state/turnAndActions/scoring.js";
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

/** Heliamphora: may host Archives card instead of accessing (once per breach). */
export function heliamphoraHostInsteadAvailable(state: GameState): boolean {
  if (!state.run || state.run.attackedServerId !== "archives") return false;
  if (state.run.heliamphoraHostInsteadUsedThisBreach) return false;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onWouldAccessArchivesHostInstead) continue;
    return true;
  }
  return false;
}

export function findHeliamphora(state: GameState): string | null {
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    if (state.cards[id]?.onWouldAccessArchivesHostInstead) return id;
  }
  return null;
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
  removeCardFromCurrentZone(state, cardId);
  // Also strip from Archives / access tracking zones already covered.
  hostCard(state, card.id, hostId, { installed: true });
  card.zone = `hosted:${hostId}`;
  card.faceup = true;
  markNotRezzed(card);
  log(state, `${host.title} hosts ${card.title} faceup (not installed).`);
}

function effectDealsNetOrMeat(effect: Effect): boolean {
  const seen = new Set<object>();
  const walk = (node: unknown): boolean => {
    if (!node || typeof node !== "object") return false;
    if (seen.has(node)) return false;
    seen.add(node);
    if (Array.isArray(node)) return node.some(walk);
    const kind = (node as { kind?: string }).kind;
    if (kind === "net_damage" || kind === "meat_damage") return true;
    return Object.values(node as Record<string, unknown>).some(walk);
  };
  return walk(effect);
}

/** Guru Davinder prevents the net or meat the steal cost would suffer (CR 1.16.1b). */
export function stealNetOrMeatPrevented(
  state: GameState,
  agendaId: string,
  serverId: string,
): boolean {
  const costs = stealAdditionalCosts(state, serverId, agendaId);
  if (!costs.some(effectDealsNetOrMeat)) return false;
  return state.runner.installed.some((id) => {
    const card = state.cards[id];
    return typeof card?.autoPreventNetOrMeatDamagePayOrTrash === "number";
  });
}

export function stealAdditionalCosts(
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
    if (abilitiesSuppressed(state, id)) continue;
    const c = state.cards[id];
    if (!c?.stealAdditionalCostFromProtectingServer) continue;
    if (!c.rezzed && !c.persistent) continue;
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
  // The Source-class: Runner installed cards reuse this field while installed.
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
    if (abilitiesSuppressed(state, id)) continue;
    const c = state.cards[id];
    if (!c) continue;
    if (!c.rezzed && !c.persistent) continue;
    total += c.stealAdditionalCreditsFromProtectingServer ?? 0;
  }
  return total;
}

export function stealAdditionalCreditsForAgenda(
  state: GameState,
  agendaId: string,
  serverId?: string,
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

export function payStealAdditionalCosts(
  state: GameState,
  agendaId: string,
  serverId: string,
): ApplyResult {
  for (const eff of stealAdditionalCosts(state, serverId, agendaId)) {
    const r = evalEffect({ state, sourceId: agendaId }, eff);
    if (!r.ok) return fail(r.error, r.cites);
    if (state.pendingChoice) return ok(state);
  }
  return ok(state);
}
