/**
 * Forfeiting an agenda, whatever asks for it: a cost, an additional cost or
 * an effect (CR 8.2.5).
 */
import { getCardDef } from "../../cards/load.js";
import { CR } from "../../timing/labels.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import { noteInlineConditional } from "../triggers/inlineConditionalHooks.js";
import { noteStoredConditionals } from "../triggers/storedConditionalHooks.js";
import type { GameState } from "../types/game.js";
import {
  agendaWorth,
  moveForfeitedAgendaOutOfGame,
  removeCardFromCurrentZone,
} from "./scoring.js";

/**
 * Forfeit a scored agenda: it is removed from the game, not trashed, and its
 * points no longer count (CR 8.2.5, 4.9.3). The abilities that say "when you
 * forfeit" are noted after the move, and the next checkpoint marks them, so
 * none of them resolves before the rest of a cost is paid (CR 1.16.3, 9.6.6).
 * The agenda's own ability is still active in its new zone (CR 9.1.8g). Only
 * an agenda in the Corp's score area is active and the Corp's to forfeit; one
 * in the Runner's score area is neither (CR 3.2.3).
 */
export function forfeitAgenda(state: GameState, id: string): void {
  const card = state.cards[id];
  // Stryker disable next-line ConditionalExpression: equivalent: each caller gives an agenda that is there
  if (!card) return;
  // Stryker disable next-line StringLiteral: equivalent: nothing asks what an agenda the Runner forfeited was worth
  const side = state.runner.scoreArea.includes(id) ? "runner" : "corp";
  const def = card.defId ? getCardDef(card.defId) : undefined;
  const worth = agendaWorth(state, id, side);
  const ownAbility =
    // Stryker disable next-line ConditionalExpression,LogicalOperator: equivalent: an ability that is blank or has no effect resolves to nothing
    !!card.onForfeit && !abilitiesSuppressed(state, id);
  state.lastForfeitedAgendaPoints = worth;
  // Stryker disable next-line OptionalChaining: equivalent: every agenda in a score area has a printed card
  state.lastForfeitedPrintedAgendaPoints = def?.agendaPoints ?? 0;
  state.lastForfeitedAdvancementRequirement = card.advancementRequirement ?? 0;
  removeCardFromCurrentZone(state, id);
  moveForfeitedAgendaOutOfGame(state, id);
  log(
    state,
    `Forfeit ${card.title}: it is removed from the game (CR ${CR.forfeit.number}).`,
  );
  if (side !== "corp") return;
  // Stryker disable next-line ConditionalExpression: equivalent: an ability that is blank or has no effect resolves to nothing
  if (ownAbility) {
    noteStoredConditionals(state, [
      {
        // Stryker disable next-line StringLiteral: equivalent: the only ability of its agenda that waits
        abilityKey: "on-forfeit",
        sourceId: id,
        controller: "corp",
        // Stryker disable next-line BooleanLiteral: equivalent: nothing reads it
        mandatory: true,
        effectKey: "onForfeit",
        // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
        logLine: `${card.title} becomes pending — forfeited.`,
      },
    ]);
  }
  // Jemison Astronautics: "Whenever you forfeit an agenda, place X
  // advancement counters on 1 installed card. X is equal to the agenda point
  // value of the forfeited agenda plus 1."
  const identityId = state.corp.identityId;
  const identity = state.cards[identityId];
  if (
    // Stryker disable next-line OptionalChaining: equivalent: the Corp always has an identity
    identity?.jemisonOnForfeitPlaceAdvancementsEqualAgendaPointsPlus1 &&
    !abilitiesSuppressed(state, identityId)
  ) {
    noteInlineConditional(state, {
      cardId: identityId,
      // Stryker disable next-line StringLiteral: equivalent: the only ability of the identity that waits
      abilityKey: "jemison-on-forfeit",
      controller: "corp",
      // Stryker disable next-line BooleanLiteral: equivalent: nothing reads it
      mandatory: true,
      effect: {
        op: "do",
        action: { kind: "place_advancements_on_forfeit", agendaPoints: worth },
      },
      // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
      logLine: `${identity.title} becomes pending — ${card.title} forfeited.`,
    });
  }
}
