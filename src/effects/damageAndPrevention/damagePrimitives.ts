/**
 * Damage primitives. Deal, prevent, and pay-for-damage cases extracted from
 * eval.ts. Run-unless-damage and card-specific loops stay in the switch.
 */
import { canPayForAbility } from "../keywordsAndCredits/paidOptions.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import {
  dealDamage,
  addPendingDamage,
  preventAllPendingNetOrMeat,
} from "../../state/damageAndPrevention/damage.js";
import type { GameState } from "../../state/types/game.js";
import type { RuleCite } from "../../state/types/restrictions.js";
import type { EffectCtx } from "../eval.js";
import { abilityCreditTally } from "../keywordsAndCredits/creditTally.js";
import { fx } from "../ir/fx.js";
import { type Effect } from "../ir/effect.js";
import { type Primitive } from "../ir/primitive.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { preventDamage } from "../../state/damageAndPrevention/prevent.js";

type PrimResult =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

type EvalEffect = (ctx: EffectCtx, effect: Effect) => PrimResult;

type ServerHostingCard = (
  state: GameState,
  cardId: string,
) => { ice: readonly string[] } | null;

function dealStandardDamage(
  ctx: EffectCtx,
  action: Extract<
    Primitive,
    {
      kind: "net_damage" | "meat_damage" | "core_damage" | "brain_damage";
    }
  >,
): PrimResult {
  const { state, sourceId } = ctx;
  let amount = action.amount;
  if ("tally" in action && action.tally) {
    const tallied = abilityCreditTally(state, sourceId, action.tally);
    // A summed value of 0 or less does not happen (CR 9.12.2b).
    if (tallied.amount <= 0) return { ok: true };
    amount = tallied.amount;
  }
  const dtype =
    action.kind === "net_damage"
      ? "net"
      : action.kind === "meat_damage"
        ? "meat"
        : action.kind === "core_damage"
          ? "core"
          : "brain";
  const interactive =
    action.kind === "core_damage" && Boolean(action.interactive);
  const preventByLoseAllClicks =
    action.kind === "core_damage" && Boolean(action.preventByLoseAllClicks);
  const cannotPrevent =
    ((action.kind === "meat_damage" || action.kind === "core_damage") &&
      Boolean(action.cannotPrevent)) ||
    ("asCost" in action && action.asCost === true);
  dealDamage(state, dtype, amount, sourceId, {
    interactive,
    preventByLoseAllClicks,
    ...(cannotPrevent ? { cannotPrevent: true } : {}),
    ...(ctx.runnerSuffers ? { runnerSuffers: true } : {}),
  });
  return { ok: true };
}

export function applyDamagePrimitive(
  ctx: EffectCtx,
  action: Primitive,
  evalEffect: EvalEffect,
  serverHostingCard: ServerHostingCard,
): PrimResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];

  switch (action.kind) {
    case "net_damage":
    case "meat_damage":
    case "core_damage":
    case "brain_damage":
      return dealStandardDamage(ctx, action);
    case "net_damage_1_plus_copies_of_source_title_in_other_score_area": {
      const title = source.title;
      const inRunnerScore = state.runner.scoreArea.includes(sourceId);
      const otherScore = inRunnerScore
        ? state.corp.scoreArea
        : state.runner.scoreArea;
      const copies = otherScore.filter(
        (id) => state.cards[id]?.title === title,
      ).length;
      const amount = 1 + copies;
      dealDamage(state, "net", amount, sourceId);
      log(
        state,
        `${source.title} — ${amount} net damage (1 + ${copies} copie(s) in other score area).`,
      );
      return { ok: true };
    }
    case "may_remove_power_counters_then_net_damage": {
      const hosted = source.powerCounters ?? 0;
      const maxRemove = Math.min(action.maxRemove, hosted);
      const options: Array<{ id: string; label: string; effect: Effect }> = [];
      for (let n = 0; n <= maxRemove; n++) {
        const dmg = action.base + action.perRemoved * n;
        options.push({
          id: `remove-${n}`,
          label:
            n === 0
              ? `Remove 0 power counters — do ${dmg} net damage`
              : `Remove ${n} power counter(s) — do ${dmg} net damage`,
          effect: {
            op: "seq",
            effects: [
              ...(n > 0
                ? [
                    {
                      op: "do" as const,
                      action: {
                        kind: "remove_power_counter" as const,
                        amount: n,
                      },
                    },
                  ]
                : []),
              {
                op: "do" as const,
                action: { kind: "net_damage" as const, amount: dmg },
              },
            ],
          },
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        logLine: `${source.title} — may remove up to ${maxRemove} power counter(s), then net damage.`,
      });
      return { ok: true };
    }
    case "net_damage_agenda_points_this_turn": {
      const amount = state.turn.agendaPointsScoredThisTurn;
      if (amount <= 0) {
        log(state, `Neurospike — 0 agenda points scored this turn.`);
        return { ok: true };
      }
      dealDamage(state, "net", amount, sourceId);
      return { ok: true };
    }
    case "may_pay_credits_for_core_damage": {
      const options: Array<{ id: string; label: string; effect: Effect }> = [];
      if (canPayForAbility(ctx, "corp", action.amount)) {
        options.push({
          id: "pay",
          label: `Pay ${action.amount}¢: do ${action.damage} core damage`,
          effect: {
            op: "seq",
            effects: [
              {
                op: "do",
                action: {
                  kind: "corp_pay_credits",
                  amount: action.amount,
                },
              },
              {
                op: "do",
                action: {
                  kind: "core_damage",
                  amount: action.damage,
                  interactive: true,
                  preventByLoseAllClicks: true,
                },
              },
            ],
          },
        });
      }
      options.push({
        id: "decline",
        label: "Decline",
        effect: {
          op: "do",
          action: { kind: "gain_credits", side: "corp", amount: 0 },
        },
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        logLine: `${source.title} — may pay ${action.amount}¢ to do ${action.damage} core damage.`,
      });
      return { ok: true };
    }
    case "may_pay_credits_for_core_damage_per_advancement": {
      const damage = source.advancementCounters ?? 0;
      const options: Array<{ id: string; label: string; effect: Effect }> = [];
      if (canPayForAbility(ctx, "corp", action.amount)) {
        options.push({
          id: "pay",
          label: `Pay ${action.amount}¢: do ${damage} core damage`,
          effect: {
            op: "seq",
            effects: [
              {
                op: "do",
                action: {
                  kind: "corp_pay_credits",
                  amount: action.amount,
                },
              },
              {
                op: "do",
                action: {
                  kind: "core_damage",
                  amount: damage,
                  interactive: true,
                  // Cerebral Overwriter prints no prevention (CR 1.2.1): unlike Mr. Hendrik,
                  // the Runner cannot lose all clicks to prevent this damage.
                },
              },
            ],
          },
        });
      }
      options.push({
        id: "decline",
        label: "Decline",
        effect: {
          op: "do",
          action: { kind: "gain_credits", side: "corp", amount: 0 },
        },
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        logLine: `${source.title} — may pay ${action.amount}¢ to do ${damage} core damage (per advancement).`,
      });
      return { ok: true };
    }
    case "may_pay_credits_for_net_damage_per_advancement": {
      const per = Math.max(1, action.per);
      const damage = per * (source.advancementCounters ?? 0);
      const options: Array<{ id: string; label: string; effect: Effect }> = [];
      if (canPayForAbility(ctx, "corp", action.amount)) {
        options.push({
          id: "pay",
          label: `Pay ${action.amount}¢: do ${damage} net damage`,
          effect: {
            op: "seq",
            effects: [
              {
                op: "do",
                action: {
                  kind: "corp_pay_credits",
                  amount: action.amount,
                },
              },
              {
                op: "do",
                action: {
                  kind: "net_damage",
                  amount: damage,
                },
              },
            ],
          },
        });
      }
      options.push({
        id: "decline",
        label: "Decline",
        effect: {
          op: "do",
          action: { kind: "gain_credits", side: "corp", amount: 0 },
        },
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        logLine: `${source.title} — may pay ${action.amount}¢ to do ${damage} net damage (${per} per advancement).`,
      });
      return { ok: true };
    }
    case "net_damage_up_to_tags": {
      const n = Math.min(state.runner.tags, action.max);
      if (n <= 0) {
        log(state, `Net damage up to tags — 0 (tags ${state.runner.tags}).`);
        return { ok: true };
      }
      return evalEffect(ctx, fx.netDamage(n));
    }
    case "meat_damage_stolen_last_turn": {
      const n = state.turn.agendaPointsStolenLastTurn;
      if (n <= 0) {
        log(state, `Meat damage from stolen AP last turn — 0.`);
        return { ok: true };
      }
      return dealStandardDamage(ctx, { kind: "meat_damage", amount: n });
    }
    case "prevent_pending_damage": {
      preventDamage(state, action.amount, ctx.sourceId);
      return { ok: true };
    }
    case "add_pending_damage": {
      addPendingDamage(state, action.amount);
      return { ok: true };
    }
    case "prevent_all_pending_net_or_meat": {
      preventAllPendingNetOrMeat(state, ctx.sourceId);
      return { ok: true };
    }
    case "may_pay_credits_for_core_damage_per_ice_protecting_this_server": {
      const server = serverHostingCard(state, sourceId);
      const iceCount = server?.ice.length ?? 0;
      const options: Array<{ id: string; label: string; effect: Effect }> = [];
      if (canPayForAbility(ctx, "corp", action.amount)) {
        options.push({
          id: "pay",
          label: `Pay ${action.amount}¢: do ${iceCount} core damage`,
          effect: {
            op: "seq",
            effects: [
              {
                op: "do",
                action: {
                  kind: "corp_pay_credits",
                  amount: action.amount,
                },
              },
              {
                op: "do",
                // Edge of World prints no way to cancel the damage by
                // losing clicks; the Runner prevents it only with their own
                // prevention abilities (CR 1.2.1, 10.4.2b).
                action: {
                  kind: "core_damage",
                  amount: iceCount,
                  interactive: true,
                },
              },
            ],
          },
        });
      }
      options.push({
        id: "decline",
        label: "Decline",
        effect: {
          op: "do",
          action: { kind: "gain_credits", side: "corp", amount: 0 },
        },
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        logLine: `${source.title} — may pay ${action.amount}¢ to do ${iceCount} core damage (ice protecting server).`,
      });
      return { ok: true };
    }
    default:
      return null;
  }
}
