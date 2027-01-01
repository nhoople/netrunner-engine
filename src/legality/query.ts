import {
  lastToSpendForTrace,
  traceOrderRefusal,
} from "../state/turnAndActions/trace.js";
import { interruptPriorityHolder } from "../state/turnAndActions/interruptPriority.js";
import { psiBids } from "../state/turnAndActions/psi.js";
import {
  mandatoryTrashInterruptPending,
  trashInterruptRelevantToActor,
  trashInterruptRelevantToCard,
} from "../state/hostingAndTrash/trashPrevent.js";
import type { Action } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import type { Side } from "../state/types/shared.js";
import { corpMayRez, corpMayScore, currentWindow } from "../cards/stubs.js";
import { costBeginsWithClick } from "../state/keywordsAndCredits/costs.js";
import { extraDifferentActionRefusal } from "../state/turnAndActions/corpActionHooks.js";
import {
  playingSecondEvent,
  secondEventRefusal,
} from "../state/turnAndActions/secondEvent.js";
import { actionAllowedHere, getStep } from "../timing/machine.js";
import { CR } from "../timing/labels.js";
import { isForbidden } from "./checkpoints.js";
import { collectCandidateActions } from "./candidates.js";
import { pendingStepOpen } from "./candidatePending.js";
import { rezzesAsNonIce } from "../actions/rez.js";
import {
  currentPriorityWindow,
  paidAbilityActor,
  priorityHolderForStep,
} from "./priority.js";
import { damageInterruptRefusal } from "../state/damageAndPrevention/prevent.js";
import { conditionalInterruptRequiresActiveAtOpen } from "../state/keywordsAndCredits/tags.js";

interface WindowInfo {
  key: string;
  stepId: string;
  stepNumber: string;
  label: string;
  structure: GameState["timing"]["structure"];
  kind: string;
}

interface LegalActionEntry {
  action: Action;
  /** Who may take this action in the current window. */
  actor: Side | "system";
  cites: RuleCite[];
}

export interface LegalityView {
  window: WindowInfo;
  activeSide: Side;
  /**
   * Who currently holds priority (CR 9.2.7a). A paid ability window starts
   * with the active player. After they pass, the other player holds it.
   */
  priority: Side | "system";
  legal: LegalActionEntry[];
  checkpoints: GameState["checkpoints"];
  restrictions: GameState["restrictions"];
}

export type ActionExplanation =
  | {
      legal: true;
      action: Action;
      actor: Side | "system";
      cites: RuleCite[];
      window: WindowInfo;
    }
  | {
      legal: false;
      action: Action;
      reason: string;
      cites: RuleCite[];
      window: WindowInfo;
    };

function windowInfo(state: GameState): WindowInfo {
  const step = getStep(state);
  return {
    key: step.key,
    stepId: step.stepId,
    stepNumber: step.stepNumber,
    label: step.label,
    structure: step.structure,
    kind: step.kind,
  };
}

export function priorityFor(state: GameState): Side | "system" {
  // An interrupt window has its own priority (CR 9.2.9c).
  const interrupt = state.pendingSubroutineBreak ?? state.pendingDamage;
  if (interrupt && !state.pendingChoice)
    return interruptPriorityHolder(interrupt, state);
  const open = currentPriorityWindow(state);
  if (open && open.stepKey === state.timingKey) return open.priorityHolder;
  return priorityHolderForStep(state.timingKey, state.activeSide);
}

function citesForAction(action: Action): RuleCite[] {
  switch (action.type) {
    case "basic_gain_credit":
      return [CR.corpBasicCredit, CR.runnerBasicCredit, CR.actionPhase];
    case "basic_draw":
      return [CR.corpBasicDraw, CR.runnerBasicDraw, CR.actionPhase];
    case "basic_install":
      return [CR.corpBasicInstall, CR.runnerBasicInstall, CR.installing];
    case "basic_trash_resource":
      return [CR.corpBasicTrashResource, CR.trashing, CR.actionPhase];
    case "basic_run":
      return [CR.runnerBasicRun, CR.announceServer];
    case "basic_remove_tag":
      return [CR.runnerBasicRemoveTag, CR.taggedRemoveTag, CR.actionPhase];
    case "basic_purge_virus":
      return [CR.corpBasicPurge, CR.purge, CR.actionPhase];
    case "play_operation":
      return [CR.playOperation];
    case "play_event":
      return [CR.playEvent];
    case "advance":
      return [CR.corpBasicAdvance, CR.advancing];
    case "score_agenda":
      return [CR.scoringAgenda, CR.scoreInPaidWindow];
    case "steal_agenda":
      return [CR.stealingAgenda, CR.midAccessAgenda, CR.accessAgenda];
    case "trash_accessed":
      return [CR.trashing, CR.midAccessAbility];
    case "access_rfg_paying_trash_cost":
      return [CR.trashing, CR.midAccessAbility];
    case "finish_access":
      return [CR.midAccessAbility, CR.accessComplete];
    case "rez_ice":
      return [CR.rezInPaw, CR.rezIceRestriction, CR.rezProcedure];
    case "break_subroutine":
      return [
        CR.encounterBreakPaw,
        CR.fullyBreak,
        CR.icebreakerInterfaceStrength,
      ];
    case "break_bioroid_subroutine":
    case "break_bioroid_subroutines":
      return [CR.encounterBreakPaw, CR.fullyBreak, CR.spendClicks];
    case "use_paid_ability":
      return [CR.paidAbility, CR.triggerPaidAbilities];
    case "use_identity_ability":
      return [CR.identityAbility];
    case "jack_out":
      return [CR.jackOutMovement, CR.jackingOut];
    case "continue_run":
    case "pass_window":
      return [CR.priorityWindow];
    case "keep_starting_hand":
    case "mulligan":
      return [CR.mulligan];
    case "access_card":
    case "finish_breach":
      return [CR.breach];
    case "discard_to_hand_size":
      return [CR.maxHandSize];
    case "access_trash_from_grip":
    case "access_trash_with_virus":
    case "access_trash_free":
    case "access_trash_paying_printed_cost_from_stealth":
    case "access_trash_self_non_agenda_draw":
      return [CR.trashing];
    case "boost_trace":
    case "spend_link":
    case "resolve_trace":
      return [CR.trace, CR.traceStrength, CR.linkStrength];
    case "prevent_damage":
    case "prevent_damage_lose_all_clicks":
    case "accept_damage":
      return [CR.preventDamage];
    case "accept_tags":
      return [CR.tags];
    case "accept_expose":
      return [CR.expose];
    case "accept_installed_trash":
      return [CR.trashing];
    case "accept_end_the_run":
      return [CR.endTheRun];
    case "trigger_pending_trash_interrupt":
      return [CR.conditionalInterruptStillRelevant];
    case "choose_trash_program":
      return [CR.trashing];
    case "resolve_sabotage":
      return [CR.sabotage, CR.sabotageResolution, CR.trashing];
    case "choose_option":
      return [CR.paidAbility];
    case "rez_asset":
      return [CR.rezInPaw, CR.rezProcedure];
    default:
      return [];
  }
}

/** Optional acts in a paid ability window. Forced resolutions keep their own actor. */
function isSimultaneousWindowOption(action: Action): boolean {
  switch (action.type) {
    case "rez_ice":
    case "rez_asset":
    case "score_agenda":
    case "use_paid_ability":
    case "play_operation":
    case "advance":
    case "basic_gain_credit":
    case "basic_draw":
    case "basic_install":
    case "basic_run":
    case "basic_remove_tag":
    case "basic_purge_virus":
    case "basic_trash_resource":
    case "play_event":
      return true;
    default:
      return false;
  }
}

/**
 * The player who makes `action`. This is the one place that says so: a seat
 * is only ever offered the moves it makes, so a move with no player is a
 * move nobody can take. Every move type has a case; a new one without is a
 * type error. `"system"` is left only for a move that is not on offer: an
 * answer with no question open, an ability of a card that is gone, a pass in
 * a step that gives no player priority.
 */
export function actorFor(action: Action, state: GameState): Side | "system" {
  switch (action.type) {
    case "rez_ice":
    case "rez_asset":
    case "play_operation":
    case "advance":
    case "score_agenda":
    case "basic_purge_virus":
    case "boost_trace":
    case "basic_trash_resource":
      return "corp";
    // "The Runner trashes ..." gives the Runner the choice (CR 1.14.5).
    case "choose_trash_program":
      return state.pendingTrashProgram?.chooser ?? "corp";
    case "resolve_sabotage":
      return "corp";
    case "choose_option":
      return state.pendingChoice?.chooser ?? "system";
    // Each player selects their own bid (CR 10.14.2).
    case "psi_runner_bid":
      return "runner";
    case "psi_corp_bid":
      return "corp";
    case "break_subroutine":
    case "break_bioroid_subroutine":
    case "break_bioroid_subroutines":
    case "jack_out":
    case "continue_run":
    case "basic_run":
    case "basic_remove_tag": // CR 5.2.7g: a Runner basic action.
    case "access_card":
    case "finish_breach":
    case "play_event":
    case "steal_agenda":
    case "trash_accessed":
    case "finish_access":
    case "access_trash_from_grip":
    case "access_trash_with_virus":
    case "access_trash_free":
    case "access_trash_paying_printed_cost_from_stealth":
    case "access_trash_self_non_agenda_draw":
    case "access_rfg_paying_trash_cost":
    case "spend_link":
      return "runner";
    case "use_paid_ability":
      return paidAbilityActor(state, action.cardId, action.abilityId);
    case "use_identity_ability":
      return state.activeSide;
    case "basic_gain_credit":
    case "basic_draw":
    case "basic_install":
    case "discard_to_hand_size":
      return state.activeSide;
    case "keep_starting_hand":
    case "mulligan":
      return state.timingKey === "opening.runnerMulligan" ? "runner" : "corp";
    case "pass_window":
      return priorityFor(state);
    // Letting the damage happen is a pass, so it belongs to the player
    // holding priority in the window (CR 9.2.9c).
    case "accept_damage":
      return priorityFor(state);
    // "They may ... to prevent": the Runner, who would suffer the damage,
    // has the choice (CR 1.14.5).
    case "prevent_damage":
    case "prevent_damage_lose_all_clicks":
      return "runner";
    // Only the Runner has interrupts on tags, on the Runner's installed
    // cards being trashed, and on a run ending, so only the Runner is asked
    // in these windows (CR 9.2.9, 9.9.4d).
    case "accept_tags":
    case "accept_installed_trash":
    case "trigger_pending_trash_interrupt":
    case "accept_end_the_run":
      return "runner";
    // As above, with the Corp: only Corp cards have interrupts here
    // (CR 9.2.9).
    case "accept_expose":
      return "corp";
    // The comparison follows the last spend (CR 10.8.6e).
    case "resolve_trace":
      return state.trace ? lastToSpendForTrace(state.trace) : "system";
    // The Runner controls the card that hosts, so "you may" is the Runner's
    // (CR 1.14.5): Film Critic's as the access begins (CR 7.2.1),
    // Cupellation's during it (CR 7.2.2).
    case "access_host_agenda_on_film_critic":
    case "access_host_non_agenda_faceup":
      return "runner";
  }
}

/**
 * Rich legality snapshot for the current timing window.
 * Driven by the step graph + cannot restrictions + resource checks.
 */
export function queryLegality(state: GameState): LegalityView {
  const window = windowInfo(state);
  const candidates = collectCandidateActions(state);
  const legal: LegalActionEntry[] = [];

  const pendingOpen = once(() => pendingStepOpen(state));
  for (const action of candidates) {
    const explanation = explainWith(state, action, candidates, pendingOpen);
    if (explanation.legal) {
      legal.push({
        action,
        actor: explanation.actor,
        cites: explanation.cites,
      });
    }
  }

  return {
    window,
    activeSide: state.activeSide,
    priority: priorityFor(state),
    legal,
    checkpoints: [...state.checkpoints],
    restrictions: [...state.restrictions],
  };
}

/** Flat action list (compat with CLI / demos). */
export function legalActions(state: GameState): Action[] {
  return queryLegality(state).legal.map((e) => e.action);
}

export function isActionLegal(state: GameState, action: Action): boolean {
  return explainAction(state, action).legal;
}

/**
 * Explain whether an action is legal now, with CR / appendix citations.
 */
export function explainAction(
  state: GameState,
  action: Action,
): ActionExplanation {
  return explainWith(
    state,
    action,
    collectCandidateActions(state),
    once(() => pendingStepOpen(state)),
  );
}

/** A lazily computed value, computed at most once. */
function once<T>(compute: () => T): () => T {
  let done = false;
  let value: T;
  return () => {
    if (!done) {
      value = compute();
      done = true;
    }
    return value;
  };
}

/**
 * `explainAction` with the position's candidates, and whether a pending
 * step is open, computed once for every action in the position.
 */
function explainWith(
  state: GameState,
  action: Action,
  candidates: readonly Action[],
  pendingOpen: () => boolean,
): ActionExplanation {
  const window = windowInfo(state);
  const refusal = windowRefusal(state, action, {
    priority: true,
    pendingOpen,
  });
  if (refusal) return { legal: false, action, ...refusal, window };

  // Must appear among concrete candidates (resources, targets)
  if (!candidates.some((c) => actionsEqual(c, action))) {
    return {
      legal: false,
      action,
      reason:
        "Action is not available in this window (missing target, resources, or side).",
      cites: citesForAction(action),
      window,
    };
  }

  return {
    legal: true,
    action,
    actor: actorFor(action, state),
    cites: citesForAction(action),
    window,
  };
}

/**
 * Why `action` may not be taken in this window at all, whatever its
 * targets and costs: the game is over, a "cannot" forbids it (CR 1.2.2),
 * or the timing step does not allow it (CR 5.2.4, 9.2.7a, appendix 11). Null
 * when the window allows it.
 *
 * `applyAction` calls this too (without the priority check, since an
 * action carries no actor), so the legal-action list and apply share one
 * window gate.
 */
export function windowRefusal(
  state: GameState,
  action: Action,
  opts: { priority: boolean; pendingOpen?: () => boolean },
): { reason: string; cites: RuleCite[] } | null {
  if (state.done && action.type !== "pass_window") {
    return { reason: "Game marked done.", cites: [] };
  }

  const extraRefusal =
    extraDifferentActionRefusal(state, action) ??
    secondEventRefusal(state, action);
  if (extraRefusal) {
    return { reason: extraRefusal.error, cites: extraRefusal.cites };
  }

  // Cannot precedence (CR 1.2.2)
  const forbidKey =
    action.type === "continue_run"
      ? null
      : (action.type as ForbiddenActionLike);
  if (forbidKey && isForbiddenActionType(forbidKey)) {
    const restriction = isForbidden(state, forbidKey);
    if (restriction) {
      return {
        reason: `Cannot ${restriction.forbid}: forbidden by ${restriction.source}`,
        cites: [restriction.cite, CR.cannotPrecedence],
      };
    }
  }

  // Window / phase gates
  const gate = gateAction(
    state,
    action,
    opts.priority,
    // Stryker disable next-line ArrowFunction,LogicalOperator: equivalent: only the check of priority asks this, and that caller passes it
    opts.pendingOpen ?? (() => pendingStepOpen(state)),
  );
  if (!gate.ok) return { reason: gate.reason, cites: gate.cites };
  return null;
}

type ForbiddenActionLike = Parameters<typeof isForbidden>[1];

function isForbiddenActionType(t: string): t is ForbiddenActionLike {
  return [
    "jack_out",
    "basic_run",
    "basic_gain_credit",
    "basic_draw",
    "basic_install",
    "basic_trash_resource",
    "basic_remove_tag",
    "basic_purge_virus",
    "rez_ice",
    "break_subroutine",
  ].includes(t);
}

function gateAction(
  state: GameState,
  action: Action,
  checkPriority: boolean,
  pendingOpen: () => boolean,
): { ok: true } | { ok: false; reason: string; cites: RuleCite[] } {
  const step = getStep(state);

  if (
    checkPriority &&
    currentWindow(state.timingKey) &&
    isSimultaneousWindowOption(action)
  ) {
    const actor = actorFor(action, state);
    const holder = priorityFor(state);
    // An interrupt window has its own priority (CR 9.2.9c), and a paid
    // interrupt needs no paid ability window (CR 9.9.4d), so the paid
    // ability window's holder does not limit who may use one.
    if (actor !== "system" && actor !== holder && !pendingOpen()) {
      return {
        ok: false,
        reason: "The other player has priority.",
        cites: [CR.abilityWindowPriority, CR.activePlayer],
      };
    }
  }

  switch (action.type) {
    case "basic_gain_credit":
    case "basic_draw":
    case "basic_install":
    case "basic_trash_resource":
    case "basic_run":
    case "basic_remove_tag":
    case "basic_purge_virus":
    case "play_operation":
    case "play_event":
    case "advance": {
      if (state.run) {
        return {
          ok: false,
          reason: "Cannot take turn actions during a run.",
          cites: [CR.runnerBasicRun, CR.actionPhase, CR.actionsOutsidePhase],
        };
      }
      if (step.kind !== "action" || !step.allows?.includes(action.type)) {
        return {
          ok: false,
          reason: `Basic action illegal outside take-action step (at ${step.key}).`,
          cites: [CR.actionPhase, CR.actionsOutsidePhase, CR.basicActions],
        };
      }
      if (action.type === "basic_run" && state.activeSide !== "runner") {
        return {
          ok: false,
          reason: "Only the Runner may make a run.",
          cites: [CR.runnerBasicRun],
        };
      }
      return { ok: true };
    }
    case "score_agenda":
      if (!corpMayScore(state.timingKey)) {
        return {
          ok: false,
          reason: "Score only in a paid ability window marked (S).",
          cites: [CR.scoringAgenda, CR.scoreInPaidWindow],
        };
      }
      return { ok: true };
    case "use_identity_ability": {
      const idCard =
        state.cards[
          state.activeSide === "corp"
            ? state.corp.identityId
            : state.runner.identityId
        ];
      const ab = idCard?.paidAbilities?.find(
        (item) => item.id === action.abilityId,
      );
      const atTake =
        state.timingKey === "corp.takeAction" ||
        state.timingKey === "runner.takeAction";
      if (ab && costBeginsWithClick(ab) && !atTake) {
        return {
          ok: false,
          reason:
            "A paid ability whose cost begins with a click is an action (CR 5.2.1).",
          cites: [CR.actionPhase, CR.basicActions],
        };
      }
      if (ab && !costBeginsWithClick(ab) && atTake) {
        return {
          ok: false,
          reason: "This identity ability is used in a paid ability window.",
          cites: [CR.identityAbility],
        };
      }
      if (
        !atTake &&
        state.timingKey !== "corp.actionPaw" &&
        state.timingKey !== "corp.drawPaw" &&
        state.timingKey !== "corp.discardPaw" &&
        state.timingKey !== "runner.actionPaw" &&
        state.timingKey !== "runner.startPaw" &&
        state.timingKey !== "runner.discardPaw" &&
        state.timingKey !== "run.approachPaw" &&
        state.timingKey !== "run.encounterPaw" &&
        state.timingKey !== "run.approachServerPaw" &&
        state.timingKey !== "run.initiatePaw" &&
        state.timingKey !== "run.passIcePaw" &&
        state.timingKey !== "run.afterMovePaw"
      ) {
        return {
          ok: false,
          reason: "Identity ability not usable in this window.",
          cites: [CR.identityAbility],
        };
      }
      return { ok: true };
    }
    case "steal_agenda":
    case "trash_accessed":
    case "finish_access":
    case "access_trash_with_virus":
    case "access_trash_free":
    case "access_trash_paying_printed_cost_from_stealth":
    case "access_trash_self_non_agenda_draw":
    case "access_rfg_paying_trash_cost":
      if (!state.run?.accessingCardId) {
        return {
          ok: false,
          reason: "Not mid-access.",
          cites: [CR.breach],
        };
      }
      return { ok: true };
    case "boost_trace":
    case "spend_link":
    case "resolve_trace": {
      if (!state.trace) {
        return { ok: false, reason: "No trace.", cites: [CR.trace] };
      }
      const outOfOrder = traceOrderRefusal(state.trace, action.type);
      return outOfOrder
        ? { ok: false, reason: outOfOrder, cites: [CR.trace] }
        : { ok: true };
    }
    case "psi_runner_bid":
    case "psi_corp_bid": {
      if (!state.psi) {
        return { ok: false, reason: "No psi game.", cites: [CR.trace] };
      }
      const side = action.type === "psi_runner_bid" ? "runner" : "corp";
      if (!psiBids(state, side).includes(action.amount)) {
        return {
          ok: false,
          reason: `Cannot bid ${action.amount}¢.`,
          cites: [CR.bidPossible],
        };
      }
      return { ok: true };
    }
    case "prevent_damage":
    case "prevent_damage_lose_all_clicks":
    case "accept_damage":
      if (!state.pendingDamage) {
        return {
          ok: false,
          reason: "No pending damage.",
          cites: [CR.preventDamage],
        };
      }
      return { ok: true };
    case "accept_expose":
      if (!state.pendingExpose) {
        return {
          ok: false,
          reason: "No pending expose.",
          cites: [CR.expose],
        };
      }
      return { ok: true };
    case "accept_end_the_run":
      if (!state.pendingEndTheRun) {
        return {
          ok: false,
          reason: "The run is not about to end.",
          cites: [CR.endTheRun],
        };
      }
      return { ok: true };
    case "accept_tags":
      if (!state.pendingTags) {
        return {
          ok: false,
          reason: "No pending tags.",
          cites: [CR.tags],
        };
      }
      return { ok: true };
    case "accept_installed_trash":
      if (!state.pendingTrashPrevent) {
        return {
          ok: false,
          reason: "No pending installed trash.",
          cites: [CR.trashing],
        };
      }
      if (mandatoryTrashInterruptPending(state)) {
        return {
          ok: false,
          reason: "A mandatory interrupt on this trash must resolve first.",
          cites: [CR.interruptMandatoryBeforePass],
        };
      }
      return { ok: true };
    case "trigger_pending_trash_interrupt": {
      const pending = state.pendingTrashPrevent;
      if (!pending?.pendingInterruptIds?.includes(action.cardId)) {
        return {
          ok: false,
          reason: "That trash interrupt is not pending.",
          cites: [CR.conditionalInterruptStillRelevant],
        };
      }
      if (pending.trashExpected === false) {
        return {
          ok: false,
          reason:
            "That trash interrupt is still pending but is no longer relevant.",
          cites: [CR.conditionalInterruptStillRelevant],
        };
      }
      return { ok: true };
    }
    case "rez_ice":
      // Rime rezzes during runs on its server wherever non-ice cards can be
      // rezzed (CR 1.2.1, 8.1.2b); its window is checked by rezIce.
      if (
        state.timingKey !== "run.approachPaw" &&
        !rezzesAsNonIce(state, action.cardId)
      ) {
        return {
          ok: false,
          reason: "Rez ice only during approach PAW (11.4_2_b).",
          cites: [CR.rezInPaw, CR.rezIceRestriction],
        };
      }
      return { ok: true };
    case "rez_asset":
      if (!corpMayRez(state.timingKey) && !state.pendingSubroutineBreak) {
        return {
          ok: false,
          reason:
            "Rez an asset or upgrade only in a paid ability window marked (R).",
          cites: [CR.rezInPaw],
        };
      }
      return { ok: true };
    case "break_subroutine":
    case "break_bioroid_subroutine":
    case "break_bioroid_subroutines":
      if (state.timingKey !== "run.encounterPaw") {
        return {
          ok: false,
          reason: "Break only during encounter PAW (11.4_3_b).",
          cites: [CR.encounterBreakPaw],
        };
      }
      return { ok: true };
    case "choose_trash_program":
      if (!state.pendingTrashProgram) {
        return {
          ok: false,
          reason: "No pending trash-program choice.",
          cites: [CR.trashing],
        };
      }
      return { ok: true };
    case "resolve_sabotage":
      if (!state.pendingSabotage) {
        return {
          ok: false,
          reason: "No pending sabotage.",
          cites: [CR.sabotage],
        };
      }
      return { ok: true };
    case "choose_option":
      if (!state.pendingChoice) {
        return {
          ok: false,
          reason: "No pending effect choice.",
          cites: [CR.paidAbility],
        };
      }
      return { ok: true };
    case "use_paid_ability": {
      const ab = state.cards[action.cardId]?.paidAbilities?.find(
        (a) => a.id === action.abilityId,
      );
      if (
        ab &&
        state.pendingDamage &&
        ab.windows.includes("damage_interrupt")
      ) {
        const refusal = damageInterruptRefusal(
          state,
          state.pendingDamage,
          action.cardId,
          ab,
        );
        if (!refusal) return { ok: true };
        return { ok: false, reason: refusal.reason, cites: refusal.cites };
      }
      if (
        state.pendingTags &&
        ab?.windows.includes("tag_interrupt") &&
        (!ab.requireDuringRun || Boolean(state.run))
      ) {
        if (
          conditionalInterruptRequiresActiveAtOpen(ab) &&
          state.pendingTags.activeAtOpen &&
          !state.pendingTags.activeAtOpen.includes(action.cardId)
        ) {
          return {
            ok: false,
            reason: `${state.cards[action.cardId]?.title ?? action.cardId} was not active when the interrupt window opened, so its ability is not pending.`,
            cites: [CR.conditionalInterruptStillRelevant],
          };
        }
        return { ok: true };
      }
      if (
        state.pendingExpose?.phase === "interrupt" &&
        ab?.windows.includes("expose_interrupt")
      ) {
        return { ok: true };
      }
      if (
        state.pendingTrashPrevent &&
        state.pendingTrashPrevent.trashExpected !== false &&
        ab?.windows.includes("trash_interrupt")
      ) {
        if (!trashInterruptRelevantToActor(ab, state.pendingTrashPrevent.by)) {
          return {
            ok: false,
            reason: `${state.cards[action.cardId]?.title ?? action.cardId} prevents only the Corp trashing; the Runner is trashing this card.`,
            cites: [CR.controllerChoices],
          };
        }
        if (
          !trashInterruptRelevantToCard(
            state,
            ab,
            state.pendingTrashPrevent.cardId,
            action.cardId,
          )
        ) {
          return {
            ok: false,
            reason: `${state.cards[action.cardId]?.title ?? action.cardId} cannot prevent the trash of a ${state.cards[state.pendingTrashPrevent.cardId]?.type ?? "card"}.`,
            cites: [CR.preventRelevant],
          };
        }
        return { ok: true };
      }
      const openPaidWindow = currentWindow(state.timingKey);
      if (
        !openPaidWindow &&
        state.timingKey !== "runner.takeAction" &&
        state.timingKey !== "corp.takeAction"
      ) {
        return {
          ok: false,
          reason: "Paid abilities only in matching PAW windows (CR 9.5.2).",
          cites: [CR.paidAbility, CR.triggerPaidAbilities],
        };
      }
      if (
        ab &&
        costBeginsWithClick(ab) &&
        (openPaidWindow === "corp_action_paw" ||
          openPaidWindow === "runner_action_paw")
      ) {
        return {
          ok: false,
          reason:
            "A paid ability whose cost begins with a click is an action (CR 5.2.1).",
          cites: [CR.actionPhase, CR.basicActions],
        };
      }
      return { ok: true };
    }
    case "jack_out":
    case "continue_run":
      if (state.timingKey !== "run.jackOutWindow") {
        return {
          ok: false,
          reason:
            "Jack out / continue only during movement jack-out step (11.4_4_c).",
          cites: [CR.jackOutMovement, CR.jackOutAfterPass],
        };
      }
      return { ok: true };
    case "pass_window":
      if (step.kind !== "pass" && !playingSecondEvent(state)) {
        return {
          ok: false,
          reason: `Cannot pass at ${step.key} (kind=${step.kind}).`,
          cites: [CR.priorityWindow],
        };
      }
      return { ok: true };
    case "keep_starting_hand":
    case "mulligan":
      if (
        state.timingKey !== "opening.corpMulligan" &&
        state.timingKey !== "opening.runnerMulligan"
      ) {
        return {
          ok: false,
          reason:
            "Mulligan choices are only legal during opening mulligan (CR 1.6.6a).",
          cites: [CR.mulligan],
        };
      }
      return { ok: true };
    case "discard_to_hand_size":
      if (step.kind !== "discard") {
        return {
          ok: false,
          reason: "Discard only during discard step.",
          cites: [CR.maxHandSize],
        };
      }
      return { ok: true };
    case "access_card":
    case "finish_breach": {
      // The same gate applyAction uses, so legality never offers a breach
      // action apply refuses (CR 7.4, 11.5_4_a).
      const gate = actionAllowedHere(state, action.type);
      if (!gate.ok) {
        return {
          ok: false,
          reason: "Access only during breach access window.",
          cites: gate.cites,
        };
      }
      return { ok: true };
    }
    default:
      return { ok: true };
  }
}

function actionsEqual(a: Action, b: Action): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
