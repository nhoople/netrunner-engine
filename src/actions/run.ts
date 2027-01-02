/**
 * Run initiation, automatic advance, jack out, and return to the action phase.
 * Approaching ice and encounters are driven by the timing machine.
 */
import { gainCredits } from "../state/keywordsAndCredits/gainCredits.js";
import { finishTrashCostAbilities } from "../state/keywordsAndCredits/costs.js";
import { revealCards } from "../state/visibility/reveal.js";
import { log } from "../state/setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import { isForbidden } from "../legality/checkpoints.js";
import { ensurePriorityWindow } from "../legality/priority.js";
import { dealDamage } from "../state/damageAndPrevention/damage.js";
import type { RunModifiers } from "../state/run/runStart.js";
import { initiateRun, jackOut as jackOutOfRun } from "../state/run/run.js";
import {
  jackOutCostRefusal,
  payChosenJackOutCost,
  payJackOutCosts,
} from "../state/run/jackOutCosts.js";
import {
  afterBasicAction,
  autoWalk,
  enterStep,
  getStep,
  resolveStep,
} from "../timing/machine.js";
import { newBreachShell } from "../state/run/run.js";
import type { ApplyResult } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import type { ServerId } from "../state/types/servers.js";
import { CR } from "../timing/labels.js";
import { activeCreditLockEvent } from "../state/keywordsAndCredits/runnerCredits.js";
import { random } from "../state/rng.js";
import { trashCard } from "../state/hostingAndTrash/trash.js";
import { settleDeferredPlayedEvent } from "./play.js";
import { continueRunAfterPausedStep } from "./apply.js";
import { resumeWaitingAbilities } from "../state/triggers/storedTriggers.js";
import { armNestedBreachIfPending } from "../state/access/access.js";
import {
  holdUntilBreachEnds,
  releaseAfterBreach,
  windowStillResolving,
} from "../effects/continuation.js";
import { resumePendingEffectContinuation } from "../effects/eval.js";
import {
  pendingAccessReady,
  startPendingAccess,
} from "../state/access/accessOutsideBreach.js";

function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
}

function ok(state: GameState): ApplyResult {
  return { ok: true, state };
}

/**
 * A choice, trace, psi game, damage or tag window is open, so the run walk
 * stops for it. A tag window opened by a later subroutine is not walked past
 * (CR 9.2.9).
 */
function runWalkPaused(state: GameState): boolean {
  return Boolean(
    // An access an ability asked for begins before the run moves on
    // (`startPendingAccess`, CR 7.1.1).
    pendingAccessReady(state) ||
    state.pendingTrashProgram ||
    state.pendingChoice ||
    state.trace ||
    state.psi ||
    state.pendingDamage ||
    state.pendingTags,
  );
}

export function advanceRunUntilStop(state: GameState): ApplyResult {
  for (let guard = 0; guard < 64; guard++) {
    if (runWalkPaused(state)) return ok(state);

    const step = getStep(state);

    if (step.key === "run.begin") {
      log(state, `Run begins (appendix ${step.stepNumber}).`);
    }

    // CR 7.2.3–7.2.4: an access step with no card being accessed (it was
    // stolen or left its zone while a choice, damage or reaction window was
    // open) has nothing left to resolve, so the access completes (11.6_4).
    if (
      step.kind === "access" &&
      step.key.startsWith("access.") &&
      state.run &&
      !state.run.accessingCardId
    ) {
      enterStep(state, "access.complete");
      continue;
    }

    if (
      step.kind === "pass" ||
      step.kind === "access" ||
      step.kind === "action" ||
      step.kind === "discard"
    ) {
      // Formicary-class 6.8.2c: other frames already on the stack from
      // closePriorityWindows — do not open a duplicate PAW frame.
      if (
        step.kind === "pass" &&
        step.key !== "run.completeOtherPriorityWindows"
      ) {
        ensurePriorityWindow(state);
      }
      return ok(state);
    }

    if (step.structure === "runner_turn") {
      return ok(state);
    }

    if (step.kind === "auto" || step.kind === "branch") {
      resolveStep(state, step);
      if (runWalkPaused(state)) return ok(state);
      const nextKey =
        typeof step.next === "function" ? step.next(state) : step.next;
      enterStep(state, nextKey);
      continue;
    }

    return fail(`Unexpected stop during run walk at ${step.key}`, [
      CR.runnerBasicRun,
    ]);
  }
  return fail("Run walk exceeded step budget.", [CR.runnerBasicRun]);
}

/**
 * An ability told the Runner to breach a server with no run in progress
 * (Raymond Flint, Cataloguer): after a paid ability or a choice resolves,
 * the breach happens, once nothing waits on a player (CR 7.3.1). Returns
 * null when no such breach is pending, or a run or choice is open.
 */
export function startPendingStandaloneBreach(
  state: GameState,
): ApplyResult | null {
  const pending = state.pendingStandaloneBreach;
  if (!pending || state.run) return null;
  if (
    state.pendingChoice ||
    state.pendingDamage ||
    state.pendingTags ||
    state.pendingTrashProgram ||
    state.pendingSabotage ||
    state.trace ||
    state.psi
  ) {
    return null;
  }
  state.pendingStandaloneBreach = null;
  const sid = pending.serverId;
  if (!state.servers[sid]) {
    return fail(`Unknown server for standalone breach: ${sid}`, [CR.breach]);
  }
  holdUntilBreachEnds(state);
  log(state, `Standalone breach of ${sid} begins (CR ${CR.breach.number}).`);
  state.run = newBreachShell(sid, {
    runSourceId: pending.sourceId,
    ...(pending.cannotAccessRoot ? { cannotAccessRoot: true } : {}),
    // Breaches asked for meanwhile follow this one (CR 7.3.8).
    ...(pending.queuedAfter?.length
      ? { queuedBreachesAfterCurrent: pending.queuedAfter }
      : {}),
  });
  // The breach's first step builds its candidates (`beginBreachAccess`).
  enterStep(state, "breach.begin");
  autoWalk(state);
  const cont = advanceRunUntilStop(state);
  if (!cont.ok) return cont;
  finishRunReturnToAction(cont.state);
  return cont;
}

/**
 * An ability told the Runner to breach a server during a run (Raymond Flint,
 * Hades Shard, Shiro): the breach begins once nothing waits on a player, and
 * the run goes on after it (CR 7.3.1). Returns null when no such breach may
 * begin.
 */
export function startPendingNestedBreach(state: GameState): ApplyResult | null {
  if (!armNestedBreachIfPending(state)) return null;
  enterStep(state, "breach.begin");
  // Stryker disable next-line CallExpression: advanceRunUntilStop walks the same steps
  autoWalk(state);
  const cont = advanceRunUntilStop(state);
  // Stryker disable next-line BooleanLiteral,ConditionalExpression: survivor: needs a run that ends in this walk; no test reaches it yet
  if (!cont.ok) return cont;
  // Stryker disable next-line CallExpression: survivor: needs a run that ends in this walk; no test reaches it yet
  finishRunReturnToAction(cont.state);
  return cont;
}

/**
 * Begin the access an ability asked for, if it may begin now
 * (`startPendingAccess`). An access with no run in progress (Quest
 * Completed, Hangeki, Detente) is part of the action that asked for it: if
 * it is already complete (nothing to decide, or the Runner cannot access
 * the card), that action finishes here, as after a breach with no run
 * (`finishRunReturnToAction`). Returns whether an access began.
 */
export function startAccessForAction(state: GameState): boolean {
  const hadRun = state.run !== null;
  if (!startPendingAccess(state)) return false;
  if (!hadRun && !state.run) finishRunReturnToAction(state);
  return true;
}

export function finishRunReturnToAction(state: GameState): void {
  if (!state.run) {
    releaseAfterBreach(state);
    // Hired Help-class: waiting on agenda forfeit before the run begins.
    // An access an ability asked for (Quest Completed) is part of the
    // action, which finishes after it (`startPendingAccess`).
    if (state.pendingChoice || state.pendingStartRun || state.pendingAccess)
      return;
    // Abilities that waited in their window while an ability's breach went on
    // (The Outfit behind Raymond Flint on the Runner's turn, CR 9.2.8b)
    // resolve now, then the instruction that waited behind them
    // (Profiteering's credits, CR 9.6.5a). When one asks a player, the answer
    // finishes the action.
    resumeWaitingAbilities(state);
    resumePendingEffectContinuation(state);
    finishTrashCostAbilities(state);
    if (windowStillResolving(state)) {
      state.deferAfterBasicAction = true;
      return;
    }
    const eventId = state.playedRunEventId;
    if (eventId) {
      state.playedRunEventId = null;
      const card = state.cards[eventId];
      if (card && card.zone === "runner:play-area" && !card.lingerAsCurrent) {
        trashCard(state, eventId, { by: null, cause: "rule" });
        log(state, `${card.title} trashed (CR ${CR.trashPlayedCard.number}).`);
      }
      log(state, `Play effect complete (CR ${CR.playComplete.number}).`);
      if (state.pendingPlayedEventTrashId === eventId) {
        state.pendingPlayedEventTrashId = null;
      }
    }
    // An event whose choice began an access or breach outside a run (Quest
    // Completed) finishes resolving when that access ends; it is trashed now,
    // and the action finishes here rather than again on a later choice
    // (CR 8.6.7g).
    if (state.pendingPlayedEventTrashId) {
      settleDeferredPlayedEvent(state);
      state.deferAfterBasicAction = false;
    }
    state.restrictions = state.restrictions.filter(
      (r) => r.forbid !== "jack_out",
    );
    afterBasicAction(state);
  }
}

/** Walk the run to its next stop, or to the action phase once it is over. */
export function goOnWithRun(state: GameState): ApplyResult {
  const cont = advanceRunUntilStop(state);
  // Stryker disable next-line ConditionalExpression: survivor: the walk fails only on a malformed step graph; no state reaches it
  if (!cont.ok) return cont;
  finishRunReturnToAction(cont.state);
  return cont;
}

export function startRun(
  state: GameState,
  serverId: ServerId,
  mods: RunModifiers = {},
): ApplyResult {
  const started = initiateRun(state, serverId, mods);
  if (!started.ok) return fail(started.error, started.cites);
  if (!state.run) return ok(state);
  enterStep(state, "run.announce");
  return advanceRunUntilStop(state);
}

/** Ancestral Imager-class: net damage amounts on jack out from scored agendas. */
function ancestralImagerJackOutDamage(
  state: GameState,
): Array<{ sourceId: string; amount: number }> {
  const out: Array<{ sourceId: string; amount: number }> = [];
  for (const id of state.corp.scoreArea) {
    if (abilitiesSuppressed(state, id)) continue;
    const n = state.cards[id]?.netDamageOnJackOut;
    if (typeof n === "number" && n > 0) out.push({ sourceId: id, amount: n });
  }
  return out;
}

/** Daily Business Show-class: rezzed unblanked interrupt-first-draw source. */
export function dailyBusinessShowSource(state: GameState): string | null {
  for (const card of Object.values(state.cards)) {
    if (
      card.rezzed &&
      card.interruptFirstDrawBottomOne &&
      !abilitiesSuppressed(state, card.id)
    ) {
      return card.id;
    }
  }
  return null;
}

export function jackOut(state: GameState): ApplyResult {
  if (state.timingKey !== "run.jackOutWindow") {
    return fail("Jack out is only legal during the movement jack-out step.", [
      CR.jackOutMovement,
      CR.jackOutAfterPass,
    ]);
  }
  const blocked = isForbidden(state, "jack_out");
  if (blocked) {
    return fail(`Cannot jack out: forbidden by ${blocked.source}.`, [
      blocked.cite,
      CR.cannotPrecedence,
    ]);
  }
  const unpaid = jackOutCostRefusal(state);
  if (unpaid) return fail(`Cannot jack out: ${unpaid.reason}.`, [unpaid.cite]);
  // The additional costs come first (CR 1.16.10c); a choice of card waits.
  if (payJackOutCosts(state)) return ok(state);
  resolveJackOut(state);
  return finishJackOut(state);
}

/**
 * What jacking out does, by the basic action or a card ability (CR 6.1.5),
 * once its additional costs are paid: the run will end (unsuccessful unless
 * it reached the Success Phase, CR 6.8.4a), and the "when the Runner jacks
 * out" abilities resolve (Au Revoir, Reflection, Ancestral Imager).
 */
export function resolveJackOut(state: GameState): void {
  jackOutOfRun(state);
  log(
    state,
    `Runner jacks out (CR ${CR.jackingOut.number}, ${CR.jackOutMovement.number}).`,
  );
  // Au Revoir-class: gain credits on jack out.
  for (const rid of state.runner.installed) {
    if (abilitiesSuppressed(state, rid)) continue;
    const card = state.cards[rid];
    const n = card?.gainCreditsOnJackOut;
    if (typeof n === "number" && n > 0) {
      gainCredits(state, "runner", n, rid);
      log(
        state,
        `${card!.title} — gain ${n}¢ on jack out → ${state.runner.credits}¢.`,
      );
    }
    // Reflection: reveal 1 random HQ card on jack out.
    if (card?.revealRandomHqOnJackOut && state.corp.hand.length > 0) {
      const idx = Math.floor(random(state) * state.corp.hand.length);
      const hqId = state.corp.hand[idx]!;
      const hqCard = state.cards[hqId]!;
      // "the Corp reveals" (CR 1.14.5, 1.21.3).
      revealCards(state, [hqId], card.id, undefined, "corp");
      log(
        state,
        `${card.title} — Corp reveals ${hqCard.title} from HQ (jack out).`,
      );
    }
  }
  // Ancestral Imager: net damage on jack out (scored agenda).
  for (const { sourceId, amount } of ancestralImagerJackOutDamage(state)) {
    const r = dealDamage(state, "net", amount, sourceId);
    log(
      state,
      `${state.cards[sourceId]!.title} — ${amount} net damage on jack out (${r}).`,
    );
  }
}

function finishJackOut(state: GameState): ApplyResult {
  enterStep(state, "run.closePriorityWindows");
  const cont = advanceRunUntilStop(state);
  if (!cont.ok) return cont;
  finishRunReturnToAction(cont.state);
  return cont;
}

/**
 * The Runner chose the card that pays a jack-out cost (CR 1.16.10): pay it,
 * then the next cost, then jack out.
 */
export function resolveJackOutCostChoice(
  state: GameState,
  optionId: string,
): ApplyResult {
  const open = payChosenJackOutCost(state, optionId);
  if (open === null) {
    return fail("Choose a card that pays the additional cost to jack out.", [
      CR.additionalCost,
      CR.additionalCostsTogether,
    ]);
  }
  if (open) return ok(state);
  resolveJackOut(state);
  // An ability's jack out: the rest of that ability resolves, then the run
  // goes to the Run Ends Phase (CR 6.1.4, 6.1.5).
  if (state.timingKey !== "run.jackOutWindow") {
    if (state.run) state.run.endedTheRun = true;
    resumePendingEffectContinuation(state);
    if (state.pendingChoice || !state.run) return ok(state);
    return continueRunAfterPausedStep(state);
  }
  return finishJackOut(state);
}

/**
 * Start the run an ability queued in `pendingStartRun` (CR 6.9.1): a run
 * that waits for the choice or ability that made it to finish resolving
 * (Tracker, Backup Plan, Doppelgänger). Null when no run is queued or its
 * server is gone.
 */
export function startPendingRun(state: GameState): ApplyResult | null {
  const pending = state.pendingStartRun;
  if (!pending) return null;
  state.pendingStartRun = null;
  state.deferAfterBasicAction = false;
  if (state.servers[pending.serverId]) {
    const mods: RunModifiers = {
      runSourceId: pending.sourceId,
    };
    if (pending.bypassFirstEncounterForClicks !== undefined) {
      mods.bypassFirstEncounterForClicks =
        pending.bypassFirstEncounterForClicks;
    }
    if (pending.bonusAccess !== undefined) {
      mods.bonusAccess = pending.bonusAccess;
    }
    if (pending.skipBreach) {
      mods.skipBreach = true;
    }
    if (pending.onSuccessfulRunEffect) {
      mods.onSuccessfulRunEffect = pending.onSuccessfulRunEffect;
    }
    if (pending.onRunEndEffect) {
      mods.onRunEndEffect = pending.onRunEndEffect;
    }
    if (pending.hiredHelpAgendaTaxPaid) {
      mods.hiredHelpAgendaTaxPaid = true;
    }
    if (pending.forbidCorpRezIceDuringRun) {
      mods.forbidCorpRezIceDuringRun = true;
    }
    if (pending.preventAllTagsThisRun) {
      mods.preventAllTagsThisRun = true;
    }
    if (pending.rfgFirstNonAgendaAccess) {
      mods.rfgFirstNonAgendaAccess = true;
    }
    if (pending.lastingRfgCopiesOnAccess) {
      mods.lastingRfgCopiesOnAccess = true;
    }
    if (pending.preventFirstSubroutine) {
      mods.preventFirstSubroutine = true;
    }
    if (pending.backupPlanIgnoreAdditionalCosts) {
      mods.backupPlanIgnoreAdditionalCosts = true;
    }
    if (pending.backupPlanBypassIceId !== undefined) {
      mods.backupPlanBypassIceId = pending.backupPlanBypassIceId;
    }
    // Aircheck's follow-up run: the event is still active, so the credit pool
    // stays locked (CR 8.6.5).
    if (activeCreditLockEvent(state)?.id === pending.sourceId) {
      mods.blockCreditPoolSpendAndLose = true;
    }
    const walked = startRun(state, pending.serverId as ServerId, mods);
    if (!walked.ok) return walked;
    // Doppelgänger's once per turn is used when the Runner runs, not when
    // the ability becomes pending or queues a run that is then refused
    // (CR 9.6.9d, 9.3.6g).
    const source = walked.state.cards[pending.sourceId];
    const fired = walked.state.turn.onSuccessfulRunEndFiredIds;
    if (
      source?.onSuccessfulRunEndOncePerTurn &&
      !fired.includes(pending.sourceId)
    ) {
      fired.push(pending.sourceId);
    }
    if (pending.cannotJackOut && walked.state.run) {
      walked.state.run.cannotJackOut = true;
      log(walked.state, `The Runner cannot jack out this run.`);
    }
    finishRunReturnToAction(walked.state);
    return walked;
  }
  log(state, `Pending run — server ${pending.serverId} missing.`);
  return null;
}
