/**
 * The Corp's install action (CR 5.6.2) and an ability's install from HQ,
 * Archives, R&D or a set-aside zone. Both run the one Corp install
 * procedure, `installCorpCard` (`state/install/installCorp.ts`, CR 8.5.16).
 */
import {
  corpMayInstallAgendasFaceup,
  installCorpCard,
  type CorpInstallOptions as ProcedureOptions,
} from "../state/install/installCorp.js";
import { CR } from "../timing/labels.js";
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
  /** An agenda installed faceup under BANGUN (CR 1.2.1). */
  faceup?: boolean;
}

export function installCorp(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: CorpInstallOptions = {},
): ApplyResult {
  if (
    options.faceup &&
    (state.cards[cardId]?.type !== "agenda" ||
      !corpMayInstallAgendasFaceup(state))
  ) {
    // Only BANGUN lets the Corp choose to install a card faceup; a card
    // is otherwise installed facedown (CR 8.5.2).
    return {
      ok: false,
      error: "Only an agenda may be installed faceup, and only with BANGUN.",
      cites: [CR.corpBasicInstall],
    };
  }
  const procedure: ProcedureOptions = {
    byAbility: options.byAbility,
    trashFirstIds: options.trashFirstIds,
    costMode: options.ignoreInstallCost ? "ignore" : "pay",
    faceup: options.faceup,
  };
  return installCorpCard(state, cardId, destination, procedure);
}
