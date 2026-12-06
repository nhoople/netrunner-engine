/**
 * Primitive kinds for Corp installs from Archives and R&D. The kind registry
 * (`applyCoreKinds`) dispatches here.
 */
import { iceInstallCapRefuses } from "../../state/cardFlags/staticFlags.js";
import { revealCards, lookAtCards } from "../../state/visibility/reveal.js";
import {
  type EffectCtx,
  type EvalResult,
  serverHostingCard,
  evalEffect,
  applyPrimitive,
} from "../eval.js";
import { returnRdLookedToDeckTop } from "../searchAndDeck/searchAndArrange.js";
import { type Primitive } from "../ir/primitive.js";
import { fx } from "../ir/fx.js";
import { CR } from "../../timing/labels.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { random } from "../../state/rng.js";
import { trashCard } from "../../state/hostingAndTrash/trash.js";
import {
  chooseCorpCardToInstall,
  corpCanInstallByAbility,
  corpInstallableIds,
  installFoundCorpCard,
} from "./corpAbilityInstall.js";
import type { ServerId } from "../../state/types/servers.js";

/** Accelerated Beta Test: "install and rez them, ignoring all costs." */
const ABT_INSTALL: Partial<Extract<Primitive, { kind: "install_corp_card" }>> =
  {
    cardTypes: ["ice"],
    ignoreAllCosts: true,
    rez: true,
    rezIgnoringAllCosts: true,
    required: true,
  };

export function applyCorpInstallFromArchivesAndRdKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "install_rez_rd_looked_card_ignore_costs": {
      const cardId = action.cardId;
      const card = state.cards[cardId];
      if (!card || !state.turn.rdLookedCards.includes(cardId)) {
        log(state, `Install looked R&D card — not in look zone.`);
        returnRdLookedToDeckTop(state);
        return { ok: true };
      }
      if (iceInstallCapRefuses(state, card)) {
        returnRdLookedToDeckTop(state);
        return { ok: true };
      }
      if (action.rez === false) {
        // Architect: "You may install 1 of those cards, ignoring the install
        // cost." The looked-at cards go back on top of R&D in their order,
        // and the card is installed from R&D through the install procedure
        // (CR 8.5.16): any destination, not rezzed (CR 8.5.2, 1.16.5a).
        returnRdLookedToDeckTop(state);
        return evalEffect(ctx, {
          op: "do",
          action: {
            kind: "install_corp_card",
            cardId,
            ignoreInstallCost: true,
          },
        });
      }
      // Architect Deployment Test: "You may install and rez 1 of those
      // cards, ignoring all costs." The looked-at cards go back on top of
      // R&D in their order, and the card is installed from R&D and rezzed
      // through the install procedure (CR 8.5.15, 8.5.16): any
      // destination. An agenda cannot be rezzed and is revealed instead
      // (CR 8.5.13d).
      returnRdLookedToDeckTop(state);
      return evalEffect(ctx, {
        op: "do",
        action: {
          kind: "install_corp_card",
          cardId,
          ignoreAllCosts: true,
          rez: true,
          rezIgnoringAllCosts: true,
          required: true,
        },
      });
    }

    case "install_rd_looked_card_paying_costs": {
      // Epiphany Analytica, Poétrï Luxury Brands: "You may install 1 of
      // those cards." The looked-at cards never left R&D: they go back on
      // top in their order, and the chosen one is installed from R&D through
      // the install procedure, paying its cost once (CR 8.5.16). It never
      // passes through HQ (CR 1.21.6, 10.2.2a).
      const cardId = action.cardId;
      if (!state.turn.rdLookedCards.includes(cardId)) {
        log(state, `Install looked R&D card — not in look zone.`);
        returnRdLookedToDeckTop(state);
        return { ok: true };
      }
      returnRdLookedToDeckTop(state);
      return evalEffect(
        { state, sourceId },
        { op: "do", action: { kind: "install_corp_card", cardId } },
      );
    }

    case "install_from_hq_or_archives": {
      // The Corp picks the card (CR 1.15.2), then its destination
      // (CR 8.5.16b). The install cost is paid unless the text ignores it.
      const candidates = corpInstallableIds(
        state,
        ["hq", "archives"],
        (id) => !(action.excludeAgenda && state.cards[id]?.type === "agenda"),
      );
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCorpCardToInstall({
            candidates,
            from: ["hq", "archives"],
            required: action.required,
            resume: { ...action },
          }),
        );
      }
      const cardId = action.cardIds.find((id) => candidates.includes(id));
      if (!cardId) {
        log(state, `Install from HQ or Archives — the Corp installs nothing.`);
        return { ok: true };
      }
      const here = action.excludeSourceServer
        ? serverHostingCard(state, sourceId)?.id
        : undefined;
      return evalEffect(ctx, {
        op: "do",
        action: {
          kind: "install_corp_card",
          cardId,
          ...(action.ignoreInstallCost ? { ignoreInstallCost: true } : {}),
          ...(here ? { excludeServerId: here } : {}),
        },
      });
    }

    case "may_install_facedown_from_archives": {
      // Printed (Hybrid Release): "you may install 1 facedown card from
      // Archives." The Corp picks the card and its destination.
      const candidates = corpInstallableIds(
        state,
        ["archives"],
        (id) => !state.cards[id]?.faceup,
      );
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCorpCardToInstall({
            candidates,
            from: ["archives"],
            resume: { ...action },
          }),
        );
      }
      const cardId = action.cardIds.find((id) => candidates.includes(id));
      if (!cardId) {
        log(
          state,
          `Install facedown from Archives — the Corp installs nothing.`,
        );
        return { ok: true };
      }
      return evalEffect(ctx, {
        op: "do",
        action: { kind: "install_corp_card", cardId },
      });
    }

    case "install_and_rez_ice_from_archives": {
      // Reanimation Protocol: "Install and rez 1 piece of ice from
      // Archives, paying a total of 10 less. If you rezzed a piece of
      // non-liability ice this way, take 1 bad publicity." Through the
      // install procedure, the Corp dividing the 10 (CR 1.16.2f, 8.5.15).
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          from: ["archives"],
          cardTypes: ["ice"],
          required: true,
          rez: true,
          rezPaying: true,
          totalLess: Math.max(0, action.totalDiscount ?? 0),
          ...(action.badPublicityIfNotSubtype
            ? {
                badPublicityIfRezzedNotSubtype: action.badPublicityIfNotSubtype,
              }
            : {}),
        }),
      );
    }

    case "install_and_rez_from_archives_free": {
      // Printed (Trust Operation): "Install and rez 1 card from Archives,
      // ignoring all costs." The Corp picks the card and its destination.
      const candidates = corpInstallableIds(state, ["archives"]);
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCorpCardToInstall({
            candidates,
            from: ["archives"],
            required: true,
            resume: { kind: "install_and_rez_from_archives_free" },
          }),
        );
      }
      const cardId = action.cardIds.find((id) => candidates.includes(id));
      if (!cardId) {
        log(state, `Install+rez from Archives — none available.`);
        return { ok: true };
      }
      return evalEffect(ctx, {
        op: "do",
        action: {
          kind: "install_corp_card",
          cardId,
          ignoreInstallCost: true,
          rez: true,
          // "Ignoring all costs": additional costs too (CR 1.16.5c).
          rezIgnoringAllCosts: true,
        },
      });
    }

    case "accelerated_beta_test": {
      // "You may look at the top 3 cards of R&D. If any of those cards are
      // ice, you may install and rez them, ignoring all costs. Trash the
      // rest of the cards you looked at." The looked-at cards stay on top
      // of R&D while the Corp installs; each ice is installed and rezzed
      // through the install procedure before the next (CR 8.5.15a,
      // 8.5.16), then the cards still on top are trashed.
      const n = action.n ?? 3;
      // "You may look": the Corp may decline, and then nothing is looked
      // at or trashed (CR 9.6.9c, 1.2.1).
      if (!action.look) {
        openPendingChoose(state, {
          sourceId,
          chooser: "corp",
          options: [
            {
              id: "abt-look",
              label: `Look at the top ${n} cards of R&D`,
              effect: fx.do({ kind: "accelerated_beta_test", n, look: true }),
            },
            {
              id: "abt-decline",
              label: "Decline",
              effect: fx.do({ kind: "gain_credits", side: "corp", amount: 0 }),
            },
          ],
          logLine: `${source?.title ?? "Accelerated Beta Test"} — the Corp may look at the top ${n} cards of R&D.`,
        });
        return { ok: true };
      }
      const looked = state.corp.deck.slice(0, n);
      lookAtCards(state, looked, sourceId);
      return applyPrimitive(ctx, {
        kind: "accelerated_beta_test_continue",
        lookedIds: looked,
        rdShuffles: state.rdShuffles ?? 0,
      });
    }

    case "accelerated_beta_test_continue": {
      const title = source?.title ?? "Accelerated Beta Test";
      // R&D was shuffled meanwhile (The Foundry's search): the cards looked
      // at are new objects, so none of them is installed or trashed
      // (CR 1.12.3 and its example).
      if ((state.rdShuffles ?? 0) !== (action.rdShuffles ?? 0)) {
        log(
          state,
          `${title} — R&D was shuffled, so the cards looked at are new objects (CR ${CR.objectMoveLocation.number}).`,
        );
        return { ok: true };
      }
      // The looked-at cards still on top of R&D: not installed yet. The
      // Corp is asked once about each of them in order, ice or not, so the
      // Runner sees as many choices whatever the cards are; each choice
      // shows them one hidden option (CR 10.2.2a). Only an ice it can
      // install is offered to install (CR 8.5.15a, 8.5.16).
      const left = (action.lookedIds ?? []).filter((id) =>
        state.corp.deck.includes(id),
      );
      const asked = action.askedIds ?? [];
      const nextId = left.find((id) => !asked.includes(id));
      if (!nextId) {
        for (const id of left) trashCard(state, id, { by: "corp" });
        if (left.length > 0) {
          log(state, `${title} — trash the rest of the cards looked at.`);
        }
        return { ok: true };
      }
      const next = fx.do({
        kind: "accelerated_beta_test_continue",
        lookedIds: action.lookedIds,
        askedIds: [...asked, nextId],
        rdShuffles: action.rdShuffles ?? 0,
      });
      const name = state.cards[nextId]!.title;
      const installable =
        state.cards[nextId]?.type === "ice" &&
        corpCanInstallByAbility(state, nextId, ABT_INSTALL);
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        hiddenFromOpponent: true,
        optionCountHidden: true,
        prompt: `${title}: install and rez the looked-at card if it is ice.`,
        options: installable
          ? [
              {
                id: `abt-install:${nextId}`,
                label: `Install and rez ${name}`,
                effect: {
                  op: "seq",
                  effects: [
                    fx.do({
                      kind: "install_corp_card",
                      cardId: nextId,
                      ...ABT_INSTALL,
                    }),
                    next,
                  ],
                },
              },
              {
                id: `abt-skip:${nextId}`,
                label: `Do not install ${name}`,
                effect: next,
              },
            ]
          : [
              {
                id: `abt-skip:${nextId}`,
                label: `Continue (${name} cannot be installed)`,
                effect: next,
              },
            ],
        logLine: `${title} — the Corp may install and rez a looked-at card if it is ice.`,
      });
      return { ok: true };
    }

    case "install_and_rez_x_advertisements_from_hq_or_archives": {
      // Ad Blitz: "Install and rez (paying all costs) X advertisements
      // from Archives and/or HQ, if able." One at a time, each through the
      // install procedure. "If able": only an advertisement the Corp can
      // then pay to rez is offered (CR 8.5.13d.ex2, 8.5.15).
      const x = state.turn.lastPlayCostX ?? 0;
      if (x <= 0) {
        log(state, `Ad Blitz — nothing to install (X=${x}).`);
        return { ok: true };
      }
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          from: ["hq", "archives"],
          cardTypes: ["asset", "upgrade", "ice"],
          subtype: "advertisement",
          count: x,
          required: true,
          rez: true,
          rezPaying: true,
          rezIfAble: true,
        }),
      );
    }

    case "install_ice_hq_or_archives_any_position_ignore_costs": {
      // Timely Public Release: "Install 1 piece of ice from HQ or Archives
      // in any position protecting a server, ignoring all costs." The Corp
      // picks the ice, the server and the position (CR 8.5.16b).
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          from: ["hq", "archives"],
          cardTypes: ["ice"],
          anyPosition: true,
          ignoreAllCosts: true,
          required: true,
        }),
      );
    }

    case "mutate_record_trashed_ice": {
      const iceId = (action as { iceId: string }).iceId;
      const serverId = Object.entries(state.servers).find(([, s]) =>
        s.ice.includes(iceId),
      )?.[0] as ServerId;
      const index = state.servers[serverId].ice.indexOf(iceId);
      state.turn.mutateTrashedIce = { iceId, serverId, index };
      trashCard(state, iceId, { by: "corp", cause: "cost" });
      log(
        state,
        `Mutate — trashed ${state.cards[iceId]!.title} as additional cost.`,
      );
      return { ok: true };
    }
    case "resolve_mutate_operation": {
      const slot = state.turn.mutateTrashedIce;
      if (!slot) {
        return {
          ok: false,
          error: "Mutate additional cost not paid.",
          cites: [],
        };
      }
      const revealed: string[] = [];
      let found: string | null = null;
      while (state.corp.deck.length > 0) {
        const id = state.corp.deck.shift()!; // reveal from the top (index 0)
        revealed.push(id);
        state.cards[id]!.faceup = true;
        if (state.cards[id]!.type === "ice") {
          found = id;
          break;
        }
      }
      revealCards(state, revealed, sourceId);
      const shuffleRd = () => {
        for (const id of state.corp.deck) {
          state.cards[id]!.faceup = false;
        }
        for (let i = state.corp.deck.length - 1; i > 0; i--) {
          const j = Math.floor(random(state) * (i + 1));
          [state.corp.deck[i], state.corp.deck[j]] = [
            state.corp.deck[j]!,
            state.corp.deck[i]!,
          ];
        }
      };
      if (!found) {
        // Printed: shuffle R&D after revealing (CR 1.2.1).
        state.corp.deck.unshift(...revealed);
        shuffleRd();
        log(state, `Mutate — no ice revealed; shuffle R&D.`);
        return { ok: true };
      }
      // Printed: "Install and rez that ice in the same position as the
      // ice that was trashed, ignoring all costs. Shuffle R&D." The other
      // revealed cards go back, and the found ice is set aside while R&D
      // is shuffled; then the install procedure installs and rezzes it
      // (CR 8.5.15, 8.5.16). A server that no longer exists cannot take it.
      const rest = revealed.filter((x) => x !== found);
      for (const id of rest) state.cards[id]!.faceup = false;
      state.corp.deck.unshift(...rest);
      state.turn.mutateTrashedIce = undefined;
      const server = state.servers[slot.serverId];
      const at = server ? Math.min(slot.index, server.ice.length) : 0;
      log(
        state,
        `Mutate — install and rez ${state.cards[found]!.title} in the trashed ice's position; shuffle R&D.`,
      );
      return evalEffect(
        ctx,
        installFoundCorpCard(
          ctx,
          found,
          {
            onlyServerId: slot.serverId,
            icePosition: at,
            ignoreAllCosts: true,
            rez: true,
            rezIgnoringAllCosts: true,
            required: true,
            ifNotInstalled: "shuffle_into_rd",
          },
          { reveal: false },
        ),
      );
    }
    default:
      return null;
  }
}

export function applyCorpInstallFromArchivesAndRdKindsWhenSourceExists(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  if (!source) return null;
  switch (action.kind) {
    default:
      return null;
  }
}
