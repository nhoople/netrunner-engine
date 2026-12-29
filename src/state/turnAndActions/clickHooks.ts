/**
 * Runner click spend/lose hooks shared by action apply and encounter graph
 * (Sundew spend credits; Seidr first click during run).
 */
import { gainCredits } from "../keywordsAndCredits/gainCredits.js";
import {
  loseCredits,
  creditsInPool,
} from "../keywordsAndCredits/spendCredits.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import type { GameState } from "../types/game.js";
import { fireRunnerValTrigger } from "../../effects/triggers/firstTimeEachTurnTriggers.js";

/** Sundew: first Runner click-spend this turn → Corp gains credits. */
function maybeFireSundewOnClickSpend(state: GameState): void {
  if (state.turn.sundewFirstClickSpendFiredThisTurn) return;
  state.turn.sundewFirstClickSpendFiredThisTurn = true;
  const refundServers: string[] = [];
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      const n = card?.gainCreditsOnFirstRunnerClickSpendThisTurn;
      if (!card?.rezzed || !n) continue;
      gainCredits(state, "corp", n, id);
      log(state, `${card.title} — gain ${n}¢ (first Runner click spend).`);
      if (card.refundCreditsIfRunBeginsOnThisServerDuringClickAction) {
        refundServers.push(server.id);
      }
    }
  }
  state.turn.sundewRefundServerIdsThisAction = refundServers;
}

/**
 * Seidr: first click spend/lose during a run. Records that the condition met
 * for the next 10.3.1a scanner pass (CR 9.6.2 / 10.3.1a — phase 3). Does not
 * mark pending here; `markConditionalAbilities` owns that.
 */
export function maybeFireSeidrOnClickSpendOrLose(state: GameState): void {
  if (!state.run || state.turn.seidrClickDuringRunFiredThisTurn) return;
  if (state.turn.seidrClickMetPending) return;
  const idCard = state.cards[state.corp.identityId];
  if (
    !idCard?.onFirstRunnerClickSpendOrLoseDuringRun ||
    abilitiesSuppressed(state, state.corp.identityId)
  ) {
    return;
  }
  state.turn.seidrClickMetPending = true;
}

/**
 * Call when the Runner spends ≥1 click (basic actions / paid abilities).
 * Clears prior Sundew refund watch, then may fire Sundew + Seidr.
 */
export function noteRunnerClickSpend(state: GameState): void {
  state.turn.sundewRefundServerIdsThisAction = [];
  maybeFireSundewOnClickSpend(state);
  maybeFireSeidrOnClickSpendOrLose(state);
  noteRunnerClickDuringRun(state);
}

/**
 * Heinlein Grid: "Whenever the Runner loses or spends [click] during a run on
 * this server, they lose all credits in their credit pool."
 */
export function noteRunnerClickDuringRun(state: GameState): void {
  const serverId = state.run?.attackedServerId;
  const server = serverId ? state.servers[serverId] : undefined;
  if (server) {
    for (const id of server.root) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (
        !card?.rezzed ||
        !card.runnerLosesAllCreditsOnClickLossDuringRunOnThisServer
      ) {
        continue;
      }
      loseCredits(state, "runner", creditsInPool(state, "runner"), id);
      log(
        state,
        `${card.title} — Runner loses all credits (lost or spent a click during a run on this server).`,
      );
    }
  }
}

/** Call when the Runner loses a click (not a spend) during a run. */
export function noteRunnerClickLose(state: GameState): void {
  noteRunnerClickDuringRun(state);
  maybeFireSeidrOnClickSpendOrLose(state);
  fireRunnerValTrigger(
    state,
    "valClickLossTriggerCount",
    "onFirstClickLossEachTurnExceptPaidAbility",
    "onFirstClickLossEachTurnExceptPaidAbility",
  );
}
