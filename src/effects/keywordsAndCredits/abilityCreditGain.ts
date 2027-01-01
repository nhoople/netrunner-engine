/** Credit gains from card abilities (CR 9.12.2b, 9.12.2c). */
import type { SideRef } from "../ir/shared.js";
import { type EffectCtx, type EvalResult, applyPrimitive } from "../eval.js";

/**
 * Pay a card-ability credit gain through `gain_credits`.
 * A "for each" that only gains credits is one aggregated instruction
 * (CR 9.12.2b, 9.12.2c): pass the total. A non-aggregated instruction
 * (realloc(), which also derezzes) calls this once per instance.
 * A total of 0 or less does not happen (CR 9.12.2b).
 */
export function grantAbilityCredits(
  ctx: EffectCtx,
  side: SideRef,
  amount: number,
): EvalResult {
  // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: `gainCredits` gives nothing for 0 or less, so only the log would differ
  if (amount <= 0) return { ok: true };
  return applyPrimitive(ctx, { kind: "gain_credits", side, amount });
}
