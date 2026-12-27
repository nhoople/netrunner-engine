/** Psi games (CR 10.14.6) — v0 sequential bids like trace boost. */

import { ANY_OTHER_USE } from "../keywordsAndCredits/creditSources.js";
import { type Side } from "../types/shared.js";
import {
  creditsAvailable,
  spendCredits,
} from "../keywordsAndCredits/spendCredits.js";
import { evalEffect } from "../../effects/eval.js";
import { firePsiCreditsRevealed } from "../triggers/storedTriggers.js";
import type { Effect } from "../../effects/ir/effect.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import {
  activeCorpCurrentIds,
  activeRunnerCurrentIds,
} from "../continuous/currents.js";
import { dealDamage } from "../damageAndPrevention/damage.js";
import type { GameState } from "../types/game.js";
import { CR } from "../../timing/labels.js";
import { nextId } from "../ids.js";

function secretSpendBannedAmount(state: GameState): number | null {
  for (const id of [
    ...activeCorpCurrentIds(state),
    ...activeRunnerCurrentIds(state),
  ]) {
    if (abilitiesSuppressed(state, id)) continue;
    const n = state.cards[id]?.secretSpendCannotEqual;
    if (typeof n === "number") return n;
  }
  return null;
}

export function startPsiGame(
  state: GameState,
  sourceId: string,
  maxBid: number,
  ifBidsDiffer: Effect,
  ifBidsMatch: Effect,
  opts?: { corpGuess?: "amount" | "parity" },
): void {
  state.psi = {
    id: nextId(state, "psi"),
    sourceId,
    maxBid,
    runnerBid: null,
    corpBid: null,
    ifBidsDiffer: structuredClone(ifBidsDiffer),
    ifBidsMatch: structuredClone(ifBidsMatch),
    corpGuess: opts?.corpGuess,
  };
  log(
    state,
    `Psi game initiated (max bid ${maxBid}¢) from ${sourceId} (CR ${CR.trace.number} analog).`,
  );
}

/** Credits `side` can spend on a psi bid (CR 10.14.3). */
function psiSpendable(state: GameState, side: Side): number {
  return creditsAvailable(state, side, ANY_OTHER_USE);
}

export function psiRunnerBid(state: GameState, amount: number): string | null {
  const psi = state.psi;
  if (!psi) return "No psi game in progress.";
  if (psi.runnerBid !== null) return "Runner already bid.";
  const banned = secretSpendBannedAmount(state);
  if (banned !== null && amount === banned) {
    return `Cannot secretly spend exactly ${banned}¢ (Government Investigations).`;
  }
  if (amount < 0 || amount > psi.maxBid)
    return "Bid is outside the allowed range.";
  const spendable = psiSpendable(state, "runner");
  if (amount > spendable) {
    return `Cannot bid ${amount}¢ — the Runner can spend ${spendable}¢ (CR ${CR.bidPossible.number}).`;
  }
  psi.runnerBid = amount;
  log(
    state,
    `Runner bids ${amount}¢ in psi game (CR ${CR.bidPossible.number}).`,
  );
  return null;
}

export function psiCorpBid(state: GameState, amount: number): string | null {
  const psi = state.psi;
  if (!psi) return "No psi game in progress.";
  if (psi.runnerBid === null) return "Runner must bid first.";
  if (psi.corpBid !== null) return "Corp already bid.";
  const banned = secretSpendBannedAmount(state);
  if (banned !== null && amount === banned) {
    return `Cannot secretly spend exactly ${banned}¢ (Government Investigations).`;
  }
  if (psi.corpGuess === "parity") {
    if (amount !== 0 && amount !== 1) {
      return "Guess 0 (even) or 1 (odd).";
    }
  } else if (amount < 0 || amount > psi.maxBid) {
    return "Bid is outside the allowed range.";
  }
  if (!psi.corpGuess) {
    const spendable = psiSpendable(state, "corp");
    if (amount > spendable) {
      return `Cannot bid ${amount}¢ — the Corp can spend ${spendable}¢ (CR ${CR.bidPossible.number}).`;
    }
  }
  psi.corpBid = amount;
  log(
    state,
    psi.corpGuess
      ? `Corp guesses in psi game from ${psi.sourceId}.`
      : `Corp bids ${amount}¢ in psi game (CR ${CR.bidPossible.number}).`,
  );
  resolvePsi(state);
  return null;
}

function resolvePsi(state: GameState): void {
  const psi = state.psi;
  if (!psi || psi.runnerBid === null || psi.corpBid === null) return;
  const match =
    psi.corpGuess === "parity"
      ? psi.runnerBid % 2 === psi.corpBid
      : psi.runnerBid === psi.corpBid;
  // Both bids are open to every seat from here on (CR 10.14.4, 10.2.3a).
  state.turn.revealedBids = {
    runner: psi.runnerBid,
    corp:
      psi.corpGuess === "parity"
        ? (["even", "odd"] as const)[psi.corpBid]!
        : psi.corpBid,
    corpGuessed: Boolean(psi.corpGuess),
  };
  // Each player pays once both bids are revealed, choosing among their
  // sources with the other bid known (CR 10.14.4c).
  const guess =
    psi.corpGuess === "parity"
      ? ["even", "odd"][psi.corpBid]!
      : `${psi.corpBid}`;
  const corp = psi.corpGuess
    ? `Corp guessed ${guess}`
    : `Corp bid ${psi.corpBid}`;
  const terms = {
    causedBy: psi.sourceId,
    what: `the psi game (Runner bid ${psi.runnerBid}, ${corp})`,
  };
  spendCredits(state, "runner", psi.runnerBid, ANY_OTHER_USE, terms);
  if (!psi.corpGuess)
    spendCredits(state, "corp", psi.corpBid, ANY_OTHER_USE, terms);
  log(
    state,
    psi.corpGuess
      ? `Revealed — Runner spent ${psi.runnerBid}¢; the Corp guessed ${psi.corpGuess === "parity" ? guess : `${psi.corpBid}¢`} (CR ${CR.psiRevealSpend.number}).`
      : `Bids revealed — Runner spends ${psi.runnerBid}¢ and the Corp spends ${psi.corpBid}¢ (CR ${CR.psiRevealSpend.number}).`,
  );
  // Nisei Division: only when both players secretly spent and revealed;
  // a guess (Push Your Luck, Rigged Results) is not a Corp spend (CR 10.14.5).
  if (!psi.corpGuess) firePsiCreditsRevealed(state);
  log(
    state,
    `Psi resolves: Runner ${psi.runnerBid}¢ vs Corp ${psi.corpBid}¢ → ${match ? "match" : "differ"}.`,
  );
  // Hyoubu Research Facility: first reveal of secretly spent credits each
  // turn. A guess (Push Your Luck, Rigged Results) is not a Corp secret
  // spend, so there is nothing of the Corp's to gain (CR 10.14.5, 1.2.1).
  if (!psi.corpGuess && !state.turn.hyoubuSecretSpendGainUsedThisTurn) {
    for (const server of Object.values(state.servers)) {
      for (const id of server.root) {
        const card = state.cards[id];
        if (
          !card?.rezzed ||
          !card.firstRevealSecretlySpentCreditsGainThatManyEachTurn ||
          abilitiesSuppressed(state, id)
        ) {
          continue;
        }
        const gained = psi.corpBid;
        if (gained > 0) {
          state.corp.credits += gained;
          state.turn.hyoubuSecretSpendGainUsedThisTurn = true;
          log(
            state,
            `${card.title} — gain ${gained}¢ (first secretly spent credits revealed this turn).`,
          );
        }
        break;
      }
      if (state.turn.hyoubuSecretSpendGainUsedThisTurn) break;
    }
  }
  // Fumiko Yamamori: meat when secretly spent amounts differ.
  if (!psi.corpGuess && psi.runnerBid !== psi.corpBid) {
    for (const server of Object.values(state.servers)) {
      for (const id of server.root) {
        const card = state.cards[id];
        const n = card?.rezzed
          ? (card.meatDamageWhenSecretSpendAmountsDiffer ?? 0)
          : 0;
        if (n <= 0) continue;
        dealDamage(state, "meat", n, id);
        log(
          state,
          `${card!.title} — ${n} meat damage (secret spends differed).`,
        );
      }
    }
  }
  const effect = match ? psi.ifBidsMatch : psi.ifBidsDiffer;
  state.psi = null;
  const r = evalEffect({ state, sourceId: psi.sourceId }, effect);
  if (!r.ok) {
    log(state, `Psi branch failed: ${r.error}`);
  }
}
