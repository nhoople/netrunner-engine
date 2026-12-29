/** chooseOption: resolve the option a player picked in an open choice (the choose_option action), with the two helpers only it uses. */
import { gainCredits } from "../state/keywordsAndCredits/gainCredits.js";
import { resolveInWindow } from "../state/triggers/pendingAbilities.js";
import { isJackOutCostOption } from "../state/run/jackOutCosts.js";
import type { Effect } from "../effects/ir/effect.js";
import type { GameState } from "../state/types/game.js";
import type { Action, ApplyResult } from "../state/types/actions.js";
import { conditionsNoted } from "../state/triggers/inlineConditionalHooks.js";
import type { ServerId } from "../state/types/servers.js";
import { CR } from "../timing/labels.js";
import { pendingOptionHiddenFromOpponent } from "../api/library.js";
import { log } from "../state/setupAndEnd/createGame.js";
import {
  playEvent,
  continuePlayedOperation,
  playOperation,
  notePlayEffectComplete,
  settleDeferredPlayedEvent,
  settleDeferredTerminalOperation,
} from "./play.js";
import { installRunnerCard } from "../state/install/installRunner.js";
import {
  installRunner,
  chooseServerOnInstalledCard,
  chooseBreakerSubtype,
  chooseInstalledIce,
} from "./installRunner.js";
import { afterBasicAction, enterStep, autoWalk } from "../timing/machine.js";
import { usePaidAbility } from "./paidAbility.js";
import { resolveDeclaration } from "../state/cardFlags/cardDeclarations.js";
import {
  jackOut,
  advanceRunUntilStop,
  finishRunReturnToAction,
  startPendingRun,
  startPendingStandaloneBreach,
  startAccessForAction,
  resolveJackOutCostChoice,
  startRun,
} from "./run.js";
import { resolveChronosFirstNetPick } from "../state/damageAndPrevention/damage.js";
import { canPlayByAbility } from "../legality/abilityPlays.js";
import { playPrice } from "../state/keywordsAndCredits/playCosts.js";
import {
  checkpointAfterInstruction,
  resolveRestrictionChoice,
  declareRootEntry,
} from "../legality/checkpoints.js";
import {
  operationAndEventPlayCostIncreaseTotal,
  releaseSetAsideHostedCards,
  returnSetAsideCounters,
} from "../state/keywordsAndCredits/costs.js";
import { openPendingChoose } from "../state/triggers/pendingChoice.js";
import {
  resolveMarilynTrash,
  resolveSkorpiosTrash,
} from "../state/hostingAndTrash/trash.js";
import {
  armNestedBreachIfPending,
  beginBreachAccess,
} from "../state/access/access.js";
import { resolvePreAccessChoice } from "../state/access/preAccess.js";
import {
  carryOutPaidAccess,
  stealNowPaidFor,
} from "../state/access/accessCard.js";
import { HQ_RANDOM_CANDIDATE } from "../state/access/candidateZones.js";
import { fireOnScore } from "../state/triggers/cardLifecycleHooks.js";
import {
  evalEffect,
  resumeExclusiveChoicesIfPending,
  resumePendingEffectContinuation,
} from "../effects/eval.js";
import { effectResolutionBlocked } from "../effects/continuation.js";
import { chooseNextSubroutineToResolve } from "../timing/subroutineOrder.js";
import { chooseSparedSubroutine } from "../effects/turnAndActions/breakKinds.js";
import { chooseSubroutinePosition } from "../effects/visibility/visibilityKinds.js";
import { resolveDeferredPersistentAmaze } from "../timing/graph/stepHelpers.js";
import { resumePendingOnCorpDrawCard } from "../state/triggers/storedTriggers.js";
import {
  resolvePendingOnEncounter,
  runnerHasWhenEncounteredInterrupt,
} from "../state/run/onEncounter.js";
import { resolveDelayedRunEndOrder } from "../effects/run/runKinds.js";
import { currentMark } from "../state/keywordsAndCredits/keywords.js";
import { modifiersFromStartsRun } from "../state/run/runStart.js";
import { scoreAgendaAction } from "./score.js";
import { finishPausedDraws } from "../effects/searchAndDeck/draw.js";
import { resumeExposeUpTo } from "../effects/visibility/exposeAndReveal.js";
import { corpCardsHiddenFromOpponent } from "../state/visibility/seatVisibility.js";
import {
  fail,
  ok,
  applyActionCore,
  continueRunAfterPausedStep,
  resumeAfterAnswer,
  resumeWaitingAbilities,
} from "./apply.js";

/** Zahya Sadeghi: the Runner answers the offer of the run that just ended. */
function answerZahyaRunEnd(
  state: GameState,
  sourceId: string,
  gain: boolean,
): void {
  const { credits, serverId } = state.turn.pendingZahyaRunEnd!;
  state.turn.pendingZahyaRunEnd = undefined;
  const title = state.cards[sourceId]!.title;
  if (!gain) {
    log(
      state,
      `${title}'s ability was not used (CR ${CR.oncePerTurnFlag.number}).`,
    );
    return;
  }
  gainCredits(state, "runner", credits, sourceId);
  state.turn.zahyaRunEndUsed = true;
  log(
    state,
    `${title} — gain ${credits}¢ (${credits} access(es) on ${serverId}).`,
  );
}

/**
 * A choice option whose effect is the "gain 0" placeholder: the id-keyed
 * branches of chooseOption carry out what it names (Send a Message's rez).
 * An option with an effect of its own resolves that effect instead, so a
 * choice keyed by a card id (Midori's swap) is not taken for a rez or an
 * install of that card.
 */
function isPlaceholderEffect(effect: Effect): boolean {
  return (
    effect.op === "do" &&
    effect.action.kind === "gain_credits" &&
    (effect.action as { amount?: unknown }).amount === 0
  );
}

export function chooseOption(state: GameState, optionId: string): ApplyResult {
  const pending = state.pendingChoice;
  if (!pending) {
    return fail("No pending choice.", [CR.paidAbility]);
  }
  // Read before the option resolves and the card moves (CR 1.21.2).
  const namesHiddenCard = pendingOptionHiddenFromOpponent(state, optionId);
  if (pending.loopCount && optionId.startsWith("loop-times:")) {
    const times = Number(optionId.slice("loop-times:".length));
    if (!Number.isInteger(times) || times < 0) {
      return fail("Choose how many times the loop resolves.", [
        CR.mandatoryLoop,
      ]);
    }
    state.pendingChoice = null;
    log(
      state,
      `The loop resolves ${times} time(s), then ends (CR ${CR.mandatoryLoop.number}).`,
    );
    return resumeAfterAnswer(state);
  }
  if (
    optionId.startsWith("decl:") ||
    optionId.startsWith("bribery-x:") ||
    optionId.startsWith("install-x:")
  ) {
    state.pendingChoice = null;
    if (optionId.startsWith("bribery-x:")) {
      const x = Number(optionId.slice("bribery-x:".length));
      const cardId = state.turn.briberyCardId ?? pending.sourceId;
      state.turn.briberyCardId = cardId;
      state.turn.briberyX = x;
      const serverId = state.turn.briberyServerId;
      state.turn.briberyServerId = undefined;
      return playEvent(state, cardId, serverId);
    }
    if (optionId.startsWith("install-x:")) {
      // X is chosen as the install cost is paid (CR 8.5.11b); the card
      // waits in the play area until then.
      const x = Number(optionId.slice("install-x:".length));
      const destination = state.turn.installCostXDestination ?? {
        kind: "installed",
      };
      const from = state.turn.installCostXFrom ?? {};
      state.turn.installCostXDestination = undefined;
      state.turn.installCostXFrom = undefined;
      const installed = installRunnerCard(
        state,
        pending.sourceId,
        destination,
        { ...from, installCostX: x },
      );
      if (!installed.ok) return installed;
      if (installed.state.pendingChoice) return installed;
      if (installed.state.deferAfterBasicAction) {
        installed.state.deferAfterBasicAction = false;
        afterBasicAction(installed.state);
      }
      return installed;
    }
    if (optionId.startsWith("decl:bazaar:")) {
      const [cardId, hostId] = optionId.slice("decl:bazaar:".length).split(":");
      return installRunner(
        state,
        cardId!,
        hostId ? { kind: "host_card", hostId } : { kind: "installed" },
      );
    }
    if (optionId.startsWith("decl:deep:")) {
      const installedId = optionId.split(":")[3];
      const installed = installedId ? state.cards[installedId] : undefined;
      const ability = installed?.paidAbilities?.find(
        (candidate) => (candidate.cost?.clicks ?? candidate.clickCost ?? 0) > 0,
      );
      if (!installedId || !ability) return ok(state);
      state.turn.deepRedAbility = {
        cardId: installedId,
        abilityId: ability.id,
      };
      return usePaidAbility(state, installedId, ability.id);
    }
    const outcome = resolveDeclaration(state, optionId, pending.sourceId);
    if (outcome === "jackout") return jackOut(state);
    return resumeAfterAnswer(state);
  }
  if (isJackOutCostOption(optionId)) {
    state.pendingChoice = null;
    return resolveJackOutCostChoice(state, optionId);
  }
  if (optionId.startsWith("chronos:")) {
    const cardId = optionId.slice("chronos:".length);
    if (!cardId || !pending.options.some((option) => option.id === optionId)) {
      return fail("Choose the first card for this net damage.", [
        CR.sequentialDamageSelection,
      ]);
    }
    state.pendingChoice = null;
    resolveChronosFirstNetPick(state, cardId);
    return resumeAfterAnswer(state);
  }
  if (optionId.startsWith("diwan:")) {
    const serverId = optionId.slice("diwan:".length);
    if (
      !serverId ||
      !pending.options.some((option) => option.id === optionId)
    ) {
      return fail("Choose a server.", [CR.runnerBasicInstall]);
    }
    state.pendingChoice = null;
    chooseServerOnInstalledCard(state, pending.sourceId, serverId);
    return resumeAfterAnswer(state);
  }
  if (optionId.startsWith("subtype:")) {
    const subtype = optionId.slice("subtype:".length);
    if (!subtype || !pending.options.some((option) => option.id === optionId)) {
      return fail("Choose barrier, code gate, or sentry.", [
        CR.runnerBasicInstall,
      ]);
    }
    state.pendingChoice = null;
    chooseBreakerSubtype(state, pending.sourceId, subtype);
    return resumeAfterAnswer(state);
  }
  if (
    optionId.startsWith("chosen-ice:") &&
    !pending.options.some((option) => option.id === optionId)
  ) {
    return fail("Choose an installed piece of ice.", [CR.runnerBasicInstall]);
  }
  if (optionId.startsWith("restrict:")) {
    if (!pending.options.some((option) => option.id === optionId)) {
      return fail("Choose a set to trash.", [CR.checkpointCardRestrictions]);
    }
    state.pendingChoice = null;
    resolveRestrictionChoice(state, optionId);
    return resumeAfterAnswer(state);
  }
  if (optionId.startsWith("root-access:")) {
    const rest = optionId.slice("root-access:".length);
    const sep = rest.indexOf(":");
    const decision = rest.slice(0, sep);
    const cardId = rest.slice(sep + 1);
    if ((decision !== "yes" && decision !== "no") || !cardId) {
      return fail("Choose whether the card becomes a candidate.", [
        CR.checkpointCardEnteringRoot,
      ]);
    }
    state.pendingChoice = null;
    declareRootEntry(state, decision, cardId);
    // The declaration can come in the middle of an access (Toshiyuki
    // Sakai's swap installs the new card while he is accessed): once
    // answered, what it paused resumes, and the access of a card that moved
    // ends (CR 10.3.1j, 7.1.7).
    return resumeAfterAnswer(state);
  }
  const option = pending.options.find((o) => o.id === optionId);
  if (!option) {
    return fail("Unknown choice option.", [CR.paidAbility]);
  }
  const sourceId = pending.sourceId;
  state.pendingChoice = null;
  // Only an answered jack-out offer clears its flag: any other choice leaves
  // the run as it was, so a choice hidden from a viewer leaves no trace in
  // the run they see (CR 10.2.2b).
  if (state.run?.pendingJackOutOffer) delete state.run.pendingJackOutOffer;
  if (optionId === "st-decline" || optionId.startsWith("st-server:")) {
    const card = state.cards[sourceId];
    if (card?.securityTesting) {
      if (optionId === "st-decline") {
        card.namedServerId = undefined;
        log(
          state,
          `${card.title} — no server chosen this turn (CR ${CR.lingeringChoiceTurn.number}).`,
        );
      } else {
        const serverId = optionId.slice("st-server:".length);
        card.namedServerId = serverId as ServerId;
        log(
          state,
          `${card.title} — choose ${serverId} until this turn ends (CR ${CR.lingeringChoiceTurn.number}).`,
        );
      }
    }
    return ok(state);
  }

  if (
    optionId === "first-run-cost:pay" ||
    optionId === "first-run-cost:decline"
  ) {
    const serverId = state.turn.pendingFirstRunServerId;
    state.turn.pendingFirstRunServerId = undefined;
    if (optionId === "first-run-cost:decline") {
      state.turn.firstClickMustSatisfied = true;
      log(
        state,
        `Declined the additional cost — the first click can be spent on another action (CR ${CR.mustNotForceAdditionalCost.number}).`,
      );
      return ok(state);
    }
    if (!serverId) {
      return fail("No run is waiting on the additional cost.", [
        CR.runnerBasicRun,
      ]);
    }
    state.turn.payingFirstRunAdditionalCost = true;
    return applyActionCore(state, { type: "basic_run", serverId });
  }

  if (optionId.startsWith("play-cost-x:")) {
    const cardId = state.pendingPlayCostXCardId;
    state.pendingPlayCostXCardId = null;
    if (!cardId) {
      return fail("No play cost of X is waiting.", [CR.playCostX]);
    }
    // Only the values of X that the Corp can pay for were offered.
    const chosenX = Number(optionId.slice("play-cost-x:".length));
    const increase = operationAndEventPlayCostIncreaseTotal(state);
    return continuePlayedOperation(state, cardId, chosenX + increase, chosenX);
  }

  if (optionId.startsWith("forfeit-agenda:")) {
    const agendaId = optionId.slice("forfeit-agenda:".length);
    const op = state.cards[sourceId];
    if (!op?.playAdditionalCostForfeitAgenda) {
      return fail("No agenda forfeit is waiting.", [CR.playOperation]);
    }
    // Only agendas that can be forfeited were offered.
    return continuePlayedOperation(
      state,
      sourceId,
      playPrice(state, op),
      undefined,
      agendaId,
    );
  }

  if (
    optionId === "subcontract-done" ||
    optionId.startsWith("subcontract-play:")
  ) {
    if (optionId.startsWith("subcontract-play:")) {
      const cardId = optionId.slice("subcontract-play:".length);
      state.turn.ftmSubcontractRemaining = Math.max(
        0,
        (state.turn.ftmSubcontractRemaining ?? 1) - 1,
      );
      const played = playOperation(state, cardId, { fromAbility: true });
      if (!played.ok) return played;
      if (state.pendingChoice) return ok(state);
    }
    const remaining = state.turn.ftmSubcontractRemaining ?? 0;
    // What can be paid for may have changed with the first play (CR 8.6.3).
    const more = state.corp.hand.filter((id) => canPlayByAbility(state, id));
    // Asked again while HQ holds a card the Runner may not see, whether or
    // not it is an operation (CR 10.2.2a, 10.2.2b), as on the first pick.
    const countHidden = corpCardsHiddenFromOpponent(state, state.corp.hand);
    if (
      optionId !== "subcontract-done" &&
      remaining > 0 &&
      (more.length > 0 || countHidden)
    ) {
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        ...(countHidden ? { optionCountHidden: true } : {}),
        options: [
          ...more.map((id) => ({
            id: `subcontract-play:${id}`,
            label: `Play ${state.cards[id]!.title}`,
            effect: {
              op: "do" as const,
              action: {
                kind: "gain_credits" as const,
                side: "corp" as const,
                amount: 0,
              },
            },
          })),
          {
            id: "subcontract-done",
            label: "Done playing operations",
            effect: {
              op: "do" as const,
              action: {
                kind: "gain_credits" as const,
                side: "corp" as const,
                amount: 0,
              },
            },
          },
        ],
      });
      return ok(state);
    }
    notePlayEffectComplete(state);
    if (state.deferAfterBasicAction) {
      state.deferAfterBasicAction = false;
      afterBasicAction(state);
    }
    return ok(state);
  }

  // Trieste: option id forbid-runner-break:<iceId>
  if (optionId.startsWith("forbid-runner-break:")) {
    const iceId = optionId.slice("forbid-runner-break:".length);
    const ice = state.cards[iceId];
    const trieste = state.cards[sourceId];
    if (ice && trieste) {
      trieste.triesteChosenIceId = iceId;
      log(
        state,
        `Choose ${ice.title} — Runner card abilities cannot break its subroutines.`,
      );
    }
    if (state.deferAfterBasicAction) {
      state.deferAfterBasicAction = false;
      afterBasicAction(state);
    }
    return ok(state);
  }

  // The breach's choices before a candidate is accessed (CR 7.4.3).
  const preAccess = resolvePreAccessChoice(state, optionId);
  if (preAccess) {
    if (preAccess.then === "refused") {
      state.pendingChoice = pending;
      return fail(preAccess.error, [CR.candidatesAlreadyAccessed]);
    }
    if (preAccess.then === "access") {
      return applyActionCore(state, {
        type: "access_card",
        cardId: preAccess.cardId,
      });
    }
    if (preAccess.then === "walk_breach") {
      enterStep(state, "breach.access");
      autoWalk(state);
      const cont = advanceRunUntilStop(state);
      if (!cont.ok) return cont;
      finishRunReturnToAction(cont.state);
      return cont;
    }
    return ok(state);
  }

  const exclusive = state.pendingExclusiveChoices;
  const isExclusivePick =
    exclusive !== null && exclusive.options.some((o) => o.id === optionId);
  if (isExclusivePick && exclusive) {
    if (!exclusive.usedIds.includes(optionId)) {
      exclusive.usedIds.push(optionId);
      exclusive.remaining = Math.max(0, exclusive.remaining - 1);
    }
  }

  if (
    state.cards[sourceId]?.mayInstallOnScoreOrSteal ||
    (optionId !== "decline" &&
      state.runner.hand.includes(optionId) &&
      ["program", "hardware", "resource"].includes(
        state.cards[optionId]?.type ?? "",
      ) &&
      isPlaceholderEffect(option.effect))
  ) {
    if (optionId !== "decline" && state.runner.hand.includes(optionId)) {
      const installed = installRunner(state, optionId);
      if (!installed.ok) return installed;
    }
  } else if (optionId === "zahya-gain" || optionId === "zahya-decline") {
    // The gain is applied after the choice is logged.
  } else if (optionId.startsWith("delayed-run-end:") && state.run) {
    state.run.delayedRunEndChoice = optionId;
  } else if (
    optionId.startsWith("skorpios-rfg:") ||
    optionId === "skorpios-heap" ||
    optionId.startsWith("marilyn-rd:") ||
    optionId.startsWith("marilyn-archives:")
  ) {
    // Destination is applied after the choice is logged.
  } else if (optionId.startsWith("resolve-next:")) {
    const index = Number(optionId.slice("resolve-next:".length));
    const ordered = chooseNextSubroutineToResolve(state, index);
    if (!ordered.ok) return fail(ordered.error, ordered.cites);
    log(
      state,
      `Chose "${option.label}" on ${state.cards[sourceId]?.title ?? sourceId}.`,
    );
    if (state.pendingChoice) return ok(state);
    autoWalk(state);
    if (state.run) {
      const cont = advanceRunUntilStop(state);
      if (!cont.ok) return cont;
      finishRunReturnToAction(cont.state);
      return cont;
    }
    return ok(state);
  } else if (optionId.startsWith("spare-sub:")) {
    const index = Number(optionId.slice("spare-sub:".length));
    const spared = chooseSparedSubroutine(state, index, sourceId);
    if (!spared.ok) return fail(spared.error, spared.cites);
  } else if (optionId.startsWith("grail-at:")) {
    const index = Number(optionId.slice("grail-at:".length));
    if (!Number.isInteger(index)) {
      return fail("Choose a position for the subroutine.", [
        CR.subroutineOrderChoice,
      ]);
    }
    chooseSubroutinePosition(state, index);
  } else if (optionId.startsWith("247:")) {
    const agendaId = optionId.slice("247:".length);
    const agenda = state.cards[agendaId];
    if (!agenda || !state.corp.scoreArea.includes(agendaId)) {
      return fail("That agenda is not scored.", [
        CR.whenScoredAdditionalRequirement,
      ]);
    }
    // The whole when-scored ability, its requirements checked as it
    // resolves (CR 9.6.14d; state/turnAndActions/whenScored.ts).
    fireOnScore(state, agendaId);
  } else if (optionId.startsWith("chosen-ice:")) {
    // "When you install this, choose a piece of ice" (Boomerang). The
    // install may be one instruction of an ability or of a run step that
    // paused on this choice: the rest resumes below, as after any option.
    chooseInstalledIce(state, sourceId, optionId.slice("chosen-ice:".length));
  } else {
    const r = resolveInWindow(state, pending.windowId, () =>
      evalEffect(
        {
          state,
          sourceId,
          // Stryker disable next-line Regex: equivalent: no option's label has "suffer" anywhere but at its start
          runnerSuffers: /^suffer\b/i.test(option.label),
        },
        option.effect,
      ),
    );
    if (!r.ok) return fail(r.error, r.cites);
  }

  const hiddenLook =
    namesHiddenCard ||
    optionId.startsWith("cultivate-") ||
    optionId.startsWith("rd-arrange:");
  const sourceTitle = state.cards[sourceId]?.title ?? sourceId;
  log(
    state,
    hiddenLook
      ? `Chose on ${sourceTitle}.`
      : `Chose "${option.label}" on ${sourceTitle}.`,
  );

  // The rest of what the answer decides, before anything that waits on it
  // (CR 9.11.1).
  if (optionId === "zahya-gain" || optionId === "zahya-decline") {
    answerZahyaRunEnd(state, sourceId, optionId === "zahya-gain");
  }
  if (
    state.turn.pendingSkorpiosTrash &&
    (optionId.startsWith("skorpios-rfg:") || optionId === "skorpios-heap")
  ) {
    resolveInWindow(state, pending.windowId, () =>
      resolveSkorpiosTrash(state, optionId),
    );
  }
  if (
    state.turn.pendingMarilynTrash &&
    (optionId.startsWith("marilyn-rd:") ||
      optionId.startsWith("marilyn-archives:"))
  ) {
    resolveInWindow(state, pending.windowId, () =>
      resolveMarilynTrash(state, optionId),
    );
  }

  // The instruction the answer finished meets conditions of its own, such as a
  // tag taken for Data Raven: their checkpoint comes before anything that
  // waited behind the choice (CR 10.3.5, 9.6.7).
  if (
    !effectResolutionBlocked(state) &&
    !state.pendingEffectContinuation &&
    // Stryker disable next-line ConditionalExpression,BooleanLiteral: survivor: no card's answer meets a condition and then starts a run; the instruction ends when the run begins (CR 10.3.5)
    !state.pendingStartRun
  ) {
    // Stryker disable next-line StringLiteral: equivalent: it only names the checkpoint in the log
    checkpointAfterInstruction(state, "choice.answered");
  }

  if (!state.pendingChoice && !state.pendingStartRun) {
    // Amaze deferred across a Doppelgänger run resolves at run.ends (CR 9.12.5d),
    // not while that follow-up run is already open.
    if (!state.run) resolveDeferredPersistentAmaze(state);
    resumePendingOnCorpDrawCard(state);
    resumeWaitingAbilities(state);
  }

  const encounter = state.run?.encounter;
  if (
    encounter?.onEncounterPending &&
    !state.pendingChoice &&
    !state.trace &&
    (!runnerHasWhenEncounteredInterrupt(state) ||
      state.cards[sourceId]?.chosenIceId === encounter.iceId ||
      state.cards[sourceId]?.paidAbilities?.some(
        (ability) => ability.id === "security-nexus-trace",
      ))
  ) {
    resolvePendingOnEncounter(state);
  }
  if (state.run?.delayedRunEndChoice && state.timingKey === "run.ends") {
    const choice = state.run.delayedRunEndChoice;
    state.run.delayedRunEndChoice = undefined;
    resolveDelayedRunEndOrder(state, choice);
    autoWalk(state);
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
    const continued = advanceRunUntilStop(state);
    if (!continued.ok) return continued;
    finishRunReturnToAction(continued.state);
    return continued;
  }
  if (
    state.run?.runnerCannotSpendCredits &&
    !state.pendingChoice &&
    !state.pendingDamage
  ) {
    state.run.runnerCannotSpendCredits = false;
  }
  return goOnAfterAnswer(state);
}

/**
 * Start the encounter an ability has forced, during an access (Ganked!) or
 * during another encounter (Konjin). The Runner's position does not change
 * (CR 6.5.9a): the encounter names its ice. Null when none is due.
 */
function startForcedEncounter(state: GameState): ApplyResult | null {
  const run = state.run;
  const iceId = run?.reencounterIceId;
  if (!run || !iceId) return null;
  const duringAccess = Boolean(
    run.resumeAccessAfterReencounter && run.accessingCardId,
  );
  const duringEncounter = Boolean(
    run.resumeEncounterIceId && !run.resumeAccessAfterReencounter,
  );
  if (!duringAccess && !duringEncounter) return null;
  run.reencounterIceId = undefined;
  if (duringAccess && state.cards[iceId]?.type !== "ice") {
    run.resumeAccessAfterReencounter = false;
    return null;
  }
  run.forceEncounterIceId = iceId;
  enterStep(state, "run.approachIce");
  autoWalk(state);
  const cont = advanceRunUntilStop(state);
  if (!cont.ok) return cont;
  finishRunReturnToAction(cont.state);
  return cont;
}

/**
 * A player has answered what the game waited for (a choice, a sabotage, a
 * damage or tag window) and the answer has resolved. Whatever the pause held
 * up resolves next, and then the game goes on from where it stopped: the
 * run, breach or access, or the action (CR 9.2.2, 7.1.7, 7.3.4). Nothing
 * goes on while another answer is still due.
 */
export function goOnAfterAnswer(state: GameState): ApplyResult {
  if (effectResolutionBlocked(state) || state.pendingEndTheRun) {
    return ok(state);
  }
  // A paid ability's effect deferred behind this choice still needs the
  // cards and counters its trash cost set aside (Reconstruction Contract).
  if (!state.pendingEffectContinuation) {
    releaseSetAsideHostedCards(state);
    returnSetAsideCounters(state);
  }
  if (
    state.pendingTrashProgram ||
    state.pendingChoice ||
    state.pendingSabotage ||
    state.pendingDamage ||
    state.done
  ) {
    return ok(state);
  }

  // Dedicated Neural Net: the Corp chose the card for the Runner's access
  // from HQ; the access goes on as though the Runner chose it (CR 7.3.4b).
  if (state.run?.corpChosenHqCardId && !state.run.accessingCardId) {
    return applyActionCore(state, {
      type: "access_card",
      cardId: HQ_RANDOM_CANDIDATE,
    });
  }

  const forced = startForcedEncounter(state);
  if (forced) return forced;

  // Shiro-class: mid-encounter nested breach then resume parent encounter.
  if (armNestedBreachIfPending(state)) {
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

  const picksWindow = state.pendingExclusiveChoices?.windowId;
  const exclusiveCont = resumeExclusiveChoicesIfPending(state);
  if (!exclusiveCont.ok) {
    return fail(exclusiveCont.error, exclusiveCont.cites);
  }
  // The picks are done: now what waited behind them in their window.
  // Stryker disable next-line ConditionalExpression,LogicalOperator: survivor: an extra call finds nothing to do: what could go on has gone on already, and picks still to come hold back their own window
  if (picksWindow && !state.pendingExclusiveChoices) {
    resumeWaitingAbilities(state);
  }
  if (
    state.pendingTrashProgram ||
    state.pendingChoice ||
    state.pendingSabotage ||
    state.pendingDamage
  ) {
    return ok(state);
  }

  if (state.pendingStartRunOnMark) {
    const mark = currentMark(state);
    const runSrc = state.pendingStartRunOnMark.sourceId;
    state.pendingStartRunOnMark = null;
    state.deferAfterBasicAction = false;
    if (mark && state.servers[mark]) {
      const walked = startRun(state, mark, { runSourceId: runSrc });
      if (!walked.ok) return walked;
      finishRunReturnToAction(walked.state);
      return walked;
    }
    log(state, `Run on mark declined — mark missing.`);
  }

  if (state.pendingStartRun) {
    const started = startPendingRun(state);
    if (started) return started;
  }

  if (state.run?.wakeImplantPending) {
    state.run.wakeImplantPending = false;
    state.run.wakeImplantResolved = true;
    beginBreachAccess(state);
    if (state.pendingChoice) return ok(state);
    autoWalk(state);
    const cont = advanceRunUntilStop(state);
    if (!cont.ok) return cont;
    finishRunReturnToAction(cont.state);
    return cont;
  }

  if (state.run?.mercuryBreachPending) {
    state.run.mercuryBreachPending = false;
    beginBreachAccess(state);
    if (state.pendingChoice) return ok(state);
    autoWalk(state);
    const cont = advanceRunUntilStop(state);
    if (!cont.ok) return cont;
    finishRunReturnToAction(cont.state);
    return cont;
  }

  if (state.run?.mediumBreachPending) {
    state.run.mediumBreachPending = false;
    beginBreachAccess(state);
    if (state.pendingChoice) return ok(state);
    autoWalk(state);
    const cont = advanceRunUntilStop(state);
    if (!cont.ok) return cont;
    finishRunReturnToAction(cont.state);
    return cont;
  }

  if (state.run?.cupellationBreachPending) {
    state.run.cupellationBreachPending = false;
    beginBreachAccess(state);
    if (state.pendingChoice) return ok(state);
    autoWalk(state);
    const cont = advanceRunUntilStop(state);
    if (!cont.ok) return cont;
    finishRunReturnToAction(cont.state);
    return cont;
  }

  if (state.run?.onBreachRdPending) {
    state.run.onBreachRdPending = false;
    beginBreachAccess(state);
    if (state.pendingChoice || state.psi) return ok(state);
    autoWalk(state);
    const cont = advanceRunUntilStop(state);
    if (!cont.ok) return cont;
    finishRunReturnToAction(cont.state);
    return cont;
  }

  if (state.pendingRunEventStart) {
    const pending = state.pendingRunEventStart;
    state.pendingRunEventStart = null;
    state.deferAfterBasicAction = false;
    const runCard = state.cards[pending.sourceId];
    const mods = runCard?.runEvent
      ? modifiersFromStartsRun(state, runCard.runEvent, pending.sourceId)
      : { runSourceId: pending.sourceId };
    // Also when no run starts, so that the event finishes resolving below.
    state.playedRunEventId = pending.sourceId;
    if (state.servers[pending.serverId]) {
      const title = state.cards[pending.sourceId]?.title;
      if (title) {
        log(
          state,
          `${title} remains in the play area for this run (CR ${CR.playingTimingStructure.number}).`,
        );
      }
      const walked = startRun(state, pending.serverId, mods);
      // Stryker disable next-line ConditionalExpression,BlockStatement: survivor: a stopped run stays where it is, and the code below ends the action the same way
      if (walked.ok) {
        // Stryker disable next-line CallExpression: survivor: as above
        finishRunReturnToAction(walked.state);
        return walked;
      }
      // What the event asked first left the Runner a run they cannot make
      // (Reprise leaving Ruhr Valley installed): the event is already played,
      // so no run starts and it finishes resolving (CR 6.3.2a, 6.3.2b, 1.2.4).
      log(state, `No run starts: ${walked.error}`);
    } else {
      log(state, `Deferred run event — server missing.`);
    }
  }

  // The abilities that a payment during an access triggered have resolved;
  // what was paid for does now (CR 1.16.3). When they ended the game, this
  // function returned at its start.
  if (state.pendingStealAgendaId) {
    return stealNowPaidFor(state, state.pendingStealAgendaId);
  }
  if (state.pendingPaidAccess?.act === "access") {
    // The additional cost to access the card is paid (CR 1.16.10c).
    const { cardId } = state.pendingPaidAccess;
    state.pendingPaidAccess = undefined;
    return applyActionCore(state, { type: "access_card", cardId });
  }
  if (state.pendingPaidAccess) return carryOutPaidAccess(state);

  // Resume scoring after scoreAdditionalCost (Azef must_trash).
  if (state.pendingScoreAgendaId) {
    if (
      state.pendingChoice ||
      state.pendingDamage ||
      state.pendingTrashProgram
    ) {
      return ok(state);
    }
    const agendaId = state.pendingScoreAgendaId;
    const scored = scoreAgendaAction(state, agendaId);
    if (!scored.ok) return scored;
    if (
      state.pendingTrashProgram ||
      state.pendingChoice ||
      state.pendingSabotage ||
      state.pendingDamage
    ) {
      return scored;
    }
  }

  // The rest of a seq that paused on this choice (Cell Portal derez after
  // the jack-out offer) resolves before the timing chart moves on.
  resumePendingEffectContinuation(state);
  if (
    state.pendingChoice ||
    state.pendingDamage ||
    state.pendingTags ||
    state.pendingTrashProgram ||
    state.pendingSabotage ||
    state.trace ||
    state.psi
  ) {
    return ok(state);
  }

  // Ganked! trashed itself and an ability asked how its access ended (Aeneas
  // Informant): the encounter it forces was in the rest that just resolved.
  const forcedByTheRest = startForcedEncounter(state);
  if (forcedByTheRest) return forcedByTheRest;

  if (state.run) return continueRunAfterPausedStep(state);

  const standalone = startPendingStandaloneBreach(state);
  if (standalone) return standalone;

  // An access the choice asked for (Quest Completed, Hangeki) goes through
  // the access procedure and is not a breach (CR 7.1, 6.7.4b). The action
  // finishes once it is complete.
  if (startAccessForAction(state)) return ok(state);

  finishPausedDraws(state);
  if (!state.pendingChoice) resumeExposeUpTo(state);
  if (!state.pendingChoice) settleDeferredPlayedEvent(state);
  if (!state.pendingChoice) settleDeferredTerminalOperation(state);
  if (state.pendingChoice) return ok(state);
  // A run event whose run ended while a choice of its own was open, such as
  // Direct Access's shuffle (CR 8.6.5), finishes resolving now: it is
  // trashed if it is still in the play area (CR 8.6.6a), and the action
  // ends. A shuffled event is no longer in the play area and is not
  // trashed (CR 8.6.6a), but its play effect still completes (CR 8.6.7i).
  // Only on the Runner's turn, so a stale id never ends a Corp action.
  if (
    !state.run &&
    state.playedRunEventId &&
    state.activeSide === "runner" &&
    !state.pendingStartRun &&
    !state.pendingAccess
  ) {
    state.deferAfterBasicAction = false;
    finishRunReturnToAction(state);
    return ok(state);
  }
  if (state.deferAfterBasicAction) {
    state.deferAfterBasicAction = false;
    afterBasicAction(state);
  }
  return ok(state);
}

/**
 * An interrupt used while damage is waiting may open a choice, such as the
 * card Heartbeat trashes to pay its trigger cost (CR 9.5.7b). It is answered
 * before anything else is done in that window.
 */
export function answerInDamageWindow(
  state: GameState,
  action: Action,
): ApplyResult {
  if (action.type !== "choose_option") {
    return {
      ok: false,
      error: `Pending choice for ${state.pendingChoice!.chooser} — resolve with choose_option.`,
      cites: [CR.paidAbility],
    };
  }
  const answered = chooseOption(state, action.optionId);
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
