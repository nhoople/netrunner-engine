/** Runner max hand size recompute (CR §5.5.3 / continuous modifiers). */

import { effectiveRunnerTags } from "../keywordsAndCredits/tags.js";
import type { GameState } from "../types/game.js";
import { abilitiesSuppressed } from "./abilities.js";
import { agendaPointHandSize } from "../cardFlags/staticFlags.js";
import { corpHandSizeFromCurrents } from "./currents.js";

/**
 * Base 5 − brain damage, plus installed Runner `handSizeBonus` /
 * `handSizePerPowerCounter` / Hackerspace-class hosting bonuses, minus rezzed
 * Corp `runnerHandSizePenaltyPerPowerCounter`. Blanked sources do not apply
 * (CR 9.12.1d).
 */
export function computeRunnerMaxHandSize(state: GameState): number {
  // CR 9.12.1a: a set applies first (Theophilius Bagbiter: "equal to the
  // number of credits in your credit pool"), then increases, then decreases.
  const setToCredits = state.runner.installed.some(
    (id) =>
      !abilitiesSuppressed(state, id) && state.cards[id]?.handSizeEqualsCredits,
  );
  let n =
    (setToCredits ? state.runner.credits : 5) -
    (state.runner.coreDamage ?? 0) +
    agendaPointHandSize(state);
  const defCounts = new Map<string, number>();
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const c = state.cards[id];
    if (!c) continue;
    const defId = c.defId;
    if (!defId) continue;
    defCounts.set(defId, (defCounts.get(defId) ?? 0) + 1);
  }
  for (const [defId, count] of defCounts) {
    const sample = state.runner.installed.find(
      (id) =>
        state.cards[id]?.defId === defId && !abilitiesSuppressed(state, id),
    );
    if (!sample) continue;
    const per =
      state.cards[sample]?.handSizeBonusPerInstalledCopyWithSameDefId ?? 0;
    if (per > 0) n += per * count;
  }
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const c = state.cards[id];
    if (!c) continue;
    n += c.handSizeBonus ?? 0;
    const perTag = c.handSizeBonusPerTag ?? 0;
    // Stryker disable next-line ConditionalExpression: equivalent: without a bonus per tag it adds 0
    if (perTag !== 0) n += perTag * effectiveRunnerTags(state);
    const per = c.handSizePerPowerCounter ?? 0;
    if (per !== 0) n += (c.powerCounters ?? 0) * per;
    const hostBonus = c.handSizeBonusIfHostingCompanionAndConnection;
    if (hostBonus) {
      const hosted = state.runner.installed.filter(
        (hid) => state.cards[hid]?.hostId === id,
      );
      const hasCompanion = hosted.some((hid) =>
        (state.cards[hid]?.subtypes ?? []).includes("companion"),
      );
      const hasConnection = hosted.some((hid) =>
        (state.cards[hid]?.subtypes ?? []).includes("connection"),
      );
      if (hasCompanion && hasConnection) n += hostBonus;
    }
  }
  for (const server of Object.values(state.servers)) {
    for (const id of [...server.root, ...server.ice]) {
      if (abilitiesSuppressed(state, id)) continue;
      const c = state.cards[id];
      if (!c?.rezzed) continue;
      n += c.runnerHandSizeBonus ?? 0;
      const per = c.runnerHandSizePenaltyPerPowerCounter ?? 0;
      if (per !== 0) n -= (c.powerCounters ?? 0) * per;
    }
  }
  n -= state.runner.handSizePenaltyUntilCorpTurn ?? 0;
  // Şifr: −1 max hand size until the Runner's next turn begins (CR 9.12.1a
  // decrease after any set-to-credits). Survives recompute while the flag is on.
  if (state.turn.sifrHandSizePenaltyActive) n -= 1;
  // Not raised to 0: a maximum hand size below 0 flatlines the Runner at the
  // beginning of their discard step (CR 1.7.2b).
  return n;
}

export function recomputeRunnerMaxHandSize(state: GameState): void {
  state.runner.maxHandSize = computeRunnerMaxHandSize(state);
}

/**
 * The Corp's maximum hand size now (CR 5.5.3b), applied in CR 9.12.1a order:
 * Cerebral Imaging sets it to the Corp's credits, then Itinerant Protesters
 * lowers it by 1 per bad publicity. It is computed, not stored, so each
 * effect ends as soon as its source leaves play or loses its abilities. It
 * may be negative (CR 1.1.3); the discard step treats that as 0.
 */
export function effectiveCorpMaxHandSize(state: GameState): number {
  const identityId = state.corp.identityId;
  const setToCredits =
    Boolean(state.cards[identityId]?.handSizeEqualsCredits) &&
    !abilitiesSuppressed(state, identityId);
  const base = setToCredits ? state.corp.credits : state.corp.maxHandSize;
  return base + corpHandSizeFromCurrents(state);
}

/** A side's maximum hand size now (CR 5.5.3). */
export function effectiveMaxHandSize(
  state: GameState,
  side: "corp" | "runner",
): number {
  return side === "corp"
    ? effectiveCorpMaxHandSize(state)
    : state.runner.maxHandSize;
}
