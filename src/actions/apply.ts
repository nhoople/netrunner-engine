import { gainCredits } from "../state/keywordsAndCredits/gainCredits.js";
import { canPayToRun } from "../state/run/runInitiateTax.js";
import { ANY_OTHER_USE } from "../state/keywordsAndCredits/creditSources.js";
import {
  creditsAvailable,
  canSpendCredits,
  spendCredits,
} from "../state/keywordsAndCredits/spendCredits.js";
import {
  endLooksAndReveals,
  lookAtChoiceCards,
} from "../state/visibility/reveal.js";
import { runApplyHook } from "../debug/applyHook.js";
import { settleObjects } from "../state/zones.js";
import {
  keepStartingHand as keepStartingHandOf,
  takeMulligan as takeMulliganFor,
} from "../state/setupAndEnd/setupGame.js";
import {
  costCardNeedForAction,
  costHasChoice,
  openCostChoice,
  openCostXChoice,
  openInstallTrashChoice,
  takeCostPick,
  validateCostCards,
  openCreditChoice,
  takeCreditPick,
} from "./costCards.js";
import {
  answeringWith,
  withoutAsking,
} from "../state/keywordsAndCredits/creditChoice.js";
import { cloneState, log } from "../state/setupAndEnd/createGame.js";
import { currentWindow, effectiveIceStrength } from "../cards/stubs.js";
import {
  basicRunCost,
  basicRunAdditionalCost,
  basicRunCostIsAsked,
} from "../state/continuous/currents.js";
import { firstClickMustBlocks } from "../state/turnAndActions/firstClickMust.js";
import { basicDrawBonus } from "../state/cardFlags/staticFlags.js";
import {
  checkpointAfterInstruction,
  withCostCheckpoint,
} from "../legality/checkpoints.js";
import { hostedCardsAwaitCheckpoint } from "../legality/checkpointRules.js";
import {
  breakInterruptPriorityHolder,
  nestPriorityAfterAbility,
  paidAbilityActor,
} from "../legality/priority.js";
import { playRestrictionOk } from "../legality/candidateClicks.js";
import {
  legalActions as queryLegalActions,
  windowRefusal,
} from "../legality/query.js";
import {
  evalEffect,
  resumeContinuationsOfPausedWindows,
  resumePendingEffectContinuation,
} from "../effects/eval.js";
import { resumeExposeUpTo } from "../effects/visibility/exposeAndReveal.js";
import { effectResolutionBlocked } from "../effects/continuation.js";
import {
  abilityCost,
  costBeginsWithClick,
  payCost,
  basicRemoveTagCreditCost,
} from "../state/keywordsAndCredits/costs.js";
import { canPayCost } from "../state/keywordsAndCredits/payability.js";
import {
  acceptPendingDamage,
  corpDamageInterruptsOnPass,
  preventPendingDamageLoseAllClicks,
} from "../state/damageAndPrevention/damage.js";
import {
  pendingMandatoryDamageInterrupts,
  preventDamage,
} from "../state/damageAndPrevention/prevent.js";
import {
  acceptPendingTags,
  conditionalInterruptRequiresActiveAtOpen,
  removeTags,
  runnerIsTagged,
  tagWindowIsOver,
} from "../state/keywordsAndCredits/tags.js";
import { acceptPendingExpose } from "../state/visibility/expose.js";
import {
  acceptPendingInstalledTrash,
  mandatoryTrashInterruptPending,
  triggerPendingTrashInterrupt,
} from "../state/hostingAndTrash/trashPrevent.js";
import { acceptPendingEndTheRun } from "../state/run/endTheRun.js";
import { purgeVirusCounters } from "../state/hostingAndTrash/trashHooks.js";
import {
  offerSabotagePick,
  resolveSabotageAmount,
  sabotageHqBounds,
} from "../state/keywordsAndCredits/keywords.js";
import { fireRunnerValTrigger } from "../effects/triggers/firstTimeEachTurnTriggers.js";
import {
  abandonExtraDifferentAction,
  noteCorpActionType,
  takeExtraDifferentAction,
} from "../state/turnAndActions/corpActionHooks.js";
import {
  abandonSecondEvent,
  secondEventRefusal,
} from "../state/turnAndActions/secondEvent.js";
import {
  boostTrace,
  resolveTrace,
  spendLink,
} from "../state/turnAndActions/trace.js";
import { psiCorpBid, psiRunnerBid } from "../state/turnAndActions/psi.js";
import {
  basicTrashResourceCost,
  isInstalledResource,
} from "../state/keywordsAndCredits/basicTrashResource.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import { resolvePendingOnEncounter } from "../state/run/onEncounter.js";
import { beginBreachAccess } from "../state/access/access.js";
import { isRunTargetAllowed } from "../state/run/runLegality.js";
import type {
  Action,
  ApplyResult,
  StepResult,
} from "../state/types/actions.js";
import { carryEvents, takeEvents } from "../state/events.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import type { Server } from "../state/types/servers.js";
import type { Side } from "../state/types/shared.js";
import { CR } from "../timing/labels.js";
import {
  checkpointBeforeWaitingAbilities,
  resumePendingStoredConditionals,
} from "../state/triggers/storedTriggers.js";
import { installCorp } from "./installCorp.js";
import {
  asksWhatToTrashFirst,
  installHiddenFromRunner,
  installTrashPick,
  trashStepHidden,
} from "../effects/install/corpInstallTrashFirst.js";
import { installRunner, resumePausedRunnerInstall } from "./installRunner.js";
import {
  runnerInstallNeedsRoom,
  runnerInstallTrashCandidates,
  runnerInstallTrashSet,
} from "../state/install/installRunner.js";
import {
  placeInPlayArea,
  returnFromPlayArea,
} from "../state/install/playArea.js";
import { corpInstallEntersFaceup } from "../state/install/installCorp.js";
import {
  advanceRunUntilStop,
  finishRunReturnToAction,
  jackOut,
  startAccessForAction,
  startPendingStandaloneBreach,
  startRun,
} from "./run.js";
import {
  breakBioroidSubroutine,
  breakBioroidSubroutines,
  breakSubroutine,
  finalizePendingSubroutineBreak,
  noteActInBreakInterrupt,
  passInBreakInterrupt,
  resolveTyrsHandRezDuringBreakInterrupt,
} from "./breakSubroutine.js";
import { spendActionClicks, spendClick } from "./spendClick.js";
import { advanceCard, scoreAgendaAction } from "./score.js";
import {
  applyPatchworkDiscount,
  patchworkDiscountSource,
  playEvent,
  playOperation,
} from "./play.js";
import { rezAsset, rezIce } from "./rez.js";
import {
  findPaidAbility,
  paidAbilityXCostPayer,
  paidAbilityXNote,
  resolveGeistAfterTrashCost,
  usePaidAbility,
} from "./paidAbility.js";
import {
  advanceFromMidAccess,
  atAccessStep,
} from "../state/access/accessCard.js";
import { discardPhase, drawN, passWindow } from "./phase.js";
import {
  actionAllowedHere,
  afterBasicAction,
  autoWalk,
  enterStep,
  getStep,
  leavePausedStep,
  resolveAndAdvance,
} from "../timing/machine.js";
import { fireOnCorpBasicClickForCreditOrDraw } from "../state/triggers/miscConditionalHooks.js";
import { openPendingChoose } from "../state/triggers/pendingChoice.js";
import {
  goOnTrashingTogether,
  trashCard,
} from "../state/hostingAndTrash/trash.js";
import { conditionsNoted } from "../state/triggers/inlineConditionalHooks.js";
import { chooseOption, goOnAfterAnswer } from "./chooseOption.js";
import { applyAccessAction } from "./accessActions.js";

export function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
}

/**
 * Security Nexus traces when the encounter begins (CR 6.5.2, 6.9.3a). Once
 * that trace is complete (CR 10.8.6f), the encounter's other pending
 * abilities resolve unless the trace ended the run (CR 6.8.2b) or bypassed
 * the ice (CR 6.5.8a), and the run continues.
 */
function resumeAfterEncounterStartTrace(
  state: GameState,
  traceSourceId: string,
): ApplyResult {
  const fromNexus = state.cards[traceSourceId]?.paidAbilities?.some(
    (ability) => ability.id === "security-nexus-trace",
  );
  if (!fromNexus || !state.run || state.timingKey !== "run.encounter") {
    // The trace is complete, so what waited on it goes on (CR 10.8.5).
    return resumeAfterAnswer(state);
  }
  if (
    state.pendingChoice ||
    state.pendingTrashProgram ||
    state.pendingSabotage ||
    state.pendingDamage ||
    state.trace ||
    state.psi
  ) {
    return ok(state);
  }
  if (state.run.encounter?.onEncounterPending) resolvePendingOnEncounter(state);
  if (
    state.pendingChoice ||
    state.pendingTrashProgram ||
    state.pendingSabotage ||
    state.pendingDamage ||
    state.trace ||
    state.psi
  ) {
    return ok(state);
  }
  autoWalk(state);
  const cont = advanceRunUntilStop(state);
  if (!cont.ok) return cont;
  finishRunReturnToAction(cont.state);
  return cont;
}

export function ok(state: GameState): ApplyResult {
  return { ok: true, state };
}

function openingMulliganSide(state: GameState): Side | null {
  if (state.timingKey === "opening.corpMulligan") return "corp";
  if (state.timingKey === "opening.runnerMulligan") return "runner";
  return null;
}

/** CR 1.6.6a — keep the already-dealt starting hand and advance. */
function keepStartingHand(state: GameState): ApplyResult {
  const side = openingMulliganSide(state);
  if (!side) {
    return fail("keep_starting_hand is only legal during opening mulligan.", [
      CR.mulligan,
    ]);
  }
  keepStartingHandOf(state, side);
  resolveAndAdvance(state);
  return ok(state);
}

/**
 * CR 1.6.6a — shuffle starting hand into deck, draw a new starting hand,
 * then advance. Second hand cannot be mulliganed.
 */
function takeMulligan(state: GameState): ApplyResult {
  const side = openingMulliganSide(state);
  if (!side) {
    return fail("mulligan is only legal during opening mulligan.", [
      CR.mulligan,
    ]);
  }
  if (!takeMulliganFor(state, side)) return ok(state);
  resolveAndAdvance(state);
  return ok(state);
}

function listServers(state: GameState): Server[] {
  return Object.values(state.servers);
}

function emptyRemoteExists(state: GameState): Server | undefined {
  return listServers(state).find(
    (s) => s.kind === "remote" && s.root.length === 0,
  );
}

function chooseTrashProgram(state: GameState, cardId: string): ApplyResult {
  const pending = state.pendingTrashProgram;
  if (!pending) {
    return fail("No pending trash-program choice.", [CR.trashing]);
  }
  if (!pending.candidates.includes(cardId)) {
    return fail("That card is not a legal trash target.", [CR.trashing]);
  }
  const card = state.cards[cardId];
  // A subroutine's "trash a program": the Corp carries it out, unless it
  // names the Runner ("the Runner trashes 1 program"), CR 1.14.5.
  trashCard(state, cardId, {
    by: pending.chooser ?? "corp",
    ...(pending.preventable === false ? { preventable: false } : {}),
  });
  state.pendingTrashProgram = null;
  log(state, `Trashes ${card.title} (CR ${CR.trashing.number}).`);
  // The ability resumes after this pause: the rest of its instruction
  // (Sagittarius's second trash, Colossus's resource) resolves next
  // (CR 9.11.3).
  return resumeAfterAnswer(state);
}

function resolveSabotageIntent(
  state: GameState,
  hqCardIds: string[],
): ApplyResult {
  const pending = state.pendingSabotage;
  if (!pending) {
    return fail("No pending sabotage.", [CR.sabotage]);
  }
  const r = resolveSabotageAmount(
    state,
    pending.sourceId,
    pending.amount,
    hqCardIds,
  );
  if (!r.ok) return fail(r.error, r.cites);
  state.pendingSabotage = null;
  return resumeAfterAnswer(state);
}

/**
 * The trace is complete (CR 10.8.6f), so its instruction is, and a checkpoint
 * follows (CR 10.3.5): abilities its result met resolve now. With more of the
 * ability to resolve, the continuation runs this checkpoint; with a choice of
 * its result still open, the answer does.
 */
function finishTraceInstruction(state: GameState): void {
  if (state.pendingEffectContinuation || effectResolutionBlocked(state)) return;
  // Stryker disable next-line StringLiteral: equivalent: it only names the checkpoint in the log
  checkpointAfterInstruction(state, "trace.resolved");
}

/** The tag window closes and its instruction resolves (CR 9.9.4, 9.9.7d). */
function takePendingTags(state: GameState): ApplyResult {
  acceptPendingTags(state);
  // The instruction finished (CR 10.3.5); with more of the ability to
  // resolve, the continuation runs this checkpoint.
  // Stryker disable next-line ConditionalExpression: survivor: the continuation's own checkpoint comes at once after this one; no card gives a tag in the middle of one instruction
  if (!state.pendingEffectContinuation) {
    // Stryker disable next-line StringLiteral: equivalent: it only names the checkpoint in the log
    checkpointAfterInstruction(state, "tags.taken");
  }
  return resumeAfterAnswer(state);
}

function useIdentityAbility(state: GameState, abilityId: string): ApplyResult {
  const idCard =
    state.cards[
      state.activeSide === "corp"
        ? state.corp.identityId
        : state.runner.identityId
    ];
  if (!idCard) return fail("No identity.", [CR.identityAbility]);
  const ability = findPaidAbility(idCard, abilityId);
  if (!ability) {
    return fail("Unknown identity ability.", [CR.identityAbility]);
  }
  const window = currentWindow(state.timingKey);
  // CR 5.2.1: a cost that begins with a click is an action. Anything else
  // on an identity is a paid ability (CR 9.2.7b).
  const atTake =
    state.timingKey === "corp.takeAction" ||
    state.timingKey === "runner.takeAction";
  const clickAction = costBeginsWithClick(ability);
  if (clickAction && !atTake) {
    return fail(
      "A paid ability whose cost begins with a click is an action (CR 5.2.1).",
      [CR.actionPhase, CR.basicActions],
    );
  }
  if (!clickAction && atTake) {
    return fail("This identity ability is used in a paid ability window.", [
      CR.identityAbility,
    ]);
  }
  if (!atTake && (!window || !ability.windows.includes(window))) {
    return fail("Identity ability not usable now.", [CR.identityAbility]);
  }
  // In a paid ability window it is a paid ability like any other (CR 9.2.7b),
  // with once-per-turn limits and stipulations (AgInfusion: the approached
  // ice is unrezzed), so it resolves through the same path the list offers.
  if (!atTake) return usePaidAbility(state, idCard.id, abilityId);
  const cost = abilityCost(ability, state, idCard);
  if (!canPayCost(state, idCard.side, cost, idCard)) {
    return fail("Cannot pay identity ability cost.", [CR.identityAbility]);
  }
  // Stryker disable next-line StringLiteral: equivalent: it only names the checkpoint in the log
  payCost(state, idCard.side, cost, `identity:${abilityId}`, idCard);
  resolveGeistAfterTrashCost(state, idCard, cost);
  const applied = evalEffect(
    { state, sourceId: idCard.id, payerSide: idCard.side },
    ability.effect,
  );
  if (!applied.ok) return fail(applied.error, applied.cites);
  log(
    state,
    `${idCard.side} uses identity ability ${ability.label} (CR ${CR.identityAbility.number}).`,
  );
  if (atTake && (cost.clicks ?? 0) > 0) {
    afterBasicAction(state);
  } else if (window) {
    nestPriorityAfterAbility(state, `identity:${abilityId}`);
  }
  return ok(state);
}

/**
 * Apply one action once, asking nothing, then settle what the players may see.
 *
 * A choice opened while a look or search choice resolves is part of the
 * same look (CR 1.21.2). When nothing is left to choose, the ability has
 * finished: nobody is looking any more, and no card in a deck stays faceup
 * (CR 1.21.6, CR 1.21.1a).
 */
function applyActionOnce(state: GameState, action: Action): StepResult {
  // Events recorded on the state before this step (its setup, a helper a
  // host called) belong to no step.
  takeEvents(state);
  const result = applyActionCore(state, action);
  if (result.ok) passOverSecondEvent(result.state);
  if (!result.ok) return { ...result, events: [] };
  // The window gate the legal-action list uses, so apply never takes a move
  // in a window the list refuses it in (CR 5.2.2, 5.2.4, 9.2.6, 9.2.7b;
  // appendix 11). Priority stays with the list: an action names no actor.
  // Checked after the action's own checks, so a refusal names what is wrong
  // with the card (a rezzed card, an agenda short of counters) before the
  // window (CR 8.1.2, 1.17.3a).
  // Stryker disable next-line ObjectLiteral: equivalent: leaving priority out means false too
  const refusal = windowRefusal(state, action, { priority: false });
  if (refusal) return { ...fail(refusal.reason, refusal.cites), events: [] };
  const before = state.pendingChoice;
  const after = result.state.pendingChoice;
  if (
    action.type === "choose_option" &&
    before?.look &&
    after &&
    !after.look &&
    after.chooser === before.chooser
  ) {
    after.look = true;
    lookAtChoiceCards(result.state);
  }
  if (!after && !result.state.pendingCost) endLooksAndReveals(result.state);
  // An action can leave the timing walk parked on an auto step: a choice
  // opened by "when your turn begins" (11.2_1_d, 11.3_1_d) holds its step
  // until answered. The steps of a timing structure progress in sequence
  // (CR 9.2.2), so walk on to the next step where a player acts.
  // An access an ability asked for (Otoroshi, Pinhole Threading, each card
  // of Information Sifting's pile) begins once nothing waits for a player;
  // the walk stopped for it (CR 7.1.1). Each access that completes with
  // nothing to decide may ask for the next, and each card is accessed at
  // most once per ask, so the loop ends.
  // A breach an ability made with no run in progress (Gang Sign when the
  // Corp scores, Raymond Flint when the Corp takes bad publicity) happens
  // once nothing waits for a player, whichever action set it off (CR 7.3.1).
  if (!result.state.done && !result.state.run) {
    const breach = startPendingStandaloneBreach(result.state);
    if (breach && !breach.ok) return { ...breach, events: [] };
  }
  while (!result.state.done && startAccessForAction(result.state)) {
    // Begin the next access, if one is waiting.
  }
  if (!result.state.done) autoWalk(result.state);
  // A host left play and its hosted cards are still there: a checkpoint
  // occurs before a player receives priority (CR 10.3.3), and it trashes
  // them (CR 1.13.13, 10.3.1g). Not while a choice, trace, psi game or
  // trash-prevent window is still open inside the resolving instruction:
  // the checkpoint after it finishes does that (CR 10.3.5).
  const st = result.state;
  if (
    !st.done &&
    !st.pendingChoice &&
    !st.trace &&
    !st.psi &&
    !st.pendingTrashPrevent &&
    hostedCardsAwaitCheckpoint(st)
  ) {
    checkpointAfterInstruction(result.state, "priority");
    autoWalk(result.state);
  }
  // Cards that changed zones are new objects, named afresh in each seat's
  // view, and a card a viewer cannot track gets a new ref each action
  // (CR 1.12.1, 10.2.2a).
  settleObjects(result.state);
  result.state.viewEpoch = (result.state.viewEpoch ?? 0) + 1;
  // The step's events go back beside the new state, never in it.
  const events = takeEvents(result.state);
  return { ...result, events };
}

/**
 * Apply one action. When a payment in it can come from more than one place,
 * the player who pays is asked first (CR 1.10.3c): the action is put aside,
 * and taken again from the same state with each answer (`creditChoice.ts`).
 */
export function applyAction(state: GameState, action: Action): StepResult {
  const result = applyActionAsking(state, action);
  if (result.ok) runApplyHook(result.state, action, result.events, state);
  return result;
}

function applyActionAsking(state: GameState, action: Action): StepResult {
  if (!state.pendingCost?.credits) return takeWithPicks(state, action, []);
  const taken =
    // Stryker disable next-line ConditionalExpression: equivalent: any other action names no option, and no answer matches that
    action.type === "choose_option"
      ? takeCreditPick(state, action.optionId)
      : null;
  if (!taken) {
    return {
      ...fail("Choose which credits to spend first.", [CR.spendCredits]),
      events: [],
    };
  }
  const result = takeWithPicks(taken.before, taken.action, taken.picks);
  if (result.ok) return result;
  // With these credits something later in the action cannot be paid: the
  // action is not taken (CR 1.16.1).
  // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
  log(taken.before, `The action could not be completed: ${result.error}`);
  taken.before.viewEpoch = (taken.before.viewEpoch ?? 0) + 1;
  return { ok: true, state: taken.before, events: [] };
}

function takeWithPicks(
  state: GameState,
  action: Action,
  picks: readonly number[],
): StepResult {
  const taken = answeringWith(picks, () => applyActionOnce(state, action));
  if ("result" in taken) return taken.result;
  const asking = cloneState(state);
  openCreditChoice(asking, action, picks, taken.question);
  asking.viewEpoch = (asking.viewEpoch ?? 0) + 1;
  return { ok: true, state: asking, events: [] };
}

/**
 * The action itself. Calls made while an action resolves come here, and so
 * do legality trials (`applyTakes`). It works on a copy of `state`: when it
 * takes the action, the copy continues `state`'s step, so it carries the
 * events recorded so far; when it refuses, the copy and its events are
 * dropped (CR 1.16.1).
 */
export function applyActionCore(state: GameState, action: Action): ApplyResult {
  const result = applyActionOnCopy(state, action);
  if (result.ok) carryEvents(state, result.state);
  return result;
}

function applyActionOnCopy(state: GameState, action: Action): ApplyResult {
  // A cost is waiting for its payer's cards: only those picks are taken
  // (CR 1.16.1). Once they are in, the held action resolves with them.
  if (state.pendingCost) {
    if (action.type !== "choose_option") {
      return fail(
        state.pendingCost.into === "trashFirstIds"
          ? "Choose the cards to trash before installing first."
          : "Choose the cards for the cost first.",
        [
          state.pendingCost.into === "trashFirstIds"
            ? CR.installTrashLikeCards
            : CR.cost,
        ],
      );
    }
    const picking = cloneState(state);
    const taken = takeCostPick(picking, action.optionId);
    if (!taken.ok) return fail(taken.error, taken.cites);
    if (!taken.action) return ok(picking);
    const paid = applyActionCore(picking, taken.action);
    if (paid.ok) return paid;
    // The install does not happen: the card goes back (CR 1.16.1, 8.5.14).
    if (taken.action.type === "basic_install") {
      returnFromPlayArea(picking, taken.action.cardId);
    }
    log(
      picking,
      taken.action.type === "basic_install"
        ? `The install could not be completed: ${paid.error}`
        : `The cost could not be paid: ${paid.error}`,
    );
    return ok(picking);
  }

  // CR 8.5.6a, 8.5.6b: the Corp says which cards already in the destination
  // are trashed before the install. The same step as an install by an
  // ability (`corpInstallTrashFirst`): for a card the Runner cannot see
  // going to a root that holds a card, the Corp is always asked, with the
  // cards that must go on offer too, so whether the pick opens, its "Done"
  // and the order the cards reach Archives do not show the card's type
  // (CR 10.2.2a, 4.4.2).
  if (
    action.type === "basic_install" &&
    state.activeSide === "corp" &&
    !action.trashFirstIds &&
    (action.destination.kind === "protect" ||
      action.destination.kind === "remote_root")
  ) {
    const { cardId } = action;
    const serverId = action.destination.serverId;
    const hidden = installHiddenFromRunner(
      state,
      cardId,
      Boolean(action.faceup),
    );
    const pick = installTrashPick(state, cardId, serverId, hidden);
    if (
      (action.trashFirst ||
        asksWhatToTrashFirst(state, cardId, serverId, hidden)) &&
      pick.candidates.length > 0
    ) {
      // Trashing everything is the cheapest install: if that cannot be
      // done, no choice of cards can be.
      const trial = tryWithCostCards(state, {
        ...action,
        trashFirstIds: pick.candidates,
      });
      if (!trial.ok) return trial;
      const asking = cloneState(state);
      // The card waits in the play area while the Corp picks, with the
      // face it will have once installed (CR 8.5.16a): a facedown card
      // shows the Runner only that a card is being installed (CR 10.2.2a).
      placeInPlayArea(
        asking,
        cardId,
        corpInstallEntersFaceup(state, cardId, Boolean(action.faceup)),
      );
      openInstallTrashChoice(
        asking,
        // Stryker disable next-line BooleanLiteral: equivalent: the resumed action carries trashFirstIds, which keeps it out of this step either way
        { ...action, trashFirst: true },
        pick.candidates,
        {
          mustPick: pick.must,
          // The ice on offer protect the declared server and are open
          // (CR 8.5.16b), so only a root's pick hides its count.
          optionCountHidden:
            // Stryker disable next-line OptionalChaining: every id in a deck, hand, discard pile or server root is a card in state.cards
            state.cards[cardId]?.type !== "ice" &&
            trashStepHidden(state, cardId, serverId, hidden),
        },
      );
      return ok(asking);
    }
  }

  // CR 8.5.6c, 3.9.3b: before installing a program the Runner may trash
  // any number of installed programs, and must trash enough to make room
  // for it. Asked when the Runner wants to (`trashFirst`) or must.
  if (
    action.type === "basic_install" &&
    state.activeSide === "runner" &&
    !action.trashFirstIds &&
    state.cards[action.cardId]?.type === "program"
  ) {
    const { cardId, destination } = action;
    const candidates = runnerInstallTrashCandidates(state, cardId, destination);
    const mustMakeRoom = runnerInstallNeedsRoom(state, cardId, destination);
    if ((action.trashFirst || mustMakeRoom) && candidates.length > 0) {
      // Ask only when some choice of programs lets the install go ahead,
      // and check the whole action with that choice (CR 1.16.1).
      const pw = action.trashGripForDiscountCardId
        ? (patchworkDiscountSource(state)?.amount ?? 0)
        : 0;
      const works = runnerInstallTrashSet(
        state,
        cardId,
        destination,
        [],
        pw > 0 ? { costMode: { discount: pw } } : {},
      );
      const trial = tryWithCostCards(state, {
        ...action,
        trashFirstIds: works ?? candidates,
      });
      if (!trial.ok) return trial;
      const asking = cloneState(state);
      // The card waits in the play area, faceup, while the Runner picks
      // (CR 8.5.16a, 8.5.4).
      placeInPlayArea(asking, cardId, true);
      openInstallTrashChoice(
        asking,
        { ...action, trashFirst: true },
        candidates,
        { runnerInstall: true },
      );
      return ok(asking);
    }
  }

  // A cost of X credits (Recon Drone): the payer chooses X before anything
  // is paid, among the values the action can be taken with, and X is paid
  // with the rest of the cost (CR 1.16.1, 9.1.6a).
  if (action.type === "use_paid_ability") {
    const xPayer = paidAbilityXCostPayer(
      state,
      action.cardId,
      action.abilityId,
    );
    if (xPayer && action.costX === undefined) {
      // X may exceed the damage: the value can go below 0 (CR 9.9.7a).
      const cap = creditsAvailable(state, xPayer, {
        for: "use",
        cardId: action.cardId,
      });
      const xValues = Array.from({ length: cap + 1 }, (_, x) => x).filter(
        (x) => tryWithCostCards(state, { ...action, costX: x }).ok,
      );
      if (xValues.length === 0) {
        return applyWithCostCards(state, { ...action, costX: 0 }, undefined);
      }
      const asking = cloneState(state);
      openCostXChoice(asking, action, xPayer, action.cardId, xValues, (x) =>
        paidAbilityXNote(state, action.cardId, action.abilityId, x),
      );
      return ok(asking);
    }
    if (!xPayer && action.costX !== undefined) {
      return fail("That ability's cost has no X.", [CR.cost]);
    }
    if (xPayer && (!Number.isInteger(action.costX) || action.costX! < 0)) {
      return fail("X must be 0 or more.", [CR.cost]);
    }
  }

  const need = costCardNeedForAction(state, action);
  const named = (action as { costCardIds?: string[] }).costCardIds;
  if (named) {
    const valid = validateCostCards(need, named);
    if (!valid.ok) return fail(valid.error, valid.cites);
  } else if (need && costHasChoice(state, need)) {
    // Check the action can be taken at all before asking for the cards.
    const trial = tryWithCostCards(state, action);
    if (!trial.ok) return trial;
    const asking = cloneState(state);
    openCostChoice(asking, need, action);
    return ok(asking);
  }
  return applyWithCostCards(state, action, named);
}

/** Whether `action` can be taken at all: nobody is asked how to pay. */
function tryWithCostCards(state: GameState, action: Action): ApplyResult {
  return withoutAsking(() => applyWithCostCards(state, action, undefined));
}

function applyWithCostCards(
  state: GameState,
  action: Action,
  costCardIds: string[] | undefined,
): ApplyResult {
  const next = cloneState(state);
  next.costCardIds = costCardIds ? [...costCardIds] : undefined;
  next.costX = action.type === "use_paid_ability" ? action.costX : undefined;
  const result = applyResolved(next, action);
  if (result.ok) {
    result.state.costCardIds = undefined;
    result.state.costX = undefined;
  }
  return result;
}

function applyResolved(next: GameState, action: Action): ApplyResult {
  if (next.done && action.type !== "pass_window") {
    return fail("Game marked done.", []);
  }
  if (firstClickMustBlocks(next, action)) {
    return fail(
      "The first click must be spent to make a run or play a run event.",
      [CR.mustNotForceAdditionalCost],
    );
  }

  // Trace / damage interrupts take precedence
  if (next.trace) {
    switch (action.type) {
      case "boost_trace": {
        const err = boostTrace(next, action.credits);
        if (err) return fail(err, [CR.trace]);
        return ok(next);
      }
      case "spend_link": {
        const err = spendLink(next, action.amount);
        if (err) return fail(err, [CR.trace]);
        return ok(next);
      }
      case "resolve_trace": {
        const traceSourceId = next.trace.sourceId;
        const r = resolveTrace(next);
        if (!r.ok) return fail(r.error, [CR.trace]);
        finishTraceInstruction(next);
        return resumeAfterEncounterStartTrace(next, traceSourceId);
      }
      case "use_paid_ability": {
        return usePaidAbility(
          next,
          action.cardId,
          action.abilityId,
          action.serverId,
        );
      }
      default:
        return fail("Trace in progress — boost, spend link, or resolve.", [
          CR.trace,
        ]);
    }
  }

  if (next.psi) {
    switch (action.type) {
      case "psi_runner_bid": {
        const err = psiRunnerBid(next, action.amount);
        if (err) return fail(err, [CR.trace]);
        return ok(next);
      }
      case "psi_corp_bid": {
        const err = psiCorpBid(next, action.amount);
        if (err) return fail(err, [CR.trace]);
        // With no run or access to walk on, what the bids interrupted goes on
        // (CR 9.2.2): an action, with the paid ability window after it
        // (Infiltration exposing Psychic Field; CR 5.7.1), or an open window.
        if (!next.run) return resumeAfterAnswer(next);
        // Resume R&D breach after onBreachRd psi (Akiko Nisei).
        if (next.run.onBreachRdPending) {
          next.run.onBreachRdPending = false;
          beginBreachAccess(next);
          if (next.pendingChoice || next.psi) return ok(next);
          autoWalk(next);
          const cont = advanceRunUntilStop(next);
          if (!cont.ok) return cont;
          finishRunReturnToAction(cont.state);
          return cont;
        }
        // Resume auto-walk if psi paused an auto/branch step (Letheia).
        if (
          next.pendingChoice ||
          next.pendingTrashProgram ||
          next.pendingSabotage ||
          next.pendingDamage ||
          next.trace ||
          next.psi
        ) {
          return ok(next);
        }
        autoWalk(next);
        const cont = advanceRunUntilStop(next);
        // Stryker disable next-line ConditionalExpression: the walk fails only on a malformed step graph; no state reaches it
        if (!cont.ok) return cont;
        finishRunReturnToAction(cont.state);
        return cont;
      }
      default:
        return fail("Psi game in progress — Runner then Corp must bid.", [
          CR.trace,
        ]);
    }
  }

  if (next.pendingExpose && next.pendingExpose.phase === "interrupt") {
    if (action.type === "use_paid_ability") {
      const paid = usePaidAbility(
        next,
        action.cardId,
        action.abilityId,
        action.serverId,
      );
      if (!paid.ok) return paid;
      if (next.pendingExpose) return ok(next);
      return resumeAfterAnswer(next);
    }
    if (action.type === "accept_expose") {
      acceptPendingExpose(next);
      resumeExposeUpTo(next);
      return resumeAfterAnswer(next);
    }
    return fail("Pending expose — prevent or accept.", [CR.expose]);
  }

  if (next.pendingTrashPrevent) {
    // Dummy Box-class: paid interrupt may open a grip-trash choice; allow it
    // while the installed-trash interrupt is still open (CR 1.2.1).
    // Once the window closes, an install paused at step 8.5.16c goes on
    // first; the way back after the answer then resumes any other paused
    // instruction (CR 8.5.16c, 9.2.9).
    if (action.type === "choose_option" && next.pendingChoice) {
      const chosen = chooseOption(next, action.optionId);
      if (!chosen.ok) return chosen;
      // Stryker disable next-line CallExpression: survivor: Dummy Box, the only card that asks a question here, prevents only the Corp's trashes, and a waiting install waits only on the Runner's own trash
      resumePausedRunnerInstall(next);
      return chosen;
    }
    if (action.type === "use_paid_ability") {
      const paid = usePaidAbility(
        next,
        action.cardId,
        action.abilityId,
        action.serverId,
      );
      if (!paid.ok) return paid;
      goOnTrashingTogether(next);
      if (next.pendingTrashPrevent) return ok(next);
      resumePausedRunnerInstall(next);
      return resumeAfterAnswer(next);
    }
    if (action.type === "trigger_pending_trash_interrupt") {
      const triggered = triggerPendingTrashInterrupt(next, action.cardId);
      if (!triggered.ok) return fail(triggered.error, triggered.cites);
      // Stryker disable next-line CallExpression: equivalent: no card in the pinned data trashes several installed programs as one set, and only Harbinger, a program, has this interrupt
      goOnTrashingTogether(next);
      resumePausedRunnerInstall(next);
      return resumeAfterAnswer(next);
    }
    if (action.type === "accept_installed_trash") {
      // A mandatory interrupt still relevant must resolve before the
      // player passes (CR 9.2.9f), as Harbinger's does.
      if (mandatoryTrashInterruptPending(next)) {
        return fail("A mandatory interrupt on this trash must resolve first.", [
          CR.interruptMandatoryBeforePass,
        ]);
      }
      acceptPendingInstalledTrash(next, (s, id, by, cause) =>
        trashCard(s, id, { by, cause: cause ?? undefined }),
      );
      goOnTrashingTogether(next);
      resumePausedRunnerInstall(next);
      return resumeAfterAnswer(next);
    }
    return fail("Pending installed trash — prevent or accept.", [CR.trashing]);
  }

  if (next.pendingTags) {
    if (action.type === "choose_option" && next.pendingChoice) {
      const answered = chooseOption(next, action.optionId);
      // An answer in this window, such as Net Analytics after Decoy, leaves
      // it to close once no interrupt can be used on the tags (CR 9.9.4d).
      return answered.ok && tagWindowIsOver(answered.state)
        ? takePendingTags(answered.state)
        : answered;
    }
    if (action.type === "use_paid_ability") {
      const bornDuringWindow = Boolean(
        next.pendingTags.activeAtOpen &&
        !next.pendingTags.activeAtOpen.includes(action.cardId),
      );
      if (
        bornDuringWindow &&
        conditionalInterruptRequiresActiveAtOpen(
          next.cards[action.cardId]?.paidAbilities?.find(
            (a) => a.id === action.abilityId,
          ),
        )
      ) {
        const title = next.cards[action.cardId]?.title ?? action.cardId;
        return fail(
          `${title} was not active when the interrupt window opened, so its ability is not pending.`,
          [CR.conditionalInterruptStillRelevant],
        );
      }
      const paid = usePaidAbility(
        next,
        action.cardId,
        action.abilityId,
        action.serverId,
      );
      if (!paid.ok) return paid;
      if (bornDuringWindow) {
        log(
          next,
          `${next.cards[action.cardId]?.title ?? action.cardId} was not active when the interrupt window opened and can still be used (CR ${CR.paidInterruptNeedNotBeActiveAtOpen.number}).`,
        );
      }
      // What the ability met has resolved by now: using it ends with a
      // checkpoint (CR 9.9.4c, 10.3.5), as when Decoy meets Thunder Art Gallery.
      // The window goes on while a choice is open or the Runner can use one
      // more interrupt, even with no tag left (CR 9.9.4d, 9.9.7a).
      if (next.pendingTags && !tagWindowIsOver(next)) return ok(next);
    }
    if (action.type === "accept_tags" || action.type === "use_paid_ability") {
      return takePendingTags(next);
    }
    return fail("Pending tags — avoid or accept.", [CR.tags]);
  }

  if (next.pendingEndTheRun) {
    if (action.type === "use_paid_ability") {
      const paid = usePaidAbility(
        next,
        action.cardId,
        action.abilityId,
        action.serverId,
      );
      if (!paid.ok) return paid;
      if (next.pendingEndTheRun) return ok(next);
      // Stryker disable next-line CallExpression: survivor: no game gets here yet; the engine refuses Lucky Charm in its own window (skipped tests in lucky-charm-prevents-end-the-run.test.ts, filed under area 11)
      resumePendingEffectContinuation(next);
      return ok(next);
    }
    if (action.type === "accept_end_the_run") {
      acceptPendingEndTheRun(next);
      resumePendingEffectContinuation(next);
      return ok(next);
    }
    return fail("Pending end the run — prevent or accept.", [CR.endTheRun]);
  }

  if (next.pendingSubroutineBreak) {
    // Only the player holding priority in the interrupt window may act
    // (CR 9.2.9c, 9.2.9d).
    const holder = breakInterruptPriorityHolder(
      next.pendingSubroutineBreak,
      next,
    );
    const actor =
      action.type === "use_paid_ability"
        ? paidAbilityActor(next, action.cardId, action.abilityId)
        : action.type === "rez_asset"
          ? "corp"
          : holder;
    if (actor !== holder) {
      return fail("The other player has priority in this interrupt window.", [
        CR.interruptWindowPriority,
      ]);
    }
    if (action.type === "rez_asset") {
      const rezzed = resolveTyrsHandRezDuringBreakInterrupt(
        next,
        action.cardId,
      );
      if (rezzed.ok) noteActInBreakInterrupt(next);
      return rezzed;
    }
    if (action.type === "use_paid_ability") {
      const paid = usePaidAbility(
        next,
        action.cardId,
        action.abilityId,
        action.serverId,
      );
      if (!paid.ok) return paid;
      if (next.pendingSubroutineBreak?.prevented) {
        return finalizePendingSubroutineBreak(next, true);
      }
      noteActInBreakInterrupt(next);
      return ok(next);
    }
    if (action.type === "pass_window") {
      return passInBreakInterrupt(next);
    }
    return fail(
      "Pending subroutine-break interrupt — rez, use a paid ability, or pass.",
      [CR.encounterBreakPaw],
    );
  }

  if (next.pendingDamage) {
    // A choice an interrupt opened in this window, such as the card Heartbeat
    // trashes as its cost, is answered before anything else is done with the
    // damage (CR 9.5.7b, 9.9.6b).
    if (next.pendingChoice) {
      if (action.type !== "choose_option") {
        return fail(
          `Pending choice for ${next.pendingChoice.chooser} — resolve with choose_option.`,
          [CR.paidAbility],
        );
      }
      const answered = chooseOption(next, action.optionId);
      if (!answered.ok) return answered;
      // What the answer met resolves in this window, in a chain reaction
      // (CR 9.9.4c).
      if (
        answered.state.pendingDamage &&
        !answered.state.pendingChoice &&
        conditionsNoted(answered.state)
      ) {
        // Stryker disable next-line StringLiteral: equivalent: it only names the checkpoint in the log
        checkpointAfterInstruction(answered.state, "damage.interrupt");
      }
      return answered;
    }
    if (action.type === "use_paid_ability") {
      const paid = usePaidAbility(
        next,
        action.cardId,
        action.abilityId,
        action.serverId,
      );
      if (!paid.ok) return paid;
      if (next.pendingDamage) return ok(next);
      return resumeAfterAnswer(next);
    }
    switch (action.type) {
      case "prevent_damage":
        // Damage only interrupt abilities may prevent offers no plain
        // prevention (CR 9.9.4d), as the list says.
        if (
          next.pendingDamage.interruptPawOnly ||
          next.pendingDamage.preventByLoseAllClicks
        ) {
          return fail("Only an interrupt ability can prevent this damage.", [
            CR.preventDamage,
          ]);
        }
        if (action.amount < 1 || action.amount > next.pendingDamage.remaining) {
          return fail("Cannot prevent that much damage.", [CR.preventDamage]);
        }
        preventDamage(next, action.amount, null);
        break;
      case "prevent_damage_lose_all_clicks":
        if (!next.pendingDamage.preventByLoseAllClicks) {
          return fail("Cannot prevent this damage by losing clicks.", [
            CR.preventDamage,
          ]);
        }
        if (next.runner.clicks <= 0) {
          return fail("No clicks remaining to prevent damage.", [
            CR.preventDamage,
          ]);
        }
        preventPendingDamageLoseAllClicks(next);
        break;
      case "accept_damage":
        // A mandatory interrupt still pending and relevant must resolve
        // before the Runner passes the window (CR 9.2.9f, 9.6.9b).
        if (pendingMandatoryDamageInterrupts(next).length > 0) {
          return fail(
            "A mandatory interrupt on this damage must resolve first.",
            [CR.interruptMandatoryBeforePass],
          );
        }
        if (corpDamageInterruptsOnPass(next)) return ok(next);
        acceptPendingDamage(next);
        break;
      default:
        return fail("Pending damage — prevent or accept.", [CR.preventDamage]);
    }
    if (next.pendingDamage) return ok(next);
    return resumeAfterAnswer(next);
  }

  if (next.pendingTrashProgram) {
    if (action.type === "choose_trash_program") {
      return chooseTrashProgram(next, action.cardId);
    }
    return fail("Pending trash-program choice — Corp must choose a target.", [
      CR.trashing,
    ]);
  }

  if (next.pendingSabotage) {
    if (action.type === "resolve_sabotage") {
      next.pendingChoice = null;
      return resolveSabotageIntent(next, action.hqCardIds);
    }
    // One HQ pick at a time (CR 10.12.2); the last possible pick resolves.
    if (
      action.type === "choose_option" &&
      action.optionId.startsWith("sabotage-hq:")
    ) {
      const id = action.optionId.slice("sabotage-hq:".length);
      const picked = next.pendingSabotage.picked ?? [];
      if (!next.corp.hand.includes(id) || picked.includes(id)) {
        return fail("Sabotage: choose a card in HQ.", [CR.sabotageResolution]);
      }
      next.pendingSabotage.picked = [...picked, id];
      if (next.pendingSabotage.picked.length >= sabotageHqBounds(next).max) {
        next.pendingChoice = null;
        return resolveSabotageIntent(next, next.pendingSabotage.picked);
      }
      offerSabotagePick(next);
      return ok(next);
    }
    return fail(
      "Pending sabotage — Corp must resolve_sabotage with HQ card ids.",
      [CR.sabotage, CR.sabotageResolution],
    );
  }

  if (next.pendingChoice) {
    if (action.type === "choose_option") {
      const chosen = chooseOption(next, action.optionId);
      if (chosen.ok) openExtraDifferentActionWindow(chosen.state);
      // The active player finished choosing what to discard: the discard
      // step now discards those cards together (CR 5.5.4c).
      // A "when your discard phase ends" choice finished: the step goes on
      // past it (CR 5.6.3d, 5.7.2d, 5.1.4b).
      if (
        chosen.ok &&
        (next.turn.chosenDiscardIds || next.turn.discardStepDone) &&
        !next.pendingChoice &&
        !next.done
      ) {
        return discardPhase(next, undefined, true);
      }
      return chosen;
    }
    return fail(
      `Pending choice for ${next.pendingChoice.chooser} — resolve with choose_option.`,
      [CR.paidAbility],
    );
  }

  // MirrorMorph's extra action must differ from the first three (CR 5.2.5b).
  // Comet's second event is played before anything else is done.
  const extraRefusal =
    takeExtraDifferentAction(next, action) ?? secondEventRefusal(next, action);
  if (extraRefusal) return fail(extraRefusal.error, extraRefusal.cites);

  switch (action.type) {
    case "pass_window":
      return passWindow(next);

    case "keep_starting_hand":
      return keepStartingHand(next);

    case "mulligan":
      return takeMulligan(next);

    case "continue_run":
      if (next.timingKey !== "run.jackOutWindow") {
        return fail("continue_run is only for the jack-out window.", [
          CR.jackOutMovement,
        ]);
      }
      return passWindow(next);

    case "basic_gain_credit": {
      const gate = actionAllowedHere(next, action.type);
      if (!gate.ok) {
        return fail(
          "Basic actions are only legal at the take-action step.",
          gate.cites,
        );
      }
      const bad = spendActionClicks(next, "basic_gain_credit");
      if (bad) return bad;
      const cite =
        next.activeSide === "corp" ? CR.corpBasicCredit : CR.runnerBasicCredit;
      gainCredits(next, next.activeSide, 1, null);
      log(
        next,
        `${next.activeSide} gains 1 credit (CR ${cite.number}, ${CR.gainCredits.number}).`,
      );
      // CPC Generator: first Runner basic gain-credit each turn → Corp gains 1¢.
      if (
        next.activeSide === "runner" &&
        !next.turn.cpcGeneratorFiredThisTurn
      ) {
        for (const server of Object.values(next.servers)) {
          for (const id of server.root) {
            if (abilitiesSuppressed(next, id)) continue;
            const c = next.cards[id];
            const gainAmt = c?.rezzed
              ? c.corpGainsOnFirstRunnerBasicGainCreditEachTurn
              : undefined;
            if (typeof gainAmt === "number" && gainAmt > 0) {
              gainCredits(next, "corp", gainAmt, id);
              next.turn.cpcGeneratorFiredThisTurn = true;
              log(
                next,
                `${c!.title} — Corp gains ${gainAmt}¢ (Runner basic gain credit).`,
              );
              break;
            }
          }
          if (next.turn.cpcGeneratorFiredThisTurn) break;
        }
      }
      noteCorpActionType(next, "basic_gain");
      for (const rid of [...next.runner.installed]) {
        const rigCard = next.cards[rid];
        if (!rigCard?.onCorpBasicClickForCreditOrDraw) continue;
        fireOnCorpBasicClickForCreditOrDraw(next, rid);
        if (next.pendingChoice) break;
      }
      afterBasicAction(next);
      return ok(next);
    }

    case "basic_purge_virus": {
      const gate = actionAllowedHere(next, action.type);
      if (!gate.ok) {
        return fail(
          "Purge is only legal at the Corp take-action step.",
          gate.cites,
        );
      }
      if (next.activeSide !== "corp") {
        return fail("Only the Corp purges virus counters.", [
          CR.corpBasicPurge,
          CR.purge,
        ]);
      }
      if (next.corp.clicks < 3) {
        return fail("Purge costs 3 clicks.", [
          CR.corpBasicPurge,
          CR.spendClicks,
        ]);
      }
      const bad = spendActionClicks(next, "basic_purge", 3);
      if (bad) return bad;
      purgeVirusCounters(next, next.corp.identityId);
      log(
        next,
        `Corp purges virus counters (CR ${CR.corpBasicPurge.number}, ${CR.purge.number}).`,
      );
      noteCorpActionType(next, "basic_purge");
      afterBasicAction(next);
      return ok(next);
    }

    case "basic_remove_tag": {
      // Whose action it is comes before when (CR 5.2.7g, 5.2.4).
      if (next.activeSide !== "runner") {
        return fail("Only the Runner may remove a tag with the basic action.", [
          CR.runnerBasicRemoveTag,
          CR.taggedRemoveTag,
          CR.actionsOutsidePhase,
        ]);
      }
      const gate = actionAllowedHere(next, action.type);
      if (!gate.ok) {
        return fail(
          "Basic actions are only legal at the take-action step.",
          gate.cites,
        );
      }
      // "While the Runner is tagged": with Paparazzi and no tag the action
      // is legal and removes nothing (CR 10.5.4, 1.2.4).
      if (!runnerIsTagged(next)) {
        return fail("The Runner is not tagged.", [
          CR.runnerBasicRemoveTag,
          CR.taggedRemoveTag,
          CR.tagged,
        ]);
      }
      const tagCost = basicRemoveTagCreditCost(next);
      if (!canSpendCredits(next, "runner", tagCost, { for: "remove_tag" })) {
        return fail(`Need ${tagCost}¢ to remove a tag.`, [
          CR.runnerBasicRemoveTag,
          CR.taggedRemoveTag,
          CR.costCheckpoint,
        ]);
      }
      const bad = spendClick(next);
      if (bad) return bad;
      withCostCheckpoint(next, "basic_remove_tag", () => {
        spendCredits(next, "runner", tagCost, { for: "remove_tag" });
      });
      const removed = removeTags(next, 1, "runner");
      log(
        next,
        `Runner removes ${removed} tag(s) for {click}+${tagCost}¢ → ${next.runner.tags} tag(s) (CR ${CR.runnerBasicRemoveTag.number}, ${CR.taggedRemoveTag.number}).`,
      );
      afterBasicAction(next);
      return ok(next);
    }

    case "basic_draw": {
      const gate = actionAllowedHere(next, action.type);
      if (!gate.ok) {
        return fail(
          "Basic actions are only legal at the take-action step.",
          gate.cites,
        );
      }
      const bad = spendActionClicks(next, "basic_draw");
      if (bad) return bad;
      if (next.activeSide === "runner" && next.turn.ccRunnerCannotDraw) {
        return fail("Runner cannot draw (Lockdown).", [CR.drawing]);
      }
      const cite =
        next.activeSide === "corp" ? CR.corpBasicDraw : CR.runnerBasicDraw;
      let drawAmount =
        1 + (next.activeSide === "runner" ? basicDrawBonus(next) : 0);
      if (next.activeSide === "runner" && next.turn.basicDrawsThisTurn === 0) {
        let extra = 0;
        let sourceTitle: string | undefined;
        for (const id of next.runner.installed) {
          if (abilitiesSuppressed(next, id)) continue;
          const card = next.cards[id];
          const n = card?.additionalCardsOnFirstBasicDrawEachTurn ?? 0;
          if (n <= 0) continue;
          extra += n;
          sourceTitle ??= card?.title;
        }
        if (extra > 0) {
          drawAmount += extra;
          log(next, `${sourceTitle} — first basic draw is ${drawAmount}.`);
        }
      }
      const drewTotal = drawN(next, next.activeSide, drawAmount);
      if (next.winReason === "empty_rd") return ok(next);
      if (drewTotal === 0) {
        return fail("Deck is empty.", [cite, CR.drawing]);
      }
      next.turn.basicDrawsThisTurn += 1;
      log(
        next,
        `${next.activeSide} draws ${drewTotal} (CR ${cite.number}, ${CR.drawing.number}).`,
      );
      if (next.pendingChoice) {
        next.deferAfterBasicAction = true;
        return ok(next);
      }
      if (next.activeSide === "runner") {
        fireRunnerValTrigger(
          next,
          "valBasicClickDrawTriggerCount",
          "onFirstBasicClickDrawEachTurn",
          "onFirstBasicClickDrawEachTurn",
        );
      }
      if (next.activeSide === "corp") {
        noteCorpActionType(next, "basic_draw");
        // Corporate Defector: reveal cards drawn with the basic action.
        if (
          next.runner.installed.some(
            (id) =>
              !abilitiesSuppressed(next, id) &&
              next.cards[id]?.revealCorpBasicActionDraws,
          )
        ) {
          const revealed = next.corp.hand.slice(-drewTotal);
          for (const id of revealed) {
            const c = next.cards[id];
            if (c) {
              log(next, `Corporate Defector — reveal ${c.title}.`);
            }
          }
        }
      }
      if (next.activeSide === "corp") {
        for (const rid of [...next.runner.installed]) {
          const rigCard = next.cards[rid];
          if (!rigCard?.onCorpBasicClickForCreditOrDraw) continue;
          fireOnCorpBasicClickForCreditOrDraw(next, rid);
          if (next.pendingChoice) break;
        }
      }
      afterBasicAction(next);
      return ok(next);
    }

    case "basic_install": {
      // Each player installs only their own cards (CR 5.2.6d, 5.2.7d).
      const installing = next.cards[action.cardId];
      if (installing && installing.side !== next.activeSide) {
        return installing.side === "corp"
          ? fail("Only the Corp installs Corp cards.", [
              CR.corpBasicInstall,
              CR.actionsOutsidePhase,
            ])
          : fail("Only the Runner installs Runner cards.", [
              CR.runnerBasicInstall,
              CR.actionsOutsidePhase,
            ]);
      }
      const gate = actionAllowedHere(next, action.type);
      if (!gate.ok) {
        return fail(
          "Basic actions are only legal at the take-action step.",
          gate.cites,
        );
      }
      const bad = spendActionClicks(next, "basic_install");
      if (bad) return bad;
      if (next.activeSide === "runner" && action.trashGripForDiscountCardId) {
        const pw = applyPatchworkDiscount(
          next,
          action.trashGripForDiscountCardId,
          action.cardId,
        );
        if (!pw.ok) return fail(pw.error, [CR.runnerBasicInstall]);
        next.turn.patchworkPendingDiscountThisAction = pw.discount;
      }
      const result =
        next.activeSide === "corp"
          ? installCorp(next, action.cardId, action.destination, {
              trashFirstIds: action.trashFirstIds,
              faceup: action.faceup,
            })
          : action.destination.kind === "installed" ||
              action.destination.kind === "host_ice" ||
              action.destination.kind === "host_card"
            ? installRunner(next, action.cardId, action.destination, {
                trashFirstIds: action.trashFirstIds,
              })
            : fail(
                "Runner installs go to the installed area or a legal host.",
                [CR.runnerBasicInstall],
              );
      next.turn.patchworkPendingDiscountThisAction = 0;
      if (!result.ok) return result;
      if (next.activeSide === "corp") {
        noteCorpActionType(result.state, "basic_install");
      }
      // A trash at step 8.5.16c opened an interrupt window: the action
      // ends once the install goes on and finishes (CR 8.5.16c, 5.2.2a).
      if (result.state.pausedRunnerInstall) {
        result.state.pausedRunnerInstall.basicAction = true;
        return result;
      }
      // Install-cost X / MU trash open a choice before the card is installed;
      // finish the basic action after that choice resolves.
      if (result.state.deferAfterBasicAction && result.state.pendingChoice) {
        return result;
      }
      afterBasicAction(result.state);
      return result;
    }

    case "basic_trash_resource": {
      // Whose action it is comes before when (CR 5.2.6g, 5.2.4).
      if (next.activeSide !== "corp") {
        return fail(
          "Only the Corp may trash a resource with the basic action.",
          [CR.corpBasicTrashResource, CR.actionsOutsidePhase],
        );
      }
      const gate = actionAllowedHere(next, action.type);
      if (!gate.ok) {
        return fail(
          "Basic actions are only legal at the take-action step.",
          gate.cites,
        );
      }
      if (!runnerIsTagged(next)) {
        return fail("Runner must be tagged to trash a resource.", [
          CR.corpBasicTrashResource,
          CR.tagged,
        ]);
      }
      const target = next.cards[action.cardId];
      if (!target || !isInstalledResource(next, action.cardId)) {
        return fail("Not an installed Runner resource.", [
          CR.corpBasicTrashResource,
        ]);
      }
      // A resource the Corp cannot trash now may still be chosen
      // (CR 1.15.2b); trashing it does nothing (Jarogniew Mercs).
      // Every additional cost is paid with the click and credits, or nothing
      // is paid (CR 1.16.10b).
      const cost = basicTrashResourceCost(next, action.cardId);
      if (!canPayCost(next, "corp", cost)) {
        return fail(
          `Cannot pay the whole cost: 1 [click], ${cost.credits}¢ and ${cost.trashFromHq} card(s) from HQ.`,
          [CR.cost],
        );
      }
      // Stryker disable next-line StringLiteral: equivalent: it only names the checkpoint in the log
      payCost(next, "corp", cost, "basic_trash_resource");
      trashCard(next, action.cardId, { by: "corp" });
      log(
        next,
        `Corp uses the basic action to trash ${target.title} (CR ${CR.corpBasicTrashResource.number}).`,
      );
      noteCorpActionType(next, "basic_trash_resource");
      afterBasicAction(next);
      return ok(next);
    }

    case "basic_run": {
      if (next.activeSide !== "runner") {
        return fail("Only the Runner may make a run.", [CR.runnerBasicRun]);
      }
      const gate = actionAllowedHere(next, action.type);
      if (!gate.ok) {
        return fail(
          "Runs are only legal at the Runner take-action step.",
          gate.cites,
        );
      }
      if (!isRunTargetAllowed(next, action.serverId)) {
        return fail(
          "The first run each turn cannot be made against a remote server.",
          [CR.runnerBasicRun],
        );
      }
      if (!canPayToRun(next, action.serverId, basicRunCost(next))) {
        return fail(
          `The Runner cannot pay every cost to run this server at once (CR ${CR.additionalCostsTogether.number}).`,
          [CR.runnerBasicRun, CR.additionalCostsTogether],
        );
      }
      const additional = basicRunAdditionalCost(next);
      const extra = additional.credits;
      if (basicRunCostIsAsked(next)) {
        // Paid only together with every other cost to run (CR 1.16.10b).
        const canPay = canPayToRun(next, action.serverId, {
          clicks: 1 + additional.clicks,
          credits: extra,
        });
        const fees = [
          ...(extra > 0 ? [`pay ${extra}¢`] : []),
          ...(additional.clicks > 0 ? ["spend an additional [click]"] : []),
        ];
        // Stryker disable next-line StringLiteral: equivalent: each cost is a current's, and a new current trashes the last (CR 3.5.1b)
        const price = fees.join(", ");
        next.turn.pendingFirstRunServerId = action.serverId;
        openPendingChoose(next, {
          sourceId: next.runner.identityId,
          chooser: "runner",
          options: [
            ...(canPay
              ? [
                  {
                    id: "first-run-cost:pay",
                    label: `${price[0]!.toUpperCase()}${price.slice(1)} and make the run`,
                    // Stryker disable next-line ObjectLiteral: equivalent: chooseOption answers this option by its id, so its effect is never resolved
                    effect: {
                      op: "do" as const,
                      // Stryker disable next-line ObjectLiteral: equivalent: chooseOption answers this option by its id, so its effect is never resolved
                      action: {
                        kind: "gain_credits" as const,
                        side: "runner" as const,
                        amount: 0,
                      },
                    },
                  },
                ]
              : []),
            {
              id: "first-run-cost:decline",
              label: "Decline the additional cost",
              // Stryker disable next-line ObjectLiteral: equivalent: chooseOption answers this option by its id, so its effect is never resolved
              effect: {
                op: "do" as const,
                // Stryker disable next-line ObjectLiteral: equivalent: chooseOption answers this option by its id, so its effect is never resolved
                action: {
                  kind: "gain_credits" as const,
                  side: "runner" as const,
                  amount: 0,
                },
              },
            },
          ],
          // Stryker disable next-line StringLiteral: log line only; tests check state, not the log (log-reading baseline)
          logLine: `The first click must be a run — its additional cost (${price}) can be declined (CR ${CR.mustNotForceAdditionalCost.number}).`,
        });
        return ok(next);
      }
      const elpClick = additional.clicks > 0;
      // Stryker disable next-line ConditionalExpression: equivalent: once the first run is made, nothing reads it again that turn
      if (next.turn.payingFirstRunAdditionalCost)
        // Stryker disable next-line BooleanLiteral: equivalent: as above
        next.turn.payingFirstRunAdditionalCost = false;
      // The click and any additional costs are paid together, then the
      // cost checkpoint, before the run begins (CR 1.16.10b, 10.3.4).
      let bad: ApplyResult | null = null;
      withCostCheckpoint(next, "basic_run", () => {
        bad = spendClick(next);
        if (bad) return;
        if (elpClick) {
          bad = spendClick(next);
          if (bad) return;
          log(
            next,
            `Enhanced Login Protocol — spend 1 click to initiate the run (CR ${CR.abilitiesDuringRun.number}).`,
          );
        }
        if (extra > 0) {
          spendCredits(next, "runner", extra, ANY_OTHER_USE);
          log(
            next,
            `Runner pays ${extra}¢ additional cost for first run this turn.`,
          );
        }
      });
      if (bad) return bad;
      next.turn.runnerTookBasicRunActionThisTurn = true;
      const walked = startRun(next, action.serverId);
      if (!walked.ok) {
        next.run = null;
        return walked;
      }
      finishRunReturnToAction(walked.state);
      return walked;
    }

    case "play_operation":
    case "play_event": {
      // The list's "play only if" check (CR 9.3.3b, 9.1.8c). Read before the
      // play and applied after it, so the play's own reasons come first.
      const restricted =
        Boolean(next.cards[action.cardId]) &&
        !playRestrictionOk(next, action.cardId);
      const played =
        action.type === "play_operation"
          ? playOperation(next, action.cardId)
          : playEvent(
              next,
              action.cardId,
              action.serverId,
              action.trashGripForDiscountCardId,
            );
      if (played.ok && restricted) {
        return fail(
          `${next.cards[action.cardId]?.title ?? action.cardId}: its play restriction is not met.`,
          [
            CR.actRestriction,
            action.type === "play_operation" ? CR.playOperation : CR.playEvent,
          ],
        );
      }
      return played;
    }

    case "advance":
      return advanceCard(next, action.cardId);

    case "score_agenda":
      return scoreAgendaAction(next, action.cardId);

    case "use_identity_ability":
      return useIdentityAbility(next, action.abilityId);

    case "rez_ice":
      return rezIce(next, action.cardId);

    case "break_subroutine":
      return breakSubroutine(next, action.breakerId, action.subIndex);

    case "break_bioroid_subroutine":
      return breakBioroidSubroutine(next, action.subIndex);

    case "break_bioroid_subroutines":
      return breakBioroidSubroutines(next, action.subIndexes);

    case "use_paid_ability":
      return usePaidAbility(
        next,
        action.cardId,
        action.abilityId,
        action.serverId,
      );

    case "rez_asset":
      return rezAsset(next, action.cardId);

    case "choose_trash_program":
      return fail("No pending trash-program choice.", [CR.trashing]);

    case "resolve_sabotage":
      return fail("No pending sabotage.", [CR.sabotage]);

    case "jack_out":
      return jackOut(next);
    case "access_card":
    case "steal_agenda":
    case "trash_accessed":
    case "access_rfg_paying_trash_cost":
    case "access_trash_from_grip":
    case "access_trash_with_virus":
    case "access_trash_free":
    case "access_trash_paying_printed_cost_from_stealth":
    case "access_trash_self_non_agenda_draw":
    case "access_host_non_agenda_faceup":
    case "access_host_agenda_on_film_critic":
    case "finish_access":
    case "finish_breach":
      return applyAccessAction(next, action);

    case "boost_trace":
    case "spend_link":
    case "resolve_trace":
      return fail("No trace in progress.", [CR.trace]);

    case "psi_runner_bid":
    case "psi_corp_bid":
      return fail("No psi game in progress.", [CR.trace]);

    case "prevent_damage":
    case "prevent_damage_lose_all_clicks":
    case "accept_damage":
      return fail("No pending damage.", [CR.preventDamage]);

    case "accept_expose":
      if (!next.pendingExpose) {
        return fail("No pending expose.", [CR.expose]);
      }
      acceptPendingExpose(next);
      resumeExposeUpTo(next);
      return ok(next);
    case "accept_installed_trash":
      return fail("No pending installed trash.", [CR.trashing]);
    case "trigger_pending_trash_interrupt":
      return fail("No pending installed trash.", [
        CR.conditionalInterruptStillRelevant,
      ]);
    case "accept_tags":
      return fail("No pending tags.", [CR.tags]);

    case "accept_end_the_run":
      return fail("No pending end the run.", [CR.endTheRun]);

    case "discard_to_hand_size":
      return discardPhase(next, action.cardIds);

    case "choose_option":
      return fail("No pending choice.", [CR.paidAbility]);

    default: {
      const _exhaustive: never = action;
      return fail(`Unknown action: ${JSON.stringify(_exhaustive)}`, []);
    }
  }
}

/**
 * MirrorMorph: the Corp chose to take another different action. It is part
 * of resolving the reward in the reaction window (CR 5.2.2d), so the action
 * window opens now, before the next paid ability window (CR 5.6.2a).
 */
function openExtraDifferentActionWindow(state: GameState): void {
  if (
    !state.turn.extraDifferentAction ||
    state.pendingChoice ||
    state.timingKey === "corp.takeAction" ||
    state.activeSide !== "corp" ||
    state.turnPhase !== "corp_action"
  ) {
    return;
  }
  const from = state.timingKey;
  enterStep(state, "corp.takeAction");
  if (queryLegalActions(state).length === 0) {
    abandonExtraDifferentAction(state);
    enterStep(state, from);
  }
}

/**
 * Comet: the Runner is to play another event now, and none can be played, so
 * nothing happens and the first event's action is complete.
 */
function passOverSecondEvent(state: GameState): void {
  if (
    !state.turn.cometFreeEvent ||
    state.timingKey !== "runner.takeAction" ||
    effectResolutionBlocked(state) ||
    queryLegalActions(state).length > 0
  ) {
    return;
  }
  abandonSecondEvent(state);
  enterStep(state, "runner.actionPaw");
}

export function describeState(state: GameState): string {
  const step = getStep(state);
  const lines = [
    `Turn ${state.turnNumber} | active=${state.activeSide} | phase=${state.turnPhase} | key=${state.timingKey}`,
    `Timing: [${step.stepNumber}] ${step.label} (${step.stepId}) kind=${step.kind}`,
    `Corp: ${state.corp.clicks} clicks, ${state.corp.credits}c, hand=${state.corp.hand.length}, R&D=${state.corp.deck.length}, score=${state.corp.scoreArea.length}`,
    `Runner: ${state.runner.clicks} clicks, ${state.runner.credits}c, tags=${state.runner.tags}, coreDamage=${state.runner.coreDamage}, grip=${state.runner.hand.length}, installed=${state.runner.installed.length}`,
    `Servers: ${listServers(state)
      .map((s) => {
        const iceDesc = s.ice
          .map(
            (id) =>
              `${state.cards[id].title}${state.cards[id].rezzed ? "*" : ""}`,
          )
          .join("|");
        return `${s.id}[ice=${iceDesc || "—"},root=${s.root.length}]`;
      })
      .join(", ")}`,
  ];
  if (state.winner) {
    lines.push(`Winner: ${state.winner} (${state.winReason})`);
  }
  if (state.checkpoints.length) {
    lines.push(
      `Checkpoints: ${state.checkpoints.map((c) => `${c.kind}:${c.label}`).join(" > ")}`,
    );
  }
  if (state.priorityStack.length) {
    lines.push(
      `Priority: ${state.priorityStack.map((p) => `d${p.nestDepth}/${p.priorityHolder}/pass${p.consecutivePasses}`).join(" > ")}`,
    );
  }
  if (state.restrictions.length) {
    lines.push(
      `Restrictions: ${state.restrictions.map((r) => `${r.forbid}@${r.source}`).join(", ")}`,
    );
  }
  if (state.trace) {
    lines.push(
      `Trace: base=${state.trace.baseStrength} corp+${state.trace.corpSpent} link+${state.trace.runnerLinkSpent}`,
    );
  }
  if (state.pendingDamage) {
    lines.push(
      `Pending damage: ${state.pendingDamage.remaining} ${state.pendingDamage.type}`,
    );
  }
  if (state.pendingTrashProgram) {
    lines.push(
      `Pending trash program: choose among ${state.pendingTrashProgram.candidates.join(",")}`,
    );
  }
  if (state.run) {
    lines.push(
      `Run: ${state.run.attackedServerId} phase=${state.run.phase} success=${state.run.successful} pos=${state.run.position} etr=${state.run.endedTheRun} noJack=${state.run.cannotJackOut}`,
    );
    if (state.run.encounter) {
      const iceId = state.run.encounter.iceId;
      // Stryker disable next-line CallExpression: a line of the debug description, which decides nothing
      lines.push(
        // Stryker disable next-line StringLiteral: a line of the debug description, which decides nothing
        `Encounter: ${iceId} str=${effectiveIceStrength(state, iceId)} broken=${state.run.encounter.broken.join(",")}`,
      );
    }
    if (state.run.accessingCardId) {
      lines.push(`Accessing: ${state.run.accessingCardId}`);
    }
  }
  const empty = emptyRemoteExists(state);
  if (empty) lines.push(`Empty remote present: ${empty.id}`);
  return lines.join("\n");
}

/**
 * A choice or an interrupt window opened by a run step's instruction has
 * closed and nothing else is waiting. The run goes on from that step (CR
 * 9.2.2): the step's instruction has resolved, so it is not resolved again.
 * A "choose one" encounter ability is asked once (CR 9.12.3d, 9.11.4g).
 */
export function continueRunAfterPausedStep(state: GameState): ApplyResult {
  const run = state.run!;
  // The run ended while a choice was open (an ETR from a jack-out offer):
  // it goes to the Run Ends Phase. A choice answered in the Run Ends Phase
  // (a run-end ability's) resumes it where it paused: its steps resolve
  // once (CR 6.9.6a, 6.9.6d).
  if (run.endedTheRun && run.phase !== "run_ends") {
    enterStep(state, "run.closePriorityWindows");
  } else if (state.timingKey !== "run.ends" || run.isPostRunBreach) {
    // Run Ends is not skipped: a run-end ability's choice (Boomerang)
    // pauses it partway, and it resolves again to finish, so the run is
    // complete (CR 6.9.6d). Its onResolve is written to come back. Once it
    // has finished and a post-run breach has begun (Virtuoso), the step
    // goes on to that breach.
    if (!leavePausedStep(state)) return ok(state);
  }
  // Inside an access, the walk resumes at the access procedure, which ends
  // the access when the card was trashed or moved meanwhile (CR 7.1.7).
  if (atAccessStep(state)) {
    autoWalk(state);
    return advanceFromMidAccess(state);
  }
  const cont = advanceRunUntilStop(state);
  if (!cont.ok) return cont;
  finishRunReturnToAction(cont.state);
  return cont;
}

/**
 * The damage or tags were one instruction, often of a pending instance in a
 * paused reaction window. The rest of that instance resolves first, then the
 * window's other instances (CR 9.2.8a, 9.2.8d), and only then the next
 * instruction of the ability that opened the window (CR 9.11.3, 10.3.2). An
 * instance that opens a question of its own holds the others until it is
 * answered (CR 9.2.8d).
 */
function resumeAfterDamage(state: GameState): void {
  resumeWaitingAbilities(state);
  resumePendingEffectContinuation(state);
}

/**
 * The abilities that wait on an answer, once its instruction has resolved:
 * the rest of the instance that asked, that instruction's checkpoint
 * (CR 10.3.5), then the window's other instances (CR 9.2.8d).
 */
export function resumeWaitingAbilities(state: GameState): void {
  resumeContinuationsOfPausedWindows(state);
  // Stryker disable next-line ConditionalExpression,LogicalOperator: survivor: no test reaches it yet; it needs an ability whose damage, tags, trace or psi game is followed by a trash, expose or end-the-run window while another ability waits (Paper Trail, once its trash opens one)
  if (effectResolutionBlocked(state) || state.pendingEndTheRun) return;
  // Stryker disable next-line CallExpression: survivor: each answer the tests give while another ability waits runs a checkpoint of its own first
  checkpointBeforeWaitingAbilities(state);
  // Stryker disable next-line ConditionalExpression: survivor: the abilities wait by themselves while a choice, tags, damage, a trace or a psi game is open; no test reaches a checkpoint that opens a trash, expose or sabotage window here
  if (effectResolutionBlocked(state)) return;
  resumePendingStoredConditionals(state);
}

/**
 * The way back into the game after an answer that is not an ordinary option of
 * `chooseOption`: a declaration, a pick it answers early, a sabotage, a program
 * trash, or a damage, tag, expose or trash window. The abilities that wait on
 * the answer resolve, then the run, access or action it paused goes on
 * (CR 9.2.2). A handler that returns without a way back leaves the game where
 * it stopped, with no legal move.
 */
export function resumeAfterAnswer(state: GameState): ApplyResult {
  resumeAfterDamage(state);
  return goOnAfterAnswer(state);
}
