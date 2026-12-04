/**
 * Primitive kinds for Corp ice installs. The kind registry (`applyCoreKinds`)
 * dispatches here.
 */
import {
  type EffectCtx,
  type EvalResult,
  evalEffect,
  applyPrimitive,
} from "../eval.js";
import { type Primitive } from "../ir/primitive.js";
import { fx } from "../ir/fx.js";
import { serverIdForIce } from "../../cards/stubs.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";

export function applyCorpIceInstallKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    // Installs of ice from HQ go through `install_corp_card` and the
    // install procedure (CR 8.5.16), which offers the ice trash
    // (CR 8.5.6b) and runs the install triggers (CR 8.5.16f).
    case "may_install_ice_from_hq_protecting_this_server_ignore_costs": {
      // Minelayer: "You may install 1 piece of ice from HQ protecting this
      // server, ignoring the install cost."
      const here = serverIdForIce(state, sourceId);
      if (!here) {
        log(
          state,
          `Install ice from HQ on this server — source not on server ice.`,
        );
        return { ok: true };
      }
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          cardTypes: ["ice"],
          onlyServerId: here,
          ignoreInstallCost: true,
        }),
      );
    }

    case "may_install_ice_from_hq_other_server_ignore_costs": {
      // Bloom, Tributary: "You may install 1 piece of ice from HQ
      // protecting another server, ignoring all costs."
      const here =
        serverIdForIce(state, sourceId) ?? state.run?.attackedServerId;
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          cardTypes: ["ice"],
          ignoreAllCosts: true,
          ...(here ? { excludeServerId: here } : {}),
        }),
      );
    }

    case "install_gachapon_after_choice": {
      const aside = [...(state.runner.setAside ?? [])];
      const need = 3;
      if (aside.length === 0) {
        log(state, `Gachapon — no remaining set-aside cards.`);
        return { ok: true };
      }
      if (aside.length <= need) {
        // Shuffle all remaining into stack; nothing to RFG.
        return applyPrimitive(ctx, {
          kind: "shuffle_selected_rfg_rest",
          cardIds: aside,
        });
      }
      // Offer iterative selection until `need` picked (or use combinatorial).
      // Deterministic UX: choose exactly `need` via continue leaf.
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: aside.map((id) => ({
          id: `gacha-shuf:${id}`,
          label: `Shuffle ${state.cards[id]!.title} into stack (1/${need})`,
          effect: {
            op: "do" as const,
            action: {
              kind: "shuffle_pick_continue" as const,
              need,
              selected: [id],
            },
          },
        })),
        logLine: `${source.title} — shuffle exactly ${need} of ${aside.length} remaining into stack; RFG rest.`,
      });
      return { ok: true };
    }

    case "install_ice_inward_free": {
      // Brân 1.0: "You may install 1 piece of ice from HQ or Archives
      // directly inward from this ice, ignoring all costs." The Corp
      // chooses the ice (or none), and may first trash ice already
      // protecting the server, this one included (CR 8.5.6b): the install
      // procedure offers that with the destination (CR 8.5.16b, 8.5.16c).
      const here = serverIdForIce(state, sourceId);
      if (!state.run || source.type !== "ice" || !here) {
        log(state, `Install ice inward — the source ice protects no server.`);
        return { ok: true };
      }
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          from: ["hq", "archives"],
          cardTypes: ["ice"],
          onlyServerId: here,
          inwardOfSource: true,
          ignoreAllCosts: true,
        }),
      );
    }

    case "install_mti_ice_innermost_from_hq": {
      // Mti Mwekundu: "you may install 1 piece of ice from HQ in the
      // innermost position protecting that server, ignoring all costs. The
      // Runner moves to that ice and approaches it. If this is not the
      // first time they have approached ice this run, they may jack out."
      if (!state.run) {
        log(state, `Mti Mwekundu — no active run.`);
        return { ok: true };
      }
      // The Corp chose to use it: its once per turn is spent (CR 9.1.6b).
      state.turn.mtiApproachFiredThisTurn = true;
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          cardTypes: ["ice"],
          onlyServerId: state.run.attackedServerId,
          icePosition: "innermost",
          ignoreAllCosts: true,
          // The Corp already chose to (the trigger's "may").
          required: true,
          thenRunnerApproachesIt: true,
        }),
      );
    }

    case "install_jinja_drawn_ice": {
      // Jinja City Grid: "Whenever you draw a piece of ice, you may reveal it
      // and install it protecting this server, paying 4 less." The drawn
      // ice may still be set aside by the draw (CR 8.4.5); the install is
      // the Corp install procedure (CR 8.5.16, 8.5.11a).
      const iceId = action.cardId;
      const result = evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          cardId: iceId,
          cardTypes: ["ice"],
          onlyServerId: action.serverId,
          discount: Math.max(0, action.discount ?? 4),
          reveal: true,
          // The Corp already chose to (the trigger's "may").
          required: true,
        }),
      );
      if (
        state.pendingDrawSetAside &&
        state.cards[iceId]?.zone.startsWith("server:")
      ) {
        state.pendingDrawSetAside.cardIds =
          state.pendingDrawSetAside.cardIds.filter((id) => id !== iceId);
      }
      return result;
    }

    case "may_install_ice_from_hq_inward_of_source_ignore_costs": {
      // Bloom: "You may install 1 piece of ice from HQ directly inward from
      // this ice, ignoring all costs."
      const here = serverIdForIce(state, sourceId);
      if (!state.run || source?.type !== "ice" || !here) {
        log(state, `Bloom inward — the source ice protects no server.`);
        return { ok: true };
      }
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          cardTypes: ["ice"],
          onlyServerId: here,
          inwardOfSource: true,
          ignoreAllCosts: true,
        }),
      );
    }
    default:
      return null;
  }
}
