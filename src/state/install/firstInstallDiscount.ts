/**
 * "The first job or connection resource or piece of hardware you install
 * each turn costs N less to install" (Az McCaffrey and any card that
 * declares `firstJobConnectionOrHardwareInstallDiscount`; CR 8.5.11).
 */

import { abilitiesSuppressed } from "../continuous/abilities.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";

/** True when the card is hardware or a job/connection resource. */
function isJobConnectionOrHardware(card: CardInstance): boolean {
  if (card.type === "hardware") return true;
  if (card.type === "resource") {
    const st = card.subtypes ?? [];
    return st.includes("job") || st.includes("connection");
  }
  return false;
}

/**
 * How much less `card` costs to install as the first job or connection
 * resource or piece of hardware installed this turn: the largest such
 * discount among the Runner's identity and installed cards, or 0 when
 * `card` is not one or one was already installed this turn.
 */
export function firstJobConnectionOrHardwareDiscount(
  state: GameState,
  card: CardInstance,
): number {
  if (!isJobConnectionOrHardware(card)) return 0;
  if (state.turn.jobConnectionOrHardwareInstallDiscountUsedThisTurn) return 0;
  let d = 0;
  const identityId = state.runner.identityId;
  if (!abilitiesSuppressed(state, identityId)) {
    d = Math.max(
      d,
      state.cards[identityId]?.firstJobConnectionOrHardwareInstallDiscount ?? 0,
    );
  }
  for (const rid of state.runner.installed) {
    if (abilitiesSuppressed(state, rid)) continue;
    d = Math.max(
      d,
      state.cards[rid]?.firstJobConnectionOrHardwareInstallDiscount ?? 0,
    );
  }
  return d;
}

/** Bookkeep after installing a job/connection resource or hardware. */
export function noteJobConnectionOrHardwareInstalled(
  state: GameState,
  installed: CardInstance,
): void {
  if (isJobConnectionOrHardware(installed)) {
    state.turn.jobConnectionOrHardwareInstallDiscountUsedThisTurn = true;
  }
}
