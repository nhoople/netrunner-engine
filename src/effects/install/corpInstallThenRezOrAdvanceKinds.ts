/**
 * Primitive kinds for Corp installs that rez the card or place advancements on
 * it, and agenda installs. The kind registry (`applyCoreKinds`) dispatches
 * here.
 */
import { createRemoteServer } from "../../state/install/installCorp.js";
import { moveCard } from "../../state/zones.js";
import { iceInstallCapRefuses } from "../../state/cardFlags/staticFlags.js";
import { revealCards } from "../../state/visibility/reveal.js";
import {
  type EffectCtx,
  type EvalResult,
  evalEffect,
  fireOnInstall,
  fireHostRezStateTriggers,
  fireOnRez,
} from "../eval.js";
import { offerInstallRezSplit } from "./installChoices.js";
import { type Primitive } from "../ir/primitive.js";
import { fx } from "../ir/fx.js";
import {
  corpInstallCost,
  installAndRezPaid,
  payInstallCost,
} from "../../state/keywordsAndCredits/costs.js";
import { creditsAvailableForInstall } from "../../state/keywordsAndCredits/runnerCredits.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { noteInstalledThisTurn } from "../../state/install/programHardwareInstall.js";
import {
  chooseCorpCardToInstall,
  corpInstallableIds,
} from "./corpAbilityInstall.js";
import type { ServerId } from "../../state/types/servers.js";

function serverIdForInstalledCorpCard(
  state: EffectCtx["state"],
  cardId: string,
): ServerId | null {
  for (const [sid, server] of Object.entries(state.servers)) {
    if (server.root.includes(cardId) || server.ice.includes(cardId)) {
      return sid as ServerId;
    }
  }
  return null;
}

export function applyCorpInstallThenRezOrAdvanceKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "may_install_rez_bioroid_inward": {
      if (!state.run || source.type !== "ice") {
        log(state, `Howler — not during encounter of ice.`);
        return { ok: true };
      }
      const candidates = [...state.corp.hand, ...state.corp.discardPile].filter(
        (id) => {
          const c = state.cards[id];
          return (
            c && c.type === "ice" && (c.subtypes ?? []).includes("bioroid")
          );
        },
      );
      if (candidates.length === 0) {
        log(state, `Howler — no bioroid ice in HQ/Archives.`);
        return { ok: true };
      }
      const serverId = state.run.attackedServerId;
      const server = state.servers[serverId];
      const pos = server.ice.indexOf(sourceId);
      if (pos < 0) {
        log(state, `Howler — source not protecting attacked server.`);
        return { ok: true };
      }
      // "You may install and rez": the Corp may decline, even with one
      // candidate (CR 9.6.9).
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          ...candidates.map((id) => ({
            id: `howler:${id}`,
            label: `Install and rez ${state.cards[id]!.title}`,
            effect: {
              op: "do" as const,
              action: {
                kind: "install_rez_chosen" as const,
                cardId: id,
              },
            },
          })),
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
        logLine: `Howler — choose a bioroid ice to install and rez.`,
      });
      return { ok: true };
    }

    case "install_rez_chosen": {
      if (!state.run || source.type !== "ice") return { ok: true };
      const id = action.cardId;
      const card = state.cards[id];
      if (!card) return { ok: true };
      const serverId = state.run.attackedServerId;
      const server = state.servers[serverId];
      const pos = server.ice.indexOf(sourceId);
      if (pos < 0) return { ok: true };
      if (iceInstallCapRefuses(state, card)) return { ok: true };
      const fromHq = state.corp.hand.includes(id);
      if (fromHq) {
        state.corp.hand = state.corp.hand.filter((cid) => cid !== id);
      } else {
        state.corp.discardPile = state.corp.discardPile.filter(
          (cid) => cid !== id,
        );
      }
      server.ice.splice(pos + 1, 0, id);
      card.zone = `server:${serverId}:ice`;
      card.rezzed = true;
      card.faceup = true;
      card.advancementCounters = card.advancementCounters ?? 0;
      state.run.howlerId = sourceId;
      state.run.howlerInstalledIceId = id;
      log(
        state,
        `Install and rez ${card.title} inward of ${source.title} on ${serverId}, ignoring all costs (CR 1.16.5c).`,
      );
      return { ok: true };
    }

    case "install_and_rez_asset_or_upgrade_free": {
      // Printed (License Acquisition): "you may install and rez 1 asset
      // or upgrade from HQ or Archives, ignoring all costs." The Corp
      // picks the card and its destination.
      const candidates = corpInstallableIds(state, ["hq", "archives"], (id) => {
        const t = state.cards[id]?.type;
        return t === "asset" || t === "upgrade";
      });
      const named =
        action.cardIds ?? (action.cardId ? [action.cardId] : undefined);
      if (!named) {
        if (candidates.length === 0) {
          log(state, `Install+rez asset/upgrade — none in HQ/Archives.`);
          return { ok: true };
        }
        return evalEffect(
          ctx,
          chooseCorpCardToInstall({
            candidates,
            resume: { kind: "install_and_rez_asset_or_upgrade_free" },
          }),
        );
      }
      const cardId = named.find((id) => candidates.includes(id));
      if (!cardId) {
        log(state, `Install+rez asset/upgrade — the Corp installs nothing.`);
        return { ok: true };
      }
      return evalEffect(ctx, {
        op: "do",
        action: {
          kind: "install_corp_card",
          cardId,
          ignoreInstallCost: true,
          rez: true,
        },
      });
    }

    case "may_install_and_rez_from_hq": {
      const discount = Math.max(0, action.totalDiscount ?? 0);
      const eligible = state.corp.hand.filter((id) => {
        const t = state.cards[id]?.type;
        return (
          t === "agenda" || t === "asset" || t === "ice" || t === "upgrade"
        );
      });
      if (eligible.length === 0) {
        log(state, `Install and rez from HQ — no eligible cards.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "decline-eminent-hq",
            label: "Decline",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "corp", amount: 0 },
            },
          },
          ...eligible.map((id) => {
            const c = state.cards[id]!;
            const install = corpInstallCost(c, 0);
            const rez = c.type === "agenda" ? 0 : (c.rezCost ?? 0);
            const installOff = Math.min(discount, install);
            const total = installAndRezPaid(
              install,
              rez,
              installOff,
              discount - installOff,
            );
            return {
              id: `eminent-hq:${id}`,
              label: `Install${c.type === "agenda" ? "" : " and rez"} ${c.title} (≤${total}¢ after ${discount}¢ discount)`,
              effect: {
                op: "do" as const,
                action: {
                  kind: "install_and_rez_hq_card_with_discount" as const,
                  cardId: id,
                  totalDiscount: discount,
                },
              },
            };
          }),
        ],
        logLine: `May install and rez 1 card from HQ paying ${discount}¢ less total.`,
      });
      return { ok: true };
    }

    case "install_and_rez_hq_card_with_discount": {
      const cardId = action.cardId;
      const card = state.cards[cardId];
      if (!card || !state.corp.hand.includes(cardId)) {
        log(state, `Install+rez from HQ — card not in HQ.`);
        return { ok: true };
      }
      const discount = Math.max(0, action.totalDiscount ?? 0);
      const installCost = corpInstallCost(card, 0);
      const rezCost = card.type === "agenda" ? 0 : (card.rezCost ?? 0);
      const split = offerInstallRezSplit(
        state,
        sourceId,
        discount,
        installCost,
        rezCost,
        action.installDiscount,
        (installDiscount) => ({
          op: "do",
          action: {
            kind: "install_and_rez_hq_card_with_discount",
            cardId,
            totalDiscount: discount,
            installDiscount,
          },
        }),
      );
      if (split.offered) return { ok: true };
      const isAgenda = card.type === "agenda";
      const canRez = !isAgenda;
      const fullTotal = split.pay;
      const installOnly = Math.max(
        0,
        installCost - (action.installDiscount ?? 0),
      );
      const credits = creditsAvailableForInstall(state, "corp");
      const doRez = canRez && credits >= fullTotal;
      const pay = doRez ? fullTotal : installOnly;
      if (credits < pay) {
        log(
          state,
          `Install from HQ — cannot afford ${pay}¢ for ${card.title}.`,
        );
        return { ok: true };
      }
      payInstallCost(state, "corp", pay);
      const sid = createRemoteServer(state).id;
      moveCard(
        state,
        cardId,
        card.type === "ice" ? `server:${sid}:ice` : `server:${sid}:root`,
      );
      if (doRez) {
        card.rezzed = true;
        card.faceup = true;
      } else {
        // Shown to both players, and still facedown (CR 1.21.3a).
        card.rezzed = false;
        card.faceup = false;
        revealCards(state, [cardId], sourceId);
      }
      if (card.type === "agenda" || card.type === "asset") {
        card.advancementCounters = card.advancementCounters ?? 0;
      }
      if (doRez && (card.hostedCreditsOnInstall ?? 0) > 0) {
        card.hostedCredits = card.hostedCreditsOnInstall;
      }
      if (doRez && (card.recurringCreditsMax ?? 0) > 0) {
        card.recurringCredits = card.recurringCreditsMax;
      }
      state.turn.lastInstalledFromEffectId = cardId;
      noteInstalledThisTurn(state, cardId);
      state.turn.corpInstalledFromHqThisTurn = true;
      log(
        state,
        doRez
          ? `Install and rez ${card.title} on ${sid} for ${pay}¢ (${discount}¢ discount).`
          : `Install ${card.title} unrezzed (revealed) on ${sid} for ${pay}¢ (${discount}¢ discount; cannot rez).`,
      );
      fireOnInstall(state, cardId);
      if (doRez) fireOnRez(state, cardId);
      if (doRez && card.type === "ice") {
        fireHostRezStateTriggers(state, cardId, "rez");
      }
      return { ok: true };
    }

    case "install_asa_non_agenda_same_server": {
      const lastId = state.turn.installedThisTurn.at(-1);
      if (!lastId) {
        log(state, `Asa Group — no install to match.`);
        return { ok: true };
      }
      const serverId = serverIdForInstalledCorpCard(state, lastId);
      if (!serverId) {
        log(state, `Asa Group — last install has no server.`);
        return { ok: true };
      }
      // "You may install 1 non-agenda card from HQ in the root of or
      // protecting the same server" (CR 8.5.2a, 8.5.16).
      return evalEffect(ctx, {
        op: "do",
        action: {
          kind: "install_corp_card",
          cardTypes: ["asset", "ice", "upgrade"],
          onlyServerId: serverId,
          // The Corp already chose to (the ability's "may").
          required: true,
        },
      });
    }

    case "may_install_drawn_agenda": {
      const agendaId = action.cardId;
      const setAside =
        state.pendingDrawSetAside?.cardIds.includes(agendaId) ?? false;
      if (
        !state.corp.hand.includes(agendaId) &&
        !setAside &&
        state.corp.deck.includes(agendaId)
      ) {
        return { ok: true };
      }
      if (!state.cards[agendaId]) return { ok: true };
      const agenda = state.cards[agendaId]!;
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "pd:install",
            label: `Reveal and install ${agenda.title}`,
            effect: fx.do({
              kind: "install_agenda",
              cardId: agendaId,
            }),
          },
          {
            id: "pd:decline",
            label: "Decline",
            effect: fx.do({ kind: "gain_credits", side: "corp", amount: 0 }),
          },
        ],
      });
      return { ok: true };
    }

    case "install_agenda": {
      // Political Dealings: "Whenever you draw an agenda, you may reveal and
      // install it" (CR 1.21.3, 8.5.16). It may still be set aside by the
      // draw (CR 8.4.5).
      const agendaId = action.cardId;
      const result = evalEffect(ctx, {
        op: "do",
        // The Corp already chose to (the ability's "may").
        action: {
          kind: "install_corp_card",
          cardId: agendaId,
          reveal: true,
          required: true,
        },
      });
      if (
        state.pendingDrawSetAside &&
        serverIdForInstalledCorpCard(state, agendaId)
      ) {
        state.pendingDrawSetAside.cardIds =
          state.pendingDrawSetAside.cardIds.filter((id) => id !== agendaId);
      }
      return result;
    }

    default:
      return null;
  }
}

export function applyCorpInstallThenRezOrAdvanceKindsWhenSourceExists(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  if (!source) return null;
  switch (action.kind) {
    case "install_asset_from_hq_rez_discount": {
      const discount = action.discount ?? 2;
      const max = source.maxHostedCards ?? 3;
      const have = source.hostedCardIds?.length ?? 0;
      if (have >= max) {
        log(state, `Worlds Plaza — host capacity full.`);
        return { ok: true };
      }
      const assets = state.corp.hand.filter(
        (id) => state.cards[id]?.type === "asset",
      );
      if (assets.length === 0) {
        log(state, `Worlds Plaza — no asset in HQ.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: assets.map((cardId) => ({
          id: `wp:${cardId}`,
          label: `Install and rez ${state.cards[cardId]!.title} (−${discount}¢)`,
          effect: {
            op: "do" as const,
            action: {
              kind: "resolve_worlds_plaza" as const,
              cardId,
              discount,
            },
          },
        })),
      });
      return { ok: true };
    }

    default:
      return null;
  }
}
