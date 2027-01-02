/**
 * Hosted-credit primitives. Common cases extracted from eval.ts so a take or
 * place is readable without the rest of the switch.
 */
import { countersOn, removeCounters } from "../../state/counters/counters.js";
import {
  creditsOnSource,
  removeCreditsFromSource,
} from "../../state/keywordsAndCredits/hostedCredits.js";
import { loadCounters } from "../../state/keywordsAndCredits/loadAndEmpty.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import type { RuleCite } from "../../state/types/restrictions.js";
import { CR } from "../../timing/labels.js";
import { grantAbilityCredits } from "./abilityCreditGain.js";
import type { EffectCtx } from "../eval.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";

type PrimResult =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

function takeHostedCredits(ctx: EffectCtx, amount: number): PrimResult {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId]!;
  const taken = removeCreditsFromSource(state, sourceId, amount);
  const side = source.side;
  // Stryker disable next-line CallExpression: log text only; tests check the state, not the log (log-reading baseline)
  log(
    state,
    // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
    `Take ${taken}¢ from ${source.title} (hosted ${creditsOnSource(state, sourceId)}) (CR ${CR.gainCredits.number}).`,
  );
  // "When it is empty" is checked at the next checkpoint (CR 9.6.7a).
  // Credits taken from a card are gained (CR 1.10.3a, 1.10.4a).
  grantAbilityCredits(ctx, side, taken);
  return { ok: true };
}

export function applyHostedCreditPrimitive(
  ctx: EffectCtx,
  action: Primitive,
): PrimResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId]!;

  switch (action.kind) {
    case "take_hosted_credits":
      return takeHostedCredits(ctx, action.amount);
    case "place_hosted_credits": {
      // Each card that says "place N[credit] on this" for its own later use
      // loads itself (CR 10.9.1).
      loadCounters(state, source, "hostedCredits", action.amount);
      log(
        state,
        `Place ${action.amount}¢ on ${source.title} → ${source.hostedCredits} (CR ${CR.gainCredits.number}).`,
      );
      return { ok: true };
    }
    case "may_take_any_hosted_credits_skip_breach": {
      const available = source.hostedCredits ?? 0;
      const options: Array<{ id: string; label: string; effect: Effect }> = [
        {
          id: "decline",
          label: "Breach normally",
          effect: {
            op: "do",
            action: { kind: "gain_credits", side: "runner", amount: 0 },
          },
        },
      ];
      // Any number may be 0 (CR 1.1.3).
      for (let n = 0; n <= available; n++) {
        options.push({
          id: `take:${n}`,
          label: `Take ${n}¢ from ${source.title} (skip breach)`,
          effect: {
            op: "do",
            action: { kind: "take_hosted_credits_skip_breach", amount: n },
          },
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        logLine: `${source.title} — may take hosted credits instead of breaching.`,
      });
      return { ok: true };
    }
    case "take_hosted_credits_skip_breach": {
      const taken = removeCounters(state, sourceId, "credit", action.amount);
      // Stryker disable next-line StringLiteral: equivalent: any other side reads the source card's own, the Runner
      grantAbilityCredits(ctx, "runner", taken);
      if (state.run) state.run.skipBreach = true;
      log(
        state,
        `Take ${taken}¢ from ${source.title}; skip breach (hosted ${countersOn(state, sourceId, "credit")}).`,
      );
      return { ok: true };
    }
    default:
      return null;
  }
}
