/**
 * Primitive kinds whose procedure is derez.
 * The effect switch in eval.ts dispatches here.
 */
import { nameCardInRun } from "../../state/visibility/runCardNames.js";
import type { EffectCtx, EvalResult } from "../eval.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { addIceStrengthBoostThisRun } from "../../state/continuous/lingeringEffects.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { CR } from "../../timing/labels.js";
import { applyPrimitive } from "../eval.js";
import { fx } from "../ir/fx.js";

import { derezCard } from "../../state/rez/rez.js";
import type { Side } from "../../state/types/shared.js";

/** "Up to N": the Corp may stop derezzing before N. */
const DONE_DEREZ_PROTECTING = {
  id: "done-derez-protecting",
  label: "Done",
  effect: {
    op: "do" as const,
    action: { kind: "gain_credits" as const, side: "corp" as const, amount: 0 },
  },
};

/** The player whose effect derezzes: the controller of its source (CR 8.1.3a). */
function derezzer(state: EffectCtx["state"], sourceId: string): Side {
  return state.cards[sourceId]?.side ?? "corp";
}

export function applyDerezKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "derez_encounter_ice": {
      const iceId = state.run?.encounter?.iceId;
      if (!iceId) {
        log(state, `Derez encounter ice — not encountering.`);
        return { ok: true };
      }
      const ice = state.cards[iceId];
      if (!ice?.rezzed) {
        log(state, `Derez encounter ice — already unrezzed.`);
        return { ok: true };
      }
      derezCard(state, iceId, { by: derezzer(state, sourceId) });
      return { ok: true };
    }

    case "derez_ice": {
      const iceIds: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.ice) {
          if (state.cards[id].rezzed) iceIds.push(id);
        }
      }
      if (iceIds.length === 0) {
        log(state, `Derez ice — no rezzed ice.`);
        return { ok: true };
      }
      if (action.pick === "choose" && iceIds.length > 1) {
        // Printed: "Derez 1 installed piece of ice" — the Runner chooses.
        openPendingChoose(state, {
          sourceId,
          chooser: "runner",
          options: iceIds.map((id) => ({
            id: `derez:${id}`,
            label: `Derez ${state.cards[id]!.title}`,
            effect: fx.do({ kind: "derez_card", cardId: id }),
          })),
        });
        return { ok: true };
      }
      derezCard(state, iceIds[0]!, { by: derezzer(state, sourceId) });
      return { ok: true };
    }

    case "derez_card": {
      const card = state.cards[action.cardId];
      if (!card || !card.rezzed) {
        log(
          state,
          `Derez card — ${card?.title ?? action.cardId} not rezzed (CR ${CR.derez.number}).`,
        );
        return { ok: true };
      }
      derezCard(state, action.cardId, {
        by: action.by ?? derezzer(state, sourceId),
      });
      return { ok: true };
    }

    case "derez_source": {
      if (!source.rezzed) {
        log(
          state,
          `Derez source — ${source.title} not rezzed (CR ${CR.derez.number}).`,
        );
        return { ok: true };
      }
      derezCard(state, sourceId, { by: source.side });
      return { ok: true };
    }

    case "may_derez_installed":
    case "derez_installed": {
      const excludeSelf = action.excludeSelf !== false;
      const onlyIce = Boolean(action.onlyIce);
      const excludeAttacked = Boolean(action.excludeProtectingAttackedServer);
      const attacked = state.run?.attackedServerId;
      const targets: string[] = [];
      for (const [sid, server] of Object.entries(state.servers)) {
        if (excludeAttacked && attacked && sid === attacked) continue;
        for (const id of [...server.ice, ...server.root]) {
          const c = state.cards[id];
          if (!c?.rezzed) continue;
          if (onlyIce && c.type !== "ice") continue;
          if (excludeSelf && id === sourceId) continue;
          targets.push(id);
        }
      }
      if (targets.length === 0) {
        log(
          state,
          `May derez installed — no other rezzed installed cards (CR ${CR.derez.number}).`,
        );
        return { ok: true };
      }
      const options: Array<{ id: string; label: string; effect: Effect }> =
        targets.map((id) => {
          const title = state.cards[id]!.title;
          const effects: Effect[] = [
            { op: "do", action: { kind: "derez_card", cardId: id } },
          ];
          if (action.then) {
            effects.push(structuredClone(action.then));
          }
          return {
            id: `derez:${id}`,
            label: `Derez ${title}`,
            effect:
              effects.length === 1
                ? effects[0]!
                : { op: "seq" as const, effects },
          };
        });
      // The player who controls the ability chooses (CR 1.14.4, 1.15.2):
      // the Runner for Maglectric Rapid and Stegodon MK IV.
      const chooser = source.side === "runner" ? "runner" : "corp";
      // With no "may" there is no decline: a target is derezzed
      // (CR 1.16.11a, 8.1.3).
      const optional = action.kind === "may_derez_installed";
      if (optional) {
        options.push({
          id: "decline",
          label: "Decline",
          effect: {
            op: "do",
            action: { kind: "gain_credits", side: chooser, amount: 0 },
          },
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser,
        options,
        logLine: optional
          ? `${source.title} — may derez another installed card (CR ${CR.derez.number}).`
          : `${source.title} — derez another installed card (CR ${CR.derez.number}).`,
      });
      return { ok: true };
    }

    case "may_derez_protecting_attacked_ice": {
      if (!state.run) {
        log(state, `Derez protecting ice — no run.`);
        return { ok: true };
      }
      const server = state.servers[state.run.attackedServerId];
      const iceIds = server?.ice ?? [];
      if (iceIds.length === 0) {
        log(state, `Derez protecting ice — none protecting attacked server.`);
        return { ok: true };
      }
      // Prefer rezzed; allow any protecting ice (Window text: "derez 1 piece").
      const targets = iceIds.filter((id) => state.cards[id]?.rezzed);
      const pool = targets.length > 0 ? targets : iceIds;
      if (pool.length === 1) {
        return applyPrimitive(ctx, {
          kind: "derez_ice_protecting_attacked",
          cardId: pool[0]!,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: pool.map((id) => ({
          id: `window-derez:${id}`,
          label: `Derez ${state.cards[id]!.title}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "derez_ice_protecting_attacked" as const,
              cardId: id,
            },
          },
        })),
        logLine: `Window — derez 1 ice protecting the attacked server.`,
      });
      return { ok: true };
    }

    case "derez_unless_protecting_attacked": {
      if (!state.run) {
        log(state, `BP unless derez — no run.`);
        return { ok: true };
      }
      const server = state.servers[state.run.attackedServerId];
      const rezzed = (server?.ice ?? []).filter(
        (id) => state.cards[id]?.rezzed,
      );
      const takeBp = {
        id: "take-bp",
        label: "Take 1 bad publicity",
        effect: {
          op: "do" as const,
          action: { kind: "give_bad_publicity" as const, amount: 1 },
        },
      };
      if (rezzed.length === 0) {
        return applyPrimitive(ctx, {
          kind: "give_bad_publicity",
          amount: 1,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          ...rezzed.map((id) => ({
            id: `kompromat-derez:${id}`,
            label: `Derez ${state.cards[id]!.title}`,
            // The Corp derezzes, to avoid the bad publicity: the card names
            // the player, so Keros Mcintyre does not see it.
            effect: {
              op: "do" as const,
              action: {
                kind: "derez_card" as const,
                cardId: id,
                by: "corp" as const,
              },
            },
          })),
          takeBp,
        ],
        logLine: `${source.title} — Corp may derez protecting ice or take 1 bad publicity.`,
      });
      return { ok: true };
    }

    case "derez_ice_protecting_attacked": {
      const card = state.cards[action.cardId];
      if (!card || card.type !== "ice") {
        log(state, `Derez protecting ice — not ice.`);
        return { ok: true };
      }
      derezCard(state, action.cardId, { by: derezzer(state, sourceId) });
      if (state.run) {
        nameCardInRun(state.run, "eventDerezzedIceId", action.cardId);
      }
      return { ok: true };
    }

    case "derez_up_to_ice_protecting_server": {
      const maxIce = Math.max(0, action.maxIce);
      if (maxIce <= 0) return { ok: true };
      const serverId =
        action.serverId as import("../../state/types/servers.js").ServerId;
      const server = state.servers[serverId];
      const rezzed = (server?.ice ?? []).filter(
        (id) => state.cards[id]?.type === "ice" && state.cards[id]!.rezzed,
      );
      if (rezzed.length === 0) {
        log(state, `Derez ice protecting ${serverId} — none rezzed.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          ...(action.required ? [] : [DONE_DEREZ_PROTECTING]),
          ...rezzed.map((id) => ({
            id: `derez-protecting:${id}`,
            label: `Derez ${state.cards[id]!.title}`,
            effect: {
              op: "do" as const,
              action: {
                kind: "derez_one_protecting_server" as const,
                cardId: id,
                serverId,
                remaining: maxIce - 1,
                ...(action.required ? { required: true } : {}),
              },
            },
          })),
        ],
        logLine: action.required
          ? `Derez ${maxIce} ice protecting ${serverId}.`
          : `Derez up to ${maxIce} ice protecting ${serverId}.`,
      });
      return { ok: true };
    }

    case "derez_one_protecting_server": {
      const card = state.cards[action.cardId];
      if (!card || card.type !== "ice") {
        log(state, `Derez protecting ice — not ice.`);
        return { ok: true };
      }
      derezCard(state, action.cardId, { by: derezzer(state, sourceId) });
      const remaining = Math.max(0, action.remaining ?? 0);
      if (remaining <= 0) return { ok: true };
      const serverId =
        action.serverId as import("../../state/types/servers.js").ServerId;
      const server = state.servers[serverId];
      const rezzed = (server?.ice ?? []).filter(
        (id) =>
          id !== action.cardId &&
          state.cards[id]?.type === "ice" &&
          state.cards[id]!.rezzed,
      );
      if (rezzed.length === 0) return { ok: true };
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          ...(action.required ? [] : [DONE_DEREZ_PROTECTING]),
          ...rezzed.map((id) => ({
            id: `derez-protecting:${id}`,
            label: `Derez ${state.cards[id]!.title}`,
            effect: {
              op: "do" as const,
              action: {
                kind: "derez_one_protecting_server" as const,
                cardId: id,
                serverId,
                remaining: remaining - 1,
                ...(action.required ? { required: true } : {}),
              },
            },
          })),
        ],
      });
      return { ok: true };
    }

    case "derez_brasilia_other_ice_for_strength": {
      const other = state.cards[action.otherIceId];
      if (!other || other.type !== "ice" || !other.rezzed) {
        log(state, `Brasília — other ice not rezzed.`);
        return { ok: true };
      }
      derezCard(state, action.otherIceId, { by: "corp" });
      // "+3 strength for the remainder of that run" (CR 9.10.1). Its once
      // per turn is used only now, when the ability resolves; a declined
      // offer does not use it (CR 9.3.6g).
      if (!state.turn.brasiliaAbilityUsedIds.includes(action.brasiliaId)) {
        state.turn.brasiliaAbilityUsedIds.push(action.brasiliaId);
      }
      addIceStrengthBoostThisRun(state, {
        createdBy: sourceId,
        iceId: action.rezzedIceId,
        amount: action.bonus,
      });
      log(
        state,
        `Brasília — derez ${other.title}; ${state.cards[action.rezzedIceId]?.title ?? action.rezzedIceId} gets +${action.bonus} strength this run.`,
      );
      return { ok: true };
    }

    case "derez_any_number_then_may_rez_discount_per": {
      return applyPrimitive(ctx, {
        kind: "derez_any_number_continue",
        creditsPerDerezzed: action.creditsPerDerezzed,
        derezzed: 0,
      });
    }

    case "derez_any_number_continue": {
      const per = Math.max(0, action.creditsPerDerezzed);
      let derezzed = Math.max(0, action.derezzed);
      if (action.justDerezzedId) {
        const just = state.cards[action.justDerezzedId];
        if (
          just &&
          derezCard(state, action.justDerezzedId, {
            by: derezzer(state, sourceId),
          })
        ) {
          derezzed += 1;
          log(state, `Derez ${just.title} (${derezzed} total).`);
        }
      }
      const targets: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of [...server.ice, ...server.root]) {
          const c = state.cards[id];
          if (c?.rezzed) targets.push(id);
        }
      }
      const doneFx: Effect = {
        op: "do",
        action: {
          kind: "may_rez_card_with_discount",
          discount: per * derezzed,
        },
      };
      const options: Array<{ id: string; label: string; effect: Effect }> = [
        {
          id: "done-derez-any",
          label: `Done derezzing (${derezzed}; −${per * derezzed}¢ next rez)`,
          effect: doneFx,
        },
        ...targets.map((id) => ({
          id: `derez-any:${id}`,
          label: `Derez ${state.cards[id]!.title}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "derez_any_number_continue" as const,
              creditsPerDerezzed: per,
              derezzed,
              justDerezzedId: id,
            },
          },
        })),
      ];
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        logLine: `Divert Power — derez any number (current ${derezzed}), then may rez (−${per}¢ each).`,
      });
      return { ok: true };
    }
    default:
      return null;
  }
}
