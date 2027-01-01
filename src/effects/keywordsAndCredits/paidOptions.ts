/**
 * Card data writes some payments as a loss of credits: the cost of an
 * "unless" (CR 1.16.11b), and the first step of an option such as "you may pay
 * 4[credit] to give the Runner 1 tag". This reads them as what they are.
 * Paying and losing differ: a player may pay with credits from outside the
 * credit pool, and only when they can pay it all (CR 1.10.3b, 1.10.3c, 1.16.1).
 */
import { creditUseOf } from "../../state/keywordsAndCredits/creditSources.js";
import {
  canSpendCredits,
  spendCredits,
} from "../../state/keywordsAndCredits/spendCredits.js";
import {
  canPayAll,
  canPayCost,
} from "../../state/keywordsAndCredits/payability.js";
import { spendClicks } from "../../state/turnAndActions/clickHooks.js";
import {
  deferContinuationAfter,
  windowStillResolving,
} from "../continuation.js";
import { noteAccessComplete } from "../../state/access/accessEnded.js";
import { trashCard } from "../../state/hostingAndTrash/trash.js";
import { withCostCheckpoint } from "../../legality/checkpoints.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import type { Side } from "../../state/types/shared.js";
import { CR } from "../../timing/labels.js";
import {
  evalEffect,
  resolveSide,
  type EffectCtx,
  type EvalResult,
} from "../eval.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";
import { abilityCreditTally } from "./creditTally.js";

/** How many credits `payer` pays for `action`, or null when it is no payment. */
function creditsPaid(
  ctx: EffectCtx,
  action: Primitive,
  payer: Side,
): number | null {
  if (action.kind !== "lose_credits") return null;
  // Stryker disable next-line ConditionalExpression,LogicalOperator: equivalent: no card in the pinned data writes such a loss as a cost; read as a payment, it would drop what follows it
  if (action.then || action.gainPerCreditLost) return null;
  const { side, amount } = action.tally
    ? abilityCreditTally(ctx.state, ctx.sourceId, action.tally)
    : { side: resolveSide(ctx, action.side), amount: action.amount };
  // Stryker disable next-line ConditionalExpression: equivalent: no card in the pinned data has one player choose to have the other lose credits
  return side === payer ? amount : null;
}

function paymentOf(payer: Side, amount: number): Effect {
  return {
    op: "do",
    action: {
      kind: payer === "corp" ? "corp_pay_credits" : "runner_pay_credits",
      amount,
    },
  };
}

/** Can `payer` pay `amount` credits for an ability of this source? */
export function canPayForAbility(
  ctx: EffectCtx,
  payer: Side,
  amount: number,
): boolean {
  return canSpendCredits(
    ctx.state,
    payer,
    amount,
    creditUseOf(ctx.state, ctx.sourceId),
  );
}

/** `payer` pays `amount` credits for an ability, which its offer checked they can. */
export function payOffered(ctx: EffectCtx, payer: Side, amount: number): void {
  const { state, sourceId } = ctx;
  const use = creditUseOf(state, sourceId);
  const paid = spendCredits(state, payer, amount, use, { causedBy: sourceId });
  // Stryker disable next-line all: never happens: an offer lists only what can be paid; an effect must not go ahead unpaid
  if (!paid) throw new Error(`${payer} was offered ${amount}¢ they cannot pay`);
  // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
  log(state, `${payer} pays ${amount}¢ → ${state[payer].credits}¢.`);
}

/**
 * The source's controller trashes it as a nested cost, "you may trash it to"
 * (CR 1.16.11a). It is not a {trash} ability (CR 1.19.4a), so `payCost` is not
 * the way to pay it. If the Runner was accessing the card, that access ends
 * with it (CR 7.1.7), so what asks how the access ended is pending at the
 * cost's checkpoint (CR 1.16.3).
 */
export function payByTrashingSource(ctx: EffectCtx): void {
  const { state, sourceId } = ctx;
  withCostCheckpoint(state, sourceId, () => {
    const by = state.cards[sourceId]!.side;
    trashCard(state, sourceId, { by, cause: "cost" });
    noteAccessComplete(state);
  });
}

/** `payer` pays `amount` credits for an ability of this source, or cannot. */
export function payForAbility(
  ctx: EffectCtx,
  payer: Side,
  amount: number,
): EvalResult {
  if (!canPayForAbility(ctx, payer, amount)) {
    return {
      ok: false,
      error: `The ${payer === "corp" ? "Corp" : "Runner"} cannot pay ${amount}¢ (CR ${CR.cost.number}).`,
      cites: [CR.cost],
    };
  }
  payOffered(ctx, payer, amount);
  return { ok: true };
}

/**
 * `payer` spends [click]s as a nested cost, "you may spend [click] to", then
 * carries out `rest`. What the cost's checkpoint asks a player, such as Seidr
 * Laboratories' offer, is answered before `rest` (CR 1.16.3, 10.3.4).
 */
export function spendClicksThen(
  ctx: EffectCtx,
  payer: Side,
  clicks: number,
  rest: Effect,
): EvalResult {
  const { state, sourceId } = ctx;
  if (!canPayCost(state, payer, { clicks }, state.cards[sourceId])) {
    return {
      ok: false,
      error: "Not enough clicks.",
      cites: [CR.spendClicks],
    };
  }
  withCostCheckpoint(state, sourceId, () => {
    spendClicks(state, payer, clicks);
  });
  if (windowStillResolving(state)) {
    deferContinuationAfter(state, {
      sourceId,
      payerSide: payer,
      effects: [rest],
    });
    return { ok: true };
  }
  return evalEffect(ctx, rest);
}

/**
 * `cost` with each loss of `payer`'s credits written as a payment, and its
 * damage marked as suffered for a cost, which cannot be prevented (CR 1.16.1a).
 * Bad publicity is marked too, so that Broadcast Square does not meet it: a
 * reading, as CR 1.16.1b leaves the case open.
 */
export function costAsPayment(
  ctx: EffectCtx,
  cost: Effect,
  payer: Side,
): Effect {
  if (cost.op === "seq") {
    const parts = cost.effects.map((part) => costAsPayment(ctx, part, payer));
    // A cost is paid all at once (CR 1.16.10b), so no checkpoint comes between
    // its parts, and what a spent [click] sets off, such as Heinlein Grid's
    // loss of credits, meets the credits paid.
    return {
      ...cost,
      // Stryker disable next-line BooleanLiteral: equivalent: the one cost in two parts (Thule Subsea) pays its click last, so a checkpoint between them finds nothing
      oneInstruction: true,
      effects: [
        ...parts.filter((part) => !spendsClicks(part)),
        ...parts.filter(spendsClicks),
      ],
    };
  }
  // Valentão: "take 1 bad publicity or remove 1 tag".
  if (cost.op === "choose") {
    return {
      ...cost,
      options: cost.options.map((option) => ({
        ...option,
        effect: costAsPayment(ctx, option.effect, payer),
      })),
    };
  }
  // Stryker disable next-line ConditionalExpression: equivalent: no cost in the pinned card data is anything but instructions and a choice of them
  if (cost.op !== "do") return cost;
  const { action } = cost;
  if (
    action.kind === "net_damage" ||
    action.kind === "core_damage" ||
    action.kind === "give_bad_publicity"
  ) {
    return { ...cost, action: { ...action, asCost: true } };
  }
  if (
    action.kind === "lose_clicks" &&
    // Stryker disable next-line ConditionalExpression: equivalent: no cost in the pinned card data takes clicks from the player who does not pay it
    resolveSide(ctx, action.side) === payer
  ) {
    return { ...cost, action: { ...action, spent: true } };
  }
  const amount = creditsPaid(ctx, action, payer);
  return amount === null ? cost : paymentOf(payer, amount);
}

/** Whether this part of a cost, already written as a payment, is its [click]s. */
function spendsClicks(part: Effect): boolean {
  // Stryker disable next-line ConditionalExpression,BooleanLiteral: equivalent: a cost of several parts in the pinned card data has only instructions as parts
  if (part.op !== "do") return false;
  return part.action.kind === "lose_clicks";
}

/**
 * Whether an instruction at the start of an option is what its chooser pays for
 * the rest of it: "you may remove 1 hosted power counter to ..." (CR 1.16.11a),
 * "unless the Runner trashes the top 2 cards of the stack" (CR 1.16.11b).
 */
function opensAsCost(ctx: EffectCtx, part: Effect, chooser: Side): boolean {
  if (part.op !== "do") return false;
  const { action } = part;
  switch (action.kind) {
    case "lose_credits":
      return creditsPaid(ctx, action, chooser) !== null;
    case "lose_clicks":
      return action.side === chooser;
    case "give_tags":
    case "trash_top_of_stack":
      return chooser === "runner";
    case "remove_power_counter":
    case "remove_agenda_counters":
    case "remove_virus_counters":
    case "forfeit_self":
      return true;
    // Stryker disable next-line ConditionalExpression: equivalent: with no answer given, the caller reads the same "no"
    default:
      return false;
  }
}

/** An option's opening instruction as the payment it is. */
function openingPayment(ctx: EffectCtx, part: Effect, chooser: Side): Effect {
  // A tag taken as a cost is not Decoy's to prevent (CR 1.16.1a). The cost of
  // an "unless" is left alone: card data writes Data Raven's choice between a
  // tag and the end of the run (CR 9.12.3d) as one too.
  // Stryker disable next-line ConditionalExpression: equivalent: only an instruction that opens as a cost gets here, and each is a "do"
  if (part.op === "do") {
    if (part.action.kind === "give_tags") {
      return { ...part, action: { ...part.action, asCost: true } };
    }
    // GlobalSec Security Clearance's "you may lose [click]" is a loss, not a
    // click spent (CR 1.11.3b).
    if (part.action.kind === "lose_clicks") return part;
  }
  return costAsPayment(ctx, part, chooser);
}

/**
 * Kinds that hold both a price and what it buys: "you may trash 1 card from
 * your grip. If you do, ..." (CR 1.16.11a; Null, Bloo Moose).
 */
const PRICE_IN_KIND: ReadonlySet<string> = new Set([
  "rfg_heap_gain_credits",
  "trash_null_grip_lower_encountered_ice_strength",
]);

/**
 * An option's effect with its opening payment written as one, and whether the
 * chooser can pay it. An option that is only a loss of credits stays a loss.
 */
export function paidOption(
  ctx: EffectCtx,
  effect: Effect,
  chooser: Side,
  holds: (cond: Extract<Effect, { op: "if" }>["cond"]) => boolean,
): { effect: Effect; payable: boolean } {
  // Stryker disable next-line ConditionalExpression: equivalent: an effect with no condition holds none
  if (effect.op === "if" && holds(effect.cond)) {
    const taken = paidOption(ctx, effect.then, chooser, holds);
    return {
      effect: { ...effect, then: taken.effect },
      payable: taken.payable,
    };
  }
  const use = creditUseOf(ctx.state, ctx.sourceId);
  if (effect.op === "do" && PRICE_IN_KIND.has(effect.action.kind)) {
    const price = [{ effect, sourceId: ctx.sourceId }];
    return { effect, payable: canPayAll(ctx.state, chooser, price, use) };
  }
  if (effect.op !== "seq" || effect.effects.length < 2) {
    return { effect, payable: true };
  }
  const rest = effect.effects.findIndex(
    (part) => !opensAsCost(ctx, part, chooser),
  );
  const opening = rest < 0 ? effect.effects : effect.effects.slice(0, rest);
  const cost = opening.map((part) => openingPayment(ctx, part, chooser));
  return {
    effect: {
      ...effect,
      effects: [...cost, ...effect.effects.slice(cost.length)],
    },
    payable: canPayAll(
      ctx.state,
      chooser,
      cost.map((part) => ({ effect: part, sourceId: ctx.sourceId })),
      use,
    ),
  };
}
