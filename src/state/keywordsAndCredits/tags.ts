import { creditUseOf } from "./creditSources.js";
/** Tag interrupt window helpers (CR 9.9.5 / 9.1.2a chain reactions). */

import type { PaidAbility } from "../types/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { noteFirstTagThisTurn } from "../triggers/miscConditionalHooks.js";
import type { GameState } from "../types/game.js";
import { canSpendCredits } from "./spendCredits.js";
import { CR } from "../../timing/labels.js";
import {
  allocateEffectIdentity,
  applyActiveReplacementsAtInterruptOpen,
} from "../triggers/replacements.js";

/**
 * Acme Consulting: while encountering the outermost ice protecting any server,
 * the Runner is considered to have N additional tags (even at 0 physical).
 * Virtual tags are not removable; paid remove-tag still uses physical tags.
 * Blanked identities (Direct Access) suppress the bonus.
 */
export function additionalTagsDuringOutermostIceEncounter(
  state: GameState,
): number {
  const encIceId = state.run?.encounter?.iceId;
  if (!encIceId) return 0;
  let serverIce: string[] | null = null;
  for (const server of Object.values(state.servers)) {
    if (server.ice.includes(encIceId)) {
      serverIce = server.ice;
      break;
    }
  }
  // Outermost = index 0 (CR 6.2 / 4.6.9).
  if (!serverIce || serverIce[0] !== encIceId) return 0;
  const idCard = state.cards[state.corp.identityId];
  const bonus = idCard?.additionalTagsDuringOutermostIceEncounter ?? 0;
  if (bonus <= 0) return 0;
  if (abilitiesSuppressed(state, state.corp.identityId)) return 0;
  return bonus;
}

/**
 * Effective tag count for "number of tags" checks. Paparazzi's "You are
 * tagged" is not a tag (CR 10.5.2): it makes the Runner tagged, which
 * `runnerIsTagged` reads, but adds nothing to this count.
 */
export function effectiveRunnerTags(state: GameState): number {
  let bonus = additionalTagsDuringOutermostIceEncounter(state);
  // MCA Informant / hosted condition counters with additionalTagsWhileHosted.
  for (const card of Object.values(state.cards)) {
    if (!card?.hostId || !card.additionalTagsWhileHosted) continue;
    if (abilitiesSuppressed(state, card.id)) continue;
    bonus += card.additionalTagsWhileHosted;
  }
  return Math.max(0, state.runner.tags) + bonus;
}

/**
 * "The first time each turn you would take tags" (No One Home) is a
 * conditional interrupt: it is pending only if its card was active when the
 * interrupt window opened (CR 9.9.4c.ex2). Decoy is a paid interrupt and has
 * no such condition (CR 9.9.4d).
 */
export function conditionalInterruptRequiresActiveAtOpen(
  ability: PaidAbility | undefined,
): boolean {
  return Boolean(ability?.onlyFirstTagsOrNetDamageThisTurn);
}

/**
 * True when the Runner is considered tagged (includes Acme virtual tags):
 * they have a tag (CR 10.5.2), or an active card says "You are tagged"
 * (Paparazzi, CR 1.2.1).
 */
export function runnerIsTagged(state: GameState): boolean {
  if (effectiveRunnerTags(state) > 0) return true;
  return state.runner.installed.some(
    (id) =>
      Boolean(state.cards[id]?.countsAsTagged) &&
      !abilitiesSuppressed(state, id),
  );
}

/** True when Runner has a payable `tag_interrupt` ability (Decoy-class). */
export function hasPayableTagInterrupt(state: GameState): boolean {
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card) continue;
    for (const ab of card.paidAbilities ?? []) {
      if (!ab.windows.includes("tag_interrupt")) continue;
      if (ab.requireDuringRun && !state.run) continue;
      // No One Home: only the first tags or net damage this turn.
      if (
        ab.onlyFirstTagsOrNetDamageThisTurn &&
        (state.turn.tagsOrNetDamageWouldThisTurn ?? 0) !== 1
      ) {
        continue;
      }
      const cost = ab.cost
        ? { ...ab.cost }
        : { clicks: ab.clickCost, credits: ab.creditCost };
      if ((cost.powerCounters ?? 0) > (card.powerCounters ?? 0)) continue;
      if ((cost.clicks ?? 0) > state.runner.clicks) continue;
      if (
        !canSpendCredits(
          state,
          "runner",
          cost.credits ?? 0,
          creditUseOf(state, id),
        )
      )
        continue;
      if (cost.trashSelf && !state.runner.installed.includes(id)) continue;
      return true;
    }
  }
  return false;
}

export function openPendingTags(
  state: GameState,
  amount: number,
  sourceId: string,
): void {
  const effectId = allocateEffectIdentity(state, "tags");
  const expectedEffects = applyActiveReplacementsAtInterruptOpen(
    state,
    { tags: { amount } },
    effectId,
  );
  const remaining = expectedEffects.tags?.amount ?? amount;
  state.pendingTags = {
    remaining,
    sourceId,
    activeAtOpen: [...state.runner.installed],
    expectedEffects,
  };
  log(
    state,
    `Pending ${remaining} tag(s) from ${sourceId} — interrupt PAW (CR ${CR.tags.number} / avoid).`,
  );
}

export function preventPendingTags(state: GameState, amount: number): void {
  const pending = state.pendingTags;
  if (!pending) return;
  const prevented = Math.min(amount, pending.remaining);
  pending.remaining -= prevented;
  if (pending.expectedEffects) {
    pending.expectedEffects.tags = { amount: pending.remaining };
  }
  log(
    state,
    `Avoid/prevent ${prevented} tag(s) → ${pending.remaining} remaining.`,
  );
  if (pending.remaining <= 0) {
    state.pendingTags = null;
  }
}

/** Apply remaining pending tags without reopening the interrupt. Returns how many tags were taken. */
export function acceptPendingTags(state: GameState): number {
  if (!state.pendingTags) return 0;
  const { remaining } = state.pendingTags;
  state.pendingTags = null;
  if (remaining <= 0) return 0;
  const beforeGiven = state.turn.tagsGivenThisTurn;
  state.runner.tags += remaining;
  state.turn.tagsGivenThisTurn += remaining;
  log(
    state,
    `Runner receives ${remaining} tag(s) → ${state.runner.tags} (CR ${CR.tags.number}).`,
  );
  if (beforeGiven === 0) {
    noteFirstTagThisTurn(state);
  }
  return remaining;
}
