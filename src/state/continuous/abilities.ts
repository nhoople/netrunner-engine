/** Shared ability-suppression checks via practical CR 9.12 blanking solver. */

import type { GameState } from "../types/game.js";
import { resolveBlankedCardIds } from "./continuousEffects.js";
import { facedownInstalledRunnerCard, installedCardActive } from "./active.js";

/**
 * True when a card's abilities are suppressed for rules purposes.
 *
 * Resolves blanking-class continuous effects with CR **9.12.1d** / **9.12.1e**
 * dependency order (Hush × Magnet hosting loop, Magnet continuous hosted
 * blanks, Klevetnik temporary flags, Light the Fire root blank). Printed
 * subroutines on blanked ice still resolve — callers gate abilities only.
 *
 * A facedown installed Runner card's abilities are not active either
 * (CR 8.1.4a, `active.ts`), so it counts as suppressed here: its statics,
 * paid abilities and conditional abilities do nothing.
 */
export function abilitiesSuppressed(state: GameState, cardId: string): boolean {
  if (!state.cards[cardId]) return false;
  if (facedownInstalledRunnerCard(state, cardId)) return true;
  return resolveBlankedCardIds(state).has(cardId);
}

/**
 * Whether the abilities of the installed card `cardId` are active: the card
 * is active (CR 9.1.7), so a Corp card is rezzed and a Runner card faceup
 * (CR 1.8.3a), and it has not lost its abilities (CR 9.1.9a). False for a card that is
 * not installed, and for an installed agenda (CR 1.8.3c).
 *
 * Every reader of an ability of an installed Corp card asks this, so a card
 * the Runner cannot see never changes a cost, a permission or an offer
 * (CR 10.2.2a). A persistent ability is no exception while its card is
 * installed: it stays active only after the Runner trashes the card while
 * accessing it, and only if the card was active then (CR 9.12.5a). The few
 * abilities that work on an inactive card (CR 9.1.8) do not use this.
 */
export function installedAbilitiesActive(
  state: GameState,
  cardId: string,
): boolean {
  return (
    installedCardActive(state, cardId) === true &&
    !abilitiesSuppressed(state, cardId)
  );
}

/**
 * Vikram 1.0: "The Runner cannot use programs for the remainder of this
 * run." Using a program is choosing to resolve one of its optional
 * abilities, a paid ability or a break among them (CR 9.1.6); "cannot"
 * wins (CR 1.2.2).
 */
export function runnerCannotUseProgram(
  state: GameState,
  cardId: string,
): boolean {
  const card = state.cards[cardId];
  return Boolean(
    state.run?.kgCannotUsePrograms &&
    card?.side === "runner" &&
    card.type === "program",
  );
}
