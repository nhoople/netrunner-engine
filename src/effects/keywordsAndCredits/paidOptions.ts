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
import { log } from "../../state/setupAndEnd/createGame.js";
import type { Side } from "../../state/types/shared.js";
import { CR } from "../../timing/labels.js";
import { resolveSide, type EffectCtx, type EvalResult } from "../eval.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";
import { abilityCreditTally } from "./creditTally.js";

/** How many credits `payer` pays for `action`, or null when it is no payment. */
function creditsPaid(
  ctx: EffectCtx,
  action: Primitive,
  payer: Side,
): number | null {
  switch (action.kind) {
    case "lose_credits": {
      if (action.then || action.gainPerCreditLost) return null;
      const { side, amount } = action.tally
        ? abilityCreditTally(ctx.state, ctx.sourceId, action.tally)
        : { side: resolveSide(ctx, action.side), amount: action.amount };
      return side === payer ? Math.max(0, amount) : null;
    }
    case "runner_pay_credits":
      return payer === "runner" ? Math.max(0, action.amount ?? 0) : null;
    case "corp_pay_credits":
    case "corp_pay_credits_to_prevent":
      return payer === "corp" ? Math.max(0, action.amount ?? 0) : null;
    default:
      return null;
  }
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
    creditUseOf(ctx.state, payer, ctx.sourceId),
  );
}

/** `payer` pays `amount` credits for an ability of this source, or cannot. */
export function payForAbility(
  ctx: EffectCtx,
  payer: Side,
  amount: number,
): EvalResult {
  const { state, sourceId } = ctx;
  if (
    !spendCredits(state, payer, amount, creditUseOf(state, payer, sourceId), {
      causedBy: sourceId,
    })
  ) {
    return {
      ok: false,
      error: `The ${payer === "corp" ? "Corp" : "Runner"} cannot pay ${amount}¢ (CR ${CR.cost.number}).`,
      cites: [CR.cost],
    };
  }
  if (amount > 0) {
    log(state, `${payer} pays ${amount}¢ → ${state[payer].credits}¢.`);
  }
  return { ok: true };
}

/** `cost` with each loss of `payer`'s credits written as a payment. */
export function costAsPayment(
  ctx: EffectCtx,
  cost: Effect,
  payer: Side,
): Effect {
  if (cost.op === "seq") {
    return {
      ...cost,
      effects: cost.effects.map((part) => costAsPayment(ctx, part, payer)),
    };
  }
  if (cost.op !== "do" || cost.action.kind !== "lose_credits") return cost;
  const amount = creditsPaid(ctx, cost.action, payer);
  if (amount === null) return cost;
  return {
    op: "do",
    action: {
      kind: payer === "corp" ? "corp_pay_credits" : "runner_pay_credits",
      amount,
    },
  };
}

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
  if (effect.op === "if" && holds(effect.cond)) {
    const taken = paidOption(ctx, effect.then, chooser, holds);
    return {
      effect: { ...effect, then: taken.effect },
      payable: taken.payable,
    };
  }
  const first = effect.op === "seq" ? effect.effects[0] : undefined;
  if (effect.op !== "seq" || effect.effects.length < 2 || first?.op !== "do") {
    return { effect, payable: true };
  }
  const amount = creditsPaid(ctx, first.action, chooser);
  if (amount === null) return { effect, payable: true };
  return {
    effect: {
      ...effect,
      effects: [costAsPayment(ctx, first, chooser), ...effect.effects.slice(1)],
    },
    payable: canPayForAbility(ctx, chooser, amount),
  };
}
