/**
 * The run hook table (CR 6.9): every ability that meets its condition at a
 * point of a run, noted for the next checkpoint (CR 10.3.1a, 9.6.2). One
 * section per timing point, in the order of the steps of a run: the run
 * begins, approach ice, encounter ice, bypass, encounter ends, pass ice,
 * approach the server, successful run, unsuccessful run, and run ends.
 * `RUN_HOOKS` lists which hooks each timing point notes, and the run's
 * steps (`src/timing/graph/`) note them through `noteRunHooks`.
 */
import { abilitiesSuppressed } from "../continuous/abilities.js";
import type { GameState } from "../types/game.js";
import type { StoredConditionalEffectKey } from "../types/pendingAbilities.js";
import { CR } from "../../timing/labels.js";
import {
  effectFromKey,
  type StoredConditionalMark,
} from "../triggers/storedTriggers.js";
import { noteStoredConditionals } from "../triggers/storedConditionalHooks.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";
import { activeLockdownIds } from "../continuous/lockdowns.js";
import {
  activeCorpCurrentIds,
  activeRunnerCurrentIds,
} from "../continuous/currents.js";
import { currentMark } from "../keywordsAndCredits/keywords.js";
import { printedSubroutineBrokenByRunner } from "../turnAndActions/break.js";
import { isHostedOnIce } from "../../timing/graph/stepHelpers.js";

// ---------------------------------------------------------------------------
// Run begins (CR 6.9.1c)
// ---------------------------------------------------------------------------

// From runBeginEffectHooks.ts.
/**
 * onRunBegin Effect conditionals (rig + lockdowns). Notes queues for 10.3.1a
 * (phase 3). Distinct from first-* run-begin MetPending families.
 */

/** Queue a card id whose onRunBegin met. */
export function noteOnRunBegin(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  if (!card?.onRunBegin) return;
  if (abilitiesSuppressed(state, cardId)) return;
  if (!state.turn.runBeginPendingIds) {
    state.turn.runBeginPendingIds = [];
  }
  if (state.turn.runBeginPendingIds.includes(cardId)) return;
  state.turn.runBeginPendingIds.push(cardId);
}

// From runBeginHooks.ts.
/**
 * First-run-begin conditionals (Stegodon / Tributary / Prognostic Q-Loop /
 * Padma / Front Company / Daredevil). Notes MetPending for 10.3.1a (phase 3).
 */

/** Stegodon / Tributary / Prognostic — first run begin this turn. */
export function noteFirstRunBegin(state: GameState): void {
  if (state.turn.runBeginThisTurnUsed) return;
  if (state.turn.firstRunBeginMetPending) return;
  if (!anyFirstRunBeginSource(state)) return;
  state.turn.firstRunBeginMetPending = true;
}

/** Padma — first R&D run begin this turn. */
function noteFirstRdRunBegin(state: GameState): void {
  if (state.turn.rdRunBegunThisTurn) return;
  state.turn.rdRunBegunThisTurn = true;
  if (state.turn.firstRdRunBeginMetPending) return;
  const idCard = state.cards[state.runner.identityId];
  if (
    !idCard?.onFirstRdRunBeginThisTurn ||
    abilitiesSuppressed(state, idCard.id)
  ) {
    return;
  }
  state.turn.firstRdRunBeginMetPending = true;
}

/** Front Company — first Archives run begin this turn. */
function noteFirstArchivesRunBegin(state: GameState): void {
  if (state.turn.archivesRunBegunThisTurn) return;
  state.turn.archivesRunBegunThisTurn = true;
  if (state.turn.firstArchivesRunBeginMetPending) return;
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (!card?.rezzed || !card.onFirstArchivesRunBeginThisTurn) continue;
      state.turn.firstArchivesRunBeginMetPending = true;
      return;
    }
  }
}

function anyFirstRunBeginSource(state: GameState): boolean {
  for (const id of state.corp.scoreArea) {
    if (abilitiesSuppressed(state, id)) continue;
    if (state.cards[id]?.onFirstRunBeginThisTurn) return true;
  }
  for (const server of Object.values(state.servers)) {
    for (const id of [...server.ice, ...server.root]) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (card?.rezzed && card.onFirstRunBeginThisTurn) return true;
    }
  }
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    if (state.cards[id]?.onFirstRunBeginThisTurn) return true;
  }
  return false;
}

/**
 * Daredevil: first run each turn on a server with ≥N ice. Does not mark
 * pending; `markConditionalAbilities` owns that (CR 10.3.1a).
 */
export function noteDaredevilFirstRun(state: GameState): void {
  if (state.turn.daredevilDrawUsedThisTurn) return;
  if (state.turn.daredevilDrawMetPending) return;
  if (!state.run) return;
  const iceCount = state.servers[state.run.attackedServerId]?.ice.length ?? 0;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const spec = state.cards[id]?.drawOnFirstRunEachTurnIfServerIceGte;
    if (!spec || iceCount < spec.ice) continue;
    state.turn.daredevilDrawMetPending = true;
    return;
  }
}

// ---------------------------------------------------------------------------
// Approach ice (CR 6.9.2a)
// ---------------------------------------------------------------------------

// From approachIceHooks.ts.
/**
 * Approach-ice root conditionals (Midori / Mitra Aman) and first successful
 * R&D run-end (Psych Mike). Notes queues / MetPending for 10.3.1a (phase 3).
 */

/** Queue a rezzed root onApproachIce card id for 10.3.1a. */
export function noteOnApproachIce(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  if (!card?.rezzed || !card.onApproachIce) return;
  if (abilitiesSuppressed(state, cardId)) return;
  if (!state.turn.approachIcePendingIds) {
    state.turn.approachIcePendingIds = [];
  }
  if (state.turn.approachIcePendingIds.includes(cardId)) return;
  state.turn.approachIcePendingIds.push(cardId);
}

/**
 * Psych Mike-class: first successful R&D run end this turn — note for
 * 10.3.1a. Used flag is set when marked pending.
 */
export function noteFirstSuccessfulRunOnRdEnds(state: GameState): void {
  if (state.turn.firstSuccessfulRdRunEndUsedThisTurn) return;
  if (state.turn.firstSuccessfulRdRunEndMetPending) return;
  const has = state.runner.installed.some((id) => {
    if (abilitiesSuppressed(state, id)) return false;
    return Boolean(state.cards[id]?.onFirstSuccessfulRunOnRdEndsThisTurn);
  });
  if (!has) return;
  state.turn.firstSuccessfulRdRunEndMetPending = true;
}

// ---------------------------------------------------------------------------
// Encounter ice (CR 6.9.3a)
// ---------------------------------------------------------------------------

// From encounterAbilityHooks.ts.
/**
 * Encounter-begin conditionals (any-ice once / Compile first encounter).
 * Notes queues for 10.3.1a (phase 3).
 */

type EncounterAbilityPendingMark = {
  cardId: string;
  abilityKey: string;
  effectKey: StoredConditionalEffectKey;
  mandatory: boolean;
  logLine: string;
};

function pushMark(state: GameState, mark: EncounterAbilityPendingMark): void {
  if (!state.turn.encounterAbilityPending) {
    state.turn.encounterAbilityPending = [];
  }
  const q = state.turn.encounterAbilityPending;
  if (
    q.some(
      (m) =>
        m.cardId === mark.cardId &&
        m.effectKey === mark.effectKey &&
        m.abilityKey === mark.abilityKey,
    )
  ) {
    return;
  }
  q.push(mark);
}

/**
 * Queue onEncounterAnyIceOncePerTurn. Also records the first ice encountered
 * this turn on the run it happens in (Scrubbed).
 */
export function noteEncounterAnyIceOncePerTurn(state: GameState): void {
  const encountered = state.run?.encounter?.iceId;
  if (state.run && encountered && !state.turn.iceEncounteredThisTurn) {
    state.turn.iceEncounteredThisTurn = true;
    state.run.firstEncounteredIceId = encountered;
  }
  const used = state.turn.encounterAnyIceUsedIds ?? [];
  const ids = [state.runner.identityId, ...state.runner.installed];
  for (const id of ids) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onEncounterAnyIceOncePerTurn) continue;
    // Used only once its optional part is carried out (CR 9.6.9d).
    if (used.includes(id)) continue;
    pushMark(state, {
      cardId: id,
      abilityKey: "on-encounter-any-ice-once",
      effectKey: "onEncounterAnyIceOncePerTurn",
      mandatory: false,
      logLine: `${card.title} becomes pending — encounter ice, once this turn (CR 6.5).`,
    });
  }
}

/** The once-per-turn encounter ability of `cardId` was used (CR 9.6.9d). */
export function noteEncounterAnyIceAbilityUsed(
  state: GameState,
  cardId: string,
): void {
  const used = state.turn.encounterAnyIceUsedIds ?? [];
  if (!used.includes(cardId)) {
    state.turn.encounterAnyIceUsedIds = [...used, cardId];
  }
}

/** Queue Compile-class runEvent.onFirstEncounterThisRun. */
export function noteCompileFirstEncounter(state: GameState): void {
  const run = state.run;
  const eventId = state.playedRunEventId;
  if (!run || !eventId || run.compileFirstEncounterFired) return;
  if (abilitiesSuppressed(state, eventId)) return;
  const event = state.cards[eventId];
  if (!event?.runEvent?.onFirstEncounterThisRun) return;
  run.compileFirstEncounterFired = true;
  pushMark(state, {
    cardId: eventId,
    abilityKey: "run-event-first-encounter",
    effectKey: "runEvent.onFirstEncounterThisRun",
    mandatory: false,
    logLine: `${event.title} becomes pending — first encounter this run (CR 6.5).`,
  });
}

// From hostEncounterHooks.ts.
/**
 * Host-encounter and encounter-rezzed-after-approach conditionals.
 * Notes queues / MetPending for 10.3.1a (phase 3).
 */

/** Chisel / Eavesdrop: hosted onHostEncounter — queue host ice id. */
export function noteHostEncounter(state: GameState, iceId: string): void {
  const ice = state.cards[iceId];
  if (!ice) return;
  const hosteds = [
    ...state.runner.installed.filter(
      (tid) => state.cards[tid]?.hostId === iceId,
    ),
    ...(ice.hostedCardIds ?? []),
  ];
  const seen = new Set<string>();
  let any = false;
  for (const tid of hosteds) {
    if (seen.has(tid)) continue;
    seen.add(tid);
    if (abilitiesSuppressed(state, tid)) continue;
    const hosted = state.cards[tid];
    if (!hosted?.onHostEncounter || hosted.hostId !== iceId) continue;
    any = true;
    break;
  }
  if (!any) return;
  if (!state.turn.hostEncounterPendingIceIds) {
    state.turn.hostEncounterPendingIceIds = [];
  }
  if (state.turn.hostEncounterPendingIceIds.includes(iceId)) return;
  state.turn.hostEncounterPendingIceIds.push(iceId);
}

/**
 * Identity onEncounterRezzedAfterApproach — note when ice was rezzed during
 * approach of this encounter.
 */
function noteEncounterRezzedAfterApproach(state: GameState): void {
  if (state.turn.encounterRezzedAfterApproachMetPending) return;
  const id = state.runner.identityId;
  const card = state.cards[id];
  if (!card?.onEncounterRezzedAfterApproach) return;
  if (abilitiesSuppressed(state, id)) return;
  state.turn.encounterRezzedAfterApproachMetPending = true;
}

// From firstEncounterPassHooks.ts.
/**
 * First encounter each run (Baklan), first pass ice each turn (Khan), and
 * first pass rezzed code gate/sentry (Sisyphus). Notes MetPending for
 * 10.3.1a (phase 3).
 */

/** Baklan-class sources on the Runner rig. */
export function firstEncounterEachRunSourceIds(state: GameState): string[] {
  const eligible: string[] = [];
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    if (state.cards[id]?.onFirstEncounterEachRun) eligible.push(id);
  }
  return eligible;
}

/**
 * Record that the first actual encounter of the run began. Does not mark
 * pending; `markConditionalAbilities` owns that (CR 10.3.1a).
 */
export function noteFirstEncounterEachRun(state: GameState): void {
  if (!state.run) return;
  if (state.run.onFirstEncounterEachRunFired) return;
  if (state.run.firstEncounterEachRunMetPending) return;
  const iceId = state.run.encounter?.iceId;
  if (iceId && (state.run.bypassedIceIds ?? []).includes(iceId)) return;
  if (firstEncounterEachRunSourceIds(state).length === 0) return;
  state.run.onFirstEncounterEachRunFired = true;
  state.run.firstEncounterEachRunMetPending = true;
}

/** Khan: first ice passed this turn. */
export function noteFirstPassIce(state: GameState): void {
  if (state.turn.bmFirstPassIceUsedThisTurn) return;
  if (state.turn.firstPassIceMetPending) return;
  const khan = state.cards[state.runner.identityId];
  if (!khan?.onFirstPassIceEachTurn || abilitiesSuppressed(state, khan.id)) {
    return;
  }
  state.turn.firstPassIceMetPending = true;
}

/**
 * Sisyphus: first pass of rezzed code gate or sentry this turn. Sets
 * `pendingReencounterIceId` for the scored ability's choice; does not mark
 * pending (CR 10.3.1a).
 */
export function noteSisyphusFirstPass(state: GameState, iceId: string): void {
  if (state.turn.sisyphusPassUsedThisTurn) return;
  if (state.turn.sisyphusPassMetPending) return;
  if (!state.run) return;
  const ice = state.cards[iceId];
  if (!ice?.rezzed) return;
  const subtypes = ice.subtypes ?? [];
  if (!subtypes.includes("code gate") && !subtypes.includes("sentry")) {
    return;
  }
  let scoredId: string | null = null;
  for (const sid of state.corp.scoreArea) {
    if (abilitiesSuppressed(state, sid)) continue;
    if (state.cards[sid]?.onFirstPassRezzedCodeGateOrSentryThisTurn) {
      scoredId = sid;
      break;
    }
  }
  if (!scoredId) return;
  state.turn.sisyphusPassMetPending = true;
  state.run.pendingReencounterIceId = iceId;
}

// ---------------------------------------------------------------------------
// Bypass (CR 6.5.8)
// ---------------------------------------------------------------------------

// From bypassHooks.ts.
/**
 * Bypass conditionals (ice + Runner onBypass). Notes queues for 10.3.1a
 * (phase 3). Jeitinho heap-install-on-bypass is noted separately as an
 * inline conditional by `fireOnBypassTriggers`.
 */

/**
 * Queue ice and Runner-installed onBypass sources for the next 10.3.1a
 * checkpoint.
 */
export function noteBypassTriggers(state: GameState, iceId: string): void {
  const bypassed = state.cards[iceId];
  if (!state.turn.bypassPendingSourceIds) {
    state.turn.bypassPendingSourceIds = [];
  }
  const queue = state.turn.bypassPendingSourceIds;
  if (bypassed?.onBypass && !abilitiesSuppressed(state, iceId)) {
    if (!queue.includes(iceId)) queue.push(iceId);
  }
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    if (!state.cards[id]?.onBypass) continue;
    if (!queue.includes(id)) queue.push(id);
  }
}

// ---------------------------------------------------------------------------
// Encounter ends (CR 6.9.3e)
// ---------------------------------------------------------------------------

// From encounterEndHooks.ts.
/**
 * Encounter-end conditionals (rezzed / rezzed-this-turn / not-fully-broken /
 * printed-subroutine-broken). Notes queues for 10.3.1a (phase 3).
 */

function pushPendingIceId(
  state: GameState,
  key:
    | "encounterEndPendingIds"
    | "encounterEndRezzedThisTurnPendingIds"
    | "encounterEndNotFullyBrokenPendingIds"
    | "encounterEndPrintedSubBrokenPendingIds",
  iceId: string,
): void {
  if (!state.turn[key]) {
    state.turn[key] = [];
  }
  if (state.turn[key]!.includes(iceId)) return;
  state.turn[key]!.push(iceId);
}

/** Knowledge Seeker-class: encounter with this rezzed ice ends. */
export function noteEncounterEndIfRezzed(
  state: GameState,
  iceId: string,
): void {
  const ice = state.cards[iceId];
  if (!ice?.onEncounterEnd || !ice.rezzed) return;
  pushPendingIceId(state, "encounterEndPendingIds", iceId);
}

/** Cloud Eater: encounter ends if this ice was rezzed this turn. */
function noteEncounterEndIfRezzedThisTurn(
  state: GameState,
  iceId: string,
): void {
  const ice = state.cards[iceId];
  if (!ice?.onEncounterEndIfRezzedThisTurn) return;
  pushPendingIceId(state, "encounterEndRezzedThisTurnPendingIds", iceId);
}

/** Anansi: encounter ends without a full break. */
function noteEncounterEndIfNotFullyBroken(
  state: GameState,
  iceId: string,
): void {
  const ice = state.cards[iceId];
  if (!ice?.onEncounterEndIfNotFullyBroken) return;
  pushPendingIceId(state, "encounterEndNotFullyBrokenPendingIds", iceId);
}

/** Mirāju: encounter ends after a printed subroutine was broken. */
function noteEncounterEndIfPrintedSubroutineBroken(
  state: GameState,
  iceId: string,
): void {
  const ice = state.cards[iceId];
  if (!ice?.onEncounterEndIfPrintedSubroutineBroken) return;
  pushPendingIceId(state, "encounterEndPrintedSubBrokenPendingIds", iceId);
}

// ---------------------------------------------------------------------------
// Pass ice (CR 6.9.4a)
// ---------------------------------------------------------------------------

// From passIceHooks.ts.
/**
 * Pass-ice conditionals (unrezzed / rezzed / ice onPass / host / protecting
 * this server). Notes MetPending for 10.3.1a (phase 3).
 */

/** Runner onPassUnrezzedIce — queue for 10.3.1a. */
function notePassUnrezzedIce(state: GameState): void {
  if (state.turn.passUnrezzedIceMetPending) return;
  const has = state.runner.installed.some((id) => {
    if (abilitiesSuppressed(state, id)) return false;
    return Boolean(state.cards[id]?.onPassUnrezzedIce);
  });
  if (!has) return;
  state.turn.passUnrezzedIceMetPending = true;
}

/** Runner onPassRezzedIce — queue for 10.3.1a. */
export function notePassRezzedIce(state: GameState): void {
  if (state.turn.passRezzedIceMetPending) return;
  const has = state.runner.installed.some((id) => {
    if (abilitiesSuppressed(state, id)) return false;
    return Boolean(state.cards[id]?.onPassRezzedIce);
  });
  if (!has) return;
  state.turn.passRezzedIceMetPending = true;
}

/** Ice onPass — queue the passed ice id for 10.3.1a. */
function noteIceOnPass(state: GameState, iceId: string): void {
  if (!state.turn.passIceOnPassPendingIds) {
    state.turn.passIceOnPassPendingIds = [];
  }
  if (state.turn.passIceOnPassPendingIds.includes(iceId)) return;
  state.turn.passIceOnPassPendingIds.push(iceId);
}

/** Hosted onPassHost — queue the host ice id for 10.3.1a. */
function notePassHost(state: GameState, iceId: string): void {
  const has = state.runner.installed.some((hid) => {
    if (abilitiesSuppressed(state, hid)) return false;
    const hostee = state.cards[hid];
    return Boolean(hostee?.onPassHost && hostee.hostId === iceId);
  });
  if (!has) return;
  if (!state.turn.passHostPendingIceIds) {
    state.turn.passHostPendingIceIds = [];
  }
  if (state.turn.passHostPendingIceIds.includes(iceId)) return;
  state.turn.passHostPendingIceIds.push(iceId);
}

/**
 * Upgrade onPassRezzedIceProtectingThisServer — queue the attacked server
 * for 10.3.1a.
 */
function notePassRezzedIceProtectingServer(
  state: GameState,
  serverId: string,
): void {
  const server = state.servers[serverId as keyof typeof state.servers];
  const has = (server?.root ?? []).some((upId) => {
    if (abilitiesSuppressed(state, upId)) return false;
    const up = state.cards[upId];
    return Boolean(up?.rezzed && up.onPassRezzedIceProtectingThisServer);
  });
  if (!has) return;
  if (!state.turn.passProtectingServerPendingIds) {
    state.turn.passProtectingServerPendingIds = [];
  }
  if (state.turn.passProtectingServerPendingIds.includes(serverId)) return;
  state.turn.passProtectingServerPendingIds.push(serverId);
}

// ---------------------------------------------------------------------------
// Approach the server (CR 6.9.4g)
// ---------------------------------------------------------------------------

// From approachServerHooks.ts.
/**
 * Approach-server and pass-all-ice-protecting-server conditionals.
 * Notes queues for 10.3.1a (phase 3).
 */

/** Nanisivik-class: queue a rezzed root onApproachServer card id. */
export function noteApproachServer(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  // A rezzed root card, or the Corp's identity (CR 1.8.3a).
  const active = card?.rezzed || cardId === state.corp.identityId;
  if (!card?.onApproachServer || !active) return;
  if (abilitiesSuppressed(state, cardId)) return;
  if (!state.turn.approachServerPendingIds) {
    state.turn.approachServerPendingIds = [];
  }
  if (state.turn.approachServerPendingIds.includes(cardId)) return;
  state.turn.approachServerPendingIds.push(cardId);
}

/**
 * Queue the attacked server when all ice protecting it has been passed
 * (root onPassAllIceProtectingServer).
 */
function notePassAllIceProtectingServer(
  state: GameState,
  serverId: string,
): void {
  const server = state.servers[serverId as keyof typeof state.servers];
  const has = (server?.root ?? []).some((id) => {
    if (abilitiesSuppressed(state, id)) return false;
    const card = state.cards[id];
    return Boolean(card?.rezzed && card.onPassAllIceProtectingServer);
  });
  if (!has) return;
  if (!state.turn.passAllIceProtectingServerPendingIds) {
    state.turn.passAllIceProtectingServerPendingIds = [];
  }
  if (state.turn.passAllIceProtectingServerPendingIds.includes(serverId)) {
    return;
  }
  state.turn.passAllIceProtectingServerPendingIds.push(serverId);
}

// ---------------------------------------------------------------------------
// Successful run (CR 6.9.5a)
// ---------------------------------------------------------------------------

// From successfulRunHooks.ts.
/**
 * Successful-run conditionals (onSuccessfulRun). Notes queues for 10.3.1a
 * (phase 3). Caller tracks once-per-turn fired ids.
 */

/** Queue a card id whose onSuccessfulRun met. */
export function noteOnSuccessfulRun(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  if (!card?.onSuccessfulRun) return;
  if (abilitiesSuppressed(state, cardId)) return;
  if (!state.turn.successfulRunPendingIds) {
    state.turn.successfulRunPendingIds = [];
  }
  if (state.turn.successfulRunPendingIds.includes(cardId)) return;
  state.turn.successfulRunPendingIds.push(cardId);
}

// From successfulRunServerHooks.ts.
/**
 * Corp root successful-run server abilities. Notes structured marks for
 * 10.3.1a (phase 3).
 */

type SuccessfulRunServerPendingMark = {
  cardId: string;
  abilityKey: string;
  effectKey: StoredConditionalEffectKey;
  mandatory: boolean;
  logLine: string;
};

function pushServerSuccessMark(
  state: GameState,
  mark: SuccessfulRunServerPendingMark,
): void {
  if (!state.turn.successfulRunServerPending) {
    state.turn.successfulRunServerPending = [];
  }
  const q = state.turn.successfulRunServerPending;
  if (
    q.some(
      (m) =>
        m.cardId === mark.cardId &&
        m.effectKey === mark.effectKey &&
        m.abilityKey === mark.abilityKey,
    )
  ) {
    return;
  }
  q.push(mark);
}

/** Queue rezzed-root successful-run abilities on the attacked server. */
export function noteSuccessfulRunServerAbilities(state: GameState): void {
  const run = state.run;
  if (!run || run.successful !== true) return;
  const server = state.servers[run.attackedServerId];
  if (!server) return;
  for (const id of [...server.root]) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.rezzed) continue;
    // A root card's onSuccessfulRun (Adrian Seis, Hokusai Grid) is marked
    // with the other successful-run abilities in the run.success step; one
    // trigger makes one instance (CR 9.6.4b).
    if (card.onSuccessfulRunOnThisServer) {
      pushServerSuccessMark(state, {
        cardId: id,
        abilityKey: "on-successful-run-on-this-server",
        effectKey: "onSuccessfulRunOnThisServer",
        mandatory: true,
        logLine: `${card.title} becomes pending — successful run on this server (CR ${CR.successfulRun.number}).`,
      });
    }
    if (card.onSuccessfulRunThisServer) {
      pushServerSuccessMark(state, {
        cardId: id,
        abilityKey: "on-successful-run-this-server",
        effectKey: "onSuccessfulRunThisServer",
        mandatory: true,
        logLine: `${card.title} becomes pending — successful run on this server (CR ${CR.successfulRun.number}).`,
      });
    }
  }
}

// From successfulRunOnRdHooks.ts.
/**
 * Successful R&D run conditionals (Chakana). Notes queues for 10.3.1a (phase 3).
 */

/** Queue a Runner-installed onSuccessfulRunOnRd card id. */
export function noteSuccessfulRunOnRd(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  if (!card?.onSuccessfulRunOnRd) return;
  if (abilitiesSuppressed(state, cardId)) return;
  if (!state.turn.successfulRunOnRdPendingIds) {
    state.turn.successfulRunOnRdPendingIds = [];
  }
  if (state.turn.successfulRunOnRdPendingIds.includes(cardId)) return;
  state.turn.successfulRunOnRdPendingIds.push(cardId);
}

// From otherServerSuccessHooks.ts.
/**
 * Successful run on another server (Sacrifice Zone). Notes queues for 10.3.1a
 * (phase 3). Caller tracks once-per-turn used ids.
 */

/**
 * Queue a faceup/rezzed root card whose onSuccessfulRunOtherServerOncePerTurn
 * met. Caller filters attacked server and once-per-turn used set.
 */
export function noteSuccessfulRunOtherServer(
  state: GameState,
  cardId: string,
): void {
  const card = state.cards[cardId];
  if (!card?.onSuccessfulRunOtherServerOncePerTurn) return;
  if (abilitiesSuppressed(state, cardId)) return;
  // Public faceup agendas are neither rezzed nor unrezzed.
  if (!card.faceup && !card.rezzed) return;
  if (!state.turn.otherServerSuccessPendingIds) {
    state.turn.otherServerSuccessPendingIds = [];
  }
  if (state.turn.otherServerSuccessPendingIds.includes(cardId)) return;
  state.turn.otherServerSuccessPendingIds.push(cardId);
}

// From firstSuccessfulRunHooks.ts.
/**
 * First successful-run families this turn (PAN-Weave / RNG Key / Zenit /
 * Virtuoso). Notes MetPending for 10.3.1a (phase 3).
 */

/** Runner rig + identity sources for a first-successful-run Effect key. */
export function firstSuccessfulRunSourceIds(
  state: GameState,
  effectKey: StoredConditionalEffectKey,
): string[] {
  const eligible: string[] = [];
  for (const id of [...state.runner.installed, state.runner.identityId]) {
    if (!id || abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card) continue;
    if (!(card as unknown as Record<string, unknown>)[effectKey]) continue;
    eligible.push(id);
  }
  return eligible;
}

/** PAN-Weave-class: first successful HQ run this turn. */
export function noteFirstSuccessfulHqRun(state: GameState): void {
  if (state.turn.firstSuccessfulHqRunMetPending) return;
  if (
    firstSuccessfulRunSourceIds(state, "onFirstSuccessfulHqRunThisTurn")
      .length === 0
  ) {
    return;
  }
  state.turn.firstSuccessfulHqRunMetPending = true;
}

/** RNG Key-class: first successful HQ or R&D run this turn. */
function noteFirstSuccessfulHqOrRdRun(state: GameState): void {
  if (state.turn.firstSuccessfulHqOrRdRunMetPending) return;
  if (
    firstSuccessfulRunSourceIds(state, "onFirstSuccessfulHqOrRdRunThisTurn")
      .length === 0
  ) {
    return;
  }
  state.turn.firstSuccessfulHqOrRdRunMetPending = true;
}

/** Zenit-class: first successful central run this turn. */
function noteFirstSuccessfulCentralRun(state: GameState): void {
  if (state.turn.firstSuccessfulCentralRunMetPending) return;
  if (
    firstSuccessfulRunSourceIds(state, "onFirstSuccessfulCentralRunThisTurn")
      .length === 0
  ) {
    return;
  }
  state.turn.firstSuccessfulCentralRunMetPending = true;
}

/** Virtuoso-class: first successful run on the mark this turn. */
function noteFirstSuccessfulMarkRun(state: GameState): void {
  if (state.turn.firstSuccessfulMarkRunMetPending) return;
  if (
    firstSuccessfulRunSourceIds(state, "onFirstSuccessfulMarkRunThisTurn")
      .length === 0
  ) {
    return;
  }
  state.turn.firstSuccessfulMarkRunMetPending = true;
}

// ---------------------------------------------------------------------------
// Unsuccessful run (CR 6.9.6c)
// ---------------------------------------------------------------------------

// From unsuccessfulRunHooks.ts.
/**
 * First unsuccessful run this turn (John Masanori-class). Notes MetPending
 * for 10.3.1a (phase 3).
 */

/**
 * Sources that may mark for first unsuccessful run this turn (Runner rig /
 * identities / rezzed Corp root+ice).
 */
export function firstUnsuccessfulRunSourceIds(state: GameState): string[] {
  const eligible: string[] = [];
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    if (state.cards[id]?.onFirstUnsuccessfulRunThisTurn) eligible.push(id);
  }
  for (const id of [state.runner.identityId, state.corp.identityId]) {
    if (!id || abilitiesSuppressed(state, id)) continue;
    if (state.cards[id]?.onFirstUnsuccessfulRunThisTurn) eligible.push(id);
  }
  for (const server of Object.values(state.servers)) {
    for (const id of [...server.root, ...server.ice]) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (!card?.rezzed || !card.onFirstUnsuccessfulRunThisTurn) continue;
      eligible.push(id);
    }
  }
  return eligible;
}

/**
 * Record that the first unsuccessful run of the turn was declared. Does not
 * mark pending; `markConditionalAbilities` owns that (CR 10.3.1a).
 */
export function noteFirstUnsuccessfulRun(state: GameState): void {
  if (state.turn.firstUnsuccessfulRunMetPending) return;
  if (firstUnsuccessfulRunSourceIds(state).length === 0) return;
  state.turn.firstUnsuccessfulRunMetPending = true;
}

// From unsuccessfulRunServerHooks.ts.
/**
 * Corp root unsuccessful-run server abilities. Notes queues for 10.3.1a
 * (phase 3).
 */

/** Queue rezzed-root onUnsuccessfulRunOnThisServer on the attacked server. */
export function noteUnsuccessfulRunServerAbilities(state: GameState): void {
  const run = state.run;
  if (!run) return;
  const server = state.servers[run.attackedServerId];
  if (!server) return;
  for (const id of [...server.root]) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.rezzed || !card.onUnsuccessfulRunOnThisServer) continue;
    if (!state.turn.unsuccessfulRunServerPendingIds) {
      state.turn.unsuccessfulRunServerPendingIds = [];
    }
    if (state.turn.unsuccessfulRunServerPendingIds.includes(id)) continue;
    state.turn.unsuccessfulRunServerPendingIds.push(id);
  }
}

// ---------------------------------------------------------------------------
// Run ends (CR 6.9.6d)
// ---------------------------------------------------------------------------

// From successfulRunEndHooks.ts.
/**
 * Successful-run-end conditionals (Doppelgänger / Dedicated Response Team).
 * Notes queues for 10.3.1a (phase 3).
 */

/**
 * Queue a Runner-installed onSuccessfulRunEndOncePerTurn card id.
 * Caller tracks once-per-turn fired ids.
 */
export function noteSuccessfulRunEndOncePerTurn(
  state: GameState,
  cardId: string,
): void {
  const card = state.cards[cardId];
  if (!card?.onSuccessfulRunEndOncePerTurn) return;
  if (abilitiesSuppressed(state, cardId)) return;
  if (!state.turn.successfulRunEndOncePendingIds) {
    state.turn.successfulRunEndOncePendingIds = [];
  }
  if (state.turn.successfulRunEndOncePendingIds.includes(cardId)) return;
  state.turn.successfulRunEndOncePendingIds.push(cardId);
}

/**
 * Queue an onSuccessfulRunEnd card id: a rezzed Corp card or a Runner card
 * in the rig (an active card, CR 1.8.3a).
 */
export function noteSuccessfulRunEnd(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  if (!card?.onSuccessfulRunEnd) return;
  if (
    card.side === "corp"
      ? !card.rezzed
      : !state.runner.installed.includes(cardId)
  ) {
    return;
  }
  if (abilitiesSuppressed(state, cardId)) return;
  if (!state.turn.successfulRunEndPendingIds) {
    state.turn.successfulRunEndPendingIds = [];
  }
  if (state.turn.successfulRunEndPendingIds.includes(cardId)) return;
  state.turn.successfulRunEndPendingIds.push(cardId);
}

// ---------------------------------------------------------------------------
// Stored run-timing conditionals (CR 9.6.2)
// ---------------------------------------------------------------------------

// From runTimingHooks.ts.
/**
 * Run-timing conditionals (encounter / pass / approach / successful-run
 * first-*) marked onto the pending bag (CR 9.6.2).
 */

function noteAndCheckpointStored(
  state: GameState,
  items: StoredConditionalMark[],
  openedBy: string,
): boolean {
  noteStoredConditionals(state, items);
  if ((state.turn.storedConditionalPending ?? []).length === 0) return false;
  checkpointAfterInstruction(state, openedBy);
  return Boolean(
    state.pendingChoice ||
    state.pendingTags ||
    state.pendingDamage ||
    state.psi ||
    state.trace ||
    state.done,
  );
}

function mark(
  state: GameState,
  sourceId: string,
  effectKey: StoredConditionalEffectKey,
  abilityKey: string,
  logSuffix: string,
  controller: "corp" | "runner" = "runner",
): StoredConditionalMark | null {
  const card = state.cards[sourceId];
  if (!card) return null;
  // Only a card that has this ability can meet its condition (CR 9.6.2).
  if (!effectFromKey(card, effectKey)) return null;
  return {
    abilityKey,
    sourceId,
    controller,
    mandatory: true,
    effectKey,
    logLine: `${card.title} becomes pending — ${logSuffix}.`,
  };
}

/** Baklan-class: first actual encounter each run. */
export function fireOnFirstEncounterEachRun(state: GameState): boolean {
  const items: StoredConditionalMark[] = [];
  for (const rid of state.runner.installed) {
    if (abilitiesSuppressed(state, rid)) continue;
    const card = state.cards[rid];
    if (!card?.onFirstEncounterEachRun) continue;
    const m = mark(
      state,
      rid,
      "onFirstEncounterEachRun",
      "on-first-encounter-each-run",
      "first encounter this run",
    );
    if (m) items.push(m);
  }
  return noteAndCheckpointStored(state, items, "runTiming.stored");
}

export function fireOnPassUnrezzedIce(state: GameState): boolean {
  const items: StoredConditionalMark[] = [];
  for (const rid of [...state.runner.installed]) {
    // CR 9.12.1d — blanked sources do not mark (fire path also suppresses).
    if (abilitiesSuppressed(state, rid)) continue;
    const card = state.cards[rid];
    if (!card?.onPassUnrezzedIce) continue;
    const m = mark(
      state,
      rid,
      "onPassUnrezzedIce",
      "on-pass-unrezzed-ice",
      "unrezzed ice passed",
    );
    if (m) items.push(m);
  }
  return noteAndCheckpointStored(state, items, "runTiming.stored");
}

export function fireOnPassRezzedIce(state: GameState): boolean {
  const items: StoredConditionalMark[] = [];
  for (const rid of [...state.runner.installed]) {
    if (abilitiesSuppressed(state, rid)) continue;
    const card = state.cards[rid];
    if (!card?.onPassRezzedIce) continue;
    const m = mark(
      state,
      rid,
      "onPassRezzedIce",
      "on-pass-rezzed-ice",
      "rezzed ice passed",
    );
    if (m) items.push(m);
  }
  return noteAndCheckpointStored(state, items, "runTiming.stored");
}

export function fireOnPassRezzedIceProtectingThisServer(
  state: GameState,
  serverId: string,
): boolean {
  const server = state.servers[serverId as keyof typeof state.servers];
  const items: StoredConditionalMark[] = [];
  for (const upId of server?.root ?? []) {
    // CR 9.12.1d — blanked upgrades do not mark (fire path also suppresses).
    if (abilitiesSuppressed(state, upId)) continue;
    const up = state.cards[upId];
    if (!up?.rezzed || !up.onPassRezzedIceProtectingThisServer) continue;
    const m = mark(
      state,
      upId,
      "onPassRezzedIceProtectingThisServer",
      "on-pass-rezzed-ice-protecting-this-server",
      "rezzed ice protecting this server passed",
      "corp",
    );
    if (m) items.push(m);
  }
  return noteAndCheckpointStored(state, items, "runTiming.stored");
}

function fireRunnerAndIdentity(
  state: GameState,
  effectKey: StoredConditionalEffectKey,
  abilityKey: string,
  logSuffix: string,
): boolean {
  const items: StoredConditionalMark[] = [];
  for (const id of [...state.runner.installed, state.runner.identityId]) {
    if (abilitiesSuppressed(state, id)) continue;
    const m = mark(state, id, effectKey, abilityKey, logSuffix);
    if (m) items.push(m);
  }
  return noteAndCheckpointStored(state, items, "runTiming.stored");
}

export function fireOnFirstSuccessfulHqRunThisTurn(state: GameState): boolean {
  return fireRunnerAndIdentity(
    state,
    "onFirstSuccessfulHqRunThisTurn",
    "on-first-successful-hq-run-this-turn",
    "first successful HQ run this turn",
  );
}

// ---------------------------------------------------------------------------
// The table: which hooks each timing point of a run notes, in order.
// ---------------------------------------------------------------------------

/**
 * The points of a run at which abilities meet their conditions (CR 6.9). A
 * step notes a timing point once; the checkpoint that follows the step marks
 * what was noted (CR 10.3.1a).
 */
export type RunHookTiming =
  | "run_begins"
  | "approach_ice"
  | "encounter_ice"
  | "encounter_ice_not_bypassed"
  | "bypass_ice"
  | "encounter_ends"
  | "pass_ice"
  | "pass_all_ice"
  | "approach_server"
  | "successful_run"
  | "unsuccessful_run"
  | "run_ends";

/** What the step knows that a hook's condition reads. */
export type RunHookContext = {
  /** The ice approached, encountered, bypassed or passed. */
  iceId?: string;
  /** Passing this ice was replaced by a move (Mirāju, CR 6.1.3e). */
  passReplaced?: boolean;
  /** The first successful run on HQ this turn. */
  firstSuccessfulHq?: boolean;
  /** The first successful run on a central server this turn. */
  firstSuccessfulCentral?: boolean;
  /** The first unsuccessful run this turn. */
  firstUnsuccessful?: boolean;
};

type RunHook = {
  timing: RunHookTiming;
  /** Which abilities the row notes (cards named as examples). */
  name: string;
  /** The rule number of the timing point. */
  cr: string;
  note: (state: GameState, ctx: RunHookContext) => void;
};

function bypassedThisRun(state: GameState, iceId: string): boolean {
  return (state.run?.bypassedIceIds ?? []).includes(iceId);
}

/**
 * Every run hook, grouped by timing point in the order of a run (CR 6.9).
 * Within a timing point the rows are noted in table order; abilities that
 * meet their condition at the same time are ordered at the checkpoint
 * (CR 9.6.8, 10.3.1a), not here.
 */
export const RUN_HOOKS: readonly RunHook[] = [
  // The run begins (CR 6.9.1c).
  {
    timing: "run_begins",
    name: "when a run begins (rig, lockdowns)",
    cr: "6.9.1c",
    note: (s) => {
      for (const id of s.runner.installed) noteOnRunBegin(s, id);
      for (const id of activeLockdownIds(s)) noteOnRunBegin(s, id);
    },
  },
  {
    timing: "run_begins",
    name: "first R&D run each turn (Padma)",
    cr: "6.9.1c",
    note: (s) => {
      if (s.run?.attackedServerId === "rd") noteFirstRdRunBegin(s);
    },
  },
  {
    timing: "run_begins",
    name: "first run each turn (Stegodon, Tributary)",
    cr: "6.9.1c",
    note: (s) => noteFirstRunBegin(s),
  },
  {
    timing: "run_begins",
    name: "first Archives run each turn (Front Company)",
    cr: "6.9.1c",
    note: (s) => {
      if (s.run?.attackedServerId === "archives") noteFirstArchivesRunBegin(s);
    },
  },
  {
    timing: "run_begins",
    name: "first run on a server with enough ice (Daredevil)",
    cr: "6.9.1c",
    note: (s) => noteDaredevilFirstRun(s),
  },
  // Approach ice (CR 6.9.2a).
  {
    timing: "approach_ice",
    name: "when the Runner approaches ice (Midori, Mitra Aman)",
    cr: "6.9.2a",
    note: (s) => {
      const server = s.run ? s.servers[s.run.attackedServerId] : undefined;
      for (const id of server?.root ?? []) {
        const card = s.cards[id];
        if (!card?.rezzed || !card.onApproachIce) continue;
        if (abilitiesSuppressed(s, id)) continue;
        // Midori's "once per run": used only when its optional part is
        // carried out (CR 9.6.9d); the kind that carries it out records it.
        if (
          card.onApproachIceOncePerRun &&
          (s.run?.approachIceTriggersFiredIds ?? []).includes(id)
        ) {
          continue;
        }
        noteOnApproachIce(s, id);
      }
    },
  },
  // Encounter ice (CR 6.9.3a).
  {
    timing: "encounter_ice",
    name: "encountering ice rezzed during its approach (identity)",
    cr: "6.9.3a",
    note: (s, ctx) => {
      if (
        ctx.iceId !== undefined &&
        s.run?.iceRezzedDuringApproachId === ctx.iceId &&
        s.cards[s.runner.identityId]?.onEncounterRezzedAfterApproach
      ) {
        noteEncounterRezzedAfterApproach(s);
      }
    },
  },
  {
    timing: "encounter_ice",
    name: "first encounter each turn",
    cr: "6.9.3a",
    note: (s) => noteEncounterAnyIceOncePerTurn(s),
  },
  {
    timing: "encounter_ice",
    name: "first encounter each turn (Compile)",
    cr: "6.9.3a",
    note: (s) => noteCompileFirstEncounter(s),
  },
  // An encounter the Runner did not bypass (CR 6.5.8a): noted after the
  // bypass offer, since a bypass ends the encounter as it begins.
  {
    timing: "encounter_ice_not_bypassed",
    name: "first encounter each run (Baklan)",
    cr: "6.9.3a",
    note: (s) => noteFirstEncounterEachRun(s),
  },
  {
    timing: "encounter_ice_not_bypassed",
    name: "encountering the host ice (Chisel, Eavesdrop)",
    cr: "6.9.3a",
    note: (s, ctx) => {
      if (!s.pendingChoice && ctx.iceId) noteHostEncounter(s, ctx.iceId);
    },
  },
  // Bypass (CR 6.5.8).
  {
    timing: "bypass_ice",
    name: "when the Runner bypasses ice",
    cr: "6.5.8a",
    note: (s, ctx) => {
      if (ctx.iceId) noteBypassTriggers(s, ctx.iceId);
    },
  },
  // The encounter ends (CR 6.9.3e).
  {
    timing: "encounter_ends",
    name: "encounter with ice rezzed this turn ends (Cloud Eater)",
    cr: "6.9.3e",
    note: (s, ctx) => {
      const ice = ctx.iceId ? s.cards[ctx.iceId] : undefined;
      if (
        ice?.onEncounterEndIfRezzedThisTurn &&
        (s.turn.rezzedThisTurnIds ?? []).includes(ice.id) &&
        !bypassedThisRun(s, ice.id)
      ) {
        noteEncounterEndIfRezzedThisTurn(s, ice.id);
      }
    },
  },
  {
    timing: "encounter_ends",
    name: "encounter with this ice ends (Knowledge Seeker)",
    cr: "6.9.3e",
    note: (s, ctx) => {
      if (ctx.iceId) noteEncounterEndIfRezzed(s, ctx.iceId);
    },
  },
  {
    timing: "encounter_ends",
    name: "encounter ends without a full break (Anansi)",
    cr: "6.9.3e",
    note: (s, ctx) => {
      const ice = ctx.iceId ? s.cards[ctx.iceId] : undefined;
      if (
        ice?.onEncounterEndIfNotFullyBroken &&
        ice.rezzed &&
        !s.run?.encounter?.fullyBrokenByRunner
      ) {
        noteEncounterEndIfNotFullyBroken(s, ice.id);
      }
    },
  },
  {
    timing: "encounter_ends",
    name: "encounter ends with its printed subroutine broken (Mirāju)",
    cr: "6.9.3e",
    note: (s, ctx) => {
      const ice = ctx.iceId ? s.cards[ctx.iceId] : undefined;
      // A resolved subroutine is not broken (CR 6.5.7a).
      if (
        ice?.onEncounterEndIfPrintedSubroutineBroken &&
        ice.rezzed &&
        s.run?.encounter &&
        printedSubroutineBrokenByRunner(ice, s.run.encounter)
      ) {
        noteEncounterEndIfPrintedSubroutineBroken(s, ice.id);
      }
    },
  },
  // Pass ice (CR 6.9.4a).
  {
    timing: "pass_ice",
    name: "first ice passed each turn (Khan)",
    cr: "6.9.4a",
    note: (s) => noteFirstPassIce(s),
  },
  {
    timing: "pass_ice",
    name: "passing unrezzed ice",
    cr: "6.9.4a",
    note: (s, ctx) => {
      const ice = ctx.iceId ? s.cards[ctx.iceId] : undefined;
      if (ice && !ice.rezzed) notePassUnrezzedIce(s);
    },
  },
  {
    timing: "pass_ice",
    name: "passing rezzed ice",
    cr: "6.9.4a",
    note: (s, ctx) => {
      const ice = ctx.iceId ? s.cards[ctx.iceId] : undefined;
      if (ice?.rezzed && !ctx.passReplaced) notePassRezzedIce(s);
    },
  },
  {
    timing: "pass_ice",
    name: "when this ice is passed (Phoneutria)",
    cr: "6.9.4a",
    note: (s, ctx) => {
      const ice = ctx.iceId ? s.cards[ctx.iceId] : undefined;
      if (!ice?.rezzed || bypassedThisRun(s, ice.id)) return;
      if (ice.onPass && !abilitiesSuppressed(s, ice.id)) {
        noteIceOnPass(s, ice.id);
      }
    },
  },
  {
    timing: "pass_ice",
    name: "passing the host ice (Pichação)",
    cr: "6.9.4a",
    note: (s, ctx) => {
      const ice = ctx.iceId ? s.cards[ctx.iceId] : undefined;
      if (ice?.rezzed && !bypassedThisRun(s, ice.id)) notePassHost(s, ice.id);
    },
  },
  {
    timing: "pass_ice",
    name: "first rezzed code gate or sentry passed (Sisyphus)",
    cr: "6.9.4a",
    note: (s, ctx) => {
      if (ctx.iceId) noteSisyphusFirstPass(s, ctx.iceId);
    },
  },
  {
    timing: "pass_ice",
    name: "passing rezzed ice protecting this server (Code Replicator)",
    cr: "6.9.4a",
    note: (s, ctx) => {
      const ice = ctx.iceId ? s.cards[ctx.iceId] : undefined;
      if (ice?.rezzed && s.run && !s.run.passReplacedByEncounterEnd) {
        notePassRezzedIceProtectingServer(s, s.run.attackedServerId);
      }
    },
  },
  {
    timing: "pass_all_ice",
    name: "passing all ice protecting the server",
    cr: "6.9.4a",
    note: (s) => {
      if (s.run) notePassAllIceProtectingServer(s, s.run.attackedServerId);
    },
  },
  // Approach the server (CR 6.9.4g).
  {
    timing: "approach_server",
    name: "when the Runner approaches the server (Nanisivik Grid, Mti Mwekundu)",
    cr: "6.9.4g",
    note: (s) => {
      if (!s.run) return;
      const server = s.servers[s.run.attackedServerId];
      // The Corp's identity is active too (CR 1.8.3a).
      for (const id of [...(server?.root ?? []), s.corp.identityId]) {
        const card = s.cards[id];
        if (!card) continue;
        const active = card.rezzed || id === s.corp.identityId;
        if (!active || !card.onApproachServer) continue;
        if (abilitiesSuppressed(s, id)) continue;
        // Once per turn counts a use, not an offer: the install kind marks
        // it when the Corp accepts (CR 9.1.6b, 9.3.6g).
        if (
          card.onApproachServerOncePerTurn &&
          s.turn.mtiApproachFiredThisTurn
        ) {
          continue;
        }
        const fired = s.run.approachServerTriggersFiredIds ?? [];
        if (card.onApproachServerOncePerRun && fired.includes(id)) continue;
        noteApproachServer(s, id);
        if (card.onApproachServerOncePerRun) {
          s.run.approachServerTriggersFiredIds = [...fired, id];
        }
      }
    },
  },
  // Successful run (CR 6.9.5a).
  {
    timing: "successful_run",
    name: "successful run on this server (Corp upgrades)",
    cr: "6.9.5a",
    note: (s) => noteSuccessfulRunServerAbilities(s),
  },
  {
    timing: "successful_run",
    name: "whenever the Runner makes a successful run",
    cr: "6.9.5a",
    note: (s) => {
      if (!s.run) return;
      for (const id of successfulRunSourceIds(s)) queueSuccessfulRun(s, id);
    },
  },
  {
    timing: "successful_run",
    name: "successful run on R&D (Chakana)",
    cr: "6.9.5a",
    note: (s) => {
      if (s.run?.attackedServerId !== "rd") return;
      for (const id of s.runner.installed) noteSuccessfulRunOnRd(s, id);
    },
  },
  {
    timing: "successful_run",
    name: "successful run on another server (Sacrifice Zone)",
    cr: "6.9.5a",
    note: (s) => {
      if (!s.run) return;
      for (const [sid, srv] of Object.entries(s.servers)) {
        if (sid === s.run.attackedServerId) continue;
        for (const id of srv.root) {
          if (s.turn.otherServerSuccessAbilityUsedIds.includes(id)) continue;
          const before = (s.turn.otherServerSuccessPendingIds ?? []).length;
          noteSuccessfulRunOtherServer(s, id);
          if ((s.turn.otherServerSuccessPendingIds ?? []).length > before) {
            s.turn.otherServerSuccessAbilityUsedIds.push(id);
          }
        }
      }
    },
  },
  {
    timing: "successful_run",
    name: "first successful run on the mark each turn (Virtuoso)",
    cr: "6.9.5a",
    note: (s) => {
      const mark = currentMark(s);
      if (
        mark === null ||
        s.run?.attackedServerId !== mark ||
        s.turn.successfulMarkRunThisTurn
      ) {
        return;
      }
      s.turn.successfulMarkRunThisTurn = true;
      noteFirstSuccessfulMarkRun(s);
    },
  },
  {
    timing: "successful_run",
    name: "first successful HQ run each turn (PAN-Weave)",
    cr: "6.9.5a",
    note: (s, ctx) => {
      if (ctx.firstSuccessfulHq) noteFirstSuccessfulHqRun(s);
    },
  },
  {
    timing: "successful_run",
    name: "first successful HQ or R&D run each turn (RNG Key)",
    cr: "6.9.5a",
    note: (s) => {
      const sid = s.run?.attackedServerId;
      if (
        (sid !== "hq" && sid !== "rd") ||
        s.turn.dtwnFirstSuccessfulHqOrRdFired
      )
        return;
      s.turn.dtwnFirstSuccessfulHqOrRdFired = true;
      noteFirstSuccessfulHqOrRdRun(s);
    },
  },
  {
    timing: "successful_run",
    name: "first successful central run each turn (Zenit)",
    cr: "6.9.5a",
    note: (s, ctx) => {
      if (ctx.firstSuccessfulCentral) noteFirstSuccessfulCentralRun(s);
    },
  },
  // Unsuccessful run (CR 6.9.6c).
  {
    timing: "unsuccessful_run",
    name: "unsuccessful run on this server (Corp upgrades)",
    cr: "6.9.6c",
    note: (s) => noteUnsuccessfulRunServerAbilities(s),
  },
  {
    timing: "unsuccessful_run",
    name: "first unsuccessful run each turn (John Masanori)",
    cr: "6.9.6c",
    note: (s, ctx) => {
      if (ctx.firstUnsuccessful) noteFirstUnsuccessfulRun(s);
    },
  },
  // The run ends (CR 6.9.6d).
  {
    timing: "run_ends",
    name: "first successful R&D run ends each turn (Psych Mike)",
    cr: "6.9.6d",
    note: (s) => {
      if (s.run?.attackedServerId === "rd" && s.run.successful === true) {
        s.turn.rdAccessesInEndedRun = s.run.rdAccessCount ?? 0;
        noteFirstSuccessfulRunOnRdEnds(s);
      }
    },
  },
  {
    timing: "run_ends",
    name: "once per turn, a successful run ends (Doppelgänger)",
    cr: "6.9.6d",
    note: (s) => {
      if (s.run?.successful !== true) return;
      // The turn's use is recorded only when the Runner starts the run
      // (queue_start_run): declining does not use it (CR 9.6.9d, 9.3.6g).
      for (const rid of s.runner.installed) {
        if (s.turn.onSuccessfulRunEndFiredIds.includes(rid)) continue;
        noteSuccessfulRunEndOncePerTurn(s, rid);
      }
    },
  },
  {
    timing: "run_ends",
    name: "a successful run ends (Dedicated Response Team, Conduit)",
    cr: "6.9.6d",
    note: (s) => {
      if (s.run?.successful !== true) return;
      for (const server of Object.values(s.servers)) {
        for (const id of [...server.root, ...server.ice]) {
          noteSuccessfulRunEnd(s, id);
        }
      }
      for (const id of s.runner.installed) noteSuccessfulRunEnd(s, id);
    },
  },
];

/** Note every run hook of `timing`, in table order (CR 10.3.1a). */
export function noteRunHooks(
  state: GameState,
  timing: RunHookTiming,
  ctx: RunHookContext = {},
): void {
  for (const hook of RUN_HOOKS) {
    if (hook.timing === timing) hook.note(state, ctx);
  }
}

/**
 * The cards whose "whenever you make a successful run" ability can meet its
 * condition: the Runner's identity, the rig (a card hosted on ice counts
 * only for its own server, CR 4.6.6k), Runner cards hosted on ice protecting
 * the attacked server, its rezzed root and ice, lockdowns and currents.
 */
function successfulRunSourceIds(s: GameState): string[] {
  const server = s.run ? s.servers[s.run.attackedServerId] : undefined;
  const hostedOnAttackedIce = (server?.ice ?? []).flatMap((iceId) =>
    Object.entries(s.cards)
      .filter(
        ([, c]) =>
          c.hostId === iceId && c.side === "runner" && c.onSuccessfulRun,
      )
      .map(([id]) => id),
  );
  const serverCards = [...(server?.root ?? []), ...(server?.ice ?? [])].filter(
    (id) => s.cards[id]?.rezzed,
  );
  return [
    s.runner.identityId,
    ...s.runner.installed.filter((id) => !isHostedOnIce(s, id)),
    ...hostedOnAttackedIce,
    ...serverCards,
    ...activeLockdownIds(s),
    ...activeCorpCurrentIds(s),
    ...activeRunnerCurrentIds(s),
  ];
}

/** Note one card's successful-run ability, keeping its once per turn. */
function queueSuccessfulRun(s: GameState, cardId: string): void {
  const card = s.cards[cardId];
  if (!card?.onSuccessfulRun || !s.run) return;
  // The trigger condition names the server (CR 9.6.5c), so a run on another
  // server neither meets it nor uses the turn's once.
  if (
    card.onSuccessfulRunOnServer &&
    s.run.attackedServerId !== card.onSuccessfulRunOnServer
  ) {
    return;
  }
  if (
    card.onSuccessfulRunOncePerTurn &&
    s.turn.onSuccessfulRunFiredIds.includes(cardId)
  ) {
    return;
  }
  const before = (s.turn.successfulRunPendingIds ?? []).length;
  noteOnSuccessfulRun(s, cardId);
  if (
    card.onSuccessfulRunOncePerTurn &&
    (s.turn.successfulRunPendingIds ?? []).length > before
  ) {
    s.turn.onSuccessfulRunFiredIds.push(cardId);
  }
}
