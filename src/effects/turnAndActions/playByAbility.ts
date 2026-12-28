/**
 * Playing an event or operation through an ability: the one payment every
 * such ability uses (CR 1.16.4a, 8.6.7).
 */
import { forfeitSpecificAgenda } from "../../actions/rez.js";
import { canPlayByAbility } from "../../legality/abilityPlays.js";
import { withCostCheckpoint } from "../../legality/checkpoints.js";
import { playingCard } from "../../state/keywordsAndCredits/creditSources.js";
import { forfeitableAgendas } from "../../state/keywordsAndCredits/payability.js";
import {
  additionalClicksToPlay,
  additionalCreditsToPlay,
  doubleEventAdditionalCostIgnoredBy,
  eventAdditionalClicks,
  playPrice,
} from "../../state/keywordsAndCredits/playCosts.js";
import { spendCredits } from "../../state/keywordsAndCredits/spendCredits.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { removeCardFromCurrentZone } from "../../state/turnAndActions/scoring.js";
import type { CardInstance } from "../../state/types/card.js";
import type { GameState } from "../../state/types/game.js";
import { enterLingeringPlayArea } from "../../state/zones.js";
import { CR } from "../../timing/labels.js";
import { evalEffect } from "../eval.js";
import { costAsPayment } from "../keywordsAndCredits/paidOptions.js";

/** Spend the additional [click]s of a play (CR 1.16.10). */
function spendAdditionalClicks(
  state: GameState,
  card: CardInstance,
  extra: number,
): void {
  if (card.side === "corp") {
    state.corp.clicks -= extra;
    // A printed additional [click] that costs less was discounted, once a
    // turn (Synchrocyclotron).
    if (extra < eventAdditionalClicks(card)) {
      state.turn.doubleOpClickDiscountUsedThisTurn = true;
    }
    return;
  }
  state.runner.clicks -= extra;
  // Stryker disable next-line AssignmentOperator: equivalent: read only as "any spent this turn", and the ability's own [click] is one
  state.turn.runnerClicksSpentThisTurn += extra;
}

/** Forfeit the agenda its player picked for this play, or their only one. */
function forfeitForPlay(state: GameState, side: "corp" | "runner"): void {
  const agendas = forfeitableAgendas(state, side);
  const id = agendas.find((a) => state.costCardIds?.includes(a)) ?? agendas[0];
  // Stryker disable next-line ConditionalExpression: equivalent: a card whose cost is an agenda is played only with one to forfeit
  if (id) forfeitSpecificAgenda(state, id);
}

/**
 * Put the card in the play area and pay its play cost and additional costs
 * together, then a checkpoint (CR 8.6.7a, 8.6.7b, 1.16.10b). Returns false
 * when the card cannot be played: nothing is paid and it stays where it is
 * (CR 1.16.4b).
 */
export function payToPlay(
  state: GameState,
  cardId: string,
  opts: { ignoreAdditional?: boolean } = {},
): boolean {
  const card = state.cards[cardId];
  if (!card || !canPlayByAbility(state, cardId, opts)) {
    log(state, `${card?.title ?? cardId} cannot be played.`);
    return false;
  }
  const { side } = card;
  const price = playPrice(state, card);
  const extra = opts.ignoreAdditional ? 0 : additionalClicksToPlay(state, card);
  const ignoresCosts =
    opts.ignoreAdditional ||
    // Stryker disable next-line ConditionalExpression: equivalent: the additional costs of a double event are [click]s and credits, both read as 0 above when ignored
    doubleEventAdditionalCostIgnoredBy(state, card) !== null;
  const additionalCredits = ignoresCosts
    ? 0
    : additionalCreditsToPlay(state, card);
  const additional = ignoresCosts ? undefined : card.playAdditionalCost;

  removeCardFromCurrentZone(state, cardId);
  enterLingeringPlayArea(state, cardId, side);
  // An X chosen for an earlier play is not this one's (CR 8.6.2a, 1.16.2c).
  state.turn.lastPlayCostX = 0;
  // Stryker disable next-line StringLiteral: equivalent: the name says what opened the checkpoint, and nothing reads it
  withCostCheckpoint(state, "effect.play", () => {
    spendCredits(state, side, price + additionalCredits, playingCard(cardId));
    if (!opts.ignoreAdditional) spendAdditionalClicks(state, card, extra);
    if (!ignoresCosts && card.playAdditionalCostForfeitAgenda) {
      forfeitForPlay(state, side);
    }
    if (additional) {
      const ctx = { state, sourceId: cardId };
      evalEffect(ctx, costAsPayment(ctx, additional, side));
    }
    log(
      state,
      `Play cost of ${price}¢ paid for ${card.title} (CR ${CR.playCostStep.number}).`,
    );
  });
  return true;
}
