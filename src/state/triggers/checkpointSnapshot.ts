/**
 * Checkpoint game-state facts for CR 10.3.1a / 9.6.6 / 9.6.6a.
 * Conditionals compare changes since the previous checkpoint's 10.3.1a.
 */
import type {
  CheckpointFacts,
  CheckpointSnapshot,
} from "../types/checkpoints.js";
import type { GameState } from "../types/game.js";
import { effectiveRunnerTags } from "../keywordsAndCredits/tags.js";

/** Capture the current "had" facts at the start of 10.3.1a. */
export function captureCheckpointFacts(state: GameState): CheckpointFacts {
  const cardZones: Record<string, string> = {};
  const cardFaceup: Record<string, boolean> = {};
  const cardRezzed: Record<string, boolean> = {};
  const cardAdvancementCounters: Record<string, number> = {};
  for (const [id, card] of Object.entries(state.cards)) {
    cardZones[id] = card.zone;
    cardFaceup[id] = Boolean(card.faceup);
    cardRezzed[id] = Boolean(card.rezzed);
    cardAdvancementCounters[id] = card.advancementCounters ?? 0;
  }
  return {
    cardZones,
    cardFaceup,
    cardRezzed,
    cardAdvancementCounters,
    exposureCounts: { ...(state.turn.exposureCounts ?? {}) },
    corpCredits: state.corp.credits,
    runnerCredits: state.runner.credits,
    corpTags: state.corp.tags ?? 0,
    runnerTags: state.runner.tags ?? 0,
    runnerTagsCounted: effectiveRunnerTags(state),
  };
}

export function captureCheckpointSnapshot(
  state: GameState,
  checkpointId: string | null,
): CheckpointSnapshot {
  return {
    checkpointId,
    facts: captureCheckpointFacts(state),
  };
}

export interface CheckpointDiff {
  zoneChangedIds: string[];
  faceupChangedIds: string[];
  rezzedChangedIds: string[];
  /**
   * Cards whose advancement counters rose since the previous checkpoint and
   * that previously had none (CR 9.6.6a — Built to Last "had").
   */
  advancementIncreasedFromZeroIds: string[];
  /**
   * One entry per expose since the previous checkpoint (CR 9.6.4b). The same
   * card id may appear more than once when exposed multiple times.
   */
  exposedIds: string[];
  corpCreditsDelta: number;
  runnerCreditsDelta: number;
  corpTagsDelta: number;
  runnerTagsDelta: number;
}

/**
 * Diff current state against the previous checkpoint snapshot ("had").
 * When there is no previous snapshot (game start), every present card counts
 * as a zone change so early checkpoints still have a comparable baseline.
 */
export function diffAgainstPreviousCheckpoint(
  state: GameState,
): CheckpointDiff {
  const prev = state.previousCheckpointSnapshot?.facts;
  const now = captureCheckpointFacts(state);
  if (!prev) {
    const exposedIds: string[] = [];
    for (const [id, n] of Object.entries(now.exposureCounts)) {
      for (let i = 0; i < n; i += 1) exposedIds.push(id);
    }
    return {
      zoneChangedIds: Object.keys(now.cardZones),
      faceupChangedIds: Object.keys(now.cardFaceup).filter(
        (id) => now.cardFaceup[id],
      ),
      rezzedChangedIds: Object.keys(now.cardRezzed).filter(
        (id) => now.cardRezzed[id],
      ),
      // No prior 10.3.1a baseline — cannot evaluate "had" (CR 9.6.6a).
      advancementIncreasedFromZeroIds: [],
      // All recorded exposures are "since" no previous checkpoint.
      exposedIds,
      corpCreditsDelta: 0,
      runnerCreditsDelta: 0,
      corpTagsDelta: 0,
      runnerTagsDelta: 0,
    };
  }
  const ids = new Set([
    ...Object.keys(prev.cardZones),
    ...Object.keys(now.cardZones),
    ...Object.keys(prev.cardAdvancementCounters ?? {}),
    ...Object.keys(now.cardAdvancementCounters),
    ...Object.keys(prev.exposureCounts ?? {}),
    ...Object.keys(now.exposureCounts),
  ]);
  const zoneChangedIds: string[] = [];
  const faceupChangedIds: string[] = [];
  const rezzedChangedIds: string[] = [];
  const advancementIncreasedFromZeroIds: string[] = [];
  const exposedIds: string[] = [];
  for (const id of ids) {
    if (prev.cardZones[id] !== now.cardZones[id]) zoneChangedIds.push(id);
    if (Boolean(prev.cardFaceup[id]) !== Boolean(now.cardFaceup[id])) {
      faceupChangedIds.push(id);
    }
    if (Boolean(prev.cardRezzed[id]) !== Boolean(now.cardRezzed[id])) {
      rezzedChangedIds.push(id);
    }
    const had = prev.cardAdvancementCounters?.[id] ?? 0;
    const has = now.cardAdvancementCounters[id] ?? 0;
    if (had === 0 && has > had) advancementIncreasedFromZeroIds.push(id);
    const hadExposures = prev.exposureCounts?.[id] ?? 0;
    const hasExposures = now.exposureCounts[id] ?? 0;
    for (let i = hadExposures; i < hasExposures; i += 1) {
      exposedIds.push(id);
    }
  }
  return {
    zoneChangedIds,
    faceupChangedIds,
    rezzedChangedIds,
    advancementIncreasedFromZeroIds,
    exposedIds,
    corpCreditsDelta: now.corpCredits - prev.corpCredits,
    runnerCreditsDelta: now.runnerCredits - prev.runnerCredits,
    corpTagsDelta: now.corpTags - prev.corpTags,
    runnerTagsDelta: now.runnerTags - prev.runnerTags,
  };
}

/** Store the current facts as the baseline for the next checkpoint. */
export function commitCheckpointSnapshot(
  state: GameState,
  checkpointId: string | null,
): void {
  state.previousCheckpointSnapshot = captureCheckpointSnapshot(
    state,
    checkpointId,
  );
}
