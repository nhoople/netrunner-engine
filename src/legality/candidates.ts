import { abilityFirePaused } from "../debug/abilityFire.js";
import { jackOutRefusal } from "../state/run/jackOutCosts.js";
import type { Action } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import { currentWindow } from "../cards/stubs.js";
import { playingSecondEvent } from "../state/turnAndActions/secondEvent.js";
import { firstClickMustBlocks } from "../state/turnAndActions/firstClickMust.js";
import { getStep } from "../timing/machine.js";
import { collectPendingCandidates } from "./candidatePending.js";
import {
  addApproachIceCandidates,
  addBreachAccessCandidates,
  addPaidWindowCandidates,
} from "./candidateRun.js";
import {
  addClickActionCandidates,
  addFreeScoreCandidates,
} from "./candidateClicks.js";

/**
 * The actions to check for legality. Records no ability fire while it runs
 * (src/debug/abilityFire.ts): it tries some actions on a copy of the state.
 */
export function collectCandidateActions(state: GameState): Action[] {
  return abilityFirePaused(() => collectCandidates(state));
}

function collectCandidates(state: GameState): Action[] {
  if (state.done) return [];

  const pending = collectPendingCandidates(state);
  if (pending) return pending;

  const actions: Action[] = [];
  const step = getStep(state);
  const paw = currentWindow(state.timingKey);

  // CR 1.6.6a opening mulligan: only keep or mulligan (no click actions / pass).
  if (
    step.key === "opening.corpMulligan" ||
    step.key === "opening.runnerMulligan"
  ) {
    return [{ type: "keep_starting_hand" }, { type: "mulligan" }];
  }

  // Stryker disable next-line ConditionalExpression: equivalent: a pass listed where none is legal is refused by the check every candidate goes through
  if (step.kind === "pass" || playingSecondEvent(state)) {
    actions.push({ type: "pass_window" });
  }

  addApproachIceCandidates(state, actions, step);
  addPaidWindowCandidates(state, actions, step, paw);

  if (step.key === "run.jackOutWindow") {
    // Not offered when the Runner cannot pay its additional costs
    // (CR 1.16.10b).
    if (!jackOutRefusal(state)) {
      actions.push({ type: "jack_out" });
    }
    actions.push({ type: "continue_run" });
  }

  if (step.kind === "discard") {
    actions.push({ type: "discard_to_hand_size" });
  }

  if (step.kind === "access") {
    // Only breach.awaitAccess offers candidates (11.5_4_a); the nested
    // access steps offer theirs through collectPendingCandidates.
    if (step.allows?.includes("finish_breach")) {
      addBreachAccessCandidates(state, actions);
    }
    return actions;
  }

  if (step.kind === "action" && !state.run) {
    addClickActionCandidates(state, actions, step);
    // CR 5.2.1: click-leading paid abilities are actions, beside the basics.
    const actionPaw =
      state.timingKey === "corp.takeAction"
        ? "corp_action_paw"
        : state.timingKey === "runner.takeAction"
          ? "runner_action_paw"
          : null;
    if (actionPaw) {
      addPaidWindowCandidates(state, actions, step, actionPaw, "click-actions");
    }
  }

  addFreeScoreCandidates(state, actions);
  return actions.filter((action) => !firstClickMustBlocks(state, action));
}
