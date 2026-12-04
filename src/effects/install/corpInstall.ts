import { createRemoteServer } from "../../state/install/installCorp.js";
/**
 * Corp basic install from HQ or Archives, paying costs or ignoring them.
 * Card sequences that install and then advance, rez, or lock stay in eval.ts.
 */
import { log } from "../../state/setupAndEnd/createGame.js";
import { fireOnInstall } from "../../state/triggers/cardLifecycleHooks.js";
import { corpInstallCost } from "../../state/keywordsAndCredits/costs.js";
import { noteInstalledThisTurn } from "../../state/install/programHardwareInstall.js";
import { iceInstallCapRefuses } from "../../state/cardFlags/staticFlags.js";
import { cardBecameNewObject } from "../../state/turnAndActions/turn.js";
import type { GameState } from "../../state/types/game.js";
import type { ServerId } from "../../state/types/servers.js";
import { CR } from "../../timing/labels.js";
import { type EffectCtx, type EvalResult } from "../eval.js";
import type { Primitive } from "../ir/primitive.js";
import { fireOnInstallFromNonHq } from "../../state/triggers/miscConditionalHooks.js";

export function corpCardInstallable(type: string): boolean {
  return (
    type === "agenda" ||
    type === "asset" ||
    type === "ice" ||
    type === "upgrade"
  );
}

export function resolveInstallServerId(
  state: GameState,
  serverId: string,
): ServerId | null {
  if (serverId !== "__new_remote__") {
    const sid = serverId as ServerId;
    return state.servers[sid] ? sid : null;
  }
  return createRemoteServer(state).id;
}

export function applyCorpInstallPrimitive(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state } = ctx;

  switch (action.kind) {
    case "install_archives_card_paying": {
      const cardId = action.cardId;
      const card = state.cards[cardId];
      const destId = resolveInstallServerId(state, action.serverId);
      const dest = destId ? state.servers[destId] : null;
      if (!card || !dest) {
        log(state, `Archives install paying — invalid card or server.`);
        return { ok: true };
      }
      if (!state.corp.discardPile.includes(cardId)) {
        log(state, `Archives install paying — card not in Archives.`);
        return { ok: true };
      }
      if (iceInstallCapRefuses(state, card)) return { ok: true };
      const cost = corpInstallCost(
        card,
        card.type === "ice" ? dest.ice.length : 0,
      );
      if (state.corp.credits < cost) {
        return {
          ok: false,
          error: `Insufficient credits to install ${card.title} (${cost}¢).`,
          cites: [CR.corpBasicInstall],
        };
      }
      state.corp.credits -= cost;
      state.corp.discardPile = state.corp.discardPile.filter(
        (id) => id !== cardId,
      );
      if (card.type === "ice") {
        dest.ice.unshift(cardId);
        card.zone = `server:${destId}:ice`;
      } else {
        dest.root.push(cardId);
        card.zone = `server:${destId}:root`;
      }
      card.rezzed = false;
      card.faceup = false;
      if (card.type === "agenda" || card.type === "asset") {
        card.advancementCounters = card.advancementCounters ?? 0;
      }
      noteInstalledThisTurn(state, cardId);
      cardBecameNewObject(state, cardId);
      log(
        state,
        `Install ${card.title} from Archives on ${destId} for ${cost}¢ (unrezzed).`,
      );
      if (card.onInstallFromNonHq) {
        fireOnInstallFromNonHq(state, cardId);
        if (state.pendingChoice) return { ok: true };
      }
      fireOnInstall(state, cardId);
      return { ok: true };
    }
    case "install_archives_card_ignore_costs": {
      const cardId = action.cardId;
      const card = state.cards[cardId];
      const destId = resolveInstallServerId(state, action.serverId);
      const dest = destId ? state.servers[destId] : null;
      if (!card || !dest) {
        log(state, `Archives install — invalid card or server.`);
        return { ok: true };
      }
      if (!state.corp.discardPile.includes(cardId)) {
        log(state, `Archives install — card not in Archives.`);
        return { ok: true };
      }
      if (iceInstallCapRefuses(state, card)) return { ok: true };
      state.corp.discardPile = state.corp.discardPile.filter(
        (id) => id !== cardId,
      );
      if (card.type === "ice") {
        dest.ice.unshift(cardId);
        card.zone = `server:${destId}:ice`;
      } else {
        dest.root.push(cardId);
        card.zone = `server:${destId}:root`;
      }
      card.rezzed = false;
      card.faceup = false;
      if (card.type === "agenda" || card.type === "asset") {
        card.advancementCounters = card.advancementCounters ?? 0;
      }
      noteInstalledThisTurn(state, cardId);
      cardBecameNewObject(state, cardId);
      log(
        state,
        `Install ${card.title} from Archives on ${destId} ignoring costs (unrezzed).`,
      );
      if (card.onInstallFromNonHq) {
        fireOnInstallFromNonHq(state, cardId);
        if (state.pendingChoice) return { ok: true };
      }
      fireOnInstall(state, cardId);
      return { ok: true };
    }
    default:
      return null;
  }
}
