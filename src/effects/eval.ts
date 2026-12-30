import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import { runnerLink } from "../state/keywordsAndCredits/link.js";
import { creditsInPool } from "../state/keywordsAndCredits/spendCredits.js";
import { paidOption } from "./keywordsAndCredits/paidOptions.js";
import { facedownInstalledRunnerCard } from "../state/continuous/active.js";
import { addRestriction, occurCheckpoint } from "../legality/checkpoints.js";

import { log } from "../state/setupAndEnd/createGame.js";
import { lookAtChoiceCards } from "../state/visibility/reveal.js";
import { currentMark } from "../state/keywordsAndCredits/keywords.js";

import { syncGainsSubroutinesPerAdvancement } from "../state/counters/powerCounters.js";
import {
  effectiveRunnerTags,
  runnerIsTagged,
} from "../state/keywordsAndCredits/tags.js";
import {
  canScoreAgenda,
  agendaPointsFor,
} from "../state/turnAndActions/scoring.js";
import { memoryLimit, usedMemory } from "../state/turnAndActions/turn.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import type { Side } from "../state/types/shared.js";
import { CR } from "../timing/labels.js";
import { fx } from "./ir/fx.js";
import { type Cond } from "./ir/cond.js";
import { type Effect } from "./ir/effect.js";
import { type Primitive } from "./ir/primitive.js";
import { type SideRef } from "./ir/shared.js";
import { applyCoreKinds } from "./coreKinds.js";

import {
  currentReactionWindow,
  pendingAbilitiesWithStatus,
  resolveInWindow,
} from "../state/triggers/pendingAbilities.js";

import { applyHostedCreditPrimitive } from "./keywordsAndCredits/hostedCreditPrimitives.js";
import { applyDamagePrimitive } from "./damageAndPrevention/damagePrimitives.js";
import { applyChooseCard } from "./triggers/chooseCard.js";
import { noteAbilityTree } from "../debug/abilityFire.js";
import { applyChooseCards } from "./triggers/chooseCards.js";
import { applyRunPrimitive } from "./run/runPrimitives.js";
import { applyTagPrimitive } from "./keywordsAndCredits/tagPrimitives.js";
import {
  applyDrawPrimitive,
  finishDrawBeforeNextInstruction,
} from "./searchAndDeck/draw.js";
import { applyCreditPrimitive } from "./keywordsAndCredits/creditPrimitives.js";
import {
  deferContinuationAfter,
  effectResolutionBlocked,
  windowStillResolving,
} from "./continuation.js";
import type { PendingEffectContinuation } from "../state/types/pendingChoices.js";
import { applyTracePrimitive } from "./turnAndActions/tracePrimitives.js";
import { applyClickPrimitive } from "./turnAndActions/clickPrimitives.js";
import { applyPsiPrimitive } from "./turnAndActions/psiPrimitives.js";
import { applyBadPublicityPrimitive } from "./keywordsAndCredits/badPublicityPrimitives.js";
import { applyCounterPrimitive } from "./counters/counterPrimitives.js";
import { applyEncounterPrimitive } from "./run/encounterPrimitives.js";
import { iceStrength } from "./continuous/iceStrength.js";
import { noteInlineConditional } from "../state/triggers/inlineConditionalHooks.js";
import { openPendingChoose } from "../state/triggers/pendingChoice.js";

export interface EffectCtx {
  state: GameState;
  /** Card whose ability/sub is firing. */
  sourceId: string;
  /** Who paid (paid abilities); defaults to source.side. */
  payerSide?: Side;
  /**
   * The printed instruction tells the Runner to suffer the damage, so the
   * Runner is responsible for it (CR 10.4.1).
   */
  runnerSuffers?: boolean;
}

export type EvalResult =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

import {
  fireOnBypassTriggers,
  fireHostRezStateTriggers,
  fireOnAnyIceRez,
} from "../state/rez/iceRezHooks.js";
import {
  fireOnForfeit,
  noteRunnerFullyBreak,
  checkpointStoredConditionals,
  fireOnMovedToServerRoot,
  noteCheckpointAndResolvePlay,
} from "../state/triggers/cardLifecycleHooks.js";
import { trashCard } from "../state/hostingAndTrash/trash.js";
import { subroutinesBrokenByRunnerCount } from "../state/turnAndActions/break.js";
export {
  fireOnBypassTriggers,
  fireHostRezStateTriggers,
  fireOnAnyIceRez,
  fireOnForfeit,
  noteRunnerFullyBreak,
  checkpointStoredConditionals,
  fireOnMovedToServerRoot,
  noteCheckpointAndResolvePlay,
};

export function resolveSide(ctx: EffectCtx, ref: SideRef): Side {
  if (ref === "corp" || ref === "runner") return ref;
  if (ref === "payer") {
    return ctx.payerSide ?? ctx.state.cards[ctx.sourceId].side;
  }
  return ctx.state.cards[ctx.sourceId].side;
}

/** Install cost after card-level discounts, then effect discount. */

/**
 * Flux Capacitor: the first time the Runner breaks a subroutine during each
 * encounter with host ice, its offer to charge waits for the next reaction
 * window with whatever else the break sets off (CR 9.6.2, 9.6.5a).
 * `justBroken` is how many subroutines this break broke at once.
 */
export function maybeFireFluxFirstBreakCharge(
  state: GameState,
  justBroken = 1,
): void {
  const enc = state.run?.encounter;
  // Stryker disable next-line ConditionalExpression: equivalent: with no encounter no subroutine is broken, and the next line returns
  if (!enc) return;
  if (subroutinesBrokenByRunnerCount(enc) !== justBroken) return;
  const fired = enc.firstBreakChargeFiredIds ?? [];
  for (const id of state.runner.installed) {
    const card = state.cards[id];
    if (
      !card?.chargeOnFirstBreakDuringHostEncounter ||
      card.hostId !== enc.iceId ||
      // Stryker disable next-line ConditionalExpression: survivor: needs a broken subroutine to leave the ice during its encounter, and Tour Guide keeps its count until the next rez
      fired.includes(id) ||
      // Hosted on Magnet it has no ability to meet its condition (CR 9.6.5b).
      abilitiesSuppressed(state, id)
    ) {
      continue;
    }
    enc.firstBreakChargeFiredIds = [...fired, id];
    noteInlineConditional(state, {
      cardId: id,
      // Stryker disable next-line StringLiteral: equivalent: the key only tells apart two abilities of one card, and Flux Capacitor has one
      abilityKey: "charge-on-first-break",
      controller: "runner",
      // Stryker disable next-line BooleanLiteral: equivalent: recorded on the pending ability, and nothing reads it there
      mandatory: false,
      effect: fx.mayChargeChoose(),
      // Stryker disable next-line StringLiteral: equivalent: it is only written in the log
      logLine: `${card.title} becomes pending — first subroutine broken this encounter.`,
    });
  }
}

export function offerMayChargeCard(
  state: GameState,
  cardId: string,
  sourceId: string,
): EvalResult {
  const card = state.cards[cardId];
  if (!card || (card.powerCounters ?? 0) < 1) {
    log(
      state,
      `May charge ${card?.title ?? cardId} — not able (CR ${CR.chargeRequiresCounter.number}).`,
    );
    return { ok: true };
  }
  openPendingChoose(state, {
    sourceId,
    chooser: "runner",
    options: [
      {
        id: "charge",
        label: `Charge ${card.title}`,
        effect: {
          op: "do" as const,
          action: {
            kind: "charge" as const,
            pick: "card" as const,
            cardId,
          },
        },
      },
      {
        id: "decline",
        label: "Decline to charge",
        effect: {
          op: "do" as const,
          action: {
            kind: "gain_credits" as const,
            side: "runner" as const,
            amount: 0,
          },
        },
      },
    ],
    logLine: `May charge ${card.title} (CR ${CR.charge.number}).`,
  });
  return { ok: true };
}

/**
 * Offer the next unused exclusive option, or auto-resolve when only one
 * remains. Clears `pendingExclusiveChoices` when done.
 */
function offerNextExclusiveChoice(state: GameState): EvalResult {
  const pend = state.pendingExclusiveChoices;
  if (!pend || pend.remaining <= 0) {
    state.pendingExclusiveChoices = null;
    return { ok: true };
  }
  const available = pend.options.filter((o) => !pend.usedIds.includes(o.id));
  if (available.length === 0) {
    state.pendingExclusiveChoices = null;
    log(state, `Exclusive choices — no unused options left.`);
    return { ok: true };
  }
  if (available.length === 1) {
    const o = available[0]!;
    pend.usedIds.push(o.id);
    pend.remaining -= 1;
    log(state, `Exclusive choice auto-resolve "${o.label}".`);
    const r = evalEffect({ state, sourceId: pend.sourceId }, o.effect);
    if (!r.ok) return r;
    if (
      state.pendingChoice ||
      state.pendingTrashProgram ||
      state.pendingSabotage ||
      state.pendingDamage ||
      state.trace
    ) {
      return r;
    }
    return offerNextExclusiveChoice(state);
  }
  openPendingChoose(state, {
    sourceId: pend.sourceId,
    chooser: pend.chooser,
    options: available.map((o) => ({
      id: o.id,
      label: o.label,
      effect: structuredClone(o.effect),
    })),
    logLine: `Exclusive choices — ${pend.remaining} remaining among ${available.length} options (from ${state.cards[pend.sourceId]?.title ?? pend.sourceId}).`,
  });
  return { ok: true };
}

/**
 * After a nested pendingChoice resolves, continue exclusive multi-choice
 * if any remain. Call from choose_option after the selected effect settles.
 */
export function resumeExclusiveChoicesIfPending(state: GameState): EvalResult {
  if (!state.pendingExclusiveChoices) return { ok: true };
  if (
    state.pendingChoice ||
    state.pendingTrashProgram ||
    state.pendingSabotage ||
    state.pendingDamage ||
    state.trace
  ) {
    return { ok: true };
  }
  // The next pick belongs to the window the ability resolves in, so the
  // other abilities that wait there come after it (CR 9.2.8d).
  return resolveInWindow(state, state.pendingExclusiveChoices.windowId, () =>
    offerNextExclusiveChoice(state),
  );
}

export function startExclusiveChoicesExactlyN(
  state: GameState,
  sourceId: string,
  n: number,
  options: Array<{ id: string; label: string; effect: Effect }>,
  chooser: "corp" | "runner",
): EvalResult {
  const remaining = Math.min(n, options.length);
  if (remaining <= 0) {
    log(state, `Choose exactly ${n} — no options to resolve.`);
    return { ok: true };
  }
  state.pendingExclusiveChoices = {
    sourceId,
    windowId: currentReactionWindow(state)?.id,
    chooser,
    options: options.map((o) => ({
      id: o.id,
      label: o.label,
      effect: structuredClone(o.effect),
    })),
    remaining,
    usedIds: [],
  };
  log(state, `Choose exactly ${n} — resolve ${remaining} exclusive option(s).`);
  return offerNextExclusiveChoice(state);
}

export function startExclusiveChoicesPerPassedIce(
  state: GameState,
  sourceId: string,
  options: Array<{ id: string; label: string; effect: Effect }>,
): EvalResult {
  const passed = state.run?.passedIceIds?.length ?? 0;
  const remaining = Math.min(passed, options.length);
  if (remaining <= 0) {
    log(
      state,
      `Exclusive choices per passed ice — passed ${passed}; nothing to resolve.`,
    );
    return { ok: true };
  }
  state.pendingExclusiveChoices = {
    sourceId,
    // Stryker disable next-line OptionalChaining: equivalent: the one card with it (Into the Depths) resolves in a reaction window
    windowId: currentReactionWindow(state)?.id,
    chooser: "runner",
    options: options.map((o) => ({
      id: o.id,
      label: o.label,
      effect: structuredClone(o.effect),
    })),
    remaining,
    usedIds: [],
  };
  log(
    state,
    `Exclusive choices per passed ice — passed ${passed}, resolve ${remaining} (CR ${CR.successfulRun.number}).`,
  );
  return offerNextExclusiveChoice(state);
}

function iceProtectsRemote(state: GameState, iceId: string): boolean {
  for (const server of Object.values(state.servers)) {
    if (server.ice.includes(iceId)) {
      return server.kind === "remote";
    }
  }
  return false;
}

function iceProtectsCentral(state: GameState, iceId: string): boolean {
  for (const server of Object.values(state.servers)) {
    if (server.ice.includes(iceId)) {
      return server.kind === "central";
    }
  }
  return false;
}

export function serverHostingCard(
  state: GameState,
  cardId: string,
): import("../state/types/servers.js").Server | null {
  for (const server of Object.values(state.servers)) {
    if (server.root.includes(cardId) || server.ice.includes(cardId)) {
      return server;
    }
  }
  return null;
}

export function hostServerUnprotectedByIce(
  state: GameState,
  sourceId: string,
): boolean {
  const server = serverHostingCard(state, sourceId);
  if (!server) return false;
  return server.ice.length === 0;
}

/** The counters `place_advancements` places: its amount, or the play cost's X. */
export function placeAdvancementsAmount(
  state: GameState,
  action: Extract<Primitive, { kind: "place_advancements" }>,
): number {
  return action.amountIsPlayCostX
    ? Math.max(0, state.turn.lastPlayCostX ?? 0)
    : action.amount;
}

export function finishPlaceAdvancementsOnTarget(
  ctx: EffectCtx,
  action: Extract<Primitive, { kind: "place_advancements" }>,
  sourceId: string,
  source: import("../state/types/card.js").CardInstance,
  targetId: string,
): EvalResult {
  const { state } = ctx;
  const target = state.cards[targetId]!;
  let amount = placeAdvancementsAmount(state, action);
  if (
    (action.bonusAmountIfNoCorpInstallFromHqThisTurn ?? 0) > 0 &&
    !state.turn.corpInstalledFromHqThisTurn
  ) {
    amount += action.bonusAmountIfNoCorpInstallFromHqThisTurn!;
  }
  const prior = target.advancementCounters ?? 0;
  target.advancementCounters = prior + amount;
  state.turn.lastAdvancementTargetId = targetId;
  syncGainsSubroutinesPerAdvancement(target);
  if (action.cannotScoreTargetThisTurn) {
    if (!state.turn.cannotScoreOrRezCardIds.includes(targetId)) {
      state.turn.cannotScoreOrRezCardIds.push(targetId);
    }
  }
  log(
    state,
    `Place ${amount} advancement(s) on ${target.title} → ${target.advancementCounters}.`,
  );
  const after = action.then;
  if (action.thenMayScore && canScoreAgenda(state, target)) {
    const scoreFx: Effect = {
      op: "do",
      action: { kind: "score_agenda_card", cardId: targetId },
    };
    const options: Array<{ id: string; label: string; effect: Effect }> = [
      {
        id: `score:${targetId}`,
        label: `Score ${target.title}`,
        effect: after
          ? { op: "seq", effects: [scoreFx, structuredClone(after)] }
          : scoreFx,
      },
      {
        id: "decline",
        label: "Decline",
        effect: after
          ? structuredClone(after)
          : {
              op: "do",
              action: {
                kind: "gain_credits",
                side: "corp",
                amount: 0,
              },
            },
      },
    ];
    openPendingChoose(state, {
      sourceId,
      chooser: "corp",
      options,
      logLine: `${source.title} — may score ${target.title} (CR ${CR.scoringAgenda.number}).`,
    });
    return { ok: true };
  }
  if (after) return evalEffect(ctx, after);
  return { ok: true };
}

function evalCond(ctx: EffectCtx, cond: Cond): boolean {
  if (
    cond === null ||
    typeof cond !== "object" ||
    typeof (cond as { op?: unknown }).op !== "string"
  ) {
    return false;
  }
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (cond.op) {
    case "true":
      return true;
    case "false":
      return false;
    case "during_run":
      return state.run !== null;
    case "source_is_breaker":
      return Boolean(source.breaker);
    case "source_is_ice":
      return source.type === "ice";
    case "source_rezzed":
      return Boolean(source.rezzed);
    case "grip_nonempty":
      return state.runner.hand.length > 0;
    case "has_installed_program":
      // A facedown card has no card type (CR 8.1.4a).
      return state.runner.installed.some(
        (id) =>
          state.cards[id].type === "program" &&
          !facedownInstalledRunnerCard(state, id),
      );
    case "runner_tagged":
      return runnerIsTagged(state);
    case "tags_gte":
      return effectiveRunnerTags(state) >= cond.amount;
    case "first_mandate_this_turn":
      // Sudden Commandment is counted when played; first means ≤ 1 including self.
      return (state.turn.mandatesPlayedThisTurn ?? 0) <= 1;
    case "clicks_remaining": {
      const side = resolveSide(ctx, cond.side);
      const p = side === "corp" ? state.corp : state.runner;
      return p.clicks > 0;
    }
    case "clicks_gte": {
      const side = resolveSide(ctx, cond.side);
      const p = side === "corp" ? state.corp : state.runner;
      return p.clicks >= cond.amount;
    }
    case "credits_gt_other_side": {
      const side = resolveSide(ctx, cond.side);
      const mine = creditsInPool(state, side);
      const theirs = creditsInPool(state, side === "corp" ? "runner" : "corp");
      return mine > theirs;
    }
    case "credits_eq_other_side":
      return creditsInPool(state, "corp") === creditsInPool(state, "runner");
    case "credits_lte":
      return creditsInPool(state, resolveSide(ctx, cond.side)) <= cond.amount;
    case "credits_gte":
      return creditsInPool(state, resolveSide(ctx, cond.side)) >= cond.amount;
    case "protecting_remote":
      return iceProtectsRemote(state, sourceId);
    case "protecting_central":
      return iceProtectsCentral(state, sourceId);
    case "not":
      return !evalCond(ctx, cond.cond);
    case "ice_rezzed_this_turn":
      return (state.turn.iceRezzedThisTurn ?? 0) > 0;
    case "self_scored_this_turn":
      return (state.turn.scoredCardIdsThisTurn ?? []).includes(sourceId);
    case "hq_nonempty":
      return state.corp.hand.length > 0;
    case "has_installed_resource":
      // A facedown card has no card type (CR 8.1.4a).
      return state.runner.installed.some(
        (id) =>
          state.cards[id].type === "resource" &&
          !facedownInstalledRunnerCard(state, id),
      );
    case "has_installed_hardware":
      // A facedown card has no card type (CR 8.1.4a).
      return state.runner.installed.some(
        (id) =>
          state.cards[id].type === "hardware" &&
          !facedownInstalledRunnerCard(state, id),
      );
    case "damage_trashed_card_cost_odd":
      // "If you trash a card this way with a printed play or install cost
      // that is an odd number" (Diviner, CR 1.2.1): the cards the damage
      // trashed, not the grip it left. An X cost counts as 0.
      return (state.turn.damageTrashedCardIds ?? []).some((id) => {
        const card = state.cards[id];
        if (!card) return false;
        const cost =
          card.type === "event"
            ? card.playCostX
              ? 0
              : (card.playCost ?? 0)
            : card.installCostX
              ? 0
              : (card.installCost ?? 0);
        return cost % 2 === 1;
      });
    case "grip_count_gte":
      return state.runner.hand.length >= cond.amount;
    case "hq_count_gt_grip":
      return state.corp.hand.length > state.runner.hand.length;
    case "grip_count_eq_hq":
      return state.runner.hand.length === state.corp.hand.length;
    case "encounter_ice_strength_lte": {
      const iceId = state.run?.encounter?.iceId;
      if (!iceId) return false;
      return iceStrength(state, iceId) <= cond.amount;
    }
    case "no_successful_run_on_host_server_last_turn": {
      const host = serverHostingCard(state, sourceId);
      // Daily Quest pays only when this card's server had no successful run.
      if (!host) return false;
      return !(state.turn.successfulRunServersLastTurn ?? []).includes(host.id);
    }
    case "successful_run_this_turn":
      return state.turn.successfulRunThisTurn;
    case "self_installed_this_turn":
      return (state.turn.installedThisTurn ?? []).includes(sourceId);
    case "run_unsuccessful":
      return state.run?.successful === false;
    case "run_successful":
      return state.run?.successful === true;
    case "attacking_central": {
      const sid = state.run?.attackedServerId;
      return sid === "hq" || sid === "rd" || sid === "archives";
    }
    case "attacking_rd":
      return state.run?.attackedServerId === "rd";
    case "attacking_hq":
      return state.run?.attackedServerId === "hq";
    case "attacking_archives":
      return state.run?.attackedServerId === "archives";
    case "attacking_remote": {
      const sid = state.run?.attackedServerId;
      if (!sid) return false;
      return state.servers[sid]?.kind === "remote";
    }
    case "advancements_gte":
      return (source.advancementCounters ?? 0) >= cond.amount;
    case "agenda_counters_gte":
      return (source.agendaCounters ?? 0) >= cond.amount;
    case "hq_count_lte":
      return state.corp.hand.length <= cond.amount;
    case "power_counters_gte":
      return (source.powerCounters ?? 0) >= cond.amount;
    case "hosted_credits_gte":
      return (source.hostedCredits ?? 0) >= cond.amount;
    case "virus_counters_gte":
      return (source.virusCounters ?? 0) >= cond.amount;
    case "has_mark":
      return currentMark(state) !== null;
    case "attacking_mark":
      return (
        currentMark(state) !== null &&
        state.run?.attackedServerId === currentMark(state)
      );
    case "source_protects_attacked_server": {
      if (!state.run) return false;
      const server = state.servers[state.run.attackedServerId];
      if (!server) return false;
      return server.ice.includes(sourceId) || server.root.includes(sourceId);
    }
    case "source_installed": {
      const zone = source.zone ?? "";
      return zone.endsWith(":root") || zone.endsWith(":ice");
    }
    case "another_copy_of_source_title_in_either_score_area": {
      const title = source.title;
      let count = 0;
      for (const id of [...state.corp.scoreArea, ...state.runner.scoreArea]) {
        if (state.cards[id]?.title === title) count++;
      }
      return count >= 2;
    }
    case "threat": {
      const corpPts = agendaPointsFor(state, "corp");
      const runnerPts = agendaPointsFor(state, "runner");
      return Math.max(corpPts, runnerPts) >= cond.level;
    }
    case "source_has_subtype":
      return (source.subtypes ?? []).includes(cond.subtype);
    case "host_server_unprotected_by_ice":
      return hostServerUnprotectedByIce(state, sourceId);
    case "attacked_server_protected_by_ice": {
      if (!state.run) return false;
      const server = state.servers[state.run.attackedServerId];
      return (server?.ice.length ?? 0) > 0;
    }
    case "attacking_chosen_server":
      return Boolean(
        state.run &&
        source.chosenServerId &&
        state.run.attackedServerId === source.chosenServerId,
      );
    case "last_agenda_scored_or_stolen_from_source_server_root": {
      const host = serverHostingCard(state, sourceId);
      if (!host) return false;
      return state.turn.lastAgendaScoredOrStolenServerId === host.id;
    }
    case "successful_all_centrals_this_turn":
      return (
        state.turn.successfulHqRunThisTurn &&
        state.turn.successfulRdRunThisTurn &&
        state.turn.successfulArchivesRunThisTurn
      );
    case "corp_played_operation_this_turn":
      return (state.turn.corpOperationsPlayedThisTurn ?? 0) > 0;
    case "identity_flipped":
      return Boolean(source.identityFlipped);
    case "identity_unflipped":
      return !source.identityFlipped;
    case "accessed_a_card_this_turn":
      return Boolean(state.turn.accessedACardThisTurn);
    case "not_accessed_a_card_this_turn":
      return !state.turn.accessedACardThisTurn;
    case "last_scored_agenda_installed_this_turn": {
      const scored = state.turn.scoredCardIdsThisTurn ?? [];
      const last = scored[scored.length - 1];
      if (!last) return false;
      return (state.turn.installedThisTurn ?? []).includes(last);
    }
    case "played_from_non_hq":
      return Boolean(state.turn.operationPlayedFromNonHq);
    case "and":
      return cond.conds.every((c) => evalCond(ctx, c));
    case "or":
      return cond.conds.some((c) => evalCond(ctx, c));
    case "identity_has_subtype": {
      const idCard = state.cards[state.runner.identityId];
      return (idCard?.subtypes ?? []).includes(cond.subtype);
    }
    case "link_gte":
      return runnerLink(state) >= cond.amount;
    case "runner_mu_full":
      return usedMemory(state) >= memoryLimit(state);
    case "runner_unused_mu_gte":
      return memoryLimit(state) - usedMemory(state) >= cond.amount;
    case "subroutine_resolved_this_run":
      return Boolean(state.run?.subroutineResolvedThisRun);
    case "lost_click_to_break_this_run":
      return Boolean(state.run?.lostClickToBreakThisRun);
    case "clicks_gained_this_run_gte": {
      return (state.run?.clicksGainedThisRun ?? 0) >= cond.amount;
    }
    case "did_not_break_printed_sub_with_decoder_this_encounter": {
      return !state.run?.encounter?.brokePrintedSubWithDecoder;
    }
    default: {
      const _c: never = cond;
      void _c;
      return false;
    }
  }
}

export function applyPrimitive(ctx: EffectCtx, action: Primitive): EvalResult {
  const chosen = applyChooseCard(ctx, action);
  if (chosen) return chosen;
  const chosenCards = applyChooseCards(ctx, action, evalEffect);
  if (chosenCards) return chosenCards;
  const hostedCredits = applyHostedCreditPrimitive(ctx, action);
  if (hostedCredits) return hostedCredits;
  const damage = applyDamagePrimitive(
    ctx,
    action,
    evalEffect,
    serverHostingCard,
  );
  if (damage) return damage;
  const run = applyRunPrimitive(ctx, action, (s, id, by) =>
    trashCard(s, id, { by }),
  );
  if (run) return run;
  const tags = applyTagPrimitive(ctx, action, evalEffect);
  if (tags) return tags;
  const drawn = applyDrawPrimitive(ctx, action, resolveSide);
  if (drawn) return drawn;
  const credits = applyCreditPrimitive(ctx, action, resolveSide, evalEffect);
  if (credits) return credits;
  const trace = applyTracePrimitive(ctx, action);
  if (trace) return trace;
  const clicks = applyClickPrimitive(ctx, action, resolveSide, evalEffect);
  if (clicks) return clicks;
  const psi = applyPsiPrimitive(ctx, action);
  if (psi) return psi;
  const badPublicity = applyBadPublicityPrimitive(ctx, action);
  if (badPublicity) return badPublicity;
  const counters = applyCounterPrimitive(ctx, action);
  if (counters) return counters;
  const encounter = applyEncounterPrimitive(ctx, action);
  if (encounter) return encounter;

  const core = applyCoreKinds(ctx, action);
  if (core) return core;

  const _a = action;
  return {
    ok: false,
    error: `Unhandled primitive: ${JSON.stringify(_a)}`,
    cites: [],
  };
}

/** What a sentence can add to a gain or a tag with "and". */
const JOINED_BY_AND: ReadonlySet<Primitive["kind"]> = new Set([
  "draw",
  "end_the_run",
  "gain_credits",
  "give_bad_publicity",
  "give_tags",
  "look_top_n_stack_may_bottom_one",
  "lose_credits",
  "meat_damage",
  "net_damage",
  "place_advancements",
  "remove_tags",
  "remove_virus_counters",
] as const);

/**
 * Cards that print a gain and what comes after it as two sentences, so as two
 * instructions (CR 9.11.3), or as two options that both resolve
 * (Predictive Planogram, CR 9.11.4g).
 */
const PRINTS_SEPARATE_SENTENCES: ReadonlySet<string> = new Set([
  "akhet",
  "anvil",
  "bulwark",
  "congratulations",
  "logjam",
  "medical-research-fundraiser",
  "peace-in-our-time",
  "power-nap",
  "predictive-planogram",
  "tree-line",
]);

/**
 * Whether the engine reads `next` as part of the printed sentence that `done`
 * begins, on a card whose data does not say (`oneInstruction`). Credits or
 * tags followed by one of the kinds above are read as one sentence ("gain 3
 * and draw 3 cards", "give the Runner 1 tag and do 3 net damage"), except on
 * the cards above. tests/effects/one-sentence-effects.test.ts lists every
 * card this joins, each checked against its printed text.
 */
export function readAsOneSentence(
  defId: string | undefined,
  done: Effect,
  next: Effect | undefined,
): boolean {
  return (
    done.op === "do" &&
    (done.action.kind === "gain_credits" || done.action.kind === "give_tags") &&
    next?.op === "do" &&
    JOINED_BY_AND.has(next.action.kind) &&
    // Stryker disable next-line StringLiteral: equivalent: the empty string is on no list
    !PRINTS_SEPARATE_SENTENCES.has(defId ?? "")
  );
}

/**
 * Whether `next` is the same instruction as `done`, so that no checkpoint
 * comes between them (CR 9.11.3).
 */
function sameInstruction(
  ctx: EffectCtx,
  marked: boolean | undefined,
  done: Effect,
  next: Effect | undefined,
): boolean {
  return (
    marked ??
    readAsOneSentence(ctx.state.cards[ctx.sourceId]?.defId, done, next)
  );
}

/**
 * The checkpoint between two instructions (CR 10.3.5). An ability it triggers
 * resolves before the next instruction does (CR 9.6.5a, 10.3.2): when that
 * ability waits for an answer, `rest` waits behind it, and this is true.
 */
function checkpointHoldsUp(
  state: GameState,
  rest: PendingEffectContinuation,
): boolean {
  const waiting = state.pendingEffectContinuation;
  const wasBlocked = stillWaits(state, rest);
  state.pendingEffectContinuation = null;
  occurCheckpoint(
    state,
    "instruction",
    "Between instructions",
    [CR.resolveAbility],
    rest.sourceId,
  );
  const holdsUp = !wasBlocked && stillWaits(state, rest);
  if (holdsUp) deferContinuationAfter(state, rest);
  // Stryker disable next-line ConditionalExpression: equivalent when always true: nothing waiting joins on as nothing
  if (waiting) deferContinuationAfter(state, waiting);
  return holdsUp;
}

/** Whether something a continuation waits for is still resolving. */
function stillWaits(
  state: GameState,
  cont: PendingEffectContinuation,
): boolean {
  return cont.waitsForAbilities
    ? windowStillResolving(state)
    : effectResolutionBlocked(state);
}

/** A continuation's own instructions, its checkpoint now done. */
function restOf(cont: PendingEffectContinuation): PendingEffectContinuation {
  const { checkpointFirst: _done, followedBy: _later, ...rest } = cont;
  return rest;
}

/** The effects a continuation still has to resolve. */
function remainderOf(cont: PendingEffectContinuation): Effect {
  return {
    op: "seq",
    effects: cont.effects,
    ...(cont.waitsForAbilities ? { oneInstruction: false } : {}),
  };
}

/** Resume a seq that paused on pendingDamage / pendingTags / pendingChoice. */
export function resumePendingEffectContinuation(state: GameState): void {
  const cont = state.pendingEffectContinuation;
  if (!cont) return;
  if (stillWaits(state, cont)) return;
  finishDrawBeforeNextInstruction(state, cont.windowId);
  state.pendingEffectContinuation = cont.followedBy ?? null;
  if (cont.checkpointFirst && checkpointHoldsUp(state, restOf(cont))) return;
  const r = evalEffect(
    {
      state,
      sourceId: cont.sourceId,
      // Stryker disable next-line ObjectLiteral: equivalent: no card in the pinned data names the payer in an effect
      ...(cont.payerSide ? { payerSide: cont.payerSide } : {}),
    },
    remainderOf(cont),
  );
  if (!r.ok) {
    log(state, `Effect continuation failed: ${r.error}`);
  }
  resumePendingEffectContinuation(state);
}

/**
 * After an interrupt paused a reaction window, finish what belongs to that
 * window first: the rest of the instance that was resolving (CR 9.2.8d).
 * The window's other pending instances resume next, and an outer
 * instruction's remainder last (CR 9.11.3, 10.3.2). Returns once the head
 * continuation belongs to no paused window or play pauses again.
 */
export function resumeContinuationsOfPausedWindows(state: GameState): void {
  const paused = new Set(
    pendingAbilitiesWithStatus(state, "pending")
      .map((p) => p.windowId)
      .filter((id): id is string => Boolean(id)),
  );
  for (;;) {
    const cont = state.pendingEffectContinuation;
    if (!cont?.windowId || !paused.has(cont.windowId)) return;
    if (stillWaits(state, cont)) return;
    finishDrawBeforeNextInstruction(state, cont.windowId);
    state.pendingEffectContinuation = cont.followedBy ?? null;
    if (cont.checkpointFirst && checkpointHoldsUp(state, restOf(cont))) return;
    const r = resolveInWindow(state, cont.windowId, () =>
      evalEffect({ state, sourceId: cont.sourceId }, remainderOf(cont)),
    );
    if (!r.ok) log(state, `Effect continuation failed: ${r.error}`);
  }
}

/**
 * Execute an effect tree against game state (mutates). This module's own
 * calls resolve nested trees; other modules import `evalEffectNotingFires`
 * below under this name.
 */
function evalEffect(ctx: EffectCtx, effect: Effect): EvalResult {
  switch (effect.op) {
    case "seq": {
      for (let i = 0; i < effect.effects.length; i++) {
        const e = effect.effects[i]!;
        // Damage/tag interrupt abilities may reduce an already-open pending
        // window (Prāna / AirbladeX-class) then continue with place/gain —
        // only pause when a *new* pendingDamage/Tags is opened mid-seq.
        const hadPendingDamage = Boolean(ctx.state.pendingDamage);
        const hadPendingTags = Boolean(ctx.state.pendingTags);
        const hadPendingExpose = Boolean(ctx.state.pendingExpose);
        const hadPendingTrashPrevent = Boolean(ctx.state.pendingTrashPrevent);
        const joined = sameInstruction(
          ctx,
          effect.oneInstruction,
          e,
          effect.effects[i + 1],
        );
        const r = evalEffect(ctx, e);
        if (!r.ok) return r;
        const openedNewDamage =
          Boolean(ctx.state.pendingDamage) && !hadPendingDamage;
        const openedNewTags = Boolean(ctx.state.pendingTags) && !hadPendingTags;
        const openedNewExpose =
          Boolean(ctx.state.pendingExpose) && !hadPendingExpose;
        const openedNewTrashPrevent =
          Boolean(ctx.state.pendingTrashPrevent) && !hadPendingTrashPrevent;
        // Pause seq when a choice / pending target is opened.
        if (
          ctx.state.pendingChoice ||
          ctx.state.pendingTrashProgram ||
          ctx.state.pendingSabotage ||
          openedNewDamage ||
          openedNewTags ||
          openedNewExpose ||
          openedNewTrashPrevent ||
          ctx.state.trace ||
          ctx.state.psi
        ) {
          const rest = effect.effects.slice(i + 1);
          if (rest.length > 0) {
            deferContinuationAfter(ctx.state, {
              sourceId: ctx.sourceId,
              effects: rest,
              windowId: currentReactionWindow(ctx.state)?.id,
              ...(joined ? {} : { checkpointFirst: true }),
              ...(effect.oneInstruction === false
                ? { waitsForAbilities: true }
                : {}),
            });
          }
          return { ok: true };
        }
        // The current instruction has finished. The next one is not yet
        // imminent (CR 9.1.2). One printed sentence is one instruction, with
        // no checkpoint inside it (CR 9.11.3).
        if (
          i + 1 < effect.effects.length &&
          !joined &&
          checkpointHoldsUp(ctx.state, {
            sourceId: ctx.sourceId,
            effects: effect.effects.slice(i + 1),
            windowId: currentReactionWindow(ctx.state)?.id,
            // Stryker disable next-line ConditionalExpression: survivor: only a sequence marked as separate instructions waits for the other abilities, until the card data marks each one
            waitsForAbilities: effect.oneInstruction === false,
            // Stryker disable next-line ObjectLiteral: equivalent: no card in the pinned data names the payer in an effect
            ...(ctx.payerSide ? { payerSide: ctx.payerSide } : {}),
          })
        ) {
          return { ok: true };
        }
      }
      return { ok: true };
    }
    case "do": {
      const open = ctx.state.pendingChoice;
      const looksBefore = ctx.state.lookSeq ?? 0;
      const lookingBefore = new Set(
        Object.values(ctx.state.cards)
          .filter((card) => card.lookedBy)
          .map((card) => card.id),
      );
      const result = applyPrimitive(ctx, effect.action);
      // CR 1.21.2, CR 8.7.1: a choice opened by a look or a search is made
      // from cards the other player may not see, and the player making it is
      // the one looking.
      // The primitive looked if its kind names a look or a search, or if it
      // recorded looks, all by the player now choosing. An offer to look
      // ("you may look", a may_ kind) is not a look until accepted, and a
      // look made earlier, or by the other player, stays as it was
      // (CR 1.21.2, 4.1.5).
      const opened = ctx.state.pendingChoice;
      const newLooks = (ctx.state.looks ?? []).filter(
        (event) => event.seq > looksBefore,
      );
      const looked =
        /^(look|search)_/.test(effect.action.kind) ||
        (newLooks.length > 0 &&
          newLooks.every((event) => event.by === opened?.chooser));
      if (opened && opened !== open && looked) {
        opened.look = true;
        for (const event of newLooks) event.by = opened.chooser;
        for (const card of Object.values(ctx.state.cards)) {
          if (card.lookedBy && !lookingBefore.has(card.id)) {
            card.lookedBy = opened.chooser;
          }
        }
        lookAtChoiceCards(ctx.state);
      }
      return result;
    }
    case "if": {
      if (evalCond(ctx, effect.cond)) {
        return evalEffect(ctx, effect.then);
      }
      if (effect.else) return evalEffect(ctx, effect.else);
      return { ok: true };
    }
    case "prevent": {
      if (effect.forbid === "jack_out") {
        if (ctx.state.run) ctx.state.run.cannotJackOut = true;
        addRestriction(
          ctx.state,
          "jack_out",
          CR.cannotPrecedence,
          ctx.sourceId,
        );
        return { ok: true };
      }
      return { ok: true };
    }
    case "choose": {
      const options = effect.options.map((o) => ({
        id: o.id,
        label: o.label,
        ...paidOption(ctx, structuredClone(o.effect), effect.chooser, (cond) =>
          evalCond(ctx, cond),
        ),
      }));
      // A player cannot pay a cost they cannot pay in full (CR 1.16.1). Every
      // choice in the card data has an option that is no payment.
      const payable = options.filter((o) => o.payable);
      openPendingChoose(ctx.state, {
        sourceId: ctx.sourceId,
        chooser: effect.chooser,
        options: payable.map(({ id, label, effect }) => ({
          id,
          label,
          effect,
        })),
        logLine: `Choice pending for ${effect.chooser} (${effect.options.length} options) from ${ctx.state.cards[ctx.sourceId].title}.`,
      });
      return { ok: true };
    }
    default: {
      const _e: never = effect;
      return {
        ok: false,
        error: `Unhandled effect op: ${JSON.stringify(_e)}`,
        cites: [],
      };
    }
  }
}

/**
 * Preconditions for paying a paid ability whose effect is this tree.
 * Returns a failure result if illegal, otherwise null.
 */
export function validatePaidEffect(
  ctx: EffectCtx,
  effect: Effect,
): Extract<EvalResult, { ok: false }> | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];

  const walk = (e: Effect): Extract<EvalResult, { ok: false }> | null => {
    switch (e.op) {
      case "seq": {
        for (const child of e.effects) {
          const r = walk(child);
          if (r) return r;
        }
        return null;
      }
      case "if":
        return walk(e.then) ?? (e.else ? walk(e.else) : null);
      case "prevent":
        return null;
      case "choose":
        return null;
      case "do": {
        const a = e.action;
        if (a.kind === "pump_strength") {
          if (!state.run) {
            return {
              ok: false,
              error: "Pump requires an active run/encounter.",
              cites: [CR.icebreakerStrengthImplicit],
            };
          }
          if (!source.breaker) {
            return {
              ok: false,
              error: "Pump requires an icebreaker.",
              cites: [CR.programStrength],
            };
          }
        }
        if (a.kind === "fortify_ice") {
          if (!state.run || source.type !== "ice") {
            return {
              ok: false,
              error: "Fortify requires approached ice during a run.",
              cites: [CR.iceStrength],
            };
          }
        }
        if (a.kind === "weaken_ice") {
          if (!state.run?.encounter) {
            return {
              ok: false,
              error: "Weaken ice requires an encounter.",
              cites: [CR.iceStrength],
            };
          }
        }
        return null;
      }
      default: {
        const _e: never = e;
        return _e;
      }
    }
  };
  return walk(effect);
}

// trashCorpCardToArchives used by trash_hq / shuffle paths.

/**
 * `evalEffect` as other modules import it: reports the tree to the ability
 * fire recorder (src/debug/abilityFire.ts) first, so a recording sees the
 * root of each tree the engine resolves for a card and not the trees nested
 * in it.
 */
function evalEffectNotingFires(ctx: EffectCtx, effect: Effect): EvalResult {
  noteAbilityTree(ctx, effect);
  return evalEffect(ctx, effect);
}
export { evalEffectNotingFires as evalEffect };
