/**
 * The run procedure (CR 6.9): how a run starts, the phase it is in, and the
 * step events it records. The timing steps in `src/timing/graph/` walk the
 * steps of 6.9 in order (appendix 11.4) and call these for each step:
 *
 * - `initiateRun`: the one start of a run, for the basic action and every
 *   ability that starts one (CR 6.9.1, 6.3.2a);
 * - `newRunState`: the one builder of a run object;
 * - `setRunPhase`: the one writer of `RunState.phase`, the six phases of 6.9;
 * - `approachIce`, `encounterIce`, `passIce`, `bypassIce`, `jackOut`,
 *   `approachServer`, `declareRunSuccessful`, `declareRunUnsuccessful`,
 *   `beginBreach`, `completeBreach` and `endRun`: the steps that record what
 *   happened as events (`src/state/types/events.ts`).
 *
 * Approaching the server (CR 6.9.4g) and the breach (CR 6.9.5b) are steps
 * inside the Movement and Success Phases, not phases of their own.
 */
import {
  noteRunnerClickSpend,
  takeSpentClicks,
} from "../turnAndActions/clickHooks.js";
import { runnerIsTagged } from "../keywordsAndCredits/tags.js";
import {
  ANY_OTHER_USE,
  creditUseOf,
} from "../keywordsAndCredits/creditSources.js";
import {
  canSpendCredits,
  spendCredits,
  creditsAvailable,
  placeCreditsOnEvent,
  takeCreditsOffEvent,
} from "../keywordsAndCredits/spendCredits.js";
import { endAccessOfMovedCard } from "../access/accessCard.js";
import { evalEffect } from "../../effects/eval.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { addBreakerStrengthBoostThisRun } from "../continuous/lingeringEffects.js";
import { recordEvent } from "../events.js";
import { log } from "../setupAndEnd/createGame.js";
import { fireOnRunDeclaredOnThisServerIfTagged } from "../triggers/miscConditionalHooks.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
import type { RunOutcome } from "../types/events.js";
import type { GameState } from "../types/game.js";
import type { RuleCite } from "../types/restrictions.js";
import type { RunPhase, RunState } from "../types/run.js";
import type { ServerId } from "../types/servers.js";
import { setRunnerPosition } from "../uninstallAndPosition/runPosition.js";
import { CR } from "../../timing/labels.js";
import { additionalRunInitiateTax } from "./runInitiateTax.js";
import { isRunTargetAllowed } from "./runLegality.js";
import { collectPersistentAmazeTags, type RunModifiers } from "./runStart.js";
import { forfeitableAgendas } from "../keywordsAndCredits/payability.js";

/** The result of starting a run: refused with the rule, or started. */
export type RunStart =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

const STARTED: RunStart = { ok: true };

function fail(error: string, cites: RuleCite[]): RunStart {
  return { ok: false, error, cites };
}

/**
 * A new run on `serverId` in `phase`, at no position. Every run object is
 * built here: a run the Runner initiates (`initiateRun`), the run shell a
 * breach outside a run uses (CR 7.3.1), and the one an encounter outside a
 * run uses (CR 6.5.9a). `fields` sets the rest.
 */
function newRunState(
  serverId: ServerId,
  phase: RunPhase,
  fields: Partial<RunState> = {},
): RunState {
  return {
    attackedServerId: serverId,
    phase,
    position: null,
    successful: null,
    accessedCardIds: [],
    accessCandidates: [],
    randomAccessLimit: null,
    encounter: null,
    endedTheRun: false,
    cannotJackOut: false,
    accessingCardId: null,
    ...fields,
  };
}

/**
 * The shell that holds a breach with no run in progress (CR 7.3.1): a
 * breach after the run (Cataloguer, a post-run breach) or an access an
 * ability starts outside a run. It is not a run: it is never declared
 * successful or unsuccessful, and no ability may move the Runner to a
 * position during it (CR 6.2.8c). It takes the Success Phase, whose step a
 * breach is (CR 6.9.5b).
 */
export function newBreachShell(
  serverId: ServerId,
  fields: Partial<RunState> = {},
): RunState {
  return newRunState(serverId, "success", { isPostRunBreach: true, ...fields });
}

/**
 * The record that holds an access an ability grants with no run in
 * progress (Quest Completed, Hangeki, Detente, Deep Dive): it is neither a
 * run nor a breach (CR 7.1, 6.7.4b). Like the breach shell, nothing that
 * needs a run in progress applies during it (`isPostRunBreach`); no breach
 * step is walked, and it is gone once the access is complete
 * (`endAccessOutsideBreach`).
 */
export function newAccessShell(
  serverId: ServerId,
  fields: Partial<RunState> = {},
): RunState {
  return newRunState(serverId, "success", { isPostRunBreach: true, ...fields });
}

/**
 * The run moves to `phase` (CR 6.9). Recorded when the phase changes.
 * Does nothing when no run is in progress.
 */
export function setRunPhase(state: GameState, phase: RunPhase): void {
  const run = state.run;
  if (!run || run.phase === phase) return;
  run.phase = phase;
  recordEvent(state, { kind: "set_run_phase", phase });
}

/** The Runner approaches `iceId` (CR 6.9.2a). */
export function approachIce(state: GameState, iceId: string): void {
  const run = state.run;
  if (!run) return;
  // A move to this ice is now the Approach Ice Phase (CR 6.2.8b).
  run.approachAfterMove = false;
  if (run.forceEncounterIceId === iceId || run.phase === "success") {
    // A forced encounter is not an approach: the Runner resolves an
    // Encounter Ice Phase, then returns to the effect that caused it
    // (CR 6.5.9a). One forced during the Success Phase (Ganked!,
    // Archangel) returns to it. The engine walks the approach step to
    // reach the encounter.
    if (run.phase === "success") run.forcedEncounterReturnPhase = "success";
    // With no run in progress (a breach or an access an ability made), the
    // encounter is one outside a run: "end the run" ends only it
    // (CR 6.1.4b).
    if (run.isPostRunBreach) run.encounterOutsideRun = true;
    setRunPhase(state, "approach_ice");
    return;
  }
  setRunPhase(state, "approach_ice");
  recordEvent(state, { kind: "approach_ice", ice: iceId });
}

/** The Runner encounters `iceId` (CR 6.9.3a, 6.5.9a). */
export function encounterIce(state: GameState, iceId: string): void {
  if (!state.run) return;
  setRunPhase(state, "encounter_ice");
  recordEvent(state, { kind: "encounter_ice", ice: iceId });
}

/** The Runner passes `iceId`, the ice in their position (CR 6.9.4a). */
export function passIce(state: GameState, iceId: string): void {
  if (!state.run) return;
  recordEvent(state, { kind: "pass_ice", ice: iceId });
}

/** The Runner bypasses `iceId` instead of encountering it (CR 6.5.8). */
export function bypassIce(state: GameState, iceId: string): void {
  if (!state.run) return;
  recordEvent(state, { kind: "bypass_ice", ice: iceId });
}

/**
 * The Runner jacks out (CR 6.1.5, 6.9.4c): the run ends, and it will be
 * declared unsuccessful (CR 6.9.6c).
 */
export function jackOut(state: GameState): void {
  const run = state.run;
  if (!run) return;
  // A run that reached the Success Phase is not declared unsuccessful
  // (CR 6.8.4a), so only a run that had not succeeded becomes one.
  if (mayBeDeclaredUnsuccessful(run) && run.successful !== true) {
    run.successful = false;
  }
  recordEvent(state, { kind: "jack_out", server: run.attackedServerId });
}

/**
 * A run is in progress (CR 6.9): `state.run` holds one, not a breach or an
 * access an ability made with no run in progress (`isPostRunBreach`).
 */
export function runInProgress(state: GameState): boolean {
  return state.run !== null && !state.run.isPostRunBreach;
}

/**
 * An encounter with no run in progress ended: by "end the run" or a jack
 * out, once the open priority windows are processed (CR 6.1.4b), or after
 * its steps. No other step of the Run Ends Phase resolves. The game goes
 * back to the access or breach that was in progress when the encounter
 * began, which goes on (Ganked! accessed during Virtuoso's breach, or
 * through Quest Completed). Returns the step to go to.
 */
export function endEncounterOutsideRun(state: GameState): string {
  const run = state.run!;
  run.encounterOutsideRun = false;
  run.endedTheRun = false;
  run.encounter = null;
  run.forceEncounterIceId = undefined;
  setRunPhase(state, run.forcedEncounterReturnPhase ?? "success");
  run.forcedEncounterReturnPhase = undefined;
  // The encounter began during an access (Ganked!, or any encounter during
  // an access an ability made): that access goes on (CR 6.1.4b).
  if (run.resumeAccessAfterReencounter || run.accessOutsideBreach) {
    run.resumeAccessAfterReencounter = false;
    // Ganked! trashed itself, so its access is over (CR 7.1.7): with no card
    // left to act on, mid-access goes on to the access's last step.
    endAccessOfMovedCard(state);
    return "access.midAccess";
  }
  if (run.breaching) return "breach.choose";
  return "breach.complete";
}

/**
 * The run may still be declared unsuccessful when it ends: it has not
 * reached the Success Phase (CR 6.8.4a), and it is a run, not a breach or
 * an encounter with no run in progress (CR 6.1.4b, 7.3.1).
 */
export function mayBeDeclaredUnsuccessful(run: RunState): boolean {
  return (
    !run.successPhaseResolved &&
    !run.isPostRunBreach &&
    !run.encounterOutsideRun
  );
}

/** The Runner approaches the attacked server (CR 6.9.4g). */
export function approachServer(state: GameState): void {
  const run = state.run;
  if (!run) return;
  recordEvent(state, { kind: "approach_server", server: run.attackedServerId });
}

/** The run is declared successful (CR 6.9.5a, 6.7.2). */
export function declareRunSuccessful(state: GameState): void {
  const run = state.run;
  if (!run) return;
  run.successful = true;
  recordEvent(state, {
    kind: "declare_run_successful",
    server: run.attackedServerId,
  });
}

/** The run is declared unsuccessful (CR 6.9.6c, 6.8.4). */
export function declareRunUnsuccessful(state: GameState): void {
  const run = state.run;
  if (!run) return;
  run.declaredUnsuccessful = true;
  recordEvent(state, {
    kind: "declare_run_unsuccessful",
    server: run.attackedServerId,
  });
}

/**
 * A breach of the server in `attackedServerId` begins (CR 6.9.5b, 7.3.1).
 * The run's phase stays as it is: the breach is a step, not a phase.
 */
export function beginBreach(state: GameState): void {
  const run = state.run;
  if (!run || run.breaching) return;
  run.breaching = true;
  recordEvent(state, { kind: "breach_server", server: run.attackedServerId });
}

/**
 * A server is being breached (CR 7.3.1): from the breach's first step to its
 * last, an encounter an access forces included (Ganked!). The timing
 * structure is "breach" only while the breach's own steps run.
 */
export function serverBeingBreached(state: GameState): boolean {
  const run = state.run;
  if (!run) return false;
  return state.timing.structure === "breach" || run.breaching === true;
}

/** The breach under way is complete (CR 7.3.1, appendix 11.5_7). */
export function completeBreach(state: GameState): void {
  if (state.run) state.run.breaching = false;
}

/**
 * How the run in progress stands: declared successful, declared
 * unsuccessful, or neither (CR 6.7.2, 6.8.4, 6.8.4a, 6.8.4b).
 */
function runOutcome(run: RunState): RunOutcome {
  if (run.successful === true) return "successful";
  if (run.successful === false && run.declaredUnsuccessful) {
    return "unsuccessful";
  }
  return "neither";
}

/**
 * The Run Ends Phase and the run are complete (CR 6.9.6d). Records how the
 * run ended; the caller clears `state.run`.
 */
export function endRun(state: GameState): void {
  const run = state.run;
  // A breach with no run in progress (CR 7.3.1) ends no run.
  if (!run || run.isPostRunBreach) return;
  recordEvent(state, {
    kind: "end_run",
    server: run.attackedServerId,
    outcome: runOutcome(run),
  });
}

/**
 * The Runner initiates a run on `serverId` (CR 6.9.1): every run starts
 * here, the basic run action (CR 6.1.1) and every ability that starts one.
 * Refused when the Runner cannot run on that server (CR 6.3.2a) or cannot
 * pay an additional cost to run it (CR 6.3.2b). When a cost needs a choice
 * (Hired Help), the run waits on it in `pendingStartRun` and `state.run`
 * stays null. The caller then walks the run from `run.announce`.
 */
export function initiateRun(
  state: GameState,
  serverId: ServerId,
  mods: RunModifiers = {},
): RunStart {
  const server = state.servers[serverId];
  if (!server) {
    return fail("Unknown attacked server.", [CR.announceServer]);
  }
  // "Cannot run on" restrictions apply to the announcement of the attacked
  // server, however the run is started (CR 6.3.2a).
  if (!isRunTargetAllowed(state, serverId)) {
    return fail(`The Runner cannot run on ${serverId}.`, [
      CR.cannotRunOn,
      CR.announceServer,
    ]);
  }
  // A run event's credits are on it before the run is announced, so Aircheck's
  // can pay an additional cost to run (CR 1.10.4c, 6.3.2b).
  // Stryker disable next-line StringLiteral: equivalent: no card has either id
  const runEvent = state.cards[mods.runSourceId ?? ""];
  const eventHoldsCredits = runEvent?.type === "event";
  if (eventHoldsCredits) {
    placeCreditsOnEvent(state, runEvent.id, mods.eventCredits ?? 0);
  }
  const initiateTax = mods.backupPlanIgnoreAdditionalCosts
    ? { credits: 0, clicks: 0 }
    : additionalRunInitiateTax(state, serverId);
  // All of the costs are paid at once or none is, so nothing is forfeited to
  // a run whose other costs the Runner cannot pay (CR 1.16.10b).
  if (state.runner.clicks < initiateTax.clicks) {
    return fail(
      `Cannot pay additional ${initiateTax.clicks} [click] to initiate this run.`,
      [CR.runnerBasicRun, CR.costCheckpoint],
    );
  }
  if (!canSpendCredits(state, "runner", initiateTax.credits, ANY_OTHER_USE)) {
    return fail(
      `Cannot pay additional ${initiateTax.credits}¢ to initiate this run.`,
      [CR.runnerBasicRun, CR.costCheckpoint],
    );
  }
  if (initiateTax.requireForfeitAgenda && !mods.hiredHelpAgendaTaxPaid) {
    const agendas = forfeitableAgendas(state, "runner");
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
        preventFirstSubroutine: mods.preventFirstSubroutine,
      };
      log(
        state,
        `Hired Help — forfeit a scored agenda as additional cost to run ${serverId}.`,
      );
      return STARTED;
    }
  }
  if (initiateTax.clicks > 0) {
    takeSpentClicks(state, "runner", initiateTax.clicks);
    log(
      state,
      `Runner spends ${initiateTax.clicks} [click] additional cost to initiate run on ${serverId}.`,
    );
  }
  if (initiateTax.credits > 0) {
    spendCredits(state, "runner", initiateTax.credits, ANY_OTHER_USE);
    log(
      state,
      `Runner pays ${initiateTax.credits}¢ additional cost to initiate run on ${serverId}.`,
    );
    // Not GameNET: spend is the cost to initiate, not "during a run" (1.16.2b).
  }
  if (initiateTax.clicks > 0) noteRunnerClickSpend(state);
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
      // Stryker disable next-line StringLiteral: equivalent: no card in the pinned data pays for the Corp's uses
      const use = creditUseOf(state, id);
      const pay = Math.min(refund, creditsAvailable(state, "corp", use));
      spendCredits(state, "corp", pay, use);
      log(
        state,
        `${card.title} — pay ${pay}¢ (run began on this server during click action).`,
      );
    }
    state.turn.sundewRefundServerIdsThisAction = [];
  }
  state.run = newRunState(serverId, "initiation", {
    bonusAccess: mods.bonusAccess,
    bonusAccessIfSuccessful: mods.bonusAccess,
    bonusAccessFromSourceVirus: mods.bonusAccessFromSourceVirus,
    iceRezCostIncrease: mods.iceRezCostIncrease,
    iceRezAdditionalCostEqualsRezCost: mods.iceRezAdditionalCostEqualsRezCost,
    firstApproachedIceAdditionalRezCost:
      mods.firstApproachedIceAdditionalRezCost,
    briberyFirstIceRezConsumed: false,
    eventCredits: eventHoldsCredits
      ? takeCreditsOffEvent(state, runEvent.id)
      : mods.eventCredits,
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
    ...(mods.preventFirstSubroutine
      ? { quTrackerPreventFirstSubroutine: true }
      : {}),
  });
  recordEvent(state, {
    kind: "run_server",
    server: serverId,
    source: mods.runSourceId ?? null,
  });
  recordEvent(state, { kind: "set_run_phase", phase: "initiation" });
  // The run starts at no position; the Runner's position is then set to the
  // outermost ice, if any (CR 6.9.1d, 6.3.5), entering it (CR 6.2.5a).
  setRunnerPosition(state, server.ice.length > 0 ? 0 : null);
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
  if (runnerIsTagged(state)) {
    for (const rid of server.root) {
      const up = state.cards[rid];
      if (!up?.rezzed || !up.onRunDeclaredOnThisServerIfTagged) continue;
      fireOnRunDeclaredOnThisServerIfTagged(state, rid);
    }
  }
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
  return STARTED;
}
