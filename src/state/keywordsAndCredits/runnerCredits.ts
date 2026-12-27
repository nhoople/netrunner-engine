/** What decides whether credits outside the credit pool can be spent (the attacked server, the active run event), the notes a spend from an installed card leaves, and the refill of recurring credits (CR 1.10, 8.6.5). */
import type { GameState } from "../types/game.js";
import type { CardInstance } from "../types/card.js";
import type { Side } from "../types/shared.js";
import { maybeFireCompanionInstallOrSpendCredits } from "../triggers/companionHooks.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import { CR } from "../../timing/labels.js";

/**
 * First time each turn the Runner spends credits from an installed card,
 * place 1 power on each card with powerOnFirstInstalledCardCreditSpendThisTurn.
 * When `fromCard` is a companion, also fire Keiko-class credit gain.
 */
export function noteInstalledCardCreditSpend(
  state: GameState,
  fromCard: CardInstance,
): void {
  // An event or an identity in the play area is not installed (CR 3.7.1).
  if (!state.runner.installed.includes(fromCard.id)) return;
  if ((fromCard.subtypes ?? []).includes("companion")) {
    maybeFireCompanionInstallOrSpendCredits(state);
  }
  if (state.turn.installedCardCreditSpendThisTurn) return;
  state.turn.installedCardCreditSpendThisTurn = true;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.powerOnFirstInstalledCardCreditSpendThisTurn) continue;
    card.powerCounters = (card.powerCounters ?? 0) + 1;
    log(
      state,
      `${card.title} — place 1 power (first installed-card credit spend this turn) → ${card.powerCounters}.`,
    );
  }
}

/** True when there is an active run attacking HQ, R&D, or Archives. */
export function isAttackingCentral(state: GameState): boolean {
  const sid = state.run?.attackedServerId;
  return sid === "hq" || sid === "rd" || sid === "archives";
}

/** True when there is an active run attacking HQ. */
export function isAttackingHq(state: GameState): boolean {
  return state.run?.attackedServerId === "hq";
}

/**
 * The run event still in the play area (CR 8.6.5). What is left of its
 * credits stays on it between its run and its follow-up run (Aircheck,
 * Trick Shot).
 */
export function activeRunEvent(state: GameState): CardInstance | null {
  const id = state.playedRunEventId;
  const card = id ? state.cards[id] : undefined;
  return card?.zone === "runner:play-area" ? card : null;
}

/**
 * Aircheck: the run event that hosts credits and locks the Runner's credit
 * pool "while this event is active" (CR 8.6.5): from its play until it
 * leaves the play area, including between its run and the follow-up run.
 */
export function activeCreditLockEvent(state: GameState): CardInstance | null {
  const card = activeRunEvent(state);
  // Stryker disable next-line OptionalChaining: equivalent: the card in the play area here is always a run event
  return card?.runEvent?.blockCreditPoolSpendAndLose ? card : null;
}

/** The Runner cannot lose or spend credits from their credit pool. */
export function runnerCreditPoolLocked(state: GameState): boolean {
  return (
    Boolean(state.run?.blockCreditPoolSpendAndLose) ||
    activeCreditLockEvent(state) !== null
  );
}

/** Refill recurring credit pools on installed/rezzed cards for a side. */
export function refillRecurringCredits(state: GameState, side: Side): void {
  const hasRecurringPool = (c: {
    recurringCreditsMax?: number;
    recurringCreditsMaxEqualsRunnerLink?: boolean;
    recurringCreditsMaxEqualsVirusCounters?: boolean;
    recurringCreditsMaxEqualsRemoteServers?: boolean;
    recurringCreditsMaxEqualsIceProtectingHq?: boolean;
  }) =>
    (c.recurringCreditsMax ?? 0) > 0 ||
    Boolean(c.recurringCreditsMaxEqualsRunnerLink) ||
    Boolean(c.recurringCreditsMaxEqualsVirusCounters) ||
    Boolean(c.recurringCreditsMaxEqualsRemoteServers) ||
    Boolean(c.recurringCreditsMaxEqualsIceProtectingHq);

  const ids =
    side === "corp"
      ? Object.values(state.cards)
          .filter(
            (c) =>
              c.side === "corp" &&
              c.rezzed &&
              !abilitiesSuppressed(state, c.id) &&
              hasRecurringPool(c),
          )
          .map((c) => c.id)
      : state.runner.installed.filter(
          (id) =>
            !abilitiesSuppressed(state, id) &&
            hasRecurringPool(state.cards[id]),
        );

  for (const id of ids) {
    const card = state.cards[id];
    if (card.recurringCreditsMaxEqualsRunnerLink) {
      card.recurringCreditsMax = state.runner.link;
    }
    if (card.recurringCreditsMaxEqualsVirusCounters) {
      card.recurringCreditsMax = card.virusCounters ?? 0;
    }
    if (card.recurringCreditsMaxEqualsRemoteServers) {
      card.recurringCreditsMax = Object.keys(state.servers).filter((sid) =>
        sid.startsWith("remote"),
      ).length;
    }
    if (card.recurringCreditsMaxEqualsIceProtectingHq) {
      card.recurringCreditsMax = state.servers.hq?.ice.length ?? 0;
    }
    const max = card.recurringCreditsMax ?? 0;
    card.recurringCredits = max;
  }
  if (ids.length > 0) {
    log(
      state,
      `${side} recurring credits refill on ${ids.length} card(s) (CR ${CR.recurringCredits.number}).`,
    );
  }
}
