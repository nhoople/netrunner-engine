/**
 * Where a played operation goes (CR 8.6.6, 8.6.7f, 8.6.7g), the same whether
 * the basic action or an ability played it.
 */
import { trashCard } from "../../state/hostingAndTrash/trash.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import type { CardInstance } from "../../state/types/card.js";
import type { GameState } from "../../state/types/game.js";
import { removeCardFromGame } from "../../state/uninstallAndPosition/uninstall.js";
import { CR } from "../../timing/labels.js";
import { fireGrayBlackOpsTrashedHooks } from "./breakAndPlayHooks.js";

/** "Remove this operation from the game instead of trashing it." */
function removeInstead(state: GameState, card: CardInstance): void {
  removeCardFromGame(state, card.id);
  // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
  log(state, `${card.title} is removed from the game instead of trashing.`);
}

/**
 * CR 8.6.7g, after the operation's play abilities resolve (8.6.7f). A played
 * operation that does not stay in play is trashed, or removed from the game
 * when it says so.
 */
export function trashPlayedOperation(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  if (!card || card.zone !== "corp:play-area") return;
  if (card.lingerUntilCorpNextTurnBegins) {
    log(
      state,
      `${card.title} is not trashed; it remains in play until Corp's next turn begins (CR ${CR.playNotTrashedUntil.number}).`,
    );
    return;
  }
  if (card.lingerAsCurrent) return;
  if (card.rfgInsteadOfTrashing) return removeInstead(state, card);
  // The Corp trashes its operation once it resolves (CR 3.5.1, 8.6.7g).
  trashCard(state, cardId, { by: "corp" });
  fireGrayBlackOpsTrashedHooks(state, cardId);
  log(state, `${card.title} trashed (CR ${CR.trashPlayedCard.number}).`);
}
