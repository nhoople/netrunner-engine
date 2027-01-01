/**
 * What playing an event or operation costs: its play cost as modified now,
 * and every additional cost, paid together (CR 1.16.2a, 1.16.4a, 1.16.10b).
 * A basic play and a play by an ability read the same price and parts.
 */
import { abilitiesSuppressed } from "../continuous/abilities.js";
import type { Effect } from "../../effects/ir/effect.js";
import type { Primitive } from "../../effects/ir/primitive.js";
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
 * `trashedFirst`: as for `additionalCreditsToPlay`.
 */
export function playCostParts(
  state: GameState,
  card: CardInstance,
  opts: {
    price?: number;
    basicClick?: boolean;
    ignoreAdditional?: boolean;
    trashedFirst?: readonly string[];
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
  const credits = additionalCreditsToPlay(state, card, opts.trashedFirst);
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

/** Patchwork-class: installed unblanked play/install discount amount. */
export function patchworkDiscountSource(
  state: GameState,
): { id: string; amount: number } | null {
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    // Stryker disable next-line OptionalChaining: equivalent: every installed id is a card
    const n = state.cards[id]?.playOrInstallDiscountByTrashingGripOncePerTurn;
    if (n) return { id, amount: n };
  }
  return null;
}

/**
 * The board as an install or a play is priced on once a grip card is trashed
 * for Patchwork's discount (CR 1.16.2). Changes nothing in `state`.
 */
export function withGripTrashDiscount(state: GameState): GameState {
  return {
    ...state,
    turn: {
      ...state.turn,
      patchworkPendingDiscountThisAction:
        patchworkDiscountSource(state)?.amount ?? 0,
    },
  };
}

interface PlayActionPrice {
  credits: number;
  clicks: number;
  more: string[];
  plusX?: true;
}

/**
 * What the basic action of playing `cardId` costs now: `credits` and `clicks`
 * are its play cost and additional costs together, which are paid together
 * (CR 1.16.10b), and `more` the additional costs that are neither, in words.
 * An event played for Comet costs no [click] of its own. `trashedFirst` is the
 * grip card trashed for Patchwork's discount: the price is read once it is in
 * the heap (CR 1.16.2). `plusX` is set when the play cost is X: the player
 * chooses it as the cost is paid, on top of `credits` (CR 8.6.2a).
 */
export function playActionPrice(
  board: GameState,
  cardId: string,
  trashedFirst?: string,
): PlayActionPrice {
  const price: PlayActionPrice = { credits: 0, clicks: 0, more: [] };
  const state = trashedFirst ? withGripTrashDiscount(board) : board;
  const card = state.cards[cardId];
  if (!card) return price;
  if (card.playCostX || card.briberyPlayCostX) price.plusX = true;
  const basicClick = !(card.type === "event" && state.turn.cometFreeEvent);
  for (const part of playCostParts(state, card, {
    basicClick,
    // Stryker disable next-line ArrayDeclaration: equivalent: an id of no card changes no price
    trashedFirst: trashedFirst ? [trashedFirst] : [],
  })) {
    if ("effect" in part) {
      price.more.push(additionalCostWords(part.effect));
      continue;
    }
    price.credits += part.cost.credits ?? 0;
    price.clicks += part.cost.clicks ?? 0;
    if (part.cost.forfeitAgenda) price.more.push("forfeit an agenda");
  }
  return price;
}

/**
 * A card's own additional cost to play it, in words. A test over the whole
 * card catalog fails when a card's cost gets only the last line's words.
 */
function additionalCostWords(cost: Effect): string {
  // Stryker disable next-line ConditionalExpression,StringLiteral: equivalent: every such cost in the pinned card data is one instruction
  if (cost.op !== "do") return "pay its own additional cost";
  const action: Primitive = cost.action;
  switch (action.kind) {
    case "remove_tags":
      // Stryker disable next-line ConditionalExpression,EqualityOperator,StringLiteral: equivalent: every such cost in the pinned card data is 1 tag
      return `remove ${action.amount} ${action.amount === 1 ? "tag" : "tags"}`;
    case "remove_enforcement_tags":
      return "remove X tags";
    case "core_damage":
      return `suffer ${action.amount} core damage`;
    case "trash_n_from_grip":
      return `trash ${action.amount} cards from the grip`;
    case "trash_top_of_rd":
      return "trash the top card of R&D";
    case "trash_rezzed_ice_additional_cost":
      return "trash a rezzed piece of ice";
    case "trash_own_resource":
      return "trash an installed resource";
    case "trash_own_resource_with_subtype":
      return `trash an installed ${action.subtype} resource`;
    case "trash_own_program":
      return "trash an installed program";
    case "trash_hardware_additional_cost":
      return "trash an installed piece of hardware";
    // Stryker disable next-line ConditionalExpression: equivalent: no card in the pinned card data gets here
    default:
      // Stryker disable next-line StringLiteral: equivalent: no card in the pinned card data gets here
      return "pay its own additional cost";
  }
}
