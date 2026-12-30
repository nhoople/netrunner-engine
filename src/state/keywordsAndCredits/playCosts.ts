/**
 * What playing an event or operation costs: its play cost as modified now,
 * and every additional cost, paid together (CR 1.16.2a, 1.16.4a, 1.16.10b).
 * A basic play and a play by an ability read the same price and parts.
 */
import { abilitiesSuppressed } from "../continuous/abilities.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import {
  effectiveEventPlayCost,
  effectiveOperationExtraClicks,
  operationAndEventPlayCostIncreaseTotal,
} from "./costs.js";
import type { CostPart } from "./payability.js";

/** The additional [click] an event's play costs, as printed. */
export function eventAdditionalClicks(card: CardInstance): number {
  return typeof card.playAdditionalClicks === "number"
    ? card.playAdditionalClicks
    : card.playAdditionalClick
      ? 1
      : 0;
}

/**
 * Starlight Crusade Funding: "Ignore any additional costs on each double
 * event you play" (CR 1.2.1). Returns the card that ignores them, if any.
 */
export function doubleEventAdditionalCostIgnoredBy(
  state: GameState,
  card: CardInstance,
): string | null {
  // Stryker disable next-line ArrayDeclaration: equivalent: no subtype equals Stryker's placeholder string
  if (!(card.subtypes ?? []).includes("double")) return null;
  for (const rid of state.runner.installed) {
    if (abilitiesSuppressed(state, rid)) continue;
    // Stryker disable next-line OptionalChaining: equivalent: every installed id is in state.cards
    if (state.cards[rid]?.ignoreAdditionalCostFirstDoubleEventEachTurn) {
      return rid;
    }
  }
  return null;
}

/** The [click]s playing this event costs in all (CR 8.6.2, 1.16). */
export function eventClicksToPlay(
  state: GameState,
  card: CardInstance,
): number {
  return doubleEventAdditionalCostIgnoredBy(state, card)
    ? 1
    : 1 + eventAdditionalClicks(card);
}

/** The play cost of a card as it is now, before additional costs. */
export function playPrice(state: GameState, card: CardInstance): number {
  return card.type === "event"
    ? effectiveEventPlayCost(state, card.playCost, card)
    : (card.playCost ?? 0) + operationAndEventPlayCostIncreaseTotal(state);
}

/**
 * Student Loans: "As an additional cost to play an event, if there is a copy
 * of that event in the heap, the Runner must pay 2[credit]." An additional
 * cost is not part of the play cost: nothing lowers it, and an ability that
 * ignores additional costs ignores it (CR 1.16.2b, 1.16.10). The event being
 * played is not a copy of itself, so one played from the heap does not count.
 * `trashedFirst` is a grip card that is in the heap by the time the cost is
 * paid (Patchwork), so a copy trashed that way counts (CR 1.16.2).
 */
export function additionalCreditsToPlay(
  state: GameState,
  card: CardInstance,
  // Stryker disable next-line ArrayDeclaration: equivalent: no card has Stryker's placeholder id
  trashedFirst: readonly string[] = [],
): number {
  // Stryker disable next-line ConditionalExpression: equivalent: a Corp card has no copy in the heap
  if (card.type !== "event") return 0;
  if (doubleEventAdditionalCostIgnoredBy(state, card)) return 0;
  const copyInHeap = [...state.runner.discardPile, ...trashedFirst].some(
    // Stryker disable next-line OptionalChaining: equivalent: every id in the heap is in state.cards
    (id) => id !== card.id && state.cards[id]?.defId === card.defId,
  );
  if (!copyInHeap) return 0;
  let credits = 0;
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      const asset = state.cards[id];
      // Stryker disable next-line OptionalChaining: equivalent: every id in a root is in state.cards
      if (!asset?.rezzed || abilitiesSuppressed(state, id)) continue;
      credits += asset.eventPlayExtraCostIfCopyInHeap ?? 0;
    }
  }
  return credits;
}

/** The additional [click]s of playing this card, after what lowers them. */
export function additionalClicksToPlay(
  state: GameState,
  card: CardInstance,
): number {
  return card.type === "event"
    ? eventClicksToPlay(state, card) - 1
    : effectiveOperationExtraClicks(state, card);
}

/**
 * Everything playing this card costs, for the one payability check.
 * `basicClick`: the play is the basic action, which costs [click].
 * `ignoreAdditional`: the ability says "ignoring any additional costs".
 */
export function playCostParts(
  state: GameState,
  card: CardInstance,
  opts: {
    price?: number;
    basicClick?: boolean;
    ignoreAdditional?: boolean;
  } = {},
): CostPart[] {
  const extra = opts.ignoreAdditional ? 0 : additionalClicksToPlay(state, card);
  const parts: CostPart[] = [
    {
      cost: {
        credits: opts.price ?? playPrice(state, card),
        clicks: (opts.basicClick ? 1 : 0) + extra,
      },
      source: card,
    },
  ];
  if (
    opts.ignoreAdditional ||
    doubleEventAdditionalCostIgnoredBy(state, card)
  ) {
    return parts;
  }
  const credits = additionalCreditsToPlay(state, card);
  // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: a part of 0 credits asks for nothing
  if (credits > 0) parts.push({ cost: { credits }, source: card });
  if (card.playAdditionalCostForfeitAgenda) {
    parts.push({ cost: { forfeitAgenda: true }, source: card });
  }
  if (card.playAdditionalCost) {
    parts.push({ effect: card.playAdditionalCost, sourceId: card.id });
  }
  return parts;
}

/** Whether playing this card has a cost besides its play cost (CR 1.16.10). */
export function hasAdditionalPlayCost(
  state: GameState,
  card: CardInstance,
): boolean {
  // Stryker disable next-line ConditionalExpression: equivalent: its [click]s and credits read as 0 when ignored, and no double event has another additional cost
  if (doubleEventAdditionalCostIgnoredBy(state, card)) return false;
  return (
    additionalClicksToPlay(state, card) > 0 ||
    additionalCreditsToPlay(state, card) > 0 ||
    Boolean(card.playAdditionalCostForfeitAgenda) ||
    Boolean(card.playAdditionalCost)
  );
}
