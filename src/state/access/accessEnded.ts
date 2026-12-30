/**
 * An access that ends with its card neither stolen nor trashed (CR 7.2.4):
 * one place for the abilities that ask about it (MaW, Aeneas Informant),
 * however the access ended.
 */
import { accessHiddenFromASeat } from "../visibility/seatVisibility.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { noteInlineConditional } from "../triggers/inlineConditionalHooks.js";
import { hasTrashCost } from "./access.js";
import type { GameState } from "../types/game.js";

/**
 * The card being accessed went somewhere without being stolen or trashed
 * (hosted on Cupellation or Film Critic, removed from the game with Salsette
 * Slums), so its access ends (CR 7.1.7). It is remembered until the access's
 * last step, where the abilities about it are noted, unless the Runner
 * accessed it in Archives.
 */
export function endAccessWithoutStealOrTrash(
  state: GameState,
  cardId: string,
): void {
  rememberAccessLeft(state, cardId);
  state.run!.accessingCardId = null;
}

/**
 * Remember that the access of `cardId` ended with the Runner neither stealing
 * nor trashing it, unless they accessed it in Archives. A card the Corp trashes
 * as it is accessed (Ganked!) is one: the Runner did not trash it.
 */
export function rememberAccessLeft(state: GameState, cardId: string): void {
  const run = state.run!;
  // Stryker disable next-line ArrayDeclaration: equivalent: a made-up entry has no zone
  const began = (run.accessedCardZones ?? []).filter((n) => !n.followed).at(-1);
  if (began?.zone !== "corp:archives") run.accessLeftCardId = cardId;
}

/**
 * The access is complete (CR 7.2.4): note the abilities that ask whether its
 * card was stolen or trashed. They meet their conditions together, so the
 * Runner orders them at the checkpoint after (CR 9.2.8d).
 */
export function noteAccessComplete(state: GameState): void {
  const run = state.run!;
  const left = run.accessLeftCardId;
  run.accessLeftCardId = undefined;
  if (left) {
    onAccessFinishedWithoutStealOrTrash(state, left);
    return;
  }
  const card = run.accessingCardId ? state.cards[run.accessingCardId] : null;
  // A card still being accessed that is in Archives was accessed there.
  if (!card || card.zone === "corp:archives") return;
  onAccessFinishedWithoutStealOrTrash(state, card.id);
}

/** The Runner accessed `cardId`, not in Archives, and did not steal or trash it. */
export function onAccessFinishedWithoutStealOrTrash(
  state: GameState,
  cardId: string,
): void {
  noteMaw(state);
  noteAeneasInformant(state, cardId);
}

/**
 * MaW: "The first time each turn you access a card not in Archives and do
 * not steal or trash it". Only the first such access each turn meets the
 * condition, MaW installed or not (CR 9.3.2b).
 */
function noteMaw(state: GameState): void {
  if (state.turn.mawFiredThisTurn) return;
  state.turn.mawFiredThisTurn = true;
  for (const id of state.runner.installed) {
    // Stryker disable next-line ConditionalExpression: equivalent: a blanked card's waiting ability is dropped before it resolves (CR 9.6.10)
    if (abilitiesSuppressed(state, id)) continue;
    const maw = state.cards[id]!;
    if (!maw.mawFirstAccessNotArchivesNoStealOrTrashForceCorpTrashHq) continue;
    // A conditional ability: it becomes pending and resolves at the
    // checkpoint after the access completes (CR 9.3.2, 10.3.1a). "Force the
    // Corp to trash": the Corp carries it out (CR 1.14.5), facedown from HQ
    // (CR 4.4.6b). If the trashed card was a breach candidate, the breach
    // drops it at its next step (CR 7.4.5, candidateZones.ts).
    noteInlineConditional(state, {
      cardId: id,
      // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and no card has another of this sort
      abilityKey: "maw-corp-trashes-hq-at-random",
      controller: "runner",
      mandatory: true,
      effect: {
        op: "do",
        action: { kind: "trash_hq", pick: "random", amount: 1 },
      },
      // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
      logLine: `${maw.title} becomes pending — first access this turn not in Archives, not stolen or trashed (Corp trashes 1 card from HQ at random).`,
    });
    return;
  }
}

/**
 * Aeneas Informant: "Whenever you access a card with a trash cost not in
 * Archives and do not trash it, you may reveal it and gain 1[credit]".
 */
function noteAeneasInformant(state: GameState, cardId: string): void {
  // A card the Corp or a spectator may not see asks the Runner whether its
  // trash cost was met or not, so the question tells that seat nothing
  // (CR 10.2.2b). Its payload names only the card: the handler reads the
  // trash cost as it resolves.
  if (!hasTrashCost(state, cardId) && !accessHiddenFromASeat(state, cardId))
    return;
  for (const id of state.runner.installed) {
    const informant = state.cards[id]!;
    if (!informant.aeneasInformantRevealGainOnAccessWithoutTrash) continue;
    // Stryker disable next-line ConditionalExpression: equivalent: a blanked card's waiting ability is dropped before it resolves (CR 9.6.10)
    if (abilitiesSuppressed(state, id)) continue;
    noteInlineConditional(state, {
      cardId: id,
      // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and no card has another of this sort
      abilityKey: "aeneas-may-reveal-gain-on-access-without-trash",
      controller: "runner",
      mandatory: true,
      effect: {
        op: "do",
        action: { kind: "may_reveal_aeneas_gain_one", cardId },
      },
      // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
      logLine: `${informant.title} becomes pending — access without trash.`,
    });
  }
}
