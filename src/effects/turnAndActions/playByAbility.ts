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
import { noteRunnerClickDuringRun } from "../../state/turnAndActions/clickHooks.js";
import { removeCardFromCurrentZone } from "../../state/turnAndActions/scoring.js";
import type { CardInstance } from "../../state/types/card.js";
import type { GameState } from "../../state/types/game.js";
import { enterLingeringPlayArea } from "../../state/zones.js";
import { CR } from "../../timing/labels.js";
import { evalEffect } from "../eval.js";
import { costAsPayment } from "../keywordsAndCredits/paidOptions.js";
import { fireSiAfterPaidAbilityClicks } from "./turnAndActionKinds.js";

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
    fireSiAfterPaidAbilityClicks(state, extra);
    return;
  }
  if (extra === 0) return;
  state.runner.clicks -= extra;
  state.turn.runnerClicksSpentThisTurn += extra;
  noteRunnerClickDuringRun(state);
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
    doubleEventAdditionalCostIgnoredBy(state, card) !== null;
  const additionalCredits = ignoresCosts
    ? 0
    : additionalCreditsToPlay(state, card);
  const agendas =
    !ignoresCosts && card.playAdditionalCostForfeitAgenda
      ? forfeitableAgendas(state, side)
      : [];
  const forfeited =
    agendas.find((id) => state.costCardIds?.includes(id)) ?? agendas[0];
  const additional = ignoresCosts ? undefined : card.playAdditionalCost;

  removeCardFromCurrentZone(state, cardId);
  enterLingeringPlayArea(state, cardId, side);
  // An X chosen for an earlier play is not this one's (CR 8.6.2a, 1.16.2c).
  state.turn.lastPlayCostX = 0;
  withCostCheckpoint(state, "effect.play", () => {
    spendCredits(state, side, price + additionalCredits, playingCard(cardId));
    if (!opts.ignoreAdditional) spendAdditionalClicks(state, card, extra);
    if (forfeited) forfeitSpecificAgenda(state, forfeited);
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
