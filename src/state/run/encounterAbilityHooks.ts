/**
 * Encounter-begin conditionals (any-ice once / Compile first encounter).
 * Notes queues for 10.3.1a (phase 3).
 */
import { abilitiesSuppressed } from "../continuous/abilities.js";
import type { GameState } from "../types/game.js";
import type { StoredConditionalEffectKey } from "../types/pendingAbilities.js";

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
