/** Psi games (CR 10.14.6) — v0 sequential bids like trace boost. */

import { ANY_OTHER_USE } from "../keywordsAndCredits/creditSources.js";
import { type Side } from "../types/shared.js";
import {
  creditsAvailable,
  spendCredits,
} from "../keywordsAndCredits/spendCredits.js";
import { evalEffect } from "../../effects/eval.js";
import { noteInlineConditional } from "../triggers/inlineConditionalHooks.js";
import { notePsiCreditsRevealed } from "../triggers/storedTriggers.js";
import type { Effect } from "../../effects/ir/effect.js";
import { fx } from "../../effects/ir/fx.js";
import {
  abilitiesSuppressed,
  installedAbilitiesActive,
} from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import {
  activeCorpCurrentIds,
  activeRunnerCurrentIds,
} from "../continuous/currents.js";
import type { GameState } from "../types/game.js";
import type { RevealedBids } from "../types/publicView.js";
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
  state.turn.revealedBids = undefined;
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

/**
 * What `side` may bid, or guess, in the psi game being played: an amount it
 * can spend (CR 10.14.3). A guess spends nothing, so neither the Corp's
 * credits nor a limit on secret spending bounds it (CR 1.2.1).
 */
export function psiBids(state: GameState, side: Side): number[] {
  const psi = state.psi!;
  if (side === "corp" && psi.corpGuess === "parity") return [0, 1];
  const all = Array.from({ length: psi.maxBid + 1 }, (_, n) => n);
  if (side === "corp" && psi.corpGuess) return all;
  const spendable = creditsAvailable(state, side, ANY_OTHER_USE);
  const banned = secretSpendBannedAmount(state);
  return all.filter((n) => n <= spendable && n !== banned);
}

/** The bids every seat is shown once both are in (CR 10.14.4, 10.2.3a). */
export function revealedBids(
  psi: NonNullable<GameState["psi"]>,
  corpBid: number,
): RevealedBids {
  return {
    runner: psi.runnerBid ?? 0,
    corp:
      psi.corpGuess === "parity"
        ? (["even", "odd"] as const)[corpBid]!
        : corpBid,
    corpGuessed: Boolean(psi.corpGuess),
  };
}

/** Why `side` may not bid or guess `amount`, else null. */
function refusedBid(
  state: GameState,
  side: Side,
  amount: number,
): string | null {
  if (psiBids(state, side).includes(amount)) return null;
  return `Not a bid or guess the ${side} may make: ${amount} (CR ${CR.bidPossible.number}).`;
}

export function psiRunnerBid(state: GameState, amount: number): string | null {
  const psi = state.psi;
  if (!psi) return "No psi game in progress.";
  if (psi.runnerBid !== null) return "Runner already bid.";
  const refused = refusedBid(state, "runner", amount);
  if (refused) return refused;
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
  const refused = refusedBid(state, "corp", amount);
  // Stryker disable next-line ConditionalExpression: equivalent: applyAction's window gate refuses the same bids after this (CR 10.14.3)
  if (refused) return refused;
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

/**
 * The Corp and the Runner have revealed secretly spent credits: every ability
 * that watches for it becomes pending at the next checkpoint (CR 10.14.5).
 * It counts for the trigger condition "the first time each turn" with or
 * without such a card installed (CR 9.3.2b).
 */
function noteSecretSpendRevealed(
  state: GameState,
  corpSpent: number,
  runnerSpent: number,
): void {
  notePsiCreditsRevealed(state);
  const first = !state.turn.corpRevealedSecretSpend;
  state.turn.corpRevealedSecretSpend = true;
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      if (!installedAbilitiesActive(state, id)) continue;
      const card = state.cards[id]!;
      const note = (effect: Effect, logLine: string): void =>
        noteInlineConditional(state, {
          cardId: id,
          // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and no card has another of this sort
          abilityKey: "secret-spend-revealed",
          controller: "corp",
          // Stryker disable next-line BooleanLiteral: equivalent: nothing reads whether a waiting ability is mandatory
          mandatory: true,
          effect,
          logLine,
        });
      // Hyoubu Research Facility
      if (
        first &&
        corpSpent > 0 &&
        card.firstRevealSecretlySpentCreditsGainThatManyEachTurn
      )
        note(
          // Stryker disable next-line StringLiteral: equivalent: with no side named, the card's own side gains, and it is the Corp's
          fx.gainCredits("corp", corpSpent),
          // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
          `${card.title} becomes pending — gain the ${corpSpent}¢ revealed.`,
        );
      // Fumiko Yamamori
      const damage = card.meatDamageWhenSecretSpendAmountsDiffer ?? 0;
      if (damage > 0 && corpSpent !== runnerSpent)
        note(
          fx.meatDamage(damage),
          // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
          `${card.title} becomes pending — ${damage} meat damage (secret spends differed).`,
        );
    }
  }
}

function resolvePsi(state: GameState): void {
  const psi = state.psi;
  if (!psi || psi.runnerBid === null || psi.corpBid === null) return;
  const match =
    psi.corpGuess === "parity"
      ? psi.runnerBid % 2 === psi.corpBid
      : psi.runnerBid === psi.corpBid;
  // Both bids are open to every seat from here on (CR 10.14.4, 10.2.3a).
  state.turn.revealedBids = revealedBids(psi, psi.corpBid);
  // Each player pays once both bids are revealed, choosing among their
  // sources with the other bid known, the active player first (CR 10.14.4c).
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
  const bids = { corp: psi.corpGuess ? 0 : psi.corpBid, runner: psi.runnerBid };
  const payers: Side[] =
    // Stryker disable next-line ConditionalExpression,EqualityOperator,StringLiteral: survivor: no Corp card holds credits a psi bid may use, so who pays first shows nowhere
    state.activeSide === "runner" ? ["runner", "corp"] : ["corp", "runner"];
  for (const side of payers)
    spendCredits(state, side, bids[side], ANY_OTHER_USE, terms);
  log(
    state,
    psi.corpGuess
      ? `Revealed — Runner spent ${psi.runnerBid}¢; the Corp guessed ${psi.corpGuess === "parity" ? guess : `${psi.corpBid}¢`} (CR ${CR.psiRevealSpend.number}).`
      : `Bids revealed — Runner spends ${psi.runnerBid}¢ and the Corp spends ${psi.corpBid}¢ (CR ${CR.psiRevealSpend.number}).`,
  );
  log(
    state,
    `Psi resolves: Runner ${psi.runnerBid}¢ vs Corp ${psi.corpBid}¢ → ${match ? "match" : "differ"}.`,
  );
  // A guess (Push Your Luck, Rigged Results) is not a Corp secret spend, so
  // the players have not both revealed spent credits (CR 10.14.5, 1.2.1).
  if (!psi.corpGuess)
    noteSecretSpendRevealed(state, psi.corpBid, psi.runnerBid);
  const effect = match ? psi.ifBidsMatch : psi.ifBidsDiffer;
  state.psi = null;
  // The psi game is one instruction. The checkpoint after it is where the
  // revealed credits meet conditions, and the outcome's instructions wait for
  // those abilities (CR 10.14.5, 10.14.6c, 10.3.5).
  const r = evalEffect(
    { state, sourceId: psi.sourceId },
    {
      op: "seq",
      oneInstruction: false,
      effects: [{ op: "seq", effects: [] }, effect],
    },
  );
  if (!r.ok) {
    log(state, `Psi branch failed: ${r.error}`);
  }
}
