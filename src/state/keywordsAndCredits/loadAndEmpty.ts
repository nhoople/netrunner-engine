/**
 * Loading a card and what it does when it is empty (CR 10.9), and the other
 * abilities whose condition is how many counters their card hosts.
 *
 * To load counters onto a card is to place them on it (CR 10.9.1). It is
 * empty once it hosts none of a type that was loaded onto it before; counters
 * placed some other way do not count (CR 10.9.3). "When it is empty" is a
 * static condition checked at checkpoints (CR 9.6.7a), so whatever takes the
 * last counter, a payment or an instruction, finishes first.
 */
import { placeCounters } from "../counters/counters.js";
import { fx } from "../../effects/ir/fx.js";
import type { Effect } from "../../effects/ir/effect.js";
import { installedAbilitiesActive } from "../continuous/abilities.js";
import { markStaticCondition } from "../triggers/staticConditions.js";
import type { CardInstance, LoadedCounter } from "../types/card.js";
import type { CounterType } from "../types/events.js";
import type { GameState } from "../types/game.js";

const LOADED_TYPE: Record<LoadedCounter, CounterType> = {
  hostedCredits: "credit",
  powerCounters: "power",
  badPublicityCounters: "bad_publicity",
};

/** Load `amount` counters onto the card (CR 10.9.1). */
export function loadCounters(
  state: GameState,
  card: CardInstance,
  counter: LoadedCounter,
  amount: number,
): void {
  if (amount <= 0) return;
  placeCounters(state, card.id, LOADED_TYPE[counter], amount);
  card.loadedCounter = counter;
}

/** The card hosts none of the counters that were loaded onto it (CR 10.9.1). */
function isEmpty(card: CardInstance): boolean {
  return (
    card.loadedCounter !== undefined && (card[card.loadedCounter] ?? 0) <= 0
  );
}

/** Cards printed "when it is empty, trash it" whose data has no flag for it. */
const TRASHED_WHEN_EMPTY: ReadonlySet<string> = new Set([
  "bank-job",
  "miss-bones",
  "penumbral-toolkit",
]);

const TRASH_IT = fx.do({ kind: "trash_self" });

/** "Trash it and …": one instruction, with no checkpoint inside (CR 9.11.3). */
function oneInstruction(...effects: Effect[]): Effect {
  return { op: "seq", effects, oneInstruction: true };
}

/** What the card's "draw N" and "gain [click]" say beside its trash. */
function benefits(card: CardInstance): Effect[] {
  const out: Effect[] = [];
  if (card.drawOnHostedEmpty) {
    out.push(fx.draw(card.side, card.drawOnHostedEmpty));
  }
  if (card.clicksOnHostedEmpty) {
    out.push(fx.gainClicks(card.side, card.clicksOnHostedEmpty));
  }
  return out;
}

/** The effect of the card's "when it is empty" ability, if it has one. */
function whenEmpty(state: GameState, card: CardInstance): Effect | null {
  // Stryker disable next-line ConditionalExpression: equivalent: a pending ability that is inactive is dropped before it resolves (CR 9.6.10)
  if (!installedAbilitiesActive(state, card.id)) return null;
  if (card.winWhenBadPublicityCountersEmpty) {
    // Stryker disable next-line StringLiteral: equivalent: the effect names no other winner, and does not read it
    return fx.do({ kind: "end_game", winner: "corp" });
  }
  // Public Support: "add it to your score area as an agenda worth 1 agenda point".
  if (card.scoreWhenPowerEmpty) {
    return fx.do({
      kind: "add_to_corp_score_as_agenda",
      agendaPoints: card.scoreWhenPowerEmpty.agendaPoints,
    });
  }
  if (card.rfgWhenPowerEmpty) return fx.do({ kind: "rfg_self" });
  // Urban Renewal: "trash it and do 4 meat damage".
  if (card.trashWhenPowerEmpty) {
    return card.onPowerCountersEmpty
      ? oneInstruction(TRASH_IT, card.onPowerCountersEmpty)
      : TRASH_IT;
  }
  // Rex Campaign's own effect trashes it as well.
  if (card.onPowerCountersEmpty) return card.onPowerCountersEmpty;
  // (Side Hustle, which draws when it is full, is never loaded.)
  if (
    card.trashWhenHostedCreditsEmpty ||
    card.mayShuffleIntoRdWhenTrashed ||
    card.drawOnHostedEmpty ||
    card.clicksOnHostedEmpty ||
    TRASHED_WHEN_EMPTY.has(card.defId!)
  ) {
    return oneInstruction(TRASH_IT, ...benefits(card));
  }
  return null;
}

/**
 * The Black File: "When your turn begins, place 1 power counter on this
 * resource. If there are 3 or more hosted power counters, remove this
 * resource from the game." It counts them only then, not at each checkpoint
 * (CR 9.6.5d).
 */
const COUNTS_WHEN_IT_PLACES: ReadonlySet<string> = new Set(["the-black-file"]);

/** The rest of an ability that counts its counters as it places one. */
export function afterPlacingOwnCounter(card: CardInstance): Effect | null {
  if (!COUNTS_WHEN_IT_PLACES.has(card.defId!)) return null;
  const { amount, effect } = card.onPowerCountersGte!;
  return (card.powerCounters ?? 0) >= amount ? effect : null;
}

/** The effect of "when there are N or more hosted counters", once there are. */
function whenFull(state: GameState, card: CardInstance): Effect | null {
  // Stryker disable next-line ConditionalExpression: equivalent: a pending ability its card has lost ceases to be pending before it resolves (CR 9.6.10)
  if (!installedAbilitiesActive(state, card.id)) return null;
  const power = card.powerCounters ?? 0;
  // Kasi String: "add it to your score area as an agenda worth 1 agenda point".
  if (card.scoreWhenPowerGte && power >= card.scoreWhenPowerGte.threshold) {
    return fx.addToRunnerScoreAsAgenda(card.scoreWhenPowerGte.agendaPoints);
  }
  const gte = card.onPowerCountersGte;
  if (gte && power >= gte.amount && !COUNTS_WHEN_IT_PLACES.has(card.defId!)) {
    return gte.effect;
  }
  // Side Hustle: "take all credits from this resource, trash it, and draw 1 card".
  if (
    card.onHostedCreditsGte &&
    (card.hostedCredits ?? 0) >= card.onHostedCreditsGte.amount
  ) {
    return oneInstruction(
      card.onHostedCreditsGte.effect,
      TRASH_IT,
      ...benefits(card),
    );
  }
  return null;
}

/** Each installed card whose own counters meet the condition of its ability. */
function counterConditions(
  state: GameState,
): { card: CardInstance; empty: boolean; effect: Effect }[] {
  return Object.values(state.cards).flatMap((card) => {
    const empty = isEmpty(card);
    const effect = empty ? whenEmpty(state, card) : whenFull(state, card);
    return effect ? [{ card, empty, effect }] : [];
  });
}

/**
 * Mark each installed card's ability whose condition is its own counters: it
 * is empty, or it hosts as many as the ability names (CR 9.6.7a).
 */
export function markCounterConditions(state: GameState): void {
  for (const { card, empty, effect } of counterConditions(state)) {
    markStaticCondition(state, {
      sourceId: card.id,
      // Stryker disable next-line StringLiteral: equivalent: the key is only compared with itself
      abilityKey: empty ? "static:when-empty" : "static:when-full",
      effect,
      // Stryker disable next-line StringLiteral: equivalent: it is only written in the log
      because: empty ? "it is empty" : "it hosts enough counters",
    });
  }
}
