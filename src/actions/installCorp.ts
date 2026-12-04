/**
 * The Corp's install action (CR 5.6.2) and an ability's install from HQ,
 * Archives, R&D or a set-aside zone. Both run the one Corp install
 * procedure, `installCorpCard` (`state/install/installCorp.ts`, CR 8.5.16).
 */
import {
  installCorpCard,
  type CorpInstallOptions as ProcedureOptions,
} from "../state/install/installCorp.js";
import type {
  ApplyResult,
  InstallDestination,
} from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";

/** How an install differs from the basic action. */
export interface CorpInstallOptions {
  /**
   * Cards in the destination the Corp trashes first (CR 8.5.6a, 8.5.6b).
   * An asset or agenda that must go is trashed whether or not it is named.
   */
  trashFirstIds?: readonly string[];
  /** An ability ignores the install cost (CR 8.5.11). */
  ignoreInstallCost?: boolean;
  /** An ability installs the card, so it may come from Archives. */
  byAbility?: boolean;
}

export function installCorp(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: CorpInstallOptions = {},
): ApplyResult {
  const procedure: ProcedureOptions = {
    byAbility: options.byAbility,
    trashFirstIds: options.trashFirstIds,
    costMode: options.ignoreInstallCost ? "ignore" : "pay",
  };
  return installCorpCard(state, cardId, destination, procedure);
}
