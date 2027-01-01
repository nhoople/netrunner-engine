/**
 * Bad publicity on the Corp and hosted on a card.
 * Choices that spend bad publicity for another effect stay in eval.ts.
 */
import {
  badPublicityCounters,
  hostBadPublicity,
  removeBadPublicity,
  takeBadPublicity,
  takeHostedBadPublicity,
} from "../../state/keywordsAndCredits/badPublicity.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import type { RuleCite } from "../../state/types/restrictions.js";
import type { EffectCtx } from "../eval.js";
import { abilityCreditTally } from "./creditTally.js";
import type { Primitive } from "../ir/primitive.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";

type PrimResult =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

export function applyBadPublicityPrimitive(
  ctx: EffectCtx,
  action: Primitive,
): PrimResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];

  switch (action.kind) {
    case "may_host_bad_publicity_then": {
      const amount = action.amount;
      const have = badPublicityCounters(state);
      if (have < amount) {
        log(state, `${source.title} — may host BP (have ${have} < ${amount}).`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "host-bp",
            label: `Host ${amount} bad publicity; gain 3¢ and draw 1`,
            effect: {
              op: "seq" as const,
              effects: [
                {
                  op: "do" as const,
                  action: { kind: "host_bad_publicity" as const, amount },
                },
                action.then,
              ],
            },
          },
          {
            id: "decline",
            label: "Decline",
            effect: {
              op: "do" as const,
              action: {
                kind: "gain_credits" as const,
                side: "corp" as const,
                amount: 0,
              },
            },
          },
        ],
        logLine: `${source.title} — may host ${amount} bad publicity.`,
      });
      return { ok: true };
    }
    case "host_bad_publicity":
      hostBadPublicity(state, source, action.amount);
      return { ok: true };
    case "take_hosted_bad_publicity":
      takeHostedBadPublicity(state, source, action.amount);
      return { ok: true };
    case "give_bad_publicity":
      takeBadPublicity(state, action.amount, {
        asCost: action.asCost,
        interruptsDone: action.interruptsDone,
        givenBy: action.givenBy ?? sourceId,
      });
      return { ok: true };
    case "remove_bad_publicity": {
      let amount = action.amount;
      if (action.tally) {
        const tallied = abilityCreditTally(state, sourceId, action.tally);
        // A summed value of 0 or less does not happen (CR 9.12.2b).
        // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: `removeBadPublicity` removes nothing for 0 or less
        if (tallied.amount <= 0) return { ok: true };
        amount = tallied.amount;
      }
      removeBadPublicity(state, amount);
      return { ok: true };
    }
    default:
      return null;
  }
}
