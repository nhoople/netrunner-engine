/**
 * "As an additional cost to trash this upgrade, the Runner must ..." (Daniela
 * Jorge Inácio). The cost belongs to the trashing, whatever tells the Runner
 * to trash the card. The basic trash ability's own cost is the cost of
 * trashing too, so both are paid together (CR 1.16.10b). A card's ability has
 * a cost of its own, paid when it is used; this one is paid as its instruction
 * to trash the card resolves, and may be declined (CR 1.16.10a, 1.16.10c).
 */
import type { Effect } from "../../effects/ir/effect.js";
import { CR } from "../../timing/labels.js";
import { installedAbilitiesActive } from "../continuous/abilities.js";
import { canPayAll } from "../keywordsAndCredits/payability.js";
import { log } from "../setupAndEnd/createGame.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
import type { GameState } from "../types/game.js";

/**
 * The additional cost the Runner pays to trash this card, or undefined. It is
 * an ability of that card, and CR 9.1.8 makes no exception for a cost to
 * trash, so it applies only while the card is installed and rezzed
 * (CR 9.1.7).
 */
export function additionalCostToTrash(
  state: GameState,
  cardId: string,
): Effect | undefined {
  return installedAbilitiesActive(state, cardId)
    ? state.cards[cardId]!.trashAdditionalCost
    : undefined;
}

/**
 * The Runner is told to trash `cardId`. When that has an additional cost, ask
 * whether they pay it: `paid` resolves after the payment, `notPaid` when they
 * decline. "unpayable" when they cannot, and "none" when it costs nothing
 * more; the caller then goes on itself.
 */
export function askAdditionalTrashCost(
  state: GameState,
  ask: { cardId: string; sourceId: string; paid: Effect; notPaid: Effect },
): "asked" | "unpayable" | "none" {
  const { cardId, sourceId, paid, notPaid } = ask;
  const cost = additionalCostToTrash(state, cardId);
  if (!cost) return "none";
  const { title } = state.cards[cardId]!;
  if (!canPayAll(state, "runner", [{ effect: cost, sourceId: cardId }])) {
    // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
    log(
      state,
      `${title} is not trashed: the Runner cannot pay its additional cost (CR ${CR.additionalCost.number}).`,
    );
    return "unpayable";
  }
  openPendingChoose(state, {
    sourceId,
    chooser: "runner",
    prompt: `Pay the additional cost to trash ${title}?`,
    options: [
      {
        id: "pay-additional-cost",
        label: `Pay the additional cost and trash ${title}`,
        effect: { op: "seq", effects: [cost, paid] },
      },
      {
        id: "decline-additional-cost",
        label: `Do not trash ${title}`,
        effect: notPaid,
      },
    ],
  });
  return "asked";
}
