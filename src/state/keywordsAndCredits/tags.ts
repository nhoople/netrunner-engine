/**
 * Tags (CR 10.5): the one place that gives, removes, avoids and counts them.
 * `runner.tags` changes only here, so every way to take or remove a tag meets
 * the same abilities (`procedure-write-guard.test.ts` keeps it so). The
 * functions only record which conditions were met; the checkpoint after the
 * instruction makes those abilities pending together (CR 9.2.8b, 10.3.1a).
 */

import type { PaidAbility } from "../types/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import {
  abilitiesSuppressed,
  installedAbilitiesActive,
} from "../continuous/abilities.js";
import { noteFirstTagThisTurn } from "../triggers/miscConditionalHooks.js";
import type { GameState } from "../types/game.js";
import type { Side } from "../types/shared.js";
import {
  findPreventFirstTagEachRun,
  runForTags,
} from "../damageAndPrevention/preventedCosts.js";
import {
  conditionsNoted,
  noteInlineConditional,
} from "../triggers/inlineConditionalHooks.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";
import { noteStoredConditionals } from "../triggers/storedConditionalHooks.js";
import { canPayCost } from "./payability.js";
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

/** True when the Runner has a `tag_interrupt` ability they can use and pay for (Decoy). */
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
      if (
        conditionalInterruptRequiresActiveAtOpen(ab) &&
        state.pendingTags?.activeAtOpen &&
        !state.pendingTags.activeAtOpen.includes(id)
      ) {
        continue;
      }
      const cost = ab.cost
        ? { ...ab.cost }
        : { clicks: ab.clickCost, credits: ab.creditCost };
      if (!canPayCost(state, "runner", cost, card)) continue;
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

/**
 * Prevent `amount` of the imminent tags, or all of them (CR 9.9.5, 9.9.7b).
 * The amount may go to 0 or below while the instruction stays imminent
 * (CR 9.9.7a); lowering it from there prevents no tag. Returns how many tags
 * were prevented. To prevent a tag is to avoid it (CR 9.9.5).
 */
export function preventPendingTags(
  state: GameState,
  amount: number | "all",
): number {
  const pending = state.pendingTags;
  if (!pending) return 0;
  const imminent = Math.max(0, pending.remaining);
  if (amount === "all") {
    const prevented = imminent;
    state.pendingTags = null;
    // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
    log(state, `Avoid/prevent all ${prevented} tag(s).`);
    if (prevented > 0) noteRunnerAvoidedOrRemovedTags(state);
    return prevented;
  }
  pending.remaining -= amount;
  if (pending.expectedEffects) {
    pending.expectedEffects.tags = { amount: pending.remaining };
  }
  // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
  log(
    state,
    `Avoid/prevent ${amount} tag(s) → ${pending.remaining} remaining.`,
  );
  const prevented = Math.min(amount, imminent);
  if (prevented > 0) noteRunnerAvoidedOrRemovedTags(state);
  return prevented;
}

/**
 * The interrupt window on imminent tags has nothing left in it: no answer is
 * waited for, and the Runner can use no more interrupts on them (CR 9.9.4d).
 */
export function tagWindowIsOver(state: GameState): boolean {
  return (
    Boolean(state.pendingTags) &&
    !state.pendingChoice &&
    !hasPayableTagInterrupt(state)
  );
}

/** The imminent tags are taken as their interrupt window closes (CR 9.9.4). */
export function acceptPendingTags(state: GameState): void {
  // Stryker disable next-line OptionalChaining: equivalent: only called while tags are imminent
  const remaining = state.pendingTags?.remaining ?? 0;
  state.pendingTags = null;
  takeTags(state, remaining);
}

/** The Runner takes tags. An amount of 0 or less does not happen (CR 9.9.7d). */
function takeTags(state: GameState, amount: number): void {
  if (amount <= 0) return;
  const firstThisTurn = state.turn.tagsGivenThisTurn === 0;
  state.runner.tags += amount;
  state.turn.tagsGivenThisTurn += amount;
  log(
    state,
    `Runner receives ${amount} tag(s) → ${state.runner.tags} (CR ${CR.tags.number}).`,
  );
  if (firstThisTurn) noteFirstTagThisTurn(state);
  // Mr. Stone: "Whenever the Runner takes 1 or more tags, do 1 meat damage."
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      const card = state.cards[id];
      if (!card || !installedAbilitiesActive(state, id)) continue;
      const damage = card.meatDamageWhenRunnerTakesTags ?? 0;
      if (damage <= 0) continue;
      noteInlineConditional(state, {
        cardId: id,
        // Stryker disable next-line StringLiteral: equivalent: a name only; the card and the log line already tell this ability from any other
        abilityKey: "meat-damage-when-runner-takes-tags",
        controller: "corp",
        // Stryker disable next-line BooleanLiteral: equivalent: it is copied to the pending ability, where nothing reads it
        mandatory: true,
        effect: { op: "do", action: { kind: "meat_damage", amount: damage } },
        // The turn's count tells two instances apart (CR 9.6.4b).
        logLine: `${card.title} becomes pending — the Runner took tags (${state.turn.tagsGivenThisTurn} this turn).`,
      });
    }
  }
}

export type GiveTagsOptions = {
  /** NBN: Controlling the Message: the tags cannot be avoided. */
  cannotBeAvoided?: boolean;
  /** Tags taken as a cost: no interrupt may change them (CR 1.16.1a). */
  asCost?: boolean;
};

/**
 * Give the Runner tags. The instruction becomes imminent, static and
 * mandatory preventions apply, then the interrupt window opens if the Runner
 * can use an ability in it (CR 9.9.4); otherwise the Runner takes the tags.
 */
export function giveTags(
  state: GameState,
  amount: number,
  sourceId: string,
  options: GiveTagsOptions = {},
): void {
  if (amount <= 0) return;
  const { cannotBeAvoided = false, asCost = false } = options;
  const run = runForTags(state);
  const firstThisRun = Boolean(run && !run.runnerWouldTakeTagsThisRun);
  // Qianju PT: this is "the first time", whatever comes of it (CR 9.6.5c).
  const preventedByQianju = state.runner.tagsPreventedNextTime ?? 0;
  state.runner.tagsPreventedNextTime = 0;
  if (run) run.runnerWouldTakeTagsThisRun = true;
  state.turn.tagsOrNetDamageWouldThisTurn =
    (state.turn.tagsOrNetDamageWouldThisTurn ?? 0) + 1;
  if (cannotBeAvoided) {
    // It wins over every prevention (CR 1.2.2, 9.9.5: prevent and avoid are
    // synonymous).
    takeTags(state, amount);
    return;
  }
  if (state.run?.preventAllTagsThisRun) {
    log(state, `Dorm Computer — prevent all tags this run.`);
    noteRunnerAvoidedOrRemovedTags(state);
    return;
  }
  let expected = amount;
  let avoided = false;
  const preventSrc = findPreventFirstTagEachRun(state);
  if (preventSrc && firstThisRun) {
    expected -= 1;
    log(
      state,
      `${state.cards[preventSrc]!.title} — prevent 1 tag (first time this run, CR ${CR.ordinalWould.number}).`,
    );
    noteRunnerAvoidedOrRemovedTags(state);
    avoided = true;
  }
  // Stryker disable next-line ConditionalExpression,EqualityOperator,LogicalOperator,BooleanLiteral,BlockStatement: the branch only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
  if (preventSrc && !run && state.turn.tagsGivenThisTurn === 0) {
    log(
      state,
      `${state.cards[preventSrc]!.title} — the run has ended, so this tag is not during a run (CR ${CR.checkpointAfterTimingStructure.number}).`,
    );
  }
  if (preventedByQianju > 0) {
    const stillImminent = expected > 0;
    expected -= preventedByQianju;
    // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
    log(
      state,
      `Qianju PT — prevent ${preventedByQianju} tag(s) (CR ${CR.ordinalWould.number}).`,
    );
    // At 0 there is no tag left to avoid (CR 9.9.7a).
    if (stillImminent) {
      noteRunnerAvoidedOrRemovedTags(state);
      avoided = true;
    }
  }
  if (asCost || state.pendingTags) {
    takeTags(state, expected);
    return;
  }
  const answerFirst = avoided && conditionsNoted(state);
  // The value may be modified at 0 too (CR 9.9.7a), so the window opens for an
  // interrupt that can still be used.
  if (!answerFirst && !hasPayableTagInterrupt(state)) {
    takeTags(state, expected);
    return;
  }
  openPendingTags(state, expected, sourceId);
  if (!answerFirst) return;
  // What a prevention met resolves in this window, before the other tags are
  // taken (CR 9.9.4d, 10.3.5): Thunder Art Gallery beside Jesminder Sareen
  // may install the Decoy that avoids the next one.
  // Stryker disable next-line StringLiteral: equivalent: it only names the checkpoint in the log
  checkpointAfterInstruction(state, "tags.prevented");
  if (tagWindowIsOver(state)) acceptPendingTags(state);
}

/**
 * `by` removes tags, up to the number the Runner has (CR 10.5.2: "you are
 * tagged" and additional tags are not tags to remove, CR 1.9.4). Either
 * player can remove tags (CR 1.14.3a), and "whenever you remove tags" is met
 * only by the player who does (CR 1.14.5). Returns how many were removed.
 */
export function removeTags(
  state: GameState,
  amount: number | "all",
  by: Side,
): number {
  const removed = Math.max(
    0,
    amount === "all" ? state.runner.tags : Math.min(amount, state.runner.tags),
  );
  if (removed === 0) return 0;
  state.runner.tags -= removed;
  state.turn.tagsRemovedThisTurn =
    (state.turn.tagsRemovedThisTurn ?? 0) + removed;
  log(
    state,
    `Remove ${removed} tag(s) → ${state.runner.tags} (CR ${CR.tags.number}).`,
  );
  if (by === "runner") {
    noteStoredConditionals(
      state,
      state.runner.installed
        .filter(
          (id) =>
            // Stryker disable next-line OptionalChaining: equivalent: an installed card is always in the card table; the "?" only satisfies the type
            state.cards[id]?.onRemoveTags && !abilitiesSuppressed(state, id),
        )
        .map((id) => ({
          abilityKey: "on-remove-tags",
          sourceId: id,
          controller: "runner" as const,
          mandatory: true,
          effectKey: "onRemoveTags" as const,
          logLine: `${state.cards[id]!.title} becomes pending — the Runner removed tags (${state.turn.tagsRemovedThisTurn} removed this turn).`,
        })),
    );
    noteRunnerAvoidedOrRemovedTags(state);
  }
  // Synapse Global: "The first time each turn a tag is removed", by any
  // player and whether or not the identity was active then (CR 9.6.5c).
  if (!state.turn.firstCorpOnRemoveTagsThisTurn) {
    state.turn.firstCorpOnRemoveTagsThisTurn = true;
    const id = state.corp.identityId;
    // Stryker disable next-line OptionalChaining: equivalent: the Corp's identity is always in the card table; the "?" only satisfies the type
    if (state.cards[id]?.onRemoveTags && !abilitiesSuppressed(state, id)) {
      noteStoredConditionals(state, [
        {
          abilityKey: "on-remove-tags",
          sourceId: id,
          controller: "corp",
          mandatory: true,
          effectKey: "onRemoveTags",
          // Stryker disable next-line StringLiteral: log text only: the line of a pending ability, which this card can only be marked with once before a checkpoint
          logLine: `${state.cards[id]!.title} becomes pending — tags removed.`,
        },
      ]);
    }
  }
  return removed;
}

/**
 * Thunder Art Gallery and Net Analytics: the Runner avoided or removed tags.
 * To prevent a tag with an ability of theirs is to avoid it (CR 9.9.5).
 */
function noteRunnerAvoidedOrRemovedTags(state: GameState): void {
  const times = (state.turn.timesRunnerAvoidedOrRemovedTagsThisTurn ?? 0) + 1;
  state.turn.timesRunnerAvoidedOrRemovedTagsThisTurn = times;
  // "The first time" counts one from before the card came (CR 9.6.5c).
  if (times === 1) {
    noteStoredConditionals(
      state,
      state.runner.installed
        .filter(
          (id) =>
            // Stryker disable next-line OptionalChaining: equivalent: an installed card is always in the card table; the "?" only satisfies the type
            state.cards[id]?.onFirstAvoidOrRemoveTagThisTurn &&
            !abilitiesSuppressed(state, id),
        )
        .map((id) => ({
          abilityKey: "on-first-avoid-or-remove-tag",
          sourceId: id,
          controller: "runner" as const,
          mandatory: true,
          effectKey: "onFirstAvoidOrRemoveTagThisTurn" as const,
          // Stryker disable next-line StringLiteral: log text only: the line of a pending ability, which this card can only be marked with once before a checkpoint
          logLine: `${state.cards[id]!.title} becomes pending — first avoid/remove tag this turn.`,
        })),
    );
  }
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      const card = state.cards[id];
      if (!card || !installedAbilitiesActive(state, id)) continue;
      if (!card.netAnalyticsMayDrawWhenRunnerAvoidsOrRemovesTags) continue;
      noteInlineConditional(state, {
        cardId: id,
        abilityKey: "may-draw-when-runner-avoids-or-removes-tags",
        controller: "corp",
        mandatory: true,
        effect: {
          op: "choose",
          chooser: "corp",
          options: [
            {
              id: "draw",
              label: "Draw 1 card",
              effect: {
                op: "do",
                action: { kind: "draw", side: "corp", amount: 1 },
              },
            },
            {
              id: "decline",
              label: "Decline",
              effect: {
                op: "do",
                // Stryker disable next-line StringLiteral: equivalent: declining gains nothing, for either side
                action: { kind: "gain_credits", side: "corp", amount: 0 },
              },
            },
          ],
        },
        logLine: `${card.title} becomes pending — the Runner avoided or removed tags (time ${times} this turn).`,
      });
    }
  }
}
