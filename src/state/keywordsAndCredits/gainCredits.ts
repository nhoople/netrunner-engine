/**
 * Gaining credits (CR 1.10.3a): the only place where credits enter a pool
 * during the game. Abilities that watch for the Corp's gains "through a card
 * ability" hear of every gain here, and become pending at the next checkpoint
 * (CR 9.1.2a, 10.3.1a).
 */
import { fx } from "../../effects/ir/fx.js";
import type { GameState } from "../types/game.js";
import type { Side } from "../types/shared.js";
import {
  abilitiesSuppressed,
  installedAbilitiesActive,
} from "../continuous/abilities.js";
import { noteInlineConditional } from "../triggers/inlineConditionalHooks.js";
import { noteStoredConditionals } from "../triggers/storedConditionalHooks.js";

/**
 * Add credits from the bank to `side`'s pool. `sourceId` is the card whose
 * ability gives them, or null when no card ability does (the basic action).
 * An amount of 0 or less is no gain (CR 9.12.2b).
 */
export function gainCredits(
  state: GameState,
  side: Side,
  amount: number,
  sourceId: string | null,
): void {
  if (amount <= 0) return;
  state[side].credits += amount;
  if (side === "corp" && sourceId !== null) {
    noteCorpAbilityGain(state, amount, sourceId);
  }
}

/**
 * Every gain counts, also one made before the card that asks for "the first
 * time each turn" was installed: that trigger condition describes the whole
 * turn (CR 9.3.2b).
 */
function noteCorpAbilityGain(
  state: GameState,
  amount: number,
  sourceId: string,
): void {
  const { turn } = state;
  turn.corpAbilityCreditGains = (turn.corpAbilityCreditGains ?? 0) + 1;
  const nth = turn.corpAbilityCreditGains;

  const type = state.cards[sourceId]!.type;
  if (type === "agenda" || type === "operation") {
    if (!turn.corpGainedFromAgendaOrOperation) noteZwicky(state);
    turn.corpGainedFromAgendaOrOperation = true;
  }

  if (nth === 1) notePadTap(state);
  noteNasx(state, amount, sourceId, nth);
}

/** The Zwicky Group: the first gain each turn from an agenda or operation. */
function noteZwicky(state: GameState): void {
  const identity = state.cards[state.corp.identityId]!;
  if (!identity.onCreditsGainedFromAgendaOrOperationAbility) return;
  // Stryker disable next-line ConditionalExpression: equivalent: a blanked card's waiting ability is dropped before it resolves (CR 9.6.10)
  if (abilitiesSuppressed(state, identity.id)) return;
  noteStoredConditionals(state, [
    {
      // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and no card has another of this sort
      abilityKey: "on-credits-gained-from-agenda-or-operation-ability",
      sourceId: identity.id,
      controller: "corp",
      mandatory: true,
      effectKey: "onCreditsGainedFromAgendaOrOperationAbility",
      // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
      logLine: "credits gained from agenda or operation ability",
    },
  ]);
}

/** PAD Tap: the first time each turn the Corp gains through a card ability. */
function notePadTap(state: GameState): void {
  for (const id of state.runner.installed) {
    const card = state.cards[id]!;
    if (!card.mayGainCreditOnFirstCorpCardAbilityCreditGainEachTurn) continue;
    // Stryker disable next-line ConditionalExpression: equivalent: a blanked card's waiting ability is dropped before it resolves (CR 9.6.10)
    if (!installedAbilitiesActive(state, id)) continue;
    noteInlineConditional(state, {
      cardId: id,
      // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and no card has another of this sort
      abilityKey: "first-corp-ability-credit-gain",
      controller: "runner",
      mandatory: false,
      effect: fx.choose("runner", [
        {
          id: "pad-tap:gain",
          label: "Gain 1¢",
          // Stryker disable next-line StringLiteral: equivalent: with no side, the card's own side gains, and PAD Tap is the Runner's
          effect: fx.do({ kind: "gain_credits", side: "runner", amount: 1 }),
        },
        { id: "decline", label: "Decline", effect: fx.seq() },
      ]),
      // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
      logLine: `${card.title} becomes pending — first time the Corp gained credits through a card ability this turn.`,
    });
  }
}

/** NASX: every gain through a card ability other than its own (CR 1.2.1). */
function noteNasx(
  state: GameState,
  amount: number,
  sourceId: string,
  nth: number,
): void {
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      const card = state.cards[id]!;
      if (
        id === sourceId ||
        !card.nasxMaySpendUpTo2OnAbilityCreditGainToPlacePower ||
        !installedAbilitiesActive(state, id)
      ) {
        continue;
      }
      noteInlineConditional(state, {
        cardId: id,
        // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and no card has another of this sort
        abilityKey: "corp-ability-credit-gain",
        controller: "corp",
        mandatory: false,
        effect: fx.do({ kind: "may_spend_to_place_power", amount }),
        // One for each gain: the number tells two gains of a turn apart.
        logLine: `${card.title} becomes pending — the Corp gained ${amount}¢ through a card ability (gain ${nth} this turn).`,
      });
    }
  }
}
