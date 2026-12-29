/**
 * Keiko-class companion install / companion credit-spend triggers.
 */

import { gainCredits } from "../keywordsAndCredits/gainCredits.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import type { GameState } from "../types/game.js";

/**
 * First companion install or companion credit-spend this turn gains credits
 * from any installed card with
 * `gainCreditsOnFirstCompanionInstallOrSpendThisTurn`.
 */
export function maybeFireCompanionInstallOrSpendCredits(
  state: GameState,
): void {
  if (state.turn.companionInstallOrSpendCreditsFiredThisTurn) return;
  // Only the turn's first install or spend counts, whether or not a Keiko is
  // active to see it: credits spent to install Keiko are spent before it is
  // active (CR 8.5.16d, 8.5.16e, 9.6.5b).
  state.turn.companionInstallOrSpendCreditsFiredThisTurn = true;
  let gained = 0;
  let label = "";
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    const n = card?.gainCreditsOnFirstCompanionInstallOrSpendThisTurn;
    if (!n || n <= 0) continue;
    gainCredits(state, "runner", n, id);
    gained += n;
    if (!label) label = card!.title;
  }
  if (gained <= 0) return;
  log(
    state,
    `${label} — gain ${gained}¢ (first companion install/spend this turn).`,
  );
}
