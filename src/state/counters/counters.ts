/**
 * Placing, removing and moving counters (CR 1.9): the only place that writes
 * how many counters a card hosts
 * (tests/state/procedure-write-guard.test.ts fails on any other writer).
 *
 * - `placeCounters`: from the bank onto a card (CR 1.9.2a).
 * - `removeCounters`: off a card, as many as it has at most (CR 1.2.4).
 * - `moveCounters`: from one card to another. That places them too, for
 *   anything that asks whether counters were placed (CR 1.9.2b).
 * - `returnCountersToBank`: every counter on a card that is a new object
 *   (CR 1.12.1, 10.3.1g, 10.3.1l). Nothing is paid or removed by an ability,
 *   so a card never becomes "empty" this way (CR 10.9.3).
 *
 * Each records its event, and what a static ability counts from the counters
 * is right at once (CR 9.4.1).
 *
 * Each also notes what a later "when" or "if" about placing asks: the first
 * advancement counter of the turn in a server's root (NeoTokyo Grid) and a
 * virus counter placed on a program this turn (Surge). Placing a counter is
 * not advancing (CR 1.18.2): "whenever you advance" belongs to whoever
 * advances.
 */
import { recomputeRunnerMaxHandSize } from "../continuous/handSize.js";
import { recordEvent } from "../events.js";
import { noteAdvancementPlacedInRoot } from "../triggers/storedTriggers.js";
import type { CardInstance, CounterField } from "../types/card.js";
import type { CounterType } from "../types/events.js";
import type { GameState } from "../types/game.js";
import {
  syncEtrPerPowerCounterSubs,
  syncGainsSubroutinesPerAdvancement,
} from "./powerCounters.js";

/** Where a card keeps its counters of each type. */
const FIELD: Record<CounterType, CounterField> = {
  advancement: "advancementCounters",
  power: "powerCounters",
  virus: "virusCounters",
  agenda: "agendaCounters",
  bad_publicity: "badPublicityCounters",
  credit: "hostedCredits",
};

/** How many counters of that type the card hosts. */
export function countersOn(
  state: GameState,
  cardId: string,
  type: CounterType,
): number {
  return state.cards[cardId]?.[FIELD[type]] ?? 0;
}

/** Place `amount` counters from the bank on the card (CR 1.9.2a). */
export function placeCounters(
  state: GameState,
  cardId: string,
  type: CounterType,
  amount: number,
): void {
  put(state, cardId, type, amount, null);
}

/**
 * Remove that many counters from the card, or as many as it has (CR 1.2.4).
 * Returns how many.
 */
export function removeCounters(
  state: GameState,
  cardId: string,
  type: CounterType,
  amount: number | "all",
): number {
  const card = state.cards[cardId];
  const have = card?.[FIELD[type]] ?? 0;
  const removed = amount === "all" ? have : Math.min(amount, have);
  if (!card || removed <= 0) return 0;
  card[FIELD[type]] = have - removed;
  countAgain(state, card, type);
  recordEvent(state, {
    kind: "remove_counters",
    card: cardId,
    counter: type,
    amount: removed,
  });
  return removed;
}

/**
 * Move that many counters from one card to another, or as many as the first
 * has. Returns how many. For a card that looks for counters being placed,
 * these were (CR 1.9.2b).
 */
export function moveCounters(
  state: GameState,
  fromId: string,
  toId: string,
  type: CounterType,
  amount: number | "all",
): number {
  const moved = removeCounters(state, fromId, type, amount);
  put(state, toId, type, moved, fromId);
  return moved;
}

/**
 * Where each type of counter waits while the ability its card was trashed for
 * resolves (CR 9.5.5). Agenda and bad publicity counters have no place here:
 * no card's own [trash] ability uses them yet.
 */
export const SET_ASIDE = {
  virus: "resolvingSetAsideVirus",
  power: "resolvingSetAsidePower",
  credit: "resolvingSetAsideCredits",
  advancement: "resolvingSetAsideAdvancements",
} as const;

/**
 * Move counters that a [trash] cost set aside from `fromId` to another card
 * (Reconstruction Contract, Incubator, CR 9.5.5), or as many as are set aside:
 * they are moved from the card that hosted them (CR 1.9.2b). Returns how many.
 */
export function moveSetAsideCounters(
  state: GameState,
  fromId: string,
  toId: string,
  type: keyof typeof SET_ASIDE,
  amount: number,
): number {
  const aside = state[SET_ASIDE[type]];
  if (aside?.sourceId !== fromId || !state.cards[toId]) return 0;
  const moved = Math.min(amount, aside.count);
  aside.count -= moved;
  put(state, toId, type, moved, fromId);
  return moved;
}

/**
 * The advancement counters hosted on the source of a resolving ability. The
 * ones its own [trash] cost set aside still count as hosted for it (CR 9.5.5).
 */
export function advancementCountersOnSource(
  state: GameState,
  sourceId: string,
): number {
  const aside = state.resolvingSetAsideAdvancements;
  return (
    (state.cards[sourceId]?.advancementCounters ?? 0) +
    (aside?.sourceId === sourceId ? aside.count : 0)
  );
}

/**
 * The virus counters hosted on the source of a resolving ability. The ones
 * its own [trash] cost set aside still count as hosted for it (CR 9.5.5).
 */
export function virusCountersOnSource(
  state: GameState,
  sourceId: string,
): number {
  const aside = state.resolvingSetAsideVirus;
  return (
    (state.cards[sourceId]?.virusCounters ?? 0) +
    (aside?.sourceId === sourceId ? aside.count : 0)
  );
}

/**
 * Every counter on a card that became a new object, or that left play, goes
 * back to the bank (CR 1.12.1, 10.3.1g). It is no longer loaded, so it is not
 * "empty" either (CR 10.9.3).
 */
export function returnCountersToBank(
  state: GameState,
  card: CardInstance,
): void {
  for (const type of Object.keys(FIELD) as CounterType[]) {
    const had = card[FIELD[type]];
    if (had === undefined) continue;
    card[FIELD[type]] = undefined;
    if (had <= 0) continue;
    countAgain(state, card, type);
    recordEvent(state, {
      kind: "remove_counters",
      card: card.id,
      counter: type,
      amount: had,
    });
  }
  card.loadedCounter = undefined;
  card.recurringCredits = undefined;
  card.recurringCreditsSpent = undefined;
}

function put(
  state: GameState,
  cardId: string,
  type: CounterType,
  amount: number,
  from: string | null,
): void {
  const card = state.cards[cardId];
  if (!card || amount <= 0) return;
  card[FIELD[type]] = (card[FIELD[type]] ?? 0) + amount;
  countAgain(state, card, type);
  recordEvent(state, {
    kind: "place_counters",
    card: cardId,
    counter: type,
    amount,
    from,
  });
  if (type === "virus") noteVirusCounterPlaced(state, card);
  if (type === "advancement") noteAdvancementPlacedInRoot(state, card);
}

/**
 * What is counted from the card's counters of this type is right at once
 * (CR 9.4.1). Only that: counting subroutines again builds the list anew,
 * without the ones another effect has given the ice.
 */
function countAgain(
  state: GameState,
  card: CardInstance,
  type: CounterType,
): void {
  if (type === "advancement") syncGainsSubroutinesPerAdvancement(card);
  if (type !== "power") return;
  syncEtrPerPowerCounterSubs(card, state);
  recomputeRunnerMaxHandSize(state);
}

/**
 * Surge: "if you placed at least 1 virus counter on a program this turn". The
 * turn remembers it though the program has since left play (CR 1.12.6).
 */
function noteVirusCounterPlaced(state: GameState, card: CardInstance): void {
  if (card.type !== "program" || hadVirusCounterPlaced(state, card)) return;
  state.turn.programsWithVirusPlacedThisTurn.push({
    cardId: card.id,
    objectNumber: card.objectNumber ?? 0,
  });
}

/**
 * Whether a virus counter was placed on this program this turn. A program
 * that left play and came back is a new object, which had none (CR 1.12.2).
 */
export function hadVirusCounterPlaced(
  state: GameState,
  card: CardInstance,
): boolean {
  return state.turn.programsWithVirusPlacedThisTurn.some(
    (o) => o.cardId === card.id && o.objectNumber === (card.objectNumber ?? 0),
  );
}
