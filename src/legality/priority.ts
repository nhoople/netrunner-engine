/**
 * Nested priority / paid-ability windows (CR 9.2.4 / 9.2.4d).
 * Replaces the log-only closePriorityWindow stub with a real pass loop.
 */
import type { Action } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { PaidAbility } from "../state/types/abilities.js";
import type { PriorityWindowFrame } from "../state/types/windows.js";
import type { Side } from "../state/types/shared.js";
import { paidAbilitiesFromCard } from "../effects/abilityRecord.js";
import { CR } from "../timing/labels.js";
import {
  occurCheckpoint,
  popCheckpoint,
  pushCheckpoint,
} from "./checkpoints.js";
import { nextId } from "../state/ids.js";
import { currentWindow } from "../cards/stubs.js";
import { log } from "../state/setupAndEnd/createGame.js";

export function currentPriorityWindow(
  state: GameState,
): PriorityWindowFrame | null {
  return state.priorityStack[state.priorityStack.length - 1] ?? null;
}

export function priorityHolderForStep(
  timingKey: string,
  activeSide: Side,
): Side {
  switch (timingKey) {
    case "opening.corpMulligan":
      return "corp";
    case "opening.runnerMulligan":
      return "runner";
    case "run.jackOutWindow":
      // Appendix 11.4_4_c. The Runner decides whether to jack out.
      return "runner";
    case "run.approachServerPaw":
      // CR 6.9.4g. Only the Corp has abilities used on approaching a server.
      return "corp";
    default:
      // CR 9.2.1 / 9.2.7a: a paid ability window starts with the active player,
      // the player whose turn it is. During a run that is the Runner.
      return activeSide;
  }
}

/**
 * Open a priority window for the current PAW / pass step.
 * Logical stack only — close cites are recorded when the window closes.
 */
export function ensurePriorityWindow(state: GameState): PriorityWindowFrame {
  const existing = currentPriorityWindow(state);
  if (existing && existing.stepKey === state.timingKey) {
    return existing;
  }
  // Formicary-class 6.8.2c: keep the pending other-window frame as the live
  // stack top while completing at run.completeOtherPriorityWindows.
  if (state.timingKey === "run.completeOtherPriorityWindows" && existing) {
    return existing;
  }
  const pw: PriorityWindowFrame = {
    id: nextId(state, "pw"),
    stepKey: state.timingKey,
    nestDepth: state.priorityStack.length,
    consecutivePasses: 0,
    priorityHolder: priorityHolderForStep(state.timingKey, state.activeSide),
    checkpointId: "",
  };
  state.priorityStack.push(pw);
  log(
    state,
    `Priority window open depth=${pw.nestDepth} holder=${pw.priorityHolder} (CR ${CR.priorityWindow.number}).`,
  );
  checkpointBeforePriority(state, pw.priorityHolder);
  return pw;
}

/** CR 10.3.3 / 9.2.4e: a checkpoint occurs before this player may act. */
function checkpointBeforePriority(state: GameState, holder: Side): void {
  occurCheckpoint(
    state,
    "priority_window",
    `Before ${holder} receives priority`,
    [CR.checkpointBeforePriority, CR.priorityBeforeAct],
    holder,
  );
}

/**
 * After a paid ability (or other interrupting act), reset the pass loop
 * inside the current window (CR 9.2.4d).
 */
export function nestPriorityAfterAbility(
  state: GameState,
  openedBy: string,
): void {
  const top = currentPriorityWindow(state);
  // An ability used in an interrupt window opened by a step that has no
  // priority window of its own (a subroutine's damage, an encounter
  // ability's tag) belongs to that interrupt window (CR 9.2.9), not to a new
  // priority window for the step. A frame pushed for that step would never
  // be passed, so each later window would close back into it (CR 9.2.4d).
  if (
    !(top && top.stepKey === state.timingKey) &&
    !currentWindow(state.timingKey)
  ) {
    const frame = pushCheckpoint(
      state,
      "priority_window",
      `Nested priority after ${openedBy}`,
      [CR.nestedPriorityWindow, CR.interruptWindowPriority],
      openedBy,
    );
    popCheckpoint(state, frame.id);
    checkpointBeforePriority(
      state,
      priorityHolderForStep(state.timingKey, state.activeSide),
    );
    return;
  }
  const outer = ensurePriorityWindow(state);
  outer.consecutivePasses = 0;
  const frame = pushCheckpoint(
    state,
    "priority_window",
    `Nested priority after ${openedBy}`,
    [CR.nestedPriorityWindow, CR.priorityWindow],
    openedBy,
  );
  popCheckpoint(state, frame.id);
  log(
    state,
    `Nested priority after ${openedBy} — passes reset (CR ${CR.nestedPriorityWindow.number}).`,
  );
  checkpointBeforePriority(state, outer.priorityHolder);
}

/**
 * Close the innermost priority window frame.
 * Returns true if the stack is now empty.
 */
function closeInnermostPriorityWindow(state: GameState): boolean {
  const pw = state.priorityStack.pop();
  if (!pw) return true;
  const frame = pushCheckpoint(
    state,
    "priority_window",
    `Priority window closes @ ${pw.stepKey}`,
    [CR.priorityWindow, CR.timingCheckpoint],
    pw.stepKey,
  );
  popCheckpoint(state, frame.id);
  log(
    state,
    `Priority window close depth=${pw.nestDepth} @ ${pw.stepKey} (CR ${CR.priorityWindow.number}).`,
  );
  return state.priorityStack.length === 0;
}

/** Close any open frames for this step, else log a close cite. */
export function closePriorityWindow(state: GameState, stepKey: string): void {
  while (
    state.priorityStack.length > 0 &&
    state.priorityStack[state.priorityStack.length - 1]!.stepKey === stepKey
  ) {
    closeInnermostPriorityWindow(state);
  }
  if (
    state.priorityStack.length === 0 ||
    state.priorityStack[state.priorityStack.length - 1]!.stepKey !== stepKey
  ) {
    const frame = pushCheckpoint(
      state,
      "priority_window",
      "Priority window closes",
      [CR.priorityWindow, CR.timingCheckpoint],
      stepKey,
    );
    popCheckpoint(state, frame.id);
  }
}

/** Who holds priority in the open break interrupt window (CR 9.2.9c). */
export function breakInterruptPriorityHolder(
  pending: NonNullable<GameState["pendingSubroutineBreak"]>,
  state: GameState,
): Side {
  return pending.priorityHolder ?? state.activeSide;
}

/**
 * Record a pass. The other player receives priority (CR 9.2.7a), even when
 * their only option is to pass (CR 9.2.7f). Whether they could do anything
 * else may depend on hidden information, such as a facedown card's rez cost
 * or type (CR 10.2.2a), so the engine never skips them. Passing for such a
 * player is host policy, not a rule, and the host judges it on open
 * information.
 */
export function recordPriorityPass(
  state: GameState,
): "still_open" | "step_closed" {
  const pw = ensurePriorityWindow(state);
  pw.consecutivePasses += 1;
  const other: Side = pw.priorityHolder === "corp" ? "runner" : "corp";
  pw.priorityHolder = other;
  // CR 6.9.4c: whether to jack out is the Runner's choice, not a priority
  // window, so declining closes the step. The Corp has nothing to do here.
  if (state.timingKey === "run.jackOutWindow") pw.consecutivePasses = 2;

  if (pw.consecutivePasses < 2) {
    log(
      state,
      `Pass priority → ${pw.priorityHolder} (passes=${pw.consecutivePasses}/2).`,
    );
    checkpointBeforePriority(state, pw.priorityHolder);
    return "still_open";
  }

  const fullyClosed = closeInnermostPriorityWindow(state);
  const outer = currentPriorityWindow(state);
  // A window nested in this step's window (CR 9.2.4) gives priority back to
  // it. A window of another step left beneath (the action phase's, under a
  // breach an ability made with no run in progress) does not keep this
  // step open: the step closes, and the walk moves on (CR 9.2.2).
  if (!fullyClosed && outer?.stepKey === state.timingKey) {
    outer.consecutivePasses = 0;
    return "still_open";
  }
  return "step_closed";
}

export function isWindowAct(action: Action): boolean {
  switch (action.type) {
    case "pass_window":
    case "continue_run":
    case "finish_breach":
    case "finish_access":
    case "discard_to_hand_size":
      return false;
    default:
      return true;
  }
}

/**
 * The player who uses a paid ability. "Only the Runner can use this ability"
 * on Corp ice (Markus 1.0, Hákarl 1.0, N-Pot, Negotiator) makes the Runner
 * its controller (CR 1.14.4b), and a player uses paid abilities they control
 * while they hold priority (CR 9.5.2). Every other paid ability is used by
 * the controller of its card.
 */
export function paidAbilityActor(
  state: GameState,
  cardId: string,
  abilityId: string,
): Side | "system" {
  const card = state.cards[cardId];
  if (!card) return "system";
  const abilities = paidAbilitiesFromCard(card) as unknown as PaidAbility[];
  const ability = abilities.find((a) => a.id === abilityId);
  if (ability?.usableByRunnerOnSelfIce) return "runner";
  return card.side;
}

export function actorSideForAction(
  action: Action,
  state: GameState,
): Side | "system" {
  switch (action.type) {
    case "rez_ice":
    case "rez_asset":
    case "play_operation":
    case "advance":
    case "score_agenda":
    case "basic_purge_virus":
    case "boost_trace":
    case "resolve_sabotage":
      return "corp";
    // "The Runner trashes ..." gives the Runner the choice (CR 1.14.5).
    case "choose_trash_program":
      return state.pendingTrashProgram?.chooser ?? "corp";
    case "choose_option":
      return state.pendingChoice?.chooser ?? "system";
    // Each player selects their own bid (CR 10.14.2).
    case "psi_runner_bid":
      return "runner";
    case "psi_corp_bid":
      return "corp";
    case "break_subroutine":
    case "break_bioroid_subroutine":
    case "jack_out":
    case "basic_run":
    case "access_card":
    case "play_event":
    case "steal_agenda":
    case "trash_accessed":
    case "access_rfg_paying_trash_cost":
    case "spend_link":
      return "runner";
    case "use_paid_ability":
      return paidAbilityActor(state, action.cardId, action.abilityId);
    case "use_identity_ability":
    case "basic_gain_credit":
    case "basic_draw":
    case "basic_install":
    case "basic_remove_tag":
      return state.activeSide;
    default:
      return "system";
  }
}
