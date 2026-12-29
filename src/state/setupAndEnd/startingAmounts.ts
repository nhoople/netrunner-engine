/**
 * What an identity says the Corp starts the game with (CR 1.6.1a): GRNDL:
 * Power Unleashed's 10 credits, instead of the 5 of CR 1.6.4 (CR 1.2.1), and
 * its or Valencia Estevez's 1 bad publicity. Nobody gains or takes any of it,
 * so it meets no ability. The Corp's identity comes first (CR 1.6.2).
 */
import { startWithCredits } from "../keywordsAndCredits/spendCredits.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { startWithBadPublicity } from "../keywordsAndCredits/badPublicity.js";
import type { Effect } from "../../effects/ir/effect.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import { log } from "./createGame.js";

type StartingAmounts = { credits?: number; badPublicity: number };

/**
 * The card data writes GRNDL's starting amounts as gains at the start of the
 * game. A game-start ability that does nothing but give the Corp credits and
 * bad publicity is read as what they start with.
 */
function amountsInGameStart(effect: Effect): StartingAmounts | null {
  const amounts: StartingAmounts = { badPublicity: 0 };
  for (const part of effect.op === "seq" ? effect.effects : [effect]) {
    if (part.op !== "do") return null;
    const { action } = part;
    if (action.kind === "gain_credits" && action.side === "corp") {
      amounts.credits = (amounts.credits ?? 0) + action.amount;
    } else if (action.kind === "give_bad_publicity") {
      amounts.badPublicity += action.amount;
    } else {
      return null;
    }
  }
  return amounts;
}

function startingAmounts(identity: CardInstance): StartingAmounts | null {
  if (identity.corpStartsWithBadPublicity) {
    return { badPublicity: identity.corpStartsWithBadPublicity };
  }
  return identity.onGameStart ? amountsInGameStart(identity.onGameStart) : null;
}

/** Whether the identity's game-start ability is an amount it starts with. */
export function gameStartIsStartingAmounts(identity: CardInstance): boolean {
  return Boolean(
    identity.onGameStart && amountsInGameStart(identity.onGameStart),
  );
}

export function applyStartingAmounts(state: GameState): void {
  if (state.turn.startingAmountsApplied) return;
  state.turn.startingAmountsApplied = true;
  for (const id of [state.corp.identityId, state.runner.identityId]) {
    const identity = state.cards[id];
    if (!identity || abilitiesSuppressed(state, id)) continue;
    const amounts = startingAmounts(identity);
    if (!amounts) continue;
    if (amounts.credits !== undefined) {
      startWithCredits(state, "corp", amounts.credits);
      log(
        state,
        `${identity.title} — the Corp starts with ${amounts.credits} credits.`,
      );
    }
    startWithBadPublicity(state, identity, amounts.badPublicity);
  }
}
