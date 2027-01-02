/**
 * First-class lingering-effect registry (CR 9.10.1). Effects are independent
 * of their source once created and are removed at 10.3.1b when duration has
 * passed. Coexists with ad-hoc turn/run fields until those migrate here.
 */
import { CR } from "../../timing/labels.js";
import { cancelPendingIfSourceInactive } from "../triggers/pendingAbilities.js";
import {
  applyBreakerStrengthIncrease,
  strengthPerCount,
  type StrengthPer,
} from "../triggers/strengthIncrease.js";
import type { GameState } from "../types/game.js";
import type { LingeringDuration, LingeringEffect } from "../types/lingering.js";
import type { Side } from "../types/shared.js";
import { nextId } from "../ids.js";
import { log } from "../setupAndEnd/createGame.js";

/** Mark server designation (CR 10.11.4). Payload: `{ serverId: ServerId }`. */
export const LINGERING_KIND_MARK = "mark";

/**
 * Ice subtypes granted until end of turn (CR 9.10.1).
 * Payload: `{ cardId: string; subtypes: string[] }`.
 */
export const LINGERING_KIND_GRANTED_SUBTYPES = "granted_subtypes";

/**
 * Runner memory-limit modifier until the end of the turn (CR 9.10.1).
 * Payload: `{ delta: number }`. Cleared when the turn in progress ends.
 */
export const LINGERING_KIND_RUNNER_MU = "runner_mu";

/**
 * Icebreaker strength boost until end of turn (CR 9.10.1).
 * Payload: `{ breakerId: string; amount: number }`.
 */
export const LINGERING_KIND_BREAKER_STRENGTH = "breaker_strength_turn";

/**
 * Ice strength boost until end of turn (CR 9.10.1).
 * Payload: `{ iceId: string; amount: number }`.
 */
export const LINGERING_KIND_ICE_STRENGTH = "ice_strength_turn";

/**
 * Temporary ability blank (Klevetnik-class and test suppression; CR 9.10.1).
 * Payload: `{ cardId: string }`. Registry is the sole write path;
 * `collectBlankingEffects` reads this kind.
 */
export const LINGERING_KIND_ABILITY_BLANK = "ability_blank";

/**
 * Icebreaker strength boost for the remainder of the run (CR 9.10.1).
 * Payload: `{ breakerId: string; amount: number }`.
 */
export const LINGERING_KIND_BREAKER_STRENGTH_RUN = "breaker_strength_run";

/**
 * Icebreaker strength boost for the remainder of the encounter (CR 9.10.1).
 * Payload: `{ breakerId: string; amount: number }`.
 */
export const LINGERING_KIND_BREAKER_STRENGTH_ENCOUNTER =
  "breaker_strength_encounter";

/**
 * Ice strength boost for the remainder of the encounter / open run
 * (CR 9.10.1; Stavka-class fortify before encounter begins).
 * Payload: `{ iceId: string; amount: number }`.
 */
export const LINGERING_KIND_ICE_STRENGTH_ENCOUNTER = "ice_strength_encounter";

/**
 * Each piece of ice gets +N strength for the remainder of this run
 * (ezaM, Red Tape, Tributary; CR 9.10.1). Payload: `{ amount: number }`.
 */
const LINGERING_KIND_ALL_ICE_STRENGTH_RUN = "all_ice_strength_run";

/**
 * Icebreaker strength boost until the next checkpoint (CR 9.10.1 /
 * icebreaker strength outside an encounter). Payload:
 * `{ breakerId: string; amount: number }`.
 */
export const LINGERING_KIND_BREAKER_STRENGTH_CHECKPOINT =
  "breaker_strength_checkpoint";

export function addLingeringEffect(
  state: GameState,
  args: {
    createdBy: string;
    duration: LingeringDuration;
    kind: string;
    payload?: unknown;
  },
): LingeringEffect {
  const effect: LingeringEffect = {
    id: nextId(state, "le"),
    createdBy: args.createdBy,
    independent: true,
    duration: args.duration,
    kind: args.kind,
    ...(args.payload !== undefined ? { payload: args.payload } : {}),
  };
  state.lingeringEffects.push(effect);
  log(
    state,
    `Lingering effect ${effect.kind} (${effect.id}) created (CR ${CR.lingeringEffect.number}).`,
  );
  return effect;
}

const BREAKER_STRENGTH_KINDS = new Set([
  LINGERING_KIND_BREAKER_STRENGTH,
  LINGERING_KIND_BREAKER_STRENGTH_RUN,
  LINGERING_KIND_BREAKER_STRENGTH_ENCOUNTER,
  LINGERING_KIND_BREAKER_STRENGTH_CHECKPOINT,
]);

/**
 * Temporary breaker strength from the lingering registry (CR 9.10.1).
 * Registry is authoritative after framework migration M2.
 */
export function lingeringBreakerStrengthBoost(
  state: GameState,
  breakerId: string,
): number {
  let n = 0;
  for (const e of state.lingeringEffects) {
    if (e.expired) continue;
    if (!BREAKER_STRENGTH_KINDS.has(e.kind)) continue;
    // Run/encounter lingerings only apply while that duration is open.
    if (e.kind === LINGERING_KIND_BREAKER_STRENGTH_RUN && !state.run) continue;
    if (
      e.kind === LINGERING_KIND_BREAKER_STRENGTH_ENCOUNTER &&
      !state.run?.encounter
    ) {
      continue;
    }
    const payload = e.payload as
      { breakerId?: string; amount?: number; per?: StrengthPer } | undefined;
    if (!payload || payload.breakerId !== breakerId) continue;
    const times = payload.per ? strengthPerCount(state, payload.per) : 1;
    n += (payload.amount ?? 0) * times;
  }
  return n;
}

/** Temporary ice strength from turn + encounter lingerings (CR 9.10.1). */
export function lingeringIceStrengthBoost(
  state: GameState,
  iceId: string,
): number {
  let n = 0;
  for (const e of state.lingeringEffects) {
    if (e.expired) continue;
    if (e.kind === LINGERING_KIND_ALL_ICE_STRENGTH_RUN) {
      if (!state.run) continue;
      n += (e.payload as { amount?: number } | undefined)?.amount ?? 0;
      continue;
    }
    if (
      e.kind !== LINGERING_KIND_ICE_STRENGTH &&
      e.kind !== LINGERING_KIND_ICE_STRENGTH_ENCOUNTER
    ) {
      continue;
    }
    // Encounter-kind ice boosts live on the run object historically; apply
    // whenever a run is open (Stavka fortify at rez before encounter begins).
    if (e.kind === LINGERING_KIND_ICE_STRENGTH_ENCOUNTER && !state.run) {
      continue;
    }
    const payload = e.payload as
      { iceId?: string; amount?: number } | undefined;
    if (!payload || payload.iceId !== iceId) continue;
    n += payload.amount ?? 0;
  }
  return n;
}

/** Runner MU modifier from lingerings until the turn ends (CR 9.10.1). */
export function lingeringRunnerMuModifier(state: GameState): number {
  let n = 0;
  for (const e of state.lingeringEffects) {
    if (e.expired || e.kind !== LINGERING_KIND_RUNNER_MU) continue;
    const payload = e.payload as { delta?: number } | undefined;
    n += payload?.delta ?? 0;
  }
  return n;
}

/** Sum of active breaker strength lingerings of one kind (tests / debug). */
export function lingeringBreakerStrengthOfKind(
  state: GameState,
  breakerId: string,
  kind: string,
): number {
  let n = 0;
  for (const e of state.lingeringEffects) {
    if (e.expired || e.kind !== kind) continue;
    const payload = e.payload as
      { breakerId?: string; amount?: number } | undefined;
    if (!payload || payload.breakerId !== breakerId) continue;
    n += payload.amount ?? 0;
  }
  return n;
}

/** Sum of active ice strength lingerings of one kind (tests / debug). */
export function lingeringIceStrengthOfKind(
  state: GameState,
  iceId: string,
  kind: string,
): number {
  let n = 0;
  for (const e of state.lingeringEffects) {
    if (e.expired || e.kind !== kind) continue;
    const payload = e.payload as
      { iceId?: string; amount?: number } | undefined;
    if (!payload || payload.iceId !== iceId) continue;
    n += payload.amount ?? 0;
  }
  return n;
}

export function lingeringEffectsOfKind(
  state: GameState,
  kind: string,
): LingeringEffect[] {
  return state.lingeringEffects.filter((e) => !e.expired && e.kind === kind);
}

/** Drop active lingerings of `kind` immediately (not waiting for 10.3.1b). */
export function removeLingeringEffectsOfKind(
  state: GameState,
  kind: string,
): number {
  let removed = 0;
  for (const effect of state.lingeringEffects) {
    if (effect.expired || effect.kind !== kind) continue;
    effect.expired = true;
    removed += 1;
  }
  if (removed > 0) {
    state.lingeringEffects = state.lingeringEffects.filter((e) => !e.expired);
  }
  return removed;
}

/**
 * Register a this-turn icebreaker strength boost (CR 9.10.1). Opens the
 * strength-increase interrupt window.
 */
export function addBreakerStrengthBoostThisTurn(
  state: GameState,
  args: { createdBy: string; breakerId: string; amount: number },
): void {
  applyBreakerStrengthIncrease(state, {
    ...args,
    requestedDuration: "turn",
  });
}

/**
 * Register a this-turn ice strength boost (CR 9.10.1).
 */
export function addIceStrengthBoostThisTurn(
  state: GameState,
  args: { createdBy: string; iceId: string; amount: number },
): void {
  if (args.amount === 0) return;
  addLingeringEffect(state, {
    createdBy: args.createdBy,
    duration: { kind: "turn" },
    kind: LINGERING_KIND_ICE_STRENGTH,
    payload: { iceId: args.iceId, amount: args.amount },
  });
}

/**
 * Blank abilities until Corp turn end (CR 9.10.1). Registry single-write;
 * 10.3.1b expires the entry.
 */
export function blankAbilitiesUntilCorpTurnEnd(
  state: GameState,
  args: { createdBy: string; cardId: string },
): void {
  blankAbilities(state, { ...args, duration: { kind: "turn", side: "corp" } });
}

/** Blank abilities for the remainder of this turn (Dr. Lovegood; CR 9.10.1). */
export function blankAbilitiesThisTurn(
  state: GameState,
  args: { createdBy: string; cardId: string },
): void {
  blankAbilities(state, { ...args, duration: { kind: "turn" } });
}

function blankAbilities(
  state: GameState,
  args: { createdBy: string; cardId: string; duration: LingeringDuration },
): void {
  if (!state.cards[args.cardId]) return;
  addLingeringEffect(state, {
    createdBy: args.createdBy,
    duration: args.duration,
    kind: LINGERING_KIND_ABILITY_BLANK,
    payload: { cardId: args.cardId },
  });
  // Still-pending instances die when the ability is blanked (CR 9.6.10).
  cancelPendingIfSourceInactive(state, (inst) => inst.sourceId !== args.cardId);
}

/**
 * Blank a card for good. Duration does not expire at a turn or checkpoint,
 * so tests and callers can suppress one card the way the blanking collector
 * already reads `ability_blank` lingerings.
 */
export function suppressAbilities(state: GameState, cardId: string): void {
  const already = state.lingeringEffects.some(
    (e) =>
      !e.expired &&
      e.kind === LINGERING_KIND_ABILITY_BLANK &&
      (e.payload as { cardId?: string } | undefined)?.cardId === cardId,
  );
  if (already) return;
  addLingeringEffect(state, {
    createdBy: cardId,
    duration: { kind: "custom", label: "abilities-suppressed" },
    kind: LINGERING_KIND_ABILITY_BLANK,
    payload: { cardId },
  });
  if (state.cards[cardId]) {
    cancelPendingIfSourceInactive(state, (inst) => inst.sourceId !== cardId);
  }
}

/**
 * Register a run-duration icebreaker strength boost (CR 9.10.1).
 * Opens the strength-increase interrupt window; 9.9.9 may stretch duration.
 * With `per`, the breaker has +`amount` for each of those there are now,
 * whenever its strength is asked for (Security Chip, Dean Lister).
 */
export function addBreakerStrengthBoostThisRun(
  state: GameState,
  args: {
    createdBy: string;
    breakerId: string;
    amount: number;
    per?: StrengthPer;
  },
): void {
  applyBreakerStrengthIncrease(state, {
    ...args,
    requestedDuration: "run",
  });
}

/**
 * Register an encounter-duration icebreaker strength boost (CR 9.10.1).
 * Opens the strength-increase interrupt window; 9.9.9 may stretch duration.
 */
export function addBreakerStrengthBoostThisEncounter(
  state: GameState,
  args: { createdBy: string; breakerId: string; amount: number },
): void {
  applyBreakerStrengthIncrease(state, {
    ...args,
    requestedDuration: "encounter",
  });
}

/**
 * Register "each piece of ice gets +N strength for the remainder of this
 * run" (CR 9.10.1). With no run in progress the duration has already
 * ended, so nothing is created (CR 9.10.4).
 */
export function addAllIceStrengthBoostThisRun(
  state: GameState,
  args: { createdBy: string; amount: number },
): void {
  if (args.amount === 0 || !state.run) return;
  addLingeringEffect(state, {
    createdBy: args.createdBy,
    duration: { kind: "run" },
    kind: LINGERING_KIND_ALL_ICE_STRENGTH_RUN,
    payload: { amount: args.amount },
  });
}

/**
 * Register "this ice gets +N strength for the remainder of the run"
 * (CR 9.10.1). With no run in progress the duration has already ended, so
 * nothing is created (CR 9.10.4).
 */
export function addIceStrengthBoostThisRun(
  state: GameState,
  args: { createdBy: string; iceId: string; amount: number },
): void {
  if (args.amount === 0 || !state.run) return;
  addLingeringEffect(state, {
    createdBy: args.createdBy,
    duration: { kind: "run" },
    kind: LINGERING_KIND_ICE_STRENGTH,
    payload: { iceId: args.iceId, amount: args.amount },
  });
}

/**
 * Register an encounter-duration ice strength boost (CR 9.10.1). Requires an
 * active run; no-ops otherwise. Applies while the run is open.
 */
export function addIceStrengthBoostThisEncounter(
  state: GameState,
  args: { createdBy: string; iceId: string; amount: number },
): void {
  if (args.amount === 0 || !state.run) return;
  addLingeringEffect(state, {
    createdBy: args.createdBy,
    duration: { kind: "encounter" },
    kind: LINGERING_KIND_ICE_STRENGTH_ENCOUNTER,
    payload: { iceId: args.iceId, amount: args.amount },
  });
}

/**
 * Register an until-next-checkpoint icebreaker strength boost (CR 9.10.1).
 * Opens the strength-increase interrupt window; 9.9.9 may stretch duration.
 */
export function addBreakerStrengthBoostUntilCheckpoint(
  state: GameState,
  args: { createdBy: string; breakerId: string; amount: number },
): void {
  applyBreakerStrengthIncrease(state, {
    ...args,
    requestedDuration: "checkpoint",
  });
}

/**
 * End the lingerings that apply to `cardId` because it became a new object:
 * effects on a card apply only while it stays the same object (CR 1.12.1,
 * 1.12.2). Lingerings it created stay (CR 1.12.6a, 9.10.1).
 */
export function endLingeringEffectsOnCard(
  state: GameState,
  cardId: string,
): number {
  let removed = 0;
  for (const effect of state.lingeringEffects) {
    if (effect.expired) continue;
    const payload = effect.payload as
      { cardId?: string; iceId?: string; breakerId?: string } | undefined;
    if (
      payload?.cardId !== cardId &&
      payload?.iceId !== cardId &&
      payload?.breakerId !== cardId
    ) {
      continue;
    }
    effect.expired = true;
    removed += 1;
  }
  if (removed > 0) {
    state.lingeringEffects = state.lingeringEffects.filter((e) => !e.expired);
    log(
      state,
      `Lingering effects on ${state.cards[cardId]?.title ?? cardId} end: it is a new object (CR 1.12.2).`,
    );
  }
  return removed;
}

/**
 * Mark lingerings whose duration has passed. Call from 10.3.1b with the
 * durations that just ended (turn/run/encounter/until_checkpoint).
 */
export function expireLingeringEffects(
  state: GameState,
  ended: {
    turn?: Side;
    run?: boolean;
    encounter?: boolean;
    untilCheckpoint?: boolean;
  },
): number {
  let removed = 0;
  for (const effect of state.lingeringEffects) {
    if (effect.expired) continue;
    const d = effect.duration;
    let expire = false;
    if (d.kind === "until_checkpoint" && ended.untilCheckpoint) expire = true;
    if (d.kind === "run" && ended.run) expire = true;
    if (d.kind === "next_run_this_turn" && (ended.run || ended.turn)) {
      expire = true;
    }
    if (d.kind === "encounter" && ended.encounter) expire = true;
    if (d.kind === "turn" && ended.turn) {
      if (!d.side || d.side === ended.turn) expire = true;
    }
    if (!expire) continue;
    effect.expired = true;
    removed += 1;
  }
  if (removed > 0) {
    state.lingeringEffects = state.lingeringEffects.filter((e) => !e.expired);
    log(
      state,
      `Lingering effects removed: ${removed} (CR ${CR.lingeringEffect.number} / ${CR.checkpointDurationAbilities.number}).`,
    );
  }
  return removed;
}
