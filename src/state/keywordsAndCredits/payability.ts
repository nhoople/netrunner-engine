/**
 * Can a cost be paid? The one answer for every offer and every payment.
 *
 * A cost and all its additional costs are paid at once, in full or not at all
 * (CR 1.16.1, 1.16.10b), so their needs are added up before they are compared
 * with what the player has: 2 cards to the bottom of the stack and 4 net
 * damage need 6 cards in the grip. No card or credit pays for two parts.
 */
import type { Effect } from "../../effects/ir/effect.js";
import type { Primitive } from "../../effects/ir/primitive.js";
import { runnerHeapLocked } from "../cardFlags/cardDeclarations.js";
import { installedCorpCardIds } from "../counters/advanceTargets.js";
import {
  damageCostPrevented,
  tagCostPrevented,
} from "../damageAndPrevention/preventedCosts.js";
import { jackOutRefusal } from "../run/jackOutCosts.js";
import type { CostSpec } from "../types/abilities.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import { firstClickMustTakeAction } from "../turnAndActions/firstClickMust.js";
import type { Side } from "../types/shared.js";
import {
  gripCardsOfPendingTrashType,
  installedProgramsForSimulchipCost,
  approachedUnrezzedIce,
  installedPrograms,
  installedTrashCostCandidates,
  stealthTerms,
  useOf,
} from "./costs.js";
import { ANY_OTHER_USE, type CreditUse } from "./creditSources.js";
import { canSpendCredits, type PaymentTerms } from "./spendCredits.js";

/** One part of a cost: written as a cost, or as an instruction to carry out. */
export type CostPart =
  | { cost: CostSpec; source?: CardInstance }
  | { effect: Effect; sourceId: string };

/** One thing a player does to pay, once each choice in the cost is settled. */
type Payment =
  | { cost: CostSpec; source?: CardInstance }
  | { action: Primitive; sourceId: string };

/** What one way of paying a cost takes from the player. */
interface CostNeeds {
  clicks: number;
  /** How many of those are spent, not lost (CR 1.11.3b). */
  clicksSpent: number;
  credits: number;
  terms: PaymentTerms;
  tagsRemoved: number;
  topOfRd: number;
  topOfStack: number;
  /** Net or core damage suffered: a card from the grip for each. */
  damage: number;
  /** Counters, by the card that holds them and their kind. */
  counters: Map<string, { have: number; need: number }>;
  /** One entry for each card taken: the cards that could be it. */
  cards: string[][];
  /** Some part cannot be paid whatever the player has (CR 1.16.1b). */
  impossible: boolean;
}

type CounterKind = "virus" | "agenda" | "power" | "advancement";

/**
 * Whether each entry of `wanted` can have a card of its own: a program that is
 * trashed for one part of a cost cannot be trashed for another.
 */
function eachHasItsOwn(wanted: readonly string[][]): boolean {
  const takenBy = new Map<string, number>();
  const place = (index: number, tried: Set<string>): boolean =>
    wanted[index]!.some((id) => {
      if (tried.has(id)) return false;
      tried.add(id);
      const holder = takenBy.get(id);
      if (holder !== undefined && !place(holder, tried)) return false;
      takenBy.set(id, index);
      return true;
    });
  return wanted.every((_, index) => place(index, new Set()));
}

/**
 * The ways to pay `effect`: one for each option of a choice (Valentão: "take
 * 1 bad publicity or remove 1 tag").
 */
function waysToPay(effect: Effect, sourceId: string): Payment[][] {
  switch (effect.op) {
    case "do":
      // Plutus: "forfeit 1 agenda or trash 3 cards from HQ".
      if (effect.action.kind === "pay_rez_additional_cost") {
        return [
          [{ cost: { forfeitAgenda: true } }],
          [{ cost: { trashFromHq: 3 } }],
        ];
      }
      return [[{ action: effect.action, sourceId }]];
    case "seq":
      return allTogether(effect.effects.map((e) => waysToPay(e, sourceId)));
    case "choose":
      return effect.options.flatMap((o) => waysToPay(o.effect, sourceId));
    default:
      // No card's cost has another shape; one that did could not be paid.
      return [];
  }
}

/** Every way to pay all of `parts`, given the ways to pay each. */
function allTogether(parts: readonly Payment[][][]): Payment[][] {
  return parts.reduce<Payment[][]>(
    (ways, part) => ways.flatMap((way) => part.map((p) => [...way, ...p])),
    [[]],
  );
}

function takeCards(needs: CostNeeds, count: number, ids: readonly string[]) {
  for (let i = 0; i < count; i++) needs.cards.push([...ids]);
}

function takeCounters(
  needs: CostNeeds,
  source: CardInstance | undefined,
  kind: CounterKind,
  amount: number,
): void {
  const key = `${source?.id}:${kind}`;
  const held = needs.counters.get(key) ?? {
    have: source?.[`${kind}Counters`] ?? 0,
    need: 0,
  };
  held.need += amount;
  needs.counters.set(key, held);
}

/** The agendas `side` can forfeit: scored ones only (CR 8.2.5). */
export function forfeitableAgendas(state: GameState, side: Side): string[] {
  return state[side].scoreArea.filter((id) => !state.cards[id]!.cannotForfeit);
}

function addDamage(
  state: GameState,
  needs: CostNeeds,
  type: "net" | "core",
  amount: number,
): void {
  if (damageCostPrevented(state, type, amount)) needs.impossible = true;
  needs.damage += Math.max(0, amount);
}

function addCost(
  state: GameState,
  payer: Side,
  cost: CostSpec,
  source: CardInstance | undefined,
  needs: CostNeeds,
): void {
  needs.clicks += (cost.clicks ?? 0) + (cost.loseClicks ?? 0);
  needs.clicksSpent += cost.clicks ?? 0;
  needs.credits += cost.credits ?? 0;
  needs.terms = { ...needs.terms, ...stealthTerms(cost) };
  takeCounters(needs, source, "virus", cost.virusCounters ?? 0);
  takeCounters(needs, source, "agenda", cost.agendaCounters ?? 0);
  takeCounters(needs, source, "power", cost.powerCounters ?? 0);
  takeCounters(needs, source, "advancement", cost.advancementCounters ?? 0);
  takeCards(needs, cost.addHostedCardsToHq ?? 0, source?.hostedCardIds ?? []);
  takeCards(needs, cost.trashFromHq ?? 0, state.corp.hand);
  takeCards(needs, cost.trashFromGrip ?? 0, state.runner.hand);
  if (cost.trashFromGripSameTypeAsPendingTrash) {
    takeCards(needs, 1, gripCardsOfPendingTrashType(state));
  }
  if (cost.trashProgramFromGrip) {
    const isProgram = (id: string) => state.cards[id]!.type === "program";
    takeCards(needs, 1, state.runner.hand.filter(isProgram));
  }
  if (
    cost.trashInstalledProgramUnlessOwnInstalledTrashedThisTurn &&
    !state.turn.installedProgramTrashedThisTurn
  ) {
    takeCards(needs, 1, installedProgramsForSimulchipCost(state));
  }
  if (cost.trashApproachedUnrezzedIce) {
    takeCards(needs, 1, approachedUnrezzedIce(state));
  }
  if (cost.removeInstalledProgramFromGame) {
    takeCards(needs, 1, installedPrograms(state));
  }
  if (cost.forfeitAgenda) takeCards(needs, 1, forfeitableAgendas(state, payer));
  if (cost.forfeitSelf) {
    const scored = forfeitableAgendas(state, payer);
    takeCards(
      needs,
      1,
      scored.filter((id) => id === source?.id),
    );
  }
  // Trashing the entire grip is payable with an empty grip.
  needs.tagsRemoved += cost.removeTags ?? 0;
  if (tagCostPrevented(state, cost.tags ?? 0, false)) needs.impossible = true;
  addDamage(state, needs, "net", cost.netDamage ?? 0);
  // Stryker disable next-line StringLiteral: equivalent: only "net" is told apart
  addDamage(state, needs, "core", cost.coreDamage ?? 0);
}

/** Adds what `action`, carried out as a cost, takes from the player. */
function addAction(
  state: GameState,
  payer: Side,
  action: Primitive,
  sourceId: string,
  needs: CostNeeds,
): void {
  const source = state.cards[sourceId];
  const take = (count: number, ids: readonly string[]) =>
    takeCards(
      needs,
      count,
      ids.filter((id) => id !== sourceId),
    );
  const installed = installedTrashCostCandidates(state, action);
  if (installed) return take(1, installed);
  switch (action.kind) {
    case "runner_pay_credits":
    case "corp_pay_credits":
    case "corp_pay_credits_to_prevent":
      needs.credits += Math.max(0, action.amount ?? 0);
      return;
    case "lose_clicks":
      needs.clicks += Math.max(0, action.amount);
      if (action.spent) needs.clicksSpent += Math.max(0, action.amount);
      return;
    case "spend_click_additional_cost":
      needs.clicks += 1;
      needs.clicksSpent += 1;
      return;
    case "remove_tags":
      needs.tagsRemoved += action.amount;
      return;
    case "remove_virus_counters":
      return takeCounters(needs, source, "virus", action.amount);
    case "remove_agenda_counters":
      return takeCounters(needs, source, "agenda", action.amount);
    case "remove_power_counter":
      return takeCounters(needs, source, "power", action.amount);
    case "add_to_corp_score_as_agenda":
      // Word on the Street adds itself: it is installed, so it always can.
      return;
    case "forfeit_scored_agenda": {
      const { cardId } = action;
      const scored = forfeitableAgendas(state, payer);
      return take(
        1,
        scored.filter((id) => id === cardId),
      );
    }
    case "trash_hq":
      return take(action.amount ?? 1, state.corp.hand);
    case "choose_cards":
      // The cards of HQ the Corp chose for Plutus.
      for (const id of action.candidates) {
        take(1, state.corp.hand.includes(id) ? [id] : []);
      }
      return;
    case "forfeit_self":
      return addCost(state, payer, { forfeitSelf: true }, source, needs);
    case "give_tags":
      if (
        tagCostPrevented(state, action.amount, action.cannotBeAvoided === true)
      ) {
        needs.impossible = true;
      }
      return;
    case "net_damage":
      return addDamage(state, needs, "net", action.amount);
    case "core_damage":
      // Stryker disable next-line StringLiteral: equivalent: only "net" is told apart
      return addDamage(state, needs, "core", action.amount);
    case "trash_n_from_grip":
      return take(action.amount, state.runner.hand);
    case "trash_null_grip_lower_encountered_ice_strength":
      return take(1, state.runner.hand);
    case "rfg_heap_gain_credits":
      // Blacklist: "Cards cannot leave the Runner's heap" (CR 1.16.1b).
      return take(1, runnerHeapLocked(state) ? [] : state.runner.discardPile);
    case "add_random_grip_to_stack_bottom":
      return take(action.count, state.runner.hand);
    // Stryker disable next-line ConditionalExpression: equivalent: the next case takes 1 of the same cards
    case "trash_installed_runner":
      return take(1, state.runner.installed);
    case "shuffle_n_installed_runner_into_stack":
      return take(action.amount ?? 1, state.runner.installed);
    case "trash_must_installed":
      return take(1, installedCorpCardIds(state));
    case "trash_top_of_rd":
      needs.topOfRd += 1;
      return;
    case "trash_top_of_stack":
      needs.topOfStack += 1;
      return;
    case "jack_out":
      if (!state.run || state.run.endedTheRun || jackOutRefusal(state)) {
        needs.impossible = true;
      }
      return;
    // Payable whatever the player has: bad publicity, a grip of any size
    // shuffled into the stack, and the X tags announced with IP Enforcement's
    // play cost (CR 1.16.2c), which its price already checked.
    case "give_bad_publicity":
    case "shuffle_all_grip_into_stack":
    case "remove_enforcement_tags":
      return;
    default:
      // tests/state/payability-guard.test.ts names every kind in the card data.
      needs.impossible = true;
  }
}

/**
 * Damage by itself can always be suffered, even with too few cards in the grip
 * (CR 10.4.4). Beside another part that takes cards from the grip, the grip
 * must hold enough for both (CR 1.16.10b).
 */
function cardsWithDamage(state: GameState, needs: CostNeeds): string[][] {
  const grip = state.runner.hand;
  const alsoFromGrip = needs.cards.some((ids) =>
    // Stryker disable next-line MethodExpression: equivalent: the cards for one part are all in the grip or all outside it, and a part with no card cannot be paid
    ids.some((id) => grip.includes(id)),
  );
  if (!alsoFromGrip) return needs.cards;
  const damage = Array.from({ length: needs.damage }, () => [...grip]);
  return [...needs.cards, ...damage];
}

function canPayThisWay(
  state: GameState,
  payer: Side,
  way: readonly Payment[],
  use: CreditUse,
): boolean {
  const needs: CostNeeds = {
    clicks: 0,
    clicksSpent: 0,
    credits: 0,
    terms: {},
    tagsRemoved: 0,
    topOfRd: 0,
    topOfStack: 0,
    damage: 0,
    counters: new Map(),
    cards: [],
    impossible: false,
  };
  for (const part of way) {
    if ("cost" in part) addCost(state, payer, part.cost, part.source, needs);
    else addAction(state, payer, part.action, part.sourceId, needs);
  }
  return (
    !needs.impossible &&
    needs.clicks <= state[payer].clicks &&
    !(needs.clicksSpent > 0 && firstClickMustTakeAction(state, payer)) &&
    canSpendCredits(state, payer, needs.credits, use, needs.terms) &&
    needs.tagsRemoved <= state.runner.tags &&
    needs.topOfRd <= state.corp.deck.length &&
    needs.topOfStack <= state.runner.deck.length &&
    [...needs.counters.values()].every(({ have, need }) => need <= have) &&
    eachHasItsOwn(cardsWithDamage(state, needs))
  );
}

/** `payer` can pay every part at once, in full (CR 1.16.1, 1.16.10b). */
export function canPayAll(
  state: GameState,
  payer: Side,
  parts: readonly CostPart[],
  use: CreditUse = ANY_OTHER_USE,
): boolean {
  const ways = allTogether(
    parts.map((part) =>
      "effect" in part ? waysToPay(part.effect, part.sourceId) : [[part]],
    ),
  );
  return ways.some((way) => canPayThisWay(state, payer, way, use));
}

/** `side` can pay `cost`, the cost of an ability of `source` (CR 1.16.1). */
export function canPayCost(
  state: GameState,
  side: Side,
  cost: CostSpec,
  source?: CardInstance,
): boolean {
  return canPayAll(state, side, [{ cost, source }], useOf(source));
}
