/**
 * Ending the game (CR 1.7). `endGame` is the one writer of the winner: every
 * win condition calls it, and the first one met ends the game (CR 1.7.1).
 * Nothing after that changes the result, so an ability that was pending when
 * the game ended (Jinteki: Personal Evolution's net damage after the
 * Runner's seventh point) cannot turn a win into a flatline.
 *
 * Where each win condition is checked:
 * - agenda points at each checkpoint (`checkWinConditions`, called by
 *   `checkAgendaPointWin` in `legality/checkpointRules.ts`, CR 10.3.1c,
 *   1.7.2a), with a draw when both players reach their total (CR 1.7.1a);
 * - the Runner flatlined when damage exceeds their grip (`flatlineRunner`
 *   from `state/damageAndPrevention/damage.ts`) or when their maximum hand
 *   size is below 0 at the beginning of their discard step
 *   (`flatlineAtDiscardStep`, CR 1.7.2b);
 * - the Corp required to draw from an empty R&D (`runnerWinsOnEmptyRnd`,
 *   CR 1.7.2c);
 * - a card's own "you win the game" (Superdeep Borehole at the checkpoint,
 *   Jeitinho's `check_assassination_win`; CR 1.2.1).
 */
import { log } from "./createGame.js";
import { recordEvent } from "../events.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { isCardActive } from "../continuous/active.js";
import { agendaPointsFor } from "../turnAndActions/scoring.js";
import type { GameState } from "../types/game.js";
import type { Side } from "../types/shared.js";
import { CR } from "../../timing/labels.js";

export type WinReason = NonNullable<GameState["winReason"]>;

/**
 * The Black File: "The Corp cannot win the game except if you are
 * flatlined", while it is active (installed; CR 1.2.2, 9.1.1).
 */
function corpCannotWinExceptFlatline(state: GameState): boolean {
  return Object.values(state.cards).some(
    (c) =>
      c.corpCannotWinExceptFlatline &&
      isCardActive(state, c.id) &&
      !abilitiesSuppressed(state, c.id),
  );
}

/**
 * End the game: `winner` met a win condition (CR 1.7.1). Returns false, and
 * changes nothing, when the game has already ended (the first win stands)
 * or when a card stops that win (The Black File, CR 1.2.2). Records an
 * `end_game` event.
 */
export function endGame(
  state: GameState,
  winner: Side | "draw",
  reason: WinReason,
  message: string,
): boolean {
  if (state.winner || state.done) return false;
  if (
    winner === "corp" &&
    reason !== "flatline" &&
    corpCannotWinExceptFlatline(state)
  ) {
    log(
      state,
      `Corp win blocked — The Black File (cannot win except flatline).`,
    );
    return false;
  }
  state.winner = winner;
  state.winReason = reason;
  state.done = true;
  recordEvent(state, { kind: "end_game", winner, reason });
  log(state, message);
  return true;
}

/** The agenda points the Corp needs to win, after identity modifiers. */
function agendaPointsToWin(state: GameState, side: Side): number {
  const corpId = state.cards[state.corp.identityId];
  const bothMod = corpId?.agendaPointsToWinModifierBoth ?? 0;
  const base = Math.max(1, state.config.agendaPointsToWin + bothMod);
  if (side === "runner") return base;
  const reductionPer = corpId?.agendaPointsToWinReductionPerPowerCounter ?? 0;
  return Math.max(1, base - reductionPer * (corpId?.powerCounters ?? 0));
}

/**
 * The checkpoint's win check (CR 10.3.1c): a player whose score area holds
 * their agenda-point total wins; both at once is a draw (CR 1.7.1a). A
 * card's "you win the game" that has no trigger of its own is checked here
 * too (Superdeep Borehole).
 */
export function checkWinConditions(state: GameState): void {
  if (state.winner || state.done) return;
  const corpNeed = agendaPointsToWin(state, "corp");
  const runnerNeed = agendaPointsToWin(state, "runner");
  const corpPts = agendaPointsFor(state, "corp");
  const runnerPts = agendaPointsFor(state, "runner");
  const corpMeets = corpPts >= corpNeed && !corpCannotWinExceptFlatline(state);
  const runnerMeets = runnerPts >= runnerNeed;
  if (corpMeets && runnerMeets) {
    endGame(
      state,
      "draw",
      "draw",
      `The game is a draw — both players have the agenda-point total (CR ${CR.checkpointAgendaPoints.number}).`,
    );
    return;
  }
  if (corpPts >= corpNeed) {
    const won = endGame(
      state,
      "corp",
      "corp_agenda",
      `Corp wins with ${corpPts} agenda points (need ${corpNeed}) (CR ${CR.corpWinAgenda.number}).`,
    );
    if (won) return;
  }
  if (runnerMeets) {
    endGame(
      state,
      "runner",
      "runner_agenda",
      `Runner wins with ${runnerPts} agenda points (need ${runnerNeed}) (CR ${CR.runnerWinAgenda.number}).`,
    );
    return;
  }
  // Superdeep Borehole: "When it is empty, you win the game" while it is
  // installed and rezzed (CR 1.2.1).
  for (const card of Object.values(state.cards)) {
    if (
      !card.winWhenBadPublicityCountersEmpty ||
      !card.rezzed ||
      !card.zone.endsWith(":root") ||
      abilitiesSuppressed(state, card.id)
    ) {
      continue;
    }
    if ((card.badPublicityCounters ?? 0) <= 0) {
      endGame(
        state,
        "corp",
        "corp_alternate",
        `Corp wins — ${card.title} has no hosted bad publicity counters.`,
      );
      return;
    }
  }
}

/**
 * The Runner is flatlined and the Corp wins (CR 1.7.2b): damage they could
 * not suffer with the cards in their grip, or a maximum hand size below 0
 * at the beginning of their discard step.
 */
export function flatlineRunner(state: GameState, message: string): boolean {
  return endGame(state, "corp", "flatline", message);
}

/**
 * The Runner is flatlined if, at the beginning of their discard step, their
 * maximum hand size is less than 0 (CR 1.7.2b). Not before: core damage
 * that takes it below 0 leaves the Runner in the game until then.
 */
export function flatlineAtDiscardStep(state: GameState): boolean {
  if (state.done || state.runner.maxHandSize >= 0) return false;
  return flatlineRunner(
    state,
    `Runner flatlined — max hand size ${state.runner.maxHandSize} at the beginning of the discard step (CR ${CR.flatline.number}).`,
  );
}

/**
 * The Corp is required to draw a card from R&D but cannot because R&D is
 * empty: the Runner wins (CR 1.7.2c).
 */
export function runnerWinsOnEmptyRnd(state: GameState): void {
  endGame(
    state,
    "runner",
    "empty_rd",
    `Runner wins — the Corp cannot draw from an empty R&D (CR ${CR.emptyRnd.number}).`,
  );
}

/**
 * Jeitinho: "Then, if you have 3 assassination agendas in your score area,
 * you win the game" (CR 1.2.1), checked when its ability resolves.
 */
export function checkAssassinationWin(state: GameState, amount: number): void {
  const n = state.runner.scoreArea.filter((id) =>
    (state.cards[id]?.subtypes ?? []).includes("assassination"),
  ).length;
  if (n >= amount) {
    endGame(
      state,
      "runner",
      "runner_alternate",
      `Runner wins — ${n} assassination agendas (need ${amount}).`,
    );
    return;
  }
  log(state, `Assassination win check — ${n}/${amount} assassination agendas.`);
}
