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
import type { Side } from "../types/shared.js";
import type { GameState } from "../types/game.js";
import { fireRunnerValTrigger } from "../../effects/triggers/firstTimeEachTurnTriggers.js";

/**
 * Sundew: first Runner click-spend this turn → Corp gains credits. Returns the
 * servers whose Sundew asks its price of a run "during that action".
 */
function maybeFireSundewOnClickSpend(state: GameState): string[] {
  // Stryker disable next-line ArrayDeclaration: equivalent: no server has the id it would name
  if (state.turn.sundewFirstClickSpendFiredThisTurn) return [];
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
  return refundServers;
}

/**
 * Seidr: first click spend/lose during a run. Records that the condition met
 * for the next 10.3.1a scanner pass (CR 9.6.2 / 10.3.1a — phase 3). Does not
 * mark pending here; `markConditionalAbilities` owns that.
 */
function maybeFireSeidrOnClickSpendOrLose(state: GameState): void {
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
 * Call once when the Runner has spent 1 or more clicks, for any cost.
 * `forAction` says they were "spent to take an action", the only clicks whose
 * action Sundew asks its price of: one spent on a cost inside an action, or as
 * the turn begins, neither starts nor ends that action.
 */
export function noteRunnerClickSpend(
  state: GameState,
  { forAction = false }: { forAction?: boolean } = {},
): void {
  const refundServers = maybeFireSundewOnClickSpend(state);
  if (forAction) state.turn.sundewRefundServerIdsThisAction = refundServers;
  maybeFireSeidrOnClickSpendOrLose(state);
  noteRunnerClickDuringRun(state);
}

/**
 * Heinlein Grid: "Whenever the Runner loses or spends [click] during a run on
 * this server, they lose all credits in their credit pool."
 */
function noteRunnerClickDuringRun(state: GameState): void {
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

/**
 * What a click the Runner lost sets off. `abilityCost` is true when it was
 * lost to pay the trigger cost of a paid ability, which Adjusted Chronotype
 * does not count.
 */
export function noteRunnerClickLose(
  state: GameState,
  { abilityCost = false }: { abilityCost?: boolean } = {},
): void {
  noteRunnerClickDuringRun(state);
  maybeFireSeidrOnClickSpendOrLose(state);
  if (abilityCost) return;
  fireRunnerValTrigger(
    state,
    "valClickLossTriggerCount",
    "onFirstClickLossEachTurnExceptPaidAbility",
    "onFirstClickLossEachTurnExceptPaidAbility",
  );
}

/**
 * Take `count` spent clicks from a player (CR 1.11.3) and say nothing yet: a
 * cost that also has credits is paid whole before anything that spending the
 * clicks sets off (CR 1.16.1, 1.16.3). The caller then calls
 * `noteRunnerClickSpend` once for the Runner, however many clicks it was.
 */
export function takeSpentClicks(
  state: GameState,
  side: Side,
  count: number,
): void {
  state[side].clicks -= count;
  if (side !== "runner") return;
  state.turn.runnerClicksSpentThisTurn =
    (state.turn.runnerClicksSpentThisTurn ?? 0) + count;
}

/** Spend `count` clicks as one event (CR 1.11.3). */
export function spendClicks(
  state: GameState,
  side: Side,
  count: number,
  options: { forAction?: boolean } = {},
): void {
  if (count <= 0) return;
  takeSpentClicks(state, side, count);
  if (side === "runner") noteRunnerClickSpend(state, options);
}

/**
 * Take `count` lost clicks from a player and say nothing yet: a cost that also
 * has credits is paid whole first (CR 1.16.1). A lost click is not spent
 * (CR 1.11.3b), so it is not in the turn's count of spent clicks. The caller
 * then calls `noteRunnerClickLose` once for the Runner.
 */
export function takeLostClicks(
  state: GameState,
  side: Side,
  count: number,
): void {
  state[side].clicks -= count;
}

/**
 * Lose up to `count` clicks and return how many were lost
 * (CR 1.11.3b).
 */
export function loseClicks(
  state: GameState,
  side: Side,
  count: number,
  options: { abilityCost?: boolean } = {},
): number {
  const lost = Math.max(0, Math.min(count, state[side].clicks));
  if (lost === 0) return 0;
  takeLostClicks(state, side, lost);
  if (side === "runner") noteRunnerClickLose(state, options);
  return lost;
}
