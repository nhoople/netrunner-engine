/**
 * Credit pool gain and loss. Card formulas that compute an amount
 * and then add credits stay in eval.ts.
 */
import { fx } from "../ir/fx.js";
import {
  creditsInPool,
  loseCredits,
} from "../../state/keywordsAndCredits/spendCredits.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../../state/continuous/abilities.js";
import { runnerCreditPoolLocked } from "../../state/keywordsAndCredits/runnerCredits.js";
import {
  onCorpAbilityGainedCredits,
  openOfferInTurn,
} from "../../state/cardFlags/cardDeclarations.js";
import type { GameState } from "../../state/types/game.js";
import type { RuleCite } from "../../state/types/restrictions.js";
import type { Side } from "../../state/types/shared.js";
import { CR } from "../../timing/labels.js";
import {
  deferContinuationBefore,
  effectResolutionBlocked,
} from "../continuation.js";
import type { EffectCtx } from "../eval.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";
import type { SideRef } from "../ir/shared.js";
import { abilityCreditTally } from "./creditTally.js";

type PrimResult =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

type ResolveSide = (ctx: EffectCtx, ref: SideRef) => Side;
type EvalEffect = (ctx: EffectCtx, effect: Effect) => PrimResult;

export function applyCreditPrimitive(
  ctx: EffectCtx,
  action: Primitive,
  resolveSide: ResolveSide,
  evalEffect: EvalEffect,
  maybeFireZwickyCreditsGained: (state: GameState, sourceId: string) => void,
): PrimResult | null {
  const { state, sourceId } = ctx;

  switch (action.kind) {
    case "gain_credits": {
      let side = resolveSide(ctx, action.side);
      let amount = action.amount;
      if (action.tally) {
        const tallied = abilityCreditTally(state, sourceId, action.tally);
        // A summed value of 0 or less does not happen (CR 9.12.2b).
        if (tallied.amount <= 0) return { ok: true };
        side = tallied.side;
        amount = tallied.amount;
      }
      const p = side === "corp" ? state.corp : state.runner;
      p.credits += amount;
      log(state, `${side} gains ${amount}¢ (CR ${CR.gainCredits.number}).`);
      if (amount > 0 && side === "corp") {
        maybeFireZwickyCreditsGained(state, sourceId);
        onCorpAbilityGainedCredits(state);
        // NASX: whenever the Corp gains credits through a card ability
        // other than NASX's own (CR 1.2.1). One offer per gain instance
        // (CR 9.12.2b when the gain is a single instruction).
        for (const server of Object.values(state.servers)) {
          for (const id of server.root) {
            const nasx = state.cards[id];
            if (
              id === sourceId ||
              !nasx?.rezzed ||
              !nasx.nasxMaySpendUpTo2OnAbilityCreditGainToPlacePower ||
              abilitiesSuppressed(state, id)
            ) {
              continue;
            }
            openOfferInTurn(
              state,
              id,
              fx.do({ kind: "may_spend_to_place_power", amount }),
            );
            break;
          }
        }
      }
      return { ok: true };
    }
    case "lose_all_credits": {
      const side = resolveSide(ctx, action.side);
      if (side === "runner" && runnerCreditPoolLocked(state)) {
        log(
          state,
          `Runner cannot lose credits from credit pool (Aircheck-class block).`,
        );
        return { ok: true };
      }
      const lost = loseCredits(
        state,
        side,
        creditsInPool(state, side),
        sourceId,
      );
      log(
        state,
        `${side} loses all credits (${lost}¢) → ${state[side].credits} (CR ${CR.loseCredits.number}).`,
      );
      return { ok: true };
    }
    case "lose_credits": {
      let side = resolveSide(ctx, action.side);
      let amount = action.amount;
      if (action.tally) {
        const tallied = abilityCreditTally(state, sourceId, action.tally);
        // A summed value of 0 or less does not happen (CR 9.12.2b).
        if (tallied.amount <= 0) return { ok: true };
        side = tallied.side;
        amount = tallied.amount;
      }
      if (side === "runner" && runnerCreditPoolLocked(state) && amount > 0) {
        log(
          state,
          `Runner cannot lose credits from credit pool (Aircheck-class block).`,
        );
        return { ok: true };
      }
      const lost = loseCredits(state, side, amount, sourceId);
      log(
        state,
        `${side} loses ${lost}¢ (requested ${amount}) → ${state[side].credits} (CR ${CR.loseCredits.number}).`,
      );
      if (lost > 0 && action.gainPerCreditLost) {
        const gainSide = resolveSide(ctx, action.gainPerCreditLost.side);
        const gainAmt = lost * action.gainPerCreditLost.per;
        if (gainAmt > 0) {
          const gained = evalEffect(ctx, {
            op: "do",
            action: { kind: "gain_credits", side: gainSide, amount: gainAmt },
          });
          if (!gained.ok) return gained;
        }
      }
      // "If they do" — only when at least 1 credit was actually lost.
      if (lost > 0 && action.then) {
        // Stryker disable next-line ConditionalExpression,BlockStatement: equivalent: losing credits opens no choice, so nothing is ever left waiting here
        if (effectResolutionBlocked(state)) {
          // Stryker disable next-line CallExpression,ObjectLiteral: equivalent: losing credits opens no choice, so nothing is ever left waiting here
          deferContinuationBefore(state, {
            sourceId,
            // Stryker disable next-line ArrayDeclaration: equivalent: losing credits opens no choice, so nothing is ever left waiting here
            effects: [action.then],
          });
          // Stryker disable next-line BooleanLiteral,ObjectLiteral: equivalent: losing credits opens no choice, so nothing is ever left waiting here
          return { ok: true };
        }
        return evalEffect(ctx, action.then);
      }
      return { ok: true };
    }
    default:
      return null;
  }
}
