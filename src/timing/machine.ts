import type { Action } from "../state/types/actions.js";
import { flatlineAtDiscardStep } from "../state/setupAndEnd/gameEnd.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import { maybeFireFirstEmptyGripTriggers } from "../state/damageAndPrevention/damage.js";
import { STEPS, cursorFrom, type TimingStepDef } from "./graph.js";
import { noteVacuousFullBreak } from "./vacuousBreak.js";
import { settleObjects } from "../state/zones.js";
import { pendingAccessReady } from "../state/access/accessOutsideBreach.js";
import { currentWindow } from "../cards/stubs.js";
import {
  checkpointAfterAccess,
  checkpointAfterApproachIcePhase,
  checkpointAfterActionPhase,
  checkpointAfterBreach,
  checkpointAfterCorpTurn,
  checkpointAfterCorpDiscardPhase,
  checkpointAfterDrawPhase,
  checkpointAfterEncounterPhase,
  checkpointAfterInitiationPhase,
  checkpointAfterInstruction,
  checkpointAfterMovementPhase,
  checkpointAfterRun,
  checkpointAfterRunEndsPhase,
  checkpointAfterRunnerActionPhase,
  checkpointAfterRunnerDiscardPhase,
  checkpointAfterRunnerTurn,
  checkpointAfterSuccessPhase,
} from "../legality/checkpoints.js";
import { ensurePriorityWindow } from "../legality/priority.js";
import { CR } from "./labels.js";
import { offerSecondEvent } from "../state/cardFlags/cardDeclarations.js";
import { runStepHook } from "../debug/stepHook.js";

const MAX_AUTO = 64;

export function getStep(state: GameState): TimingStepDef {
  const key = state.timingKey;
  const step = STEPS[key];
  if (!step) {
    throw new Error(`Unknown timing key: ${key}`);
  }
  return step;
}

export function enterStep(state: GameState, key: string): void {
  const previousKey = state.timingKey;
  const pausedBefore = walkPaused(state);
  const step = STEPS[key];
  if (!step) throw new Error(`Unknown timing key: ${key}`);
  state.timingKey = key;
  runStepHook(state, previousKey);
  state.timing = cursorFrom(step);
  if (step.turnPhase) {
    state.turnPhase = step.turnPhase;
  }
  // CR 10.3.6 / 6.9.1f: the checkpoint after initiation is outside that phase,
  // while the run is still open, before the Runner approaches the server.
  if (previousKey === "run.checkIce" && state.run !== null) {
    checkpointAfterInitiationPhase(state);
  }
  // CR 10.3.6 / 6.9.2c: the checkpoint after Approach Ice is outside that
  // phase, while the run is still open, before the Runner passes the ice.
  if (previousKey === "run.iceRezzed" && state.run !== null) {
    checkpointAfterApproachIcePhase(state);
  }
  // CR 10.3.6 / 6.9.3e: the checkpoint after Encounter Ice is outside that
  // phase. The engine reaches that completion when 11.4_3_c goes to movement.
  if (
    previousKey === "run.checkSubs" &&
    key === "run.movement" &&
    state.run !== null
  ) {
    checkpointAfterEncounterPhase(state);
  }
  // CR 10.3.6 / 6.9.4h: the checkpoint after Movement is outside that phase.
  // The engine reaches that completion when 11.4_4_g continues to 11.4_5_a,
  // directly or after the approach-server stop.
  if (
    (previousKey === "run.approachServer" ||
      previousKey === "run.approachServerPaw") &&
    key === "run.success" &&
    state.run !== null
  ) {
    checkpointAfterMovementPhase(state);
  }
  // CR 10.3.6 / 5.1.2: the checkpoint after the draw phase is outside that
  // phase, on the action window, before the Corp receives priority.
  if (previousKey === "corp.mandatoryDraw" && key === "corp.actionPaw") {
    checkpointAfterDrawPhase(state);
  }
  // CR 10.3.6 / 5.1.2: the checkpoint after the action phase is outside that
  // phase, on the discard step, before the Corp discards.
  if (previousKey === "corp.actionPhaseEnd" && key === "corp.discard") {
    checkpointAfterActionPhase(state);
  }
  // CR 10.3.6 / 5.1.3: the checkpoint after the Runner's action phase is
  // outside that phase, on the discard step, before the Runner discards.
  if (previousKey === "runner.actionPhaseEnd" && key === "runner.discard") {
    checkpointAfterRunnerActionPhase(state);
    // CR 1.7.2b: a maximum hand size below 0 flatlines the Runner at the
    // beginning of their discard step, not when core damage lowers it.
    flatlineAtDiscardStep(state);
  }
  // CR 10.3.6 / 5.6.3e: the discard phase and the Corp's turn finish together.
  // The phase checkpoint is outside the discard phase, before the checkpoint
  // outside the Corp's turn.
  if (previousKey === "corp.turnComplete" && step.structure === "runner_turn") {
    checkpointAfterCorpDiscardPhase(state);
    checkpointAfterCorpTurn(state);
  }
  // CR 10.3.6 / 5.7.2e: the discard phase and the Runner's turn finish together.
  // The phase checkpoint is outside the Runner's discard phase, before the
  // checkpoint outside the Runner's turn. Encore stays on the Runner's turn.
  if (previousKey === "runner.turnComplete" && step.structure === "corp_turn") {
    checkpointAfterRunnerDiscardPhase(state);
    checkpointAfterRunnerTurn(state);
  }
  // CR 10.3.6: the checkpoint after an access's last step is outside that
  // access, back on the breach, before the breach itself finishes.
  if (
    previousKey === "access.complete" &&
    step.structure === "breach" &&
    state.run !== null
  ) {
    checkpointAfterAccess(state);
  }
  // CR 10.3.6: the checkpoint after the breach's last step is outside the
  // breach, back on the run, before the run itself finishes.
  if (
    previousKey === "breach.complete" &&
    step.structure === "run" &&
    state.run !== null
  ) {
    checkpointAfterBreach(state);
  }
  // CR 10.3.6 / 6.9.5c: the checkpoint after Success is outside that phase.
  // The engine reaches that completion when the breach continues to 11.4_6_a.
  if (
    previousKey === "breach.complete" &&
    key === "run.closePriorityWindows" &&
    state.run !== null
  ) {
    checkpointAfterSuccessPhase(state);
  }
  // CR 10.3.6 / 6.9.6d: Run Ends and the run finish on the same step.
  // The phase checkpoint is outside Run Ends, before the checkpoint outside the run.
  if (
    previousKey === "run.ends" &&
    step.structure === "runner_turn" &&
    state.run === null
  ) {
    checkpointAfterRunEndsPhase(state);
    checkpointAfterRun(state);
  }
  // CR 10.3.3 / 9.2.4e: the player who receives this window checkpoints first.
  if (key === "run.encounterPaw") noteVacuousFullBreak(state);
  if (currentWindow(key)) ensurePriorityWindow(state);
  // A checkpoint above opened a choice or other pause before this step
  // resolved (the reaction after the Encounter Ice phase, on entering the
  // Movement Phase).
  if (!pausedBefore && walkPaused(state)) state.timing.pausedOnEntry = true;
}

function resolveNext(step: TimingStepDef, state: GameState): string {
  return typeof step.next === "function" ? step.next(state) : step.next;
}

/** Resolves `step`, the current step. */
export function resolveStep(state: GameState, step: TimingStepDef): void {
  delete state.timing.pausedOnEntry;
  step.onResolve?.(state);
}

/** True while a choice, trace, psi game or other decision pauses the game. */
function walkPaused(state: GameState): boolean {
  return Boolean(
    // An access an ability asked for begins before the game moves on
    // (`startPendingAccess`, CR 7.1.1).
    pendingAccessReady(state) ||
    state.pendingChoice ||
    state.pendingTrashProgram ||
    state.pendingSabotage ||
    state.pendingDamage ||
    state.pendingTags ||
    state.pendingExpose ||
    state.pendingTrashPrevent ||
    state.trace ||
    state.psi,
  );
}

/**
 * Leaves the current auto or branch step after a pause. When the pause came
 * from a checkpoint on entering the step (CR 10.3.6: the checkpoint after
 * the Encounter Ice phase opens a reaction before Movement begins), the
 * step has not resolved yet, so it resolves now (CR 6.9.4: the Runner still
 * passes the ice). Then the next step is entered. False when that
 * resolution paused the game again, so the caller stops. Any other step
 * is left as it is.
 */
export function leavePausedStep(state: GameState): boolean {
  const step = getStep(state);
  if (step.kind !== "auto" && step.kind !== "branch") return true;
  if (state.timing.pausedOnEntry) {
    resolveStep(state, step);
    if (walkPaused(state)) return false;
  }
  enterStep(state, resolveNext(step, state));
  return true;
}

/**
 * Run onResolve for the current step (if any), then follow next,
 * auto-walking through auto/branch steps until a player stop.
 */
export function resolveAndAdvance(state: GameState): void {
  const current = getStep(state);
  resolveStep(state, current);
  const nextKey = resolveNext(current, state);
  enterStep(state, nextKey);
  autoWalk(state);
}

/**
 * Advance through auto and branch nodes without player input. Where it
 * stops, cards that changed zones are noted as new objects (CR 1.12.1), so
 * no view taken after the walk names a moved card as its old object.
 */
export function autoWalk(state: GameState): void {
  walkAutoSteps(state);
  settleObjects(state);
}

function walkAutoSteps(state: GameState): void {
  for (let i = 0; i < MAX_AUTO; i++) {
    if (walkPaused(state)) {
      return;
    }
    const step = getStep(state);
    if (step.kind === "auto") {
      resolveStep(state, step);
      if (walkPaused(state)) {
        return;
      }
      enterStep(state, resolveNext(step, state));
      continue;
    }
    if (step.kind === "branch") {
      resolveStep(state, step);
      if (walkPaused(state)) {
        return;
      }
      enterStep(state, resolveNext(step, state));
      continue;
    }
    return;
  }
  throw new Error(`autoWalk exceeded ${MAX_AUTO} steps at ${state.timingKey}`);
}

export function afterBasicAction(state: GameState): void {
  // Stryker disable next-line ConditionalExpression: survivor: whether a grip already empty as the Corp's turn begins meets Respirocytes' condition that turn is not settled here
  if (state.activeSide === "runner") {
    maybeFireFirstEmptyGripTriggers(state);
  }
  if (state.activeSide === "corp") {
    state.turn.corpActionsCompletedThisTurn += 1;
  }
  // CR 10.3.5 / 9.11.2: the take-action step has finished. Checkpoint before
  // the paid ability window, whose own checkpoint runs when priority is given.
  checkpointAfterInstruction(state, state.timingKey);
  if (offerSecondEvent(state)) {
    state.deferAfterBasicAction = true;
    return;
  }
  // Comet: the Runner said yes, and the other event is played before this
  // action is complete (CR 5.2.2b), so nothing else comes between.
  if (state.turn.cometFreeEvent) {
    enterStep(state, "runner.takeAction");
    return;
  }
  // Appendix 11.2_2_c / 11.3_1_g: every action returns to the paid ability
  // window. The click check there ends the phase when none remain (11.2_2_b_i,
  // 11.3_1_f_i). CR 5.2.1 / 5.4.1: the click is spent at "takes an action."
  enterStep(
    state,
    state.activeSide === "corp" ? "corp.actionPaw" : "runner.actionPaw",
  );
}

/** True if basic turn actions are legal at the current graph node. */
export function atActionStep(state: GameState): boolean {
  const step = getStep(state);
  return step.kind === "action";
}

export function actionAllowedHere(
  state: GameState,
  type: Action["type"],
): { ok: true } | { ok: false; cites: RuleCite[] } {
  if (state.run && type !== "access_card" && type !== "finish_breach") {
    if (
      type === "basic_gain_credit" ||
      type === "basic_draw" ||
      type === "basic_install" ||
      type === "basic_trash_resource" ||
      type === "basic_run" ||
      type === "basic_remove_tag"
    ) {
      return {
        ok: false,
        cites: [CR.runnerBasicRun, CR.actionPhase],
      };
    }
  }

  const step = getStep(state);

  if (
    type === "basic_gain_credit" ||
    type === "basic_draw" ||
    type === "basic_install" ||
    type === "basic_run" ||
    type === "basic_trash_resource" ||
    type === "basic_remove_tag" ||
    type === "basic_purge_virus" ||
    type === "play_operation" ||
    type === "play_event" ||
    type === "advance"
  ) {
    if (step.kind !== "action" || !step.allows?.includes(type)) {
      return { ok: false, cites: [CR.actionPhase, CR.basicActions] };
    }
    return { ok: true };
  }

  if (type === "discard_to_hand_size") {
    if (step.kind !== "discard") {
      return { ok: false, cites: [CR.maxHandSize] };
    }
    return { ok: true };
  }

  if (type === "access_card" || type === "finish_breach") {
    // Candidate choice is only where the timing graph allows it
    // (breach.awaitAccess, 11.5_4_a), not during the nested access-a-card
    // steps (11.6_*). queryLegality uses this same gate.
    if (!step.allows?.includes(type)) {
      return { ok: false, cites: [CR.breach] };
    }
    return { ok: true };
  }

  if (type === "pass_window") {
    if (step.kind !== "pass") {
      return { ok: false, cites: [] };
    }
    return { ok: true };
  }

  if (type === "rez_ice") {
    if (state.timingKey !== "run.approachPaw") {
      return { ok: false, cites: [CR.rezInPaw, CR.rezIceRestriction] };
    }
    return { ok: true };
  }

  if (type === "break_subroutine" || type === "break_bioroid_subroutine") {
    if (state.timingKey !== "run.encounterPaw") {
      return { ok: false, cites: [CR.encounterBreakPaw] };
    }
    return { ok: true };
  }

  if (type === "rez_asset") {
    if (state.timingKey !== "corp.actionPaw") {
      return { ok: false, cites: [CR.rezInPaw] };
    }
    return { ok: true };
  }

  if (type === "use_paid_ability") {
    if (
      state.timingKey !== "run.approachPaw" &&
      state.timingKey !== "run.approachServerPaw" &&
      state.timingKey !== "run.encounterPaw" &&
      state.timingKey !== "corp.actionPaw" &&
      state.timingKey !== "runner.actionPaw" &&
      state.timingKey !== "run.completeOtherPriorityWindows"
    ) {
      if (!state.pendingDamage && !state.pendingTags) {
        return { ok: false, cites: [CR.paidAbility, CR.triggerPaidAbilities] };
      }
    }
    return { ok: true };
  }

  if (type === "jack_out" || type === "continue_run") {
    if (state.timingKey !== "run.jackOutWindow") {
      return { ok: false, cites: [CR.jackOutMovement] };
    }
    return { ok: true };
  }

  return { ok: true };
}

export function canPass(state: GameState): boolean {
  return getStep(state).kind === "pass";
}
