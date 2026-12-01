/**
 * Run initiation, automatic advance, jack out, and return to the action phase.
 * Approaching ice and encounters are driven by the timing machine.
 */
import { revealCards } from "../state/visibility/reveal.js";
import { subtractRunnerCreditPool } from "../state/keywordsAndCredits/runnerCredits.js";
import { log } from "../state/setupAndEnd/createGame.js";
import { addBreakerStrengthBoostThisRun } from "../state/continuous/lingeringEffects.js";
import { evalEffect } from "../effects/eval.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import { isForbidden } from "../legality/checkpoints.js";
import { ensurePriorityWindow } from "../legality/priority.js";
import { dealDamage } from "../state/damageAndPrevention/damage.js";
import { additionalRunInitiateTax } from "../state/run/runInitiateTax.js";
import {
  collectPersistentAmazeTags,
  type RunModifiers,
} from "../state/run/runStart.js";
import { afterBasicAction, enterStep, getStep } from "../timing/machine.js";
import type { ApplyResult } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import type { ServerId } from "../state/types/servers.js";
import { CR } from "../timing/labels.js";
import { fireOnRunDeclaredOnThisServerIfTagged } from "../state/triggers/miscConditionalHooks.js";
import { openPendingChoose } from "../state/triggers/pendingChoice.js";
import { random } from "../state/rng.js";
import { trashCard } from "../state/hostingAndTrash/trash.js";
import { settleDeferredPlayedEvent } from "./play.js";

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
      step.onResolve?.(state);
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

export function finishRunReturnToAction(state: GameState): void {
  if (!state.run) {
    // Hired Help-class: waiting on agenda forfeit before the run begins.
    if (state.pendingChoice || state.pendingStartRun) return;
    const eventId = state.playedRunEventId;
    if (eventId) {
      state.playedRunEventId = null;
      const card = state.cards[eventId];
      if (card && card.zone === "runner:play-area" && !card.lingerAsCurrent) {
        trashCard(state, eventId);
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

export function startRun(
  state: GameState,
  serverId: ServerId,
  mods: RunModifiers = {},
): ApplyResult {
  if (state.turn.cannotMakeAnotherRunThisTurn) {
    return fail("Runner cannot make another run this turn.", [
      CR.runnerBasicRun,
    ]);
  }
  const server = state.servers[serverId];
  if (!server) {
    return fail("Unknown attacked server.", [CR.announceServer]);
  }
  const initiateTax = mods.backupPlanIgnoreAdditionalCosts
    ? { credits: 0, clicks: 0 }
    : additionalRunInitiateTax(state, serverId);
  if (initiateTax.requireForfeitAgenda && !mods.hiredHelpAgendaTaxPaid) {
    const agendas = state.runner.scoreArea.filter(
      (id) => !state.cards[id]?.cannotForfeit,
    );
    if (agendas.length === 0) {
      return fail(
        "Must forfeit a scored agenda to initiate a run on this server (Hired Help).",
        [CR.runnerBasicRun],
      );
    }
    if (agendas.length === 1) {
      const r = evalEffect(
        { state, sourceId: agendas[0]! },
        {
          op: "do",
          action: {
            kind: "forfeit_runner_scored_agenda",
            cardId: agendas[0]!,
          },
        },
      );
      if (!r.ok) return fail(r.error, r.cites);
      log(
        state,
        `Hired Help — forfeit ${state.cards[agendas[0]!]!.title} as additional cost to run.`,
      );
    } else {
      openPendingChoose(state, {
        sourceId: state.corp.identityId,
        chooser: "runner",
        options: agendas.map((agId) => ({
          id: `hired-help-forfeit:${agId}`,
          label: `Forfeit ${state.cards[agId]!.title} to run`,
          effect: {
            op: "do",
            action: {
              kind: "forfeit_runner_scored_agenda" as const,
              cardId: agId,
            },
          },
        })),
      });
      state.pendingStartRun = {
        sourceId: mods.runSourceId ?? state.runner.identityId,
        serverId,
        hiredHelpAgendaTaxPaid: true,
        bonusAccess: mods.bonusAccess,
        skipBreach: mods.skipBreach,
        onSuccessfulRunEffect: mods.onSuccessfulRunEffect,
        onRunEndEffect: mods.onRunEndEffect,
        bypassFirstEncounterForClicks: mods.bypassFirstEncounterForClicks,
        rfgFirstNonAgendaAccess: mods.rfgFirstNonAgendaAccess,
        lastingRfgCopiesOnAccess: mods.lastingRfgCopiesOnAccess,
        preventAllTagsThisRun: mods.preventAllTagsThisRun,
      };
      log(
        state,
        `Hired Help — forfeit a scored agenda as additional cost to run ${serverId}.`,
      );
      return ok(state);
    }
  }
  if (initiateTax.clicks > 0) {
    if (state.runner.clicks < initiateTax.clicks) {
      return fail(
        `Cannot pay additional ${initiateTax.clicks} [click] to initiate this run.`,
        [CR.runnerBasicRun, CR.costCheckpoint],
      );
    }
  }
  if (initiateTax.credits > 0) {
    if (state.runner.credits < initiateTax.credits) {
      return fail(
        `Cannot pay additional ${initiateTax.credits}¢ to initiate this run.`,
        [CR.runnerBasicRun, CR.costCheckpoint],
      );
    }
  }
  if (initiateTax.clicks > 0) {
    state.runner.clicks -= initiateTax.clicks;
    state.turn.runnerClicksSpentThisTurn += initiateTax.clicks;
    log(
      state,
      `Runner spends ${initiateTax.clicks} [click] additional cost to initiate run on ${serverId}.`,
    );
  }
  if (initiateTax.credits > 0) {
    subtractRunnerCreditPool(state, initiateTax.credits);
    log(
      state,
      `Runner pays ${initiateTax.credits}¢ additional cost to initiate run on ${serverId}.`,
    );
    // Not GameNET: spend is the cost to initiate, not "during a run" (1.16.2b).
  }
  if (!state.turn.serversRunThisTurn.includes(serverId)) {
    state.turn.serversRunThisTurn.push(serverId);
  }
  // Replicating Perfection: running a central unlocks remotes until EOT.
  if (
    server.kind === "central" &&
    state.cards[state.corp.identityId]?.cannotRunRemotesUntilCentralRunThisTurn
  ) {
    state.turn.remotesUnlockedByCentralRunThisTurn = true;
  }
  // Sundew: if first click-spend action starts a run on watched server, refund.
  if (state.turn.sundewRefundServerIdsThisAction.includes(serverId)) {
    for (const id of state.servers[serverId]?.root ?? []) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      const refund =
        card?.refundCreditsIfRunBeginsOnThisServerDuringClickAction;
      if (!card?.rezzed || !refund) continue;
      const pay = Math.min(refund, state.corp.credits);
      state.corp.credits -= pay;
      log(
        state,
        `${card.title} — pay ${pay}¢ (run began on this server during click action).`,
      );
    }
    state.turn.sundewRefundServerIdsThisAction = [];
  }
  state.run = {
    attackedServerId: serverId,
    phase: "initiation",
    position: server.ice.length > 0 ? 0 : null,
    successful: null,
    accessedCardIds: [],
    accessCandidates: [],
    randomAccessLimit: null,
    encounter: null,
    endedTheRun: false,
    cannotJackOut: false,
    accessingCardId: null,
    bonusAccess: mods.bonusAccess,
    iceRezCostIncrease: mods.iceRezCostIncrease,
    iceRezAdditionalCostEqualsPrintedRezCost:
      mods.iceRezAdditionalCostEqualsPrintedRezCost,
    firstApproachedIceAdditionalRezCost:
      mods.firstApproachedIceAdditionalRezCost,
    briberyFirstIceRezConsumed: false,
    eventCredits: mods.eventCredits,
    runSourceId: mods.runSourceId,
    successTiedToServers: mods.successTiedToServers,
    onSuccessfulRunEffect: mods.onSuccessfulRunEffect,
    addPowerCounterOnSubroutineResolve: mods.addPowerCounterOnSubroutineResolve,
    onRunEndEffect: mods.onRunEndEffect,
    agendasStolenThisRun: 0,
    persistentTagsIfAgendaStolen: mods.persistentTagsIfAgendaStolen ?? 0,
    bypassFirstEncounter: mods.bypassFirstEncounter,
    bypassEncountersRemaining: mods.bypassEncountersRemaining,
    mayJackOutOnFirstIceEncounter: mods.mayJackOutOnFirstIceEncounter,
    bypassInnermostEncounter: mods.bypassInnermostEncounter,
    bypassSecondEncounterForClick: mods.bypassSecondEncounterForClick,
    bypassFirstEncounterForClicks: mods.bypassFirstEncounterForClicks,
    backupPlanIgnoreAdditionalCosts: mods.backupPlanIgnoreAdditionalCosts,
    backupPlanBypassIceId: mods.backupPlanBypassIceId,
    mayRezEventDerezzedIceOnRunEndIgnoreCosts:
      mods.mayRezEventDerezzedIceOnRunEndIgnoreCosts,
    derezProtectingIceOnRunBegin: mods.derezProtectingIceOnRunBegin,
    iceEncounteredCount: 0,
    redirectSuccessTo: mods.redirectSuccessTo,
    redirectSuccessChooseHqOrRd: mods.redirectSuccessChooseHqOrRd,
    redirectApproachArchivesToHq: mods.redirectApproachArchivesToHq,
    archivesApproachRedirectUsed: false,
    mayRedirectApproachArchivesToHqOrRdPayingStealthCredits:
      mods.mayRedirectApproachArchivesToHqOrRdPayingStealthCredits,
    blockCreditPoolSpendAndLose: mods.blockCreditPoolSpendAndLose,
    forbidCorpRezIceDuringRun: mods.forbidCorpRezIceDuringRun,
    icebreakerStrengthBonusIfInstalledProgramsLte:
      mods.icebreakerStrengthBonusIfInstalledProgramsLte,
    onEncounterMayInstallProgramFromGripIgnoringCosts:
      mods.onEncounterMayInstallProgramFromGripIgnoringCosts,
    trashProgramsInstalledThisWayOnRunEnd:
      mods.trashProgramsInstalledThisWayOnRunEnd,
    dianaInstalledProgramIds: [],
    iceRezzedThisRunIds: [],
    shredPreventFirstEndTheRun: mods.shredPreventFirstEndTheRun,
    shredFirstEndTheRunUsed: false,
    bypassedIceIds: [],
    passedIceIds: [],
    skipBreach: mods.skipBreach ?? false,
    ...(mods.skipBreach ? { skipBreachFromRunStart: true } : {}),
    preventAllDamageThisRun: mods.preventAllDamageThisRun ?? false,
    ...(mods.preventAllTagsThisRun ? { preventAllTagsThisRun: true } : {}),
    immolationScriptAccessReplace: mods.immolationScriptAccessReplace ?? false,
    accessTrashFree: mods.accessTrashFree ?? false,
    trashFirstNonAgendaAccessCorpMayPayRezOrPlayCostToPrevent:
      mods.trashFirstNonAgendaAccessCorpMayPayRezOrPlayCostToPrevent ?? false,
    rfgFirstNonAgendaAccess: mods.rfgFirstNonAgendaAccess ?? false,
    lastingRfgCopiesOnAccess: mods.lastingRfgCopiesOnAccess ?? false,
    rfgFirstNonAgendaAccessUsed: false,
    accessFromBottomOfRd: mods.accessFromBottomOfRd ?? false,
    trashFirstFullyBrokenSubtype: mods.trashFirstFullyBrokenSubtype,
    blankAttackedServerRoot: mods.blankAttackedServerRoot,
    blankIdentities: mods.blankIdentities,
    approachServerTriggersFiredIds: [],
    approachIceTriggersFiredIds: [],
  };
  log(
    state,
    `Runner position is the outermost ice, if any (CR ${CR.runOutermostPosition.number}).`,
  );
  const src = mods.runSourceId ? state.cards[mods.runSourceId] : undefined;
  if (src?.blankIdentitiesWhileResolving) {
    state.run.blankIdentities = true;
  }
  const pending = (src as { betaBuildPendingTrackId?: string } | undefined)
    ?.betaBuildPendingTrackId;
  if (pending) {
    state.run.betaBuildTrackedInstallId = pending;
    delete (src as { betaBuildPendingTrackId?: string })
      .betaBuildPendingTrackId;
  }
  state.turn.runnerMadeRunThisTurn = true;
  state.turn.currentRunPassedUnrezzedIceIds = [];
  // Capture Amaze (and similar) already rezzed on the attacked server.
  const amaze = collectPersistentAmazeTags(state);
  if (amaze.tags > 0) {
    state.run.persistentTagsIfAgendaStolen = Math.max(
      state.run.persistentTagsIfAgendaStolen ?? 0,
      amaze.tags,
    );
    if (amaze.sourceId) state.run.persistentAmazeSourceId = amaze.sourceId;
  }
  // Drone Screen: if Runner tagged, when they initiate a run on this server.
  if (state.runner.tags > 0) {
    for (const rid of server.root) {
      const up = state.cards[rid];
      if (!up?.rezzed || !up.onRunDeclaredOnThisServerIfTagged) continue;
      fireOnRunDeclaredOnThisServerIfTagged(state, rid);
    }
  }
  enterStep(state, "run.announce");
  log(
    state,
    `Runner announces run on ${serverId} (CR ${CR.runnerBasicRun.number}, ${CR.announceServer.number}).`,
  );
  // Lean and Mean / Pushing the Envelope–class: icebreaker strength for the run.
  if (state.run.icebreakerStrengthBonusIfInstalledProgramsLte) {
    const spec = state.run.icebreakerStrengthBonusIfInstalledProgramsLte;
    const progCount = state.runner.installed.filter(
      (id) => state.cards[id]?.type === "program",
    ).length;
    if (progCount <= spec.programsMax) {
      // "all icebreakers have +2 strength during this run": one installed
      // later in the run gets it too (CR 9.10.1, 1.2.1; noteInstalledThisTurn).
      state.run.allIcebreakersStrengthBonus = {
        createdBy: mods.runSourceId ?? state.runner.identityId,
        amount: spec.bonus,
      };
      for (const id of state.runner.installed) {
        const c = state.cards[id];
        if (!c) continue;
        const isBreaker =
          Boolean(c.breaker) || (c.subtypes ?? []).includes("icebreaker");
        if (!isBreaker) continue;
        addBreakerStrengthBoostThisRun(state, {
          createdBy: state.runner.identityId,
          breakerId: id,
          amount: spec.bonus,
        });
      }
      log(
        state,
        `Icebreakers +${spec.bonus} strength (≤${spec.programsMax} programs installed).`,
      );
    }
  }
  // Injection Attack: the chosen icebreaker gets +2 strength during the run
  // the event starts (CR 9.10.1).
  const injection = state.turn.injectionAttackBreakerBonus;
  if (injection && injection.sourceId === mods.runSourceId) {
    state.turn.injectionAttackBreakerBonus = undefined;
    if (state.runner.installed.includes(injection.breakerId)) {
      addBreakerStrengthBoostThisRun(state, {
        createdBy: injection.sourceId,
        breakerId: injection.breakerId,
        amount: injection.amount,
      });
    }
  }
  if (mods.icebreakerStrengthBonusIfGripLte) {
    const spec = mods.icebreakerStrengthBonusIfGripLte;
    if (state.runner.hand.length <= spec.gripMax) {
      for (const id of state.runner.installed) {
        const c = state.cards[id];
        if (!c) continue;
        const isBreaker =
          Boolean(c.breaker) || (c.subtypes ?? []).includes("icebreaker");
        if (!isBreaker) continue;
        addBreakerStrengthBoostThisRun(state, {
          createdBy: state.runner.identityId,
          breakerId: id,
          amount: spec.bonus,
        });
      }
      log(
        state,
        `Icebreakers +${spec.bonus} strength (grip ≤${spec.gripMax}).`,
      );
    }
  }
  return advanceRunUntilStop(state);
}

/** Ancestral Imager-class: net damage amounts on jack out from scored agendas. */
export function ancestralImagerJackOutDamage(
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
  const run = state.run!;
  run.successful = false;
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
      state.runner.credits += n;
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
  if (offerPortAnsonTrash(state)) return ok(state);
  return finishJackOut(state);
}

function finishJackOut(state: GameState): ApplyResult {
  enterStep(state, "run.closePriorityWindows");
  const cont = advanceRunUntilStop(state);
  if (!cont.ok) return cont;
  finishRunReturnToAction(cont.state);
  return cont;
}

function portAnsonSources(state: GameState): string[] {
  const run = state.run;
  if (!run) return [];
  const done = new Set(run.portAnsonResolvedSourceIds ?? []);
  const root = state.servers[run.attackedServerId]?.root ?? [];
  return root.filter((id) => {
    const card = state.cards[id];
    return (
      Boolean(card?.jackOutOnThisServerTrashRunnerProgram) &&
      card?.rezzed === true &&
      !done.has(id) &&
      !abilitiesSuppressed(state, id)
    );
  });
}

function installedProgramIds(state: GameState): string[] {
  return state.runner.installed.filter(
    (id) => state.cards[id]?.type === "program",
  );
}

function notePortAnsonResolved(state: GameState, sourceId: string): void {
  const run = state.run;
  if (!run) return;
  run.portAnsonResolvedSourceIds = [
    ...(run.portAnsonResolvedSourceIds ?? []),
    sourceId,
  ];
}

/** True when the Runner still has to name which program to trash. */
function offerPortAnsonTrash(state: GameState): boolean {
  const sourceId = portAnsonSources(state)[0];
  if (!sourceId) return false;
  const source = state.cards[sourceId]!;
  const programs = installedProgramIds(state);
  if (programs.length === 0) {
    notePortAnsonResolved(state, sourceId);
    log(
      state,
      `${source.title} — no installed program to trash (CR ${CR.jackingOut.number}).`,
    );
    return offerPortAnsonTrash(state);
  }
  if (programs.length === 1) {
    notePortAnsonResolved(state, sourceId);
    const progId = programs[0]!;
    const title = state.cards[progId]!.title;
    trashCard(state, progId);
    log(
      state,
      `${source.title} — Runner trashes ${title} (CR ${CR.jackingOut.number}).`,
    );
    return offerPortAnsonTrash(state);
  }
  openPendingChoose(state, {
    sourceId,
    chooser: "runner",
    options: programs.map((id) => ({
      id: `anson:${id}`,
      label: `Trash ${state.cards[id]!.title}`,
      effect: {
        op: "do" as const,
        action: {
          kind: "gain_credits" as const,
          side: "runner" as const,
          amount: 0,
        },
      },
    })),
    logLine: `${source.title} — Runner chooses 1 installed program to trash (CR ${CR.jackingOut.number}).`,
  });
  return true;
}

export function resolvePortAnsonProgramTrash(
  state: GameState,
  cardId: string,
): ApplyResult {
  const sourceId = portAnsonSources(state)[0];
  const programs = installedProgramIds(state);
  if (!sourceId || !programs.includes(cardId)) {
    return fail("Choose an installed program to trash.", [
      CR.jackingOut,
      CR.trashing,
    ]);
  }
  notePortAnsonResolved(state, sourceId);
  const title = state.cards[cardId]!.title;
  const sourceTitle = state.cards[sourceId]!.title;
  trashCard(state, cardId);
  log(
    state,
    `${sourceTitle} — Runner trashes ${title} (CR ${CR.jackingOut.number}).`,
  );
  if (offerPortAnsonTrash(state)) return ok(state);
  return finishJackOut(state);
}
