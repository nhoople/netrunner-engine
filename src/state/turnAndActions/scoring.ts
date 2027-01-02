/** Agenda scoring / stealing and game-end checks. */

import { placeCounters, removeCounters } from "../counters/counters.js";
import {
  badPublicityConsidered,
  noteHostedBadPublicityTakenOnUninstall,
} from "../keywordsAndCredits/badPublicity.js";
import { effectiveRunnerTags } from "../keywordsAndCredits/tags.js";
import { markFaceupWithoutRez, markNotRezzed } from "../rez/active.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { isCardActive } from "../continuous/active.js";
import { log } from "../setupAndEnd/createGame.js";
import {
  trashCorpCurrentsOnAgendaStolen,
  trashCurrentsOnAgendaScored,
} from "../continuous/currents.js";
import {
  fireOnAgendaAddedToRunnerScore,
  noteRunnerStoleOrTrashedCorpCard,
} from "../hostingAndTrash/trashHooks.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type { Side } from "../types/shared.js";
import { CR } from "../../timing/labels.js";
import { noteIceUninstalled } from "../uninstallAndPosition/runPosition.js";
import { leaveZoneLists } from "../zones.js";
import { dropCandidate } from "../access/candidateZones.js";
import {
  onAgendaScored,
  runnerHeapLocked,
} from "../cardFlags/cardDeclarations.js";
import {
  allocateEffectIdentity,
  tryApplyReplacement,
} from "../triggers/replacements.js";

/**
 * The Board: "Each agenda in the Runner's score area is worth 1 less agenda
 * point", while it is active (installed and rezzed, CR 1.8.3a). In the
 * Runner's score area it is inactive (CR 1.8.4a), so it does not count.
 */
function runnerScoredAgendaPointsModifier(state: GameState): number {
  let total = 0;
  for (const card of Object.values(state.cards)) {
    const n = card.runnerScoredAgendaPointsModifier;
    if (!n || !isCardActive(state, card.id)) continue;
    if (abilitiesSuppressed(state, card.id)) continue;
    total += n;
  }
  return total;
}

/**
 * Agenda points an agenda gets from its agenda counters: Market Research
 * counts each counter; Domestic Sleepers is worth 1 while it has at least 1
 * (CR 1.2.1).
 */
export function agendaCounterPoints(card: CardInstance): number {
  const counters = card.agendaCounters ?? 0;
  const each = (card.agendaPointsPerAgendaCounter ?? 0) * counters;
  const flat =
    counters >= 1 ? (card.agendaPointsWhileHasAgendaCounter ?? 0) : 0;
  return each + flat;
}

/**
 * What an agenda in a score area is worth now: its printed points, its agenda
 * counters, cards hosted on it, and what changes agendas in the Runner's
 * score area (CR 1.17.1).
 */
export function agendaWorth(state: GameState, id: string, side: Side): number {
  const card = state.cards[id]!;
  if (
    side === "runner" &&
    card.worthZeroAgendaPointsWhileHasAgendaCounters &&
    (card.agendaCounters ?? 0) >= 1
  ) {
    return 0;
  }
  let worth = (card.agendaPoints ?? 0) + agendaCounterPoints(card);
  if (side === "runner") {
    worth +=
      (card.agendaPointsModifierInRunnerScoreArea ?? 0) +
      runnerScoredAgendaPointsModifier(state);
  }
  // Stryker disable next-line ArrayDeclaration: equivalent: an id of no card adds nothing
  for (const hid of card.hostedCardIds ?? []) {
    // Stryker disable next-line OptionalChaining: equivalent: every hosted id names a card
    worth += state.cards[hid]?.hostAgendaPointsModifier ?? 0;
  }
  return worth;
}

export function agendaPointsFor(state: GameState, side: Side): number {
  const p = side === "corp" ? state.corp : state.runner;
  return p.scoreArea.reduce((sum, id) => sum + agendaWorth(state, id, side), 0);
}

/**
 * Printed / dynamic advancement requirement for scoring, after agenda-local
 * and same-server region reductions (SanSan). Floor is 0.
 */
export function effectiveAdvancementRequirement(
  state: GameState,
  card: CardInstance,
): number {
  const selfOk = !abilitiesSuppressed(state, card.id);
  let req = card.advancementRequirement ?? 0;
  if (selfOk && card.advancementRequirementEqualsRunnerGrip) {
    req = state.runner.hand.length;
  }
  if (selfOk) {
    const perTag = card.advancementRequirementReductionPerTag ?? 0;
    if (perTag > 0) {
      req -= perTag * effectiveRunnerTags(state);
    }
    const perCore =
      card.advancementRequirementReductionPerCoreDamageThisGame ?? 0;
    if (perCore > 0) {
      req -= perCore * (state.runner.coreDamage ?? 0);
    }
    const perBp = card.advancementRequirementReductionPerBadPublicity;
    if (perBp && perBp.per > 0) {
      let bp = badPublicityConsidered(state);
      if (perBp.max !== undefined) bp = Math.min(bp, perBp.max);
      req -= perBp.per * bp;
    }
    const incBp = card.advancementRequirementIncreasePerCorpBadPublicity ?? 0;
    if (incBp > 0) {
      req += incBp * badPublicityConsidered(state);
    }
  }
  // SanSan City Grid: rezzed region upgrades on same server reduce requirement.
  if (card.zone.startsWith("server:") && card.zone.endsWith(":root")) {
    const serverId = card.zone.replace(/^server:/, "").replace(/:root$/, "");
    const server = state.servers[serverId as keyof typeof state.servers];
    if (server) {
      for (const id of server.root) {
        if (id === card.id) continue;
        if (abilitiesSuppressed(state, id)) continue;
        const up = state.cards[id];
        if (up?.rezzed && (up.advancementRequirementReduction ?? 0) > 0) {
          req -= up.advancementRequirementReduction ?? 0;
        }
      }
    }
  }
  if (selfOk) {
    const perCopy = card.advancementRequirementReductionPerScoredCopy ?? 0;
    if (perCopy > 0) {
      // Medical Breakthrough: each copy in the Corp's or the Runner's score
      // area lowers it by 1, so the first needs 4, the second 3, the third 2.
      // "This ability is active even while Medical Breakthrough is in the
      // Runner's score area" (CR 9.1.8b); copies in HQ, R&D, Archives or
      // installed do not count (CR 1.8.4a; decided 2026-11-21).
      let copies = 0;
      for (const ids of [state.corp.scoreArea, state.runner.scoreArea]) {
        for (const id of ids) {
          if (state.cards[id]?.defId === card.defId) copies++;
        }
      }
      req -= perCopy * copies;
    }
  }
  // Global auras: installed Runner resources that raise every agenda's
  // advancement requirement (The Source / Chakana). Blanked sources skip
  // (CR 9.12.1d).
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const rc = state.cards[id];
    if (!rc) continue;
    req += rc.agendaAdvancementRequirementBonus ?? 0;
    const virusAura = rc.agendaAdvancementRequirementBonusIfVirusCountersGte;
    if (virusAura && (rc.virusCounters ?? 0) >= virusAura.threshold) {
      req += virusAura.bonus;
    }
  }
  // Traffic Jam current: +N per copy of this agenda in Corp score area.
  for (const id of Object.keys(state.cards)) {
    if (abilitiesSuppressed(state, id)) continue;
    const c = state.cards[id];
    if (!c || c.zone !== "runner:play-area") continue;
    const per = c.agendaAdvancementRequirementBonusPerCopyInCorpScore ?? 0;
    if (per <= 0) continue;
    const copies = state.corp.scoreArea.filter(
      (sid) => state.cards[sid]?.defId === card.defId,
    ).length;
    req += per * copies;
  }
  return Math.max(0, req);
}

export function canScoreAgenda(state: GameState, card: CardInstance): boolean {
  if (card.type !== "agenda") return false;
  if (card.side !== "corp") return false;
  const req = effectiveAdvancementRequirement(state, card);
  const advancementCounters = card.advancementCounters ?? 0;
  if (advancementCounters < req) return false;
  // Must be installed in a remote root
  if (!card.zone.startsWith("server:") || !card.zone.endsWith(":root")) {
    return false;
  }
  // Azef-class: additional cost requires another installed Corp card.
  // Skip when resuming after the cost was already paid (pendingScoreAgendaId).
  if (card.scoreAdditionalCost && state.pendingScoreAgendaId !== card.id) {
    let others = 0;
    for (const server of Object.values(state.servers)) {
      for (const id of [...server.ice, ...server.root]) {
        if (id === card.id) continue;
        if (state.cards[id]?.side === "corp") others += 1;
      }
    }
    if (others < 1) return false;
  }
  return true;
}

export function scoreAgenda(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  // CR 10.13.2: Dividends (and score-time overadvance) read these values from
  // the moment scoring began, before the agenda leaves its server.
  card.scoreBeginAdvancementCounters = card.advancementCounters ?? 0;
  card.scoreBeginAdvancementRequirement = effectiveAdvancementRequirement(
    state,
    card,
  );
  const serverId = card.zone.replace(/^server:/, "").replace(/:root$/, "");
  const server = state.servers[serverId as keyof typeof state.servers];
  if (server) {
    server.root = server.root.filter((id) => id !== cardId);
  }
  state.corp.scoreArea.push(cardId);
  card.zone = "corp:score";
  markFaceupWithoutRez(card);
  card.scoredFromServerId = serverId as import("../types/servers.js").ServerId;
  card.scoredThisTurn = true;
  onAgendaScored(state, card);
  // Its advancement counters return to the bank (CR 1.17.5, 10.13.2.ex1).
  removeCounters(state, cardId, "advancement", "all");
  log(
    state,
    `Corp scores ${card.title} for ${card.agendaPoints ?? 0} points (CR ${CR.scoringAgenda.number}).`,
  );
  trashCurrentsOnAgendaScored(state);
}

export function stealAgenda(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  const fromArchives =
    card.zone === "corp:archives" || state.corp.discardPile.includes(cardId);
  // Project Vacheron (CR 9.9.9c): replacement when added from anywhere except
  // Archives — place 4 agenda counters once; does not re-trigger on result.
  const stealEffectId = allocateEffectIdentity(state, `steal:${cardId}`);
  let vacheronApplied = false;
  if (card.vacheronStealReplacement && !fromArchives) {
    vacheronApplied = tryApplyReplacement(
      state,
      stealEffectId,
      `vacheron:${cardId}`,
    );
    if (vacheronApplied) {
      placeCounters(state, cardId, "agenda", 4);
    }
  }
  // Remove from wherever it lives
  removeCardFromCurrentZone(state, cardId);
  state.runner.scoreArea.push(cardId);
  card.zone = "runner:score";
  // Its advancement counters return to the bank (CR 1.17.5).
  removeCounters(state, cardId, "advancement", "all");
  markFaceupWithoutRez(card);
  if (state.run) {
    dropCandidate(state, cardId);
    state.run.accessingCardId = null;
    state.run.agendasStolenThisRun = (state.run.agendasStolenThisRun ?? 0) + 1;
  }
  const pts =
    card.worthZeroAgendaPointsWhileHasAgendaCounters &&
    (card.agendaCounters ?? 0) >= 1
      ? 0
      : (card.agendaPoints ?? 0) + agendaCounterPoints(card);
  state.turn.agendaPointsStolenThisTurn += pts;
  state.turn.agendasStolenThisTurn =
    (state.turn.agendasStolenThisTurn ?? 0) + 1;
  noteRunnerStoleOrTrashedCorpCard(state);
  log(
    state,
    vacheronApplied
      ? `Runner steals ${card.title} with 4 agenda counters (worth 0 while counters remain; CR ${CR.stealingAgenda.number}, ${CR.replacementEffectOnlyOncePerEffect.number}).`
      : `Runner steals ${card.title} for ${pts} points (CR ${CR.stealingAgenda.number}).`,
  );
  trashCorpCurrentsOnAgendaStolen(state);
  fireOnAgendaAddedToRunnerScore(state);
}

/**
 * Move a forfeited agenda from a score area to the removed-from-game zone
 * (CR 8.2.5). It does not go to Archives, where it could be accessed.
 */
export function moveForfeitedAgendaOutOfGame(
  state: GameState,
  cardId: string,
): void {
  const card = state.cards[cardId];
  if (!card) return;
  state.corp.scoreArea = state.corp.scoreArea.filter((id) => id !== cardId);
  state.runner.scoreArea = state.runner.scoreArea.filter((id) => id !== cardId);
  card.zone = "removed-from-game";
  card.faceup = true;
  markNotRezzed(card);
  if (!state.removedFromGame) state.removedFromGame = [];
  if (!state.removedFromGame.includes(cardId))
    state.removedFromGame.push(cardId);
}

/**
 * The steps of a card leaving its zone: the Runner's position when ice
 * leaves (CR 6.2.4), agendas leaving a score area, hosts that stop being
 * installed (CR 8.5.1b, 1.13.13), and taking it out of every zone list. The
 * caller then places it with `moveCard` (`state/zones.ts`), so it is never
 * in two zones (CR 4.1.1c).
 *
 * Returns false and changes nothing when the card cannot leave: Blacklist,
 * "Cards cannot leave the Runner's heap for any reason" (CR 1.2.1), or a
 * card removed from the game (CR 4.9.5). A caller that would place the card
 * stops there.
 */
export function removeCardFromCurrentZone(
  state: GameState,
  cardId: string,
): boolean {
  if (state.runner.discardPile.includes(cardId) && runnerHeapLocked(state)) {
    log(state, `Cards cannot leave the Runner's heap.`);
    return false;
  }
  const card = state.cards[cardId];
  // A card removed from the game cannot move out of that zone (CR 4.9.5).
  if (card?.zone === "removed-from-game") return false;
  // A revealed card stays visible only until it moves (CR 1.21.6).
  if (card?.revealing) delete card.revealing;
  noteIceUninstalled(state, cardId);
  const leftScore =
    state.corp.scoreArea.includes(cardId) ||
    state.runner.scoreArea.includes(cardId);
  if (leftScore && card) {
    state.turn.agendasLeftScoreArea = [
      ...(state.turn.agendasLeftScoreArea ?? []),
      { agendaId: cardId, hostedIds: [...(card.hostedCardIds ?? [])] },
    ];
  }
  // CR 8.5.1b: a card that stops being installed for any reason is
  // uninstalled, and step 10.3.1g trashes what it hosted (CR 1.13.13).
  const wasInstalled =
    state.runner.installed.includes(cardId) ||
    Object.values(state.servers).some(
      (server) => server.ice.includes(cardId) || server.root.includes(cardId),
    );
  if (wasInstalled && card && (card.hostedCardIds ?? []).length > 0) {
    state.turn.hostsUninstalled = [
      ...(state.turn.hostsUninstalled ?? []),
      { hostId: cardId, hostedIds: [...(card.hostedCardIds ?? [])] },
    ];
  }
  noteHostedBadPublicityTakenOnUninstall(state, cardId);
  // Leave every zone list, so no stale listing remains (CR 4.1.1c). The
  // caller places it.
  leaveZoneLists(state, cardId);
  if (card) card.setAsideGroupId = undefined;
  return true;
}
