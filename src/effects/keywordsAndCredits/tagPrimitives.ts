/**
 * Tag primitives. Give, remove, and prevent tags. Card-specific tag
 * abilities stay in eval.ts.
 */
import { log } from "../../state/setupAndEnd/createGame.js";
import { giveTags, removeTags } from "../../state/keywordsAndCredits/tags.js";
import { controllerOf } from "../../state/hostingAndTrash/trash.js";
import { preventInstruction } from "../../state/damageAndPrevention/prevent.js";
import type { RuleCite } from "../../state/types/restrictions.js";
import type { EffectCtx } from "../eval.js";
import { abilityCreditTally } from "./creditTally.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";

/**
 * Corp cards whose text says "the Runner removes" tags, until their card data
 * gives `remove_tags` its `side`.
 */
const RUNNER_REMOVES_TAGS = new Set<string | undefined>(["breaking-news"]);

type PrimResult =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

type EvalEffect = (ctx: EffectCtx, effect: Effect) => PrimResult;

export function applyTagPrimitive(
  ctx: EffectCtx,
  action: Primitive,
  _evalEffect: EvalEffect,
): PrimResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];

  switch (action.kind) {
    case "give_tags": {
      let amount = action.amount;
      if (action.tally) {
        const tallied = abilityCreditTally(state, sourceId, action.tally);
        // A summed value of 0 or less does not happen (CR 9.12.2b).
        // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: `giveTags` and `removeTags` do nothing for 0 or less
        if (tallied.amount <= 0) return { ok: true };
        amount = tallied.amount;
      }
      giveTags(state, amount, sourceId, {
        cannotBeAvoided: action.cannotBeAvoided,
        asCost: action.asCost,
      });
      return { ok: true };
    }
    case "give_tags_equal_to_last_trace_excess": {
      const n = Math.max(0, state.turn.lastTraceExcess ?? 0);
      log(
        state,
        `${source.title} — give ${n} tag(s) equal to lastTraceExcess.`,
      );
      giveTags(state, n, sourceId);
      return { ok: true };
    }
    case "remove_tags": {
      let amount = action.amount;
      if (action.tally) {
        const tallied = abilityCreditTally(state, sourceId, action.tally);
        // A summed value of 0 or less does not happen (CR 9.12.2b).
        // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: `giveTags` and `removeTags` do nothing for 0 or less
        if (tallied.amount <= 0) return { ok: true };
        amount = tallied.amount;
      }
      // The controller of the ability removes them, unless its text names
      // the other player (CR 1.14.5, 1.14.5a).
      // Stryker disable next-line StringLiteral: equivalent: every ability has a controller; the fallback is for the type
      const controller = controllerOf(state, sourceId) ?? "runner";
      const by =
        action.side ??
        (RUNNER_REMOVES_TAGS.has(source?.defId) ? "runner" : controller);
      removeTags(state, amount, by);
      return { ok: true };
    }
    case "prevent_pending_tags": {
      preventInstruction(state, "tags", sourceId, action.amount);
      return { ok: true };
    }
    default:
      return null;
  }
}
