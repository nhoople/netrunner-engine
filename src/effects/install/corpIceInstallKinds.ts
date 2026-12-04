/**
 * Primitive kinds for Corp ice installs. The kind registry (`applyCoreKinds`)
 * dispatches here.
 */
import {
  createRemoteServer,
  installCorpCard,
} from "../../state/install/installCorp.js";
import { iceInstallCapRefuses } from "../../state/cardFlags/staticFlags.js";
import {
  type EffectCtx,
  type EvalResult,
  evalEffect,
  applyPrimitive,
  fireOnRez,
} from "../eval.js";
import { type Effect } from "../ir/effect.js";
import { type Primitive } from "../ir/primitive.js";
import { fx } from "../ir/fx.js";
import { chooseCards } from "../triggers/chooseCards.js";
import { serverIdForIce } from "../../cards/stubs.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { fireOnFirstIceRezEachTurn } from "../../state/triggers/miscConditionalHooks.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { noteInstalledThisTurn } from "../../state/install/programHardwareInstall.js";
import { trashCard } from "../../state/hostingAndTrash/trash.js";
import { setRunnerPosition } from "../../state/uninstallAndPosition/runPosition.js";
import type { ServerId } from "../../state/types/servers.js";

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
      // chooses the ice (or declines), and may first trash ice already
      // protecting the server, this one included (CR 8.5.6b).
      if (!state.run || source.type !== "ice") {
        log(state, `Install ice inward — not during encounter of ice.`);
        return { ok: true };
      }
      const serverId = state.run.attackedServerId;
      const server = state.servers[serverId];
      if (!server?.ice.includes(sourceId)) {
        log(
          state,
          `Install ice inward — source not protecting attacked server.`,
        );
        return { ok: true };
      }
      const candidates = [...state.corp.hand, ...state.corp.discardPile].filter(
        (id) => state.cards[id].type === "ice",
      );
      if (candidates.length === 0) {
        log(state, `Install ice inward — no ice in HQ or Archives.`);
        return { ok: true };
      }
      const chosen = action.cardId;
      if (!chosen) {
        openPendingChoose(state, {
          sourceId,
          chooser: "corp",
          options: [
            {
              id: "decline",
              label: "Decline",
              effect: fx.do({ kind: "gain_credits", side: "corp", amount: 0 }),
            },
            ...candidates.flatMap((id) => [
              {
                id: `bran:${id}`,
                label: `Install ${state.cards[id]!.title} inward`,
                effect: fx.do({ kind: "install_ice_inward_free", cardId: id }),
              },
              {
                id: `bran-trash:${id}`,
                label: `Install ${state.cards[id]!.title} inward, trashing ice protecting this server first`,
                effect: fx.do({
                  kind: "install_ice_inward_free",
                  cardId: id,
                  trashFirst: true,
                }),
              },
            ]),
          ],
        });
        return { ok: true };
      }
      if (!candidates.includes(chosen)) return { ok: true };
      if (iceInstallCapRefuses(state, state.cards[chosen])) return { ok: true };
      if (action.trashFirst && !action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: [...server.ice],
            count: server.ice.length,
            upTo: true,
            purpose: "resume",
            label: "trash before installing",
            resume: { ...action },
          }),
        );
      }
      const result = installCorpCard(
        state,
        chosen,
        { kind: "protect", serverId },
        {
          byAbility: true,
          source: state.corp.hand.includes(chosen) ? "hq" : "archives",
          // Brân 1.0: "ignoring all costs" (CR 1.16.5c).
          costMode: "ignore_all",
          inwardOf: sourceId,
          trashFirstIds: action.cardIds ?? [],
          sourceCardId: sourceId,
        },
      );
      if (!result.ok) {
        log(
          state,
          `Install ice inward — ${result.error} Nothing is installed.`,
        );
      }
      return { ok: true };
    }

    case "install_ice": {
      const cardId = action.cardId;
      const card = state.cards[cardId];
      if (!card || !state.turn.rdLookedCards.includes(cardId)) {
        log(state, `ABT install — card not in look zone.`);
        return { ok: true };
      }
      state.turn.rdLookedCards = state.turn.rdLookedCards.filter(
        (x) => x !== cardId,
      );
      if (iceInstallCapRefuses(state, card)) {
        trashCard(state, cardId, { by: source.side });
        return { ok: true };
      }
      let serverId =
        action.serverId as import("../../state/types/servers.js").ServerId;
      if (action.serverId === "__new_remote__") {
        serverId = createRemoteServer(state).id;
      }
      const dest = state.servers[serverId];
      if (!dest) {
        trashCard(state, cardId, { by: source.side });
        return { ok: true };
      }
      dest.ice.unshift(cardId);
      card.zone = `server:${serverId}:ice`;
      card.rezzed = true;
      card.faceup = true;
      noteInstalledThisTurn(state, cardId);
      state.turn.iceRezzedThisTurn = (state.turn.iceRezzedThisTurn ?? 0) + 1;
      state.turn.rezzedThisTurnIds = [
        ...(state.turn.rezzedThisTurnIds ?? []),
        cardId,
      ];
      log(
        state,
        `ABT — install and rez ${card.title} protecting ${serverId} ignoring costs.`,
      );
      const identity = state.cards[state.corp.identityId];
      if (
        identity?.onFirstIceRezEachTurn &&
        state.turn.iceRezzedThisTurn === 1
      ) {
        fireOnFirstIceRezEachTurn(state, state.corp.identityId);
        if (state.pendingChoice) return { ok: true };
      }
      fireOnRez(state, cardId);
      return { ok: true };
    }

    case "install_mti_ice_innermost_from_hq": {
      if (!state.run) {
        log(state, `Mti Mwekundu — no active run.`);
        return { ok: true };
      }
      // The Corp chose to use it: its once per turn is spent (CR 9.1.6b).
      state.turn.mtiApproachFiredThisTurn = true;
      const iceInHq = state.corp.hand.filter(
        (id) => state.cards[id]?.type === "ice",
      );
      if (iceInHq.length === 0) {
        log(state, `Mti Mwekundu — no ice in HQ.`);
        return { ok: true };
      }
      const serverId = state.run.attackedServerId;
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: iceInHq.map((id) => ({
          id: `mti:${id}`,
          label: `Install ${state.cards[id]!.title} innermost on ${serverId}`,
          effect: fx.do({
            kind: "install_mti_resolve",
            iceId: id,
            serverId,
          }),
        })),
      });
      return { ok: true };
    }

    case "install_mti_resolve": {
      if (!state.run) return { ok: true };
      const ice = state.cards[action.iceId];
      const serverId =
        action.serverId as import("../../state/types/servers.js").ServerId;
      const server = state.servers[serverId];
      if (!ice || !server) return { ok: true };
      const hqIdx = state.corp.hand.indexOf(action.iceId);
      if (hqIdx >= 0) state.corp.hand.splice(hqIdx, 1);
      // Innermost = end of ice array (highest index).
      const hadApproachedIce = (state.run.passedIceIds?.length ?? 0) > 0;
      server.ice.push(action.iceId);
      ice.zone = `server:${serverId}:ice`;
      ice.rezzed = false;
      ice.faceup = false;
      setRunnerPosition(state, server.ice.length - 1);
      state.run.encounter = null;
      log(
        state,
        `Mti Mwekundu — install ${ice.title} innermost on ${serverId}; Runner approaches it.`,
      );
      if (hadApproachedIce) {
        return evalEffect(ctx, fx.do({ kind: "may_jack_out" }));
      }
      return { ok: true };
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

    case "win_remote_enforcement_pick_ice": {
      // Printed: install protecting a remote server — Corp chooses which
      // remote, including creating a new one (CR 1.2.1).
      const options: {
        id: string;
        label: string;
        effect: ReturnType<typeof fx.do>;
      }[] = [];
      for (const [sid, server] of Object.entries(state.servers)) {
        if (server.kind !== "remote") continue;
        options.push({
          id: `re-install:${action.iceId}:${sid}`,
          label: `Install protecting ${sid}`,
          effect: fx.do({
            kind: "install_remote_enforcement",
            iceId: action.iceId,
            serverId: sid,
          }),
        });
      }
      options.push({
        id: `re-install:${action.iceId}:new`,
        label: `Install protecting a new remote`,
        effect: fx.do({
          kind: "install_remote_enforcement",
          iceId: action.iceId,
          serverId: "new-remote",
        }),
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
      });
      return { ok: true };
    }

    case "install_ice_choose_server": {
      const ice = state.cards[action.iceId];
      if (!ice || ice.type !== "ice") {
        log(state, `Timely Public Release — invalid ice.`);
        return { ok: true };
      }
      const inZone =
        action.from === "hq"
          ? state.corp.hand.includes(action.iceId)
          : state.corp.discardPile.includes(action.iceId);
      if (!inZone) {
        log(state, `Timely Public Release — ice not in ${action.from}.`);
        return { ok: true };
      }
      const servers = Object.keys(state.servers) as ServerId[];
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: servers.map((serverId) => ({
          id: `mo-server:${serverId}`,
          label: `Protect ${serverId}`,
          effect: fx.do({
            kind: "install_ice_choose_position",
            iceId: action.iceId,
            from: action.from,
            serverId,
          }),
        })),
        logLine: `Timely Public Release — choose server for ${ice.title}.`,
      });
      return { ok: true };
    }

    case "install_ice_choose_position": {
      const server = state.servers[action.serverId as ServerId];
      const ice = state.cards[action.iceId];
      if (!server || !ice) {
        log(state, `Timely Public Release — invalid server/ice.`);
        return { ok: true };
      }
      const maxPos = server.ice.length; // 0=outermost … length=innermost
      const options: Array<{ id: string; label: string; effect: Effect }> = [];
      for (let pos = 0; pos <= maxPos; pos++) {
        options.push({
          id: `mo-pos:${pos}`,
          label:
            pos === 0
              ? "Outermost"
              : pos === maxPos
                ? "Innermost"
                : `Position ${pos}`,
          effect: fx.do({
            kind: "install_ice_resolve",
            iceId: action.iceId,
            from: action.from,
            serverId: action.serverId,
            position: pos,
          }),
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        logLine: `Timely Public Release — choose position on ${action.serverId}.`,
      });
      return { ok: true };
    }

    case "install_ice_resolve": {
      const serverId = action.serverId as ServerId;
      const server = state.servers[serverId];
      const ice = state.cards[action.iceId];
      if (!server || !ice || ice.type !== "ice") {
        log(state, `Timely Public Release — install failed.`);
        return { ok: true };
      }
      if (iceInstallCapRefuses(state, ice)) return { ok: true };
      if (action.from === "hq") {
        if (!state.corp.hand.includes(action.iceId)) return { ok: true };
        state.corp.hand = state.corp.hand.filter((id) => id !== action.iceId);
      } else {
        if (!state.corp.discardPile.includes(action.iceId)) return { ok: true };
        state.corp.discardPile = state.corp.discardPile.filter(
          (id) => id !== action.iceId,
        );
      }
      const pos = Math.max(0, Math.min(action.position, server.ice.length));
      server.ice.splice(pos, 0, action.iceId);
      ice.zone = `server:${serverId}:ice`;
      ice.rezzed = false;
      ice.faceup = false;
      log(
        state,
        `Timely Public Release — install ${ice.title} at position ${pos} on ${serverId} ignoring costs.`,
      );
      return { ok: true };
    }

    case "may_install_ice_from_hq_inward_of_source_ignore_costs": {
      if (!state.run || source?.type !== "ice") {
        log(state, `Bloom inward — not during ice encounter.`);
        return { ok: true };
      }
      const iceInHq = state.corp.hand.filter(
        (id) => state.cards[id]?.type === "ice",
      );
      if (iceInHq.length === 0) {
        log(state, `Bloom inward — no ice in HQ.`);
        return { ok: true };
      }
      const options: { id: string; label: string; effect: Effect }[] = [
        {
          id: "decline",
          label: "Decline",
          effect: fx.do({ kind: "gain_credits", side: "corp", amount: 0 }),
        },
      ];
      for (const iceId of iceInHq) {
        options.push({
          id: `inward:${iceId}`,
          label: `Install ${state.cards[iceId]!.title} inward`,
          effect: fx.do({
            kind: "install_ice_inward",
            cardId: iceId,
          }),
        });
      }
      openPendingChoose(state, { sourceId, chooser: "corp", options });
      return { ok: true };
    }

    case "install_ice_inward": {
      if (!state.run || source?.type !== "ice") return { ok: true };
      const iceId = action.cardId;
      if (!iceId || !state.corp.hand.includes(iceId)) return { ok: true };
      if (iceInstallCapRefuses(state, state.cards[iceId])) return { ok: true };
      const serverId = state.run.attackedServerId;
      const server = state.servers[serverId];
      const pos = server.ice.indexOf(sourceId);
      if (pos < 0) {
        log(state, `Bloom — source not on attacked server.`);
        return { ok: true };
      }
      state.corp.hand = state.corp.hand.filter((id) => id !== iceId);
      const card = state.cards[iceId]!;
      server.ice.splice(pos + 1, 0, iceId);
      card.zone = `server:${serverId}:ice`;
      card.rezzed = false;
      card.faceup = false;
      card.advancementCounters = card.advancementCounters ?? 0;
      log(
        state,
        `Bloom — install ${card.title} inward of ${source.title} (ignore costs).`,
      );
      return { ok: true };
    }
    default:
      return null;
  }
}
