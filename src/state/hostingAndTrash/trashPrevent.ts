import { creditUseOf } from "../keywordsAndCredits/creditSources.js";
/** Trash-interrupt helpers for Sacrificial Construct and Harbinger (CR 9.9.4c). */

import { log } from "../setupAndEnd/createGame.js";
import { recordEvent } from "../events.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import type { GameState } from "../types/game.js";
import type { TrashCause } from "./trash.js";
import {
  noteRunnerCardTrashed,
  noteRunnerInstalledCardTrashing,
} from "./trashHooks.js";
import { canSpendCredits } from "../keywordsAndCredits/spendCredits.js";
import { CR } from "../../timing/labels.js";
import {
  allocateEffectIdentity,
  applyActiveReplacementsAtInterruptOpen,
} from "../triggers/replacements.js";

export type TrashInterruptResult =
  | { ok: true }
  | { ok: false; error: string; cites: { number: string; id: string }[] };

/**
 * Whether a trash interrupt can apply to a trash carried out by `by`. An
 * ability that prevents only the Corp trashing (Dummy Box) is not relevant
 * when the Runner trashes (CR 1.14.5, 9.9.3a). Who trashes is public.
 */
export function trashInterruptRelevantToActor(
  ability: { onlyCorpTrashes?: boolean },
  by: "corp" | "runner" | null | undefined,
): boolean {
  return !(ability.onlyCorpTrashes && by === "runner");
}

/**
 * Whether a trash interrupt applies to this pending trash: the actor it
 * names (Dummy Box) and the card types it prevents (Sacrificial Construct:
 * "1 installed program or piece of hardware"). CR 9.9.3a, 1.2.1.
 */
export function trashInterruptRelevant(
  state: GameState,
  ability: TrashInterruptAbility,
  pending: { cardId: string; by?: "corp" | "runner" | null },
  sourceId: string,
): boolean {
  if (!trashInterruptRelevantToActor(ability, pending.by)) return false;
  return trashInterruptRelevantToCard(state, ability, pending.cardId, sourceId);
}

type TrashInterruptAbility = {
  onlyCorpTrashes?: boolean;
  requirePendingTrashCardTypes?: readonly string[];
  requirePendingTrashAnotherCard?: boolean;
};

/**
 * The card half of {@link trashInterruptRelevant}: the card types it
 * prevents, and "another" card than the interrupt's own (`sourceId`).
 */
export function trashInterruptRelevantToCard(
  state: GameState,
  ability: TrashInterruptAbility,
  cardId: string,
  sourceId: string,
): boolean {
  const type = state.cards[cardId]?.type;
  // Fall Guy: "another installed resource" than itself (CR 9.9.3a).
  if (ability.requirePendingTrashAnotherCard && cardId === sourceId) {
    return false;
  }
  const types = ability.requirePendingTrashCardTypes;
  if (!types) return true;
  return type !== undefined && types.includes(type);
}

/**
 * Only public costs decide whether the window opens. A cost paid with grip
 * cards (Dummy Box) is left out on purpose: opening the window only when
 * the Runner holds a matching card would tell the Corp what is in the grip,
 * which is hidden from them (CR 10.2.2a). Using the ability still needs
 * the cost (CR 1.16.1).
 */
function hasPayableTrashInterrupt(
  state: GameState,
  cardId: string,
  by: "corp" | "runner" | null,
): boolean {
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card) continue;
    for (const ab of card.paidAbilities ?? []) {
      if (!ab.windows.includes("trash_interrupt")) continue;
      if (!trashInterruptRelevant(state, ab, { cardId, by }, id)) continue;
      const cost = ab.cost
        ? { ...ab.cost }
        : { clicks: ab.clickCost, credits: ab.creditCost };
      if ((cost.clicks ?? 0) > state.runner.clicks) continue;
      // Stryker disable ConditionalExpression,LogicalOperator: equivalent: the only card with a credit cost here, LLDS Energy Regulator, can always trash itself instead, so the window opens either way
      if (
        !canSpendCredits(
          state,
          "runner",
          cost.credits ?? 0,
          creditUseOf(state, id),
        )
      )
        continue;
      // Stryker restore ConditionalExpression,LogicalOperator
      if (cost.trashSelf && !state.runner.installed.includes(id)) continue;
      return true;
    }
  }
  return false;
}

/**
 * If an installed program/hardware is about to be trashed and a trash
 * interrupt is payable, open pendingTrashPrevent and return true (caller
 * must not trash yet).
 */
export function maybeOpenTrashPrevent(
  state: GameState,
  cardId: string,
  by: "corp" | "runner" | null,
  cause: TrashCause | null,
): boolean {
  if (state.suppressTrashPrevent) return false;
  if (state.pendingTrashPrevent) return false;
  const card = state.cards[cardId];
  if (!card) return false;
  // A facedown installed Runner card has no type and no abilities
  // (CR 8.1.4a): nothing prevents its trash, and its own interrupt is not
  // active. Opening the window by its printed type would tell the Corp
  // what it is (CR 10.2.2a, 10.2.2b).
  if (card.faceup === false) return false;
  if (
    card.type !== "program" &&
    card.type !== "hardware" &&
    card.type !== "resource"
  ) {
    return false;
  }
  const installed =
    card.zone === "runner:installed" || state.runner.installed.includes(cardId);
  if (!installed) return false;
  const facedownInterrupt =
    Boolean(card.turnFacedownInsteadOfHeapWhenTrashed) &&
    !abilitiesSuppressed(state, cardId);
  if (!facedownInterrupt && !hasPayableTrashInterrupt(state, cardId, by)) {
    return false;
  }
  const effectId = allocateEffectIdentity(state, `trash:${cardId}`);
  const expectedEffects = applyActiveReplacementsAtInterruptOpen(
    state,
    { trashCardIds: [cardId] },
    effectId,
  );
  state.pendingTrashPrevent = {
    cardId,
    pendingInterruptIds: facedownInterrupt ? [cardId] : [],
    trashExpected: (expectedEffects.trashCardIds?.length ?? 0) > 0,
    expectedEffects,
    by,
    cause,
  };
  log(
    state,
    facedownInterrupt
      ? `Pending trash of ${card.title} — ${card.title}'s interrupt is pending (CR ${CR.trashing.number}).`
      : `Pending trash of ${card.title} — interrupt PAW (CR ${CR.trashing.number} / prevent).`,
  );
  return true;
}

export function preventPendingInstalledTrash(state: GameState): void {
  const pending = state.pendingTrashPrevent;
  if (!pending) return;
  const title = state.cards[pending.cardId]?.title ?? pending.cardId;
  log(state, `Prevent trash of ${title}.`);
  if ((pending.pendingInterruptIds?.length ?? 0) > 0) {
    pending.trashExpected = false;
    if (pending.expectedEffects) {
      pending.expectedEffects.trashCardIds = [];
    }
    log(
      state,
      `${title}'s interrupt is still pending but is no longer relevant — the instruction is not expected to trash ${title} (CR ${CR.conditionalInterruptStillRelevant.number}).`,
    );
    return;
  }
  state.pendingTrashPrevent = null;
}

/** Turn the pending card facedown instead of trashing it, while that interrupt is still relevant. */
export function triggerPendingTrashInterrupt(
  state: GameState,
  cardId: string,
): TrashInterruptResult {
  const pending = state.pendingTrashPrevent;
  const card = state.cards[cardId];
  if (!pending || !card || !pending.pendingInterruptIds?.includes(cardId)) {
    return {
      ok: false,
      error: "That trash interrupt is not pending.",
      cites: [CR.conditionalInterruptStillRelevant],
    };
  }
  if (pending.trashExpected === false) {
    return {
      ok: false,
      error: `${card.title}'s interrupt is still pending but is no longer relevant.`,
      cites: [CR.conditionalInterruptStillRelevant],
    };
  }
  // It was trashed as the card it was, so its type counts (Simulchip,
  // CR 8.1.4a): note the trash before it turns facedown.
  const trashedBy = pending.by ?? null;
  noteRunnerInstalledCardTrashing(state, card, trashedBy);
  card.faceup = false;
  state.pendingTrashPrevent = null;
  // It is still considered trashed (Harbinger's printed text; CR 1.2.1,
  // 1.19.1): the interrupt replaces only where it goes. The trash keeps the
  // player and the cause it had when the window opened (CR 1.14.5), and
  // meets the conditions any trash of an installed card meets.
  const by = pending.by ?? null;
  recordEvent(state, {
    kind: "trash_card",
    card: cardId,
    by,
    cause: pending.cause ?? null,
  });
  noteRunnerCardTrashed(state, card, true, by);
  log(
    state,
    `${card.title} turns facedown instead of being trashed (CR ${CR.conditionalInterruptStillRelevant.number}).`,
  );
  return { ok: true };
}

/**
 * A mandatory trash interrupt (Harbinger: "turn it facedown instead") is
 * pending and still relevant, so the Runner cannot pass the window by
 * accepting the trash (CR 9.2.9f).
 */
export function mandatoryTrashInterruptPending(state: GameState): boolean {
  const pending = state.pendingTrashPrevent;
  return Boolean(
    pending &&
    pending.trashExpected !== false &&
    (pending.pendingInterruptIds?.length ?? 0) > 0,
  );
}

export function acceptPendingInstalledTrash(
  state: GameState,
  trashFn: (
    state: GameState,
    cardId: string,
    by: "corp" | "runner" | null,
    cause: TrashCause | null,
  ) => void,
): void {
  const pending = state.pendingTrashPrevent;
  if (!pending) return;
  if (pending.trashExpected === false) {
    const title = state.cards[pending.cardId]?.title ?? pending.cardId;
    state.pendingTrashPrevent = null;
    log(
      state,
      `Trash of ${title} is not an expected effect (CR ${CR.conditionalInterruptStillRelevant.number}).`,
    );
    return;
  }
  const id = pending.cardId;
  if (state.trashingTogether) {
    // It leaves with the others, once each is decided (CR 9.12.2a).
    const set = state.trashingTogether;
    set.going.push({ id, zone: state.cards[id]!.zone });
    set.kept = set.kept.filter((kept) => kept !== id);
    state.pendingTrashPrevent = null;
    return;
  }
  // The trash goes ahead as the same player's (CR 1.14.5, 1.14.5a).
  const by = pending.by ?? null;
  const cause = pending.cause ?? null;
  state.pendingTrashPrevent = null;
  state.suppressTrashPrevent = true;
  try {
    trashFn(state, id, by, cause);
  } finally {
    state.suppressTrashPrevent = false;
  }
}
