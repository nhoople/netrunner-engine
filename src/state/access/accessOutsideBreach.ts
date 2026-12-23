/**
 * An access an ability grants outside a breach (CR 7.1; 6.7.4b): Quest
 * Completed's and Hangeki's installed card, Pinhole Threading's root card,
 * Otoroshi's card, Detente's random HQ card, Khusyuk's and Deep Dive's
 * set-aside cards. Each is one card's access through `accessCard`
 * (appendix 11.6), and none is a breach: no breach begins (11.5), the server
 * is not breached ("if you breached", Kasi String) and no "whenever you
 * breach" or "finish breaching" ability applies (Aumakua).
 *
 * The ability asks for the access (`accessCardOutsideBreach`); it happens
 * once nothing waits for a player and no other access is under way
 * (`startPendingAccess`). During a run it happens where the run is (in an
 * encounter for Otoroshi, CR 7.1.1; in the Success Phase in place of the
 * breach for Pinhole Threading and Khusyuk, CR 6.7.4b), and the run goes on
 * from there afterwards. With no run in progress, an access record holds it
 * (`newAccessShell`): it is neither a run nor a breach, and it is gone once
 * the access is complete.
 */
import { carryEarlierNames } from "../visibility/runCardNames.js";
import type { GameState } from "../types/game.js";
import type { ServerId } from "../types/servers.js";
import type { AccessOutsideBreach, PendingAccess } from "../types/run.js";
import { CR } from "../../timing/labels.js";
import { log } from "../setupAndEnd/createGame.js";
import { evalEffect } from "../../effects/eval.js";
import { newAccessShell } from "../run/run.js";
import { rootServerOf } from "../hostingAndTrash/host.js";
import { accessCard, accessRefusal, atAccessStep } from "./accessCard.js";
import { beginQueuedBreach } from "./access.js";

/**
 * The server `cardId` is in, for the access record: installed in or on a
 * server, or in HQ, R&D or Archives. A set-aside card is in no server; the
 * record names R&D, the deck the set-aside cards came from.
 */
function serverOf(state: GameState, cardId: string): ServerId {
  const card = state.cards[cardId];
  if (!card) return "rd";
  if (card.zone === "corp:hq") return "hq";
  if (card.zone === "corp:archives") return "archives";
  if (card.zone === "corp:rd") return "rd";
  const root = rootServerOf(state, cardId);
  if (root) return root;
  let id: string | undefined = cardId;
  for (let depth = 0; id && depth < 8; depth++) {
    const ice = /^server:(.+):ice$/.exec(state.cards[id]?.zone ?? "");
    if (ice) return ice[1]! as ServerId;
    id = state.cards[id]?.hostId ?? undefined;
  }
  return "rd";
}

/**
 * An ability grants the Runner an access to `cardId` that is not a breach
 * (CR 7.1, 6.7.4b). It begins once nothing waits for a player
 * (`startPendingAccess`).
 */
export function accessCardOutsideBreach(
  state: GameState,
  access: PendingAccess,
): void {
  // Asked for in the Success Phase before the breach: the access replaces
  // the breach, so it happens when the breach would begin (CR 6.7.4b,
  // 6.7.4c). Its next card (Information Sifting) asks from that step.
  const replacesBreach =
    state.run !== null &&
    !state.run.isPostRunBreach &&
    (state.timingKey === "run.success" ||
      state.timingKey === BREACH_WOULD_BEGIN);
  state.pendingAccess = {
    ...access,
    ...(replacesBreach ? { replacesBreach: true } : {}),
  };
}

/** The step where the run's breach would begin (appendix 11.4_5_b, CR 6.9.5b). */
const BREACH_WOULD_BEGIN = "run.breachLink";

/**
 * A breach or another access is under way, so a new access waits until it
 * ends: one access at a time (CR 7.1.9, 7.3.8). An access an ability asks
 * for during an encounter inside another access outside a breach (Otoroshi
 * forced by Ganked! during Quest Completed's access) waits for that access.
 */
function accessOrBreachInProgress(state: GameState): boolean {
  return (
    state.run !== null &&
    (atAccessStep(state) ||
      state.timingKey === "access.complete" ||
      state.timingKey.startsWith("breach.") ||
      state.run.accessOutsideBreach !== undefined)
  );
}

/** A choice, damage or other decision waits for a player. */
function waitingForPlayer(state: GameState): boolean {
  return Boolean(
    state.pendingChoice ||
    state.pendingCost ||
    state.pendingDamage ||
    state.pendingTags ||
    state.pendingTrashProgram ||
    state.pendingSabotage ||
    state.pendingExpose ||
    state.pendingTrashPrevent ||
    state.trace ||
    state.psi ||
    state.done,
  );
}

/**
 * An access waits to begin and may begin now: no player decision is open
 * and no breach or other access is under way. The timing walk stops for it
 * (so the run does not move on first), and the action that asked for it
 * starts it (`startPendingAccess`).
 */
export function pendingAccessReady(state: GameState): boolean {
  const pending = state.pendingAccess;
  return (
    pending !== null &&
    pending !== undefined &&
    // An access that replaces the breach waits for the breach's step.
    (!pending.replacesBreach || state.timingKey === BREACH_WOULD_BEGIN) &&
    !waitingForPlayer(state) &&
    !accessOrBreachInProgress(state)
  );
}

/**
 * Begin the access an ability asked for, if it may begin now
 * (`pendingAccessReady`). Returns whether it began. The access walks the
 * access procedure (`accessCard`) and, once complete, the run goes on from
 * where it was (`endAccessOutsideBreach`).
 */
export function startPendingAccess(state: GameState): boolean {
  if (!pendingAccessReady(state)) return false;
  const pending = state.pendingAccess!;
  state.pendingAccess = null;
  const card = state.cards[pending.cardId];
  if (!card) return true;
  const outside: AccessOutsideBreach = {
    sourceId: pending.sourceId,
    resumeTimingKey: null,
    ...(pending.then ? { then: pending.then } : {}),
  };
  if (!state.run) {
    state.run = newAccessShell(serverOf(state, pending.cardId), {
      runSourceId: pending.sourceId,
    });
  } else {
    // A subroutine's access (Otoroshi) interrupts the encounter, which goes
    // on from its next subroutine (CR 6.9.3, 7.1.1).
    outside.resumeTimingKey =
      state.timingKey === "run.resolveSub" ? "run.checkSubs" : state.timingKey;
    if (state.run.encounter) {
      outside.encounter = state.run.encounter;
      carryEarlierNames(
        state.run,
        "encounter",
        "accessOutsideBreach.encounter",
      );
      state.run.encounter = null;
    }
  }
  const run = state.run!;
  // In place of the breach, which does not happen (CR 6.7.4b).
  if (pending.replacesBreach) run.skipBreach = true;
  // A steal or trash during this access is none of a breach's, so it does
  // not count for "finish breaching" abilities (Aumakua; CR 6.7.4b).
  outside.priorBreachStoleOrTrashed = run.breachStoleOrTrashed ?? false;
  outside.accessNotesBefore = run.accessedCardZones?.length ?? 0;
  run.accessOutsideBreach = outside;
  if (pending.cannotStealOrTrashAgenda) {
    outside.priorCannotStealOrTrashAgendas = run.cannotStealOrTrashAgendas;
    run.cannotStealOrTrashAgendas = true;
  }
  const refusal = accessRefusal(state, pending.cardId);
  if (refusal) {
    log(
      state,
      `${refusal.reason} (CR ${refusal.cites[0]?.number ?? CR.prohibitingAccess.number}).`,
    );
    const key = endAccessOutsideBreach(state);
    state.timingKey = key;
    return true;
  }
  log(
    state,
    `${state.cards[pending.sourceId]?.title ?? "An ability"} — the Runner accesses a card, not a breach (CR ${CR.accessing.number}, ${CR.ifSuccessfulReplacesBreach.number}).`,
  );
  const done = accessCard(state, pending.cardId);
  if (!done.ok) {
    log(state, `${done.error} (CR ${done.cites[0]?.number ?? ""}).`);
  }
  return true;
}

/**
 * The access outside a breach is complete (appendix 11.6_4): what the
 * ability does afterwards resolves (`then`), and the game goes on from
 * where it was. With no run in progress the access record is gone, and the
 * player whose turn it is acts; during a run the run goes on from its step,
 * in the encounter the access interrupted. Returns the step to go to.
 */
export function endAccessOutsideBreach(state: GameState): string {
  const run = state.run;
  const outside = run?.accessOutsideBreach;
  if (!run || !outside) return "breach.access";
  run.accessOutsideBreach = undefined;
  run.accessingCardId = null;
  // Pinhole Threading's lock is for "this access" only.
  if ("priorCannotStealOrTrashAgendas" in outside) {
    run.cannotStealOrTrashAgendas = outside.priorCannotStealOrTrashAgendas;
  }
  // Stryker disable next-line ConditionalExpression: with none set aside, the run has no encounter to lose
  if (outside.encounter) {
    run.encounter = outside.encounter;
    carryEarlierNames(run, "accessOutsideBreach.encounter", "encounter");
  }
  run.breachStoleOrTrashed = outside.priorBreachStoleOrTrashed ?? false;
  // The card was accessed, but not during a breach: the run's breach later
  // neither shows it to the Runner nor counts it as accessed (CR 7.3.1,
  // 7.3.1a).
  run.accessedCardZones = (run.accessedCardZones ?? []).map((note, i) =>
    i >= (outside.accessNotesBefore ?? 0)
      ? { ...note, outsideBreach: true }
      : note,
  );
  if (outside.then) {
    const r = evalEffect({ state, sourceId: outside.sourceId }, outside.then);
    if (!r.ok) log(state, `${r.error} (CR ${r.cites[0]?.number ?? ""}).`);
  }
  // A breach an ability made during the access (Kitsune, in an encounter
  // Ganked! forced) waited for it; it begins now (CR 7.3.8). With no run,
  // the access record holds that breach; during a run, the run goes on
  // from its step after it (`resumeTimingKeyAfterBreach`).
  if (state.run === run && (run.queuedBreachesAfterCurrent?.length ?? 0) > 0) {
    if (outside.resumeTimingKey !== null) {
      run.resumeTimingKeyAfterBreach = outside.resumeTimingKey;
      run.attackedServerIdBeforeNestedBreach = run.attackedServerId;
    }
    beginQueuedBreach(state);
    return "breach.begin";
  }
  if (outside.resumeTimingKey === null) {
    // The access record is not a run: it ends no run (CR 6.9.6).
    if (state.run === run) state.run = null;
    return state.activeSide === "corp" ? "corp.actionPaw" : "runner.actionPaw";
  }
  return outside.resumeTimingKey;
}
