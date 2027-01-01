import type { TraceState } from "../types/pendingChoices.js";
import type { Side } from "../types/shared.js";
import { gainCredits } from "../keywordsAndCredits/gainCredits.js";
import { runnerLink } from "../keywordsAndCredits/link.js";
import { FOR_TRACE } from "../keywordsAndCredits/creditSources.js";
/** Trace initiation and resolution (CR 10.8). */

import {
  loseCredits,
  spendCredits,
} from "../keywordsAndCredits/spendCredits.js";
import { evalEffect, type EffectCtx } from "../../effects/eval.js";
import type { Effect } from "../../effects/ir/effect.js";
import { occurCheckpoint } from "../../legality/checkpoints.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import type { GameState } from "../types/game.js";
import { CR } from "../../timing/labels.js";
import { traceBaseBonus } from "../cardFlags/staticFlags.js";
import { prepareTraceSpendOrder } from "../cardFlags/cardDeclarations.js";
import { fireOnSuccessfulTraceDuringRun } from "../triggers/miscConditionalHooks.js";
import { nextId } from "../ids.js";

export function startTrace(
  state: GameState,
  sourceId: string,
  baseStrength: number,
  onSuccess: Effect,
  onFailure?: Effect,
): void {
  state.trace = {
    id: nextId(state, "trace"),
    sourceId,
    baseStrength: baseStrength + traceBaseBonus(state),
    corpSpent: 0,
    runnerLinkSpent: 0,
    onSuccess,
    onFailure,
  };
  // Net Quarantine: first trace each turn → Runner link treated as 0.
  if (!state.turn.netQuarantineFirstTraceUsedThisTurn) {
    const nq = state.corp.scoreArea.some(
      (id) =>
        !abilitiesSuppressed(state, id) &&
        state.cards[id]?.firstTraceEachTurnRunnerLinkTreatedAs0,
    );
    if (nq) {
      state.trace.netQuarantineLinkZero = true;
      state.turn.netQuarantineFirstTraceUsedThisTurn = true;
    }
  }
  prepareTraceSpendOrder(state);
  log(
    state,
    `Trace initiated strength ${baseStrength} (CR ${CR.trace.number}) from ${sourceId}.`,
  );
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    const n = card?.gainCreditsOnTraceInitiated ?? 0;
    if (n > 0) {
      gainCredits(state, "runner", n, id);
      log(state, `${card.title} — gain ${n}¢ (trace initiated).`);
    }
  }
  // CR 10.8.6b / 9.11.1e: after the trace initiates, before either player spends.
  occurCheckpoint(
    state,
    "trace",
    "Trace checkpoint",
    [CR.traceCheckpoint, CR.tracePause],
    "trace",
  );
}

/**
 * The player who spends for this trace next: the Corp, then the Runner, once
 * each (CR 10.8.6c, 10.8.6d), or the Runner first when a card says so
 * (Surveillance Sweep, CR 1.2.1). Null once both have.
 */
export function nextToSpendForTrace(trace: TraceState): Side | null {
  const order: Side[] = trace.runnerSpendsFirst
    ? ["runner", "corp"]
    : ["corp", "runner"];
  return (
    order.find(
      (side) =>
        !(side === "corp" ? trace.corpSpendLocked : trace.runnerSpendLocked),
    ) ?? null
  );
}

/**
 * Who carries the trace to its comparison (CR 10.8.6e). No rule asks a
 * player to: it follows the last spend, so it is the move of the player who
 * made it.
 */
export function lastToSpendForTrace(trace: TraceState): Side {
  return trace.runnerSpendsFirst ? "corp" : "runner";
}

/** Why a trace move is out of order (CR 10.8.6c, 10.8.6d), or null. */
export function traceOrderRefusal(
  trace: TraceState,
  move: "boost_trace" | "spend_link" | "resolve_trace",
): string | null {
  const next = nextToSpendForTrace(trace);
  const needs =
    move === "boost_trace" ? "corp" : move === "spend_link" ? "runner" : null;
  if (next === needs) return null;
  if (next === null) return "Both players have spent for this trace.";
  return next === "corp"
    ? "The Corp spends for this trace first."
    : "The Runner spends for this trace first.";
}

export function boostTrace(state: GameState, credits: number): string | null {
  if (!state.trace) return "No trace in progress.";
  if (credits < 0) return "Cannot spend negative credits.";
  if (!spendCredits(state, "corp", credits, FOR_TRACE)) {
    return "Insufficient Corp credits.";
  }
  state.trace.corpSpendLocked = true;
  state.trace.corpSpent += credits;
  log(
    state,
    `Corp boosts trace by ${credits}¢ → strength ${traceStrength(state)} (CR ${CR.traceStrength.number}).`,
  );
  return null;
}

/**
 * Runner spends credits to increase link strength (CR 10.8.3 / 10.8.6d).
 * `amount` is credits spent (Action type remains `spend_link` for API stability).
 * Link strength = base link + credits spent this attempt.
 */
export function spendLink(state: GameState, amount: number): string | null {
  if (!state.trace) return "No trace in progress.";
  if (amount < 0) return "Cannot spend negative credits.";
  if (!spendCredits(state, "runner", amount, FOR_TRACE)) {
    return "Insufficient Runner credits.";
  }
  state.trace.runnerSpendLocked = true;
  state.trace.runnerLinkSpent += amount;
  // Net Quarantine: Corp gains 1¢ for every 2¢ Runner spends for link.
  const netQuarantine = state.corp.scoreArea.find(
    (id) =>
      !abilitiesSuppressed(state, id) &&
      state.cards[id]?.gainCreditsWhenRunnerSpendsForLinkPer2Spent,
  );
  // Stryker disable next-line ConditionalExpression: equivalent: half of 1 rounds down to 0, and a gain of 0 is no gain
  if (netQuarantine && amount >= 2) {
    const gain = Math.floor(amount / 2);
    gainCredits(state, "corp", gain, netQuarantine);
    log(
      state,
      `Net Quarantine — Corp gains ${gain}¢ (Runner spent ${amount}¢ for link).`,
    );
  }
  log(
    state,
    `Runner spends ${amount}¢ → link strength ${runnerTraceLink(state)} (CR ${CR.linkStrength.number}).`,
  );
  return null;
}

export function traceStrength(state: GameState): number {
  if (!state.trace) return 0;
  return state.trace.baseStrength + state.trace.corpSpent;
}

/** Runner link strength = link value + credits spent (CR 10.8.3). */
export function runnerTraceLink(state: GameState): number {
  if (!state.trace) return 0;
  const base = state.trace.netQuarantineLinkZero ? 0 : runnerLink(state);
  return base + state.trace.runnerLinkSpent;
}

/**
 * Whether a trace succeeds: only if trace strength exceeds link strength.
 * Link strength equal to or greater than trace strength means the trace is
 * unsuccessful (CR 10.8.4). Every trace success check goes through here.
 */
export function traceSucceeds(strength: number, link: number): boolean {
  return strength > link;
}

/** Resolve the current trace: successful only if strength exceeds the
 * Runner's link strength (CR 10.8.4).
 */
export function resolveTrace(
  state: GameState,
): { ok: true } | { ok: false; error: string } {
  const trace = state.trace;
  if (!trace) return { ok: false, error: "No trace in progress." };
  const strength = traceStrength(state);
  const link = runnerTraceLink(state);
  const success = traceSucceeds(strength, link);
  const excess = Math.max(0, strength - link);
  state.turn.lastTraceExcess = excess;
  state.turn.lastResolvedTraceStrength = strength;
  log(
    state,
    `Trace resolves: strength ${strength} vs link ${link} → ${success ? "success" : "failure"} (excess ${excess}) (CR ${CR.traceCompare.number}).`,
  );
  const effect = success ? trace.onSuccess : trace.onFailure;
  state.trace = null;

  // Spinal Modem / ChiLo City Grid: successful trace during a run.
  // Aryabhata Tech: whenever there is a successful trace (any context).
  if (success) {
    for (const server of Object.values(state.servers)) {
      for (const rid of [...server.root, ...server.ice]) {
        const card = state.cards[rid];
        if (!card?.rezzed || !card.onAnySuccessfulTraceGainAndRunnerLose)
          continue;
        const { gain, lose } = card.onAnySuccessfulTraceGainAndRunnerLose;
        gainCredits(state, "corp", gain, rid);
        const lost = loseCredits(state, "runner", lose, rid);
        log(
          state,
          `${card.title} — successful trace: Corp +${gain}¢, Runner −${lost}¢.`,
        );
      }
    }
  }
  if (success && state.run) {
    const fireTraceHook = (cardId: string): void => {
      const card = state.cards[cardId];
      if (!card?.onSuccessfulTraceDuringRun) return;
      fireOnSuccessfulTraceDuringRun(state, cardId);
    };
    fireTraceHook(state.runner.identityId);
    for (const id of state.runner.installed) {
      fireTraceHook(id);
    }
    // Corp root cards protecting the attacked server (ChiLo City Grid).
    const attacked = state.servers[state.run.attackedServerId];
    if (attacked) {
      for (const rid of attacked.root) {
        const card = state.cards[rid];
        if (!card?.rezzed) continue;
        fireTraceHook(rid);
      }
    }
  }

  if (effect) {
    const ctx: EffectCtx = { state, sourceId: trace.sourceId };
    const r = evalEffect(ctx, effect);
    if (!r.ok) return { ok: false, error: r.error };
  }
  return { ok: true };
}

/**
 * Heuristic auto-resolve: Corp spends 0, Runner spends 0 credits.
 * Used when cards fire traces mid-effect without an interactive host.
 */
export function autoResolveTrace(
  state: GameState,
  sourceId: string,
  baseStrength: number,
  onSuccess: Effect,
  onFailure?: Effect,
): { ok: true } | { ok: false; error: string } {
  startTrace(state, sourceId, baseStrength, onSuccess, onFailure);
  return resolveTrace(state);
}
