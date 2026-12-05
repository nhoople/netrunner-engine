/**
 * Primitive kinds for Corp installs from HQ. The kind registry
 * (`applyCoreKinds`) dispatches here.
 */
import { getCardDef } from "../../cards/load.js";
import { installRunnerCardEffect } from "./runnerInstallFromGripKinds.js";
import {
  type EffectCtx,
  type EvalResult,
  evalEffect,
  applyPrimitive,
} from "../eval.js";
import { museZoneCards } from "./installChoices.js";
import { type Primitive } from "../ir/primitive.js";
import { fx } from "../ir/fx.js";
import { subtractRunnerCreditPool } from "../../state/keywordsAndCredits/runnerCredits.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { shuffleRunnerStack } from "./runnerInstall.js";
import { noteSearchConditionalAbilities } from "../searchAndDeck/searchAndArrange.js";
import { trashCard, controllerOf } from "../../state/hostingAndTrash/trash.js";
import {
  applyInstallCorpCard,
  corpCanInstallByAbility,
  installFoundCorpCard,
} from "./corpAbilityInstall.js";
import { returnRdLookedToDeckTop } from "../searchAndDeck/searchAndArrange.js";
import { shuffleInPlace } from "../../state/rng.js";
import { applyRunnerHandAndDeckTrashKinds } from "../hostingAndTrash/runnerHandAndDeckTrashKinds.js";

export function applyCorpInstallFromHqKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    // Installs from HQ go through `install_corp_card` and the install
    // procedure (CR 8.5.16): the Corp picks the card and its destination
    // (CR 1.15.2, 8.5.2a). These old kinds need the game to fill a field.
    case "install_any_number_from_hq_ignore_costs":
      // Successful Field Test: "install any number of cards from HQ,
      // ignoring all costs."
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          ignoreAllCosts: true,
          count: state.corp.hand.length,
        }),
      );

    case "may_install_from_hq_ignore_costs":
      // Vaporframe Fabricator's paid ability; Synapse Global: "you may
      // reveal and install 1 card from HQ, ignoring all costs". Synapse is
      // the one identity with this kind; the reveal becomes a card field in
      // paired cut B.
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          ignoreAllCosts: true,
          ...(source?.type === "identity" ? { reveal: true } : {}),
        }),
      );

    case "may_install_from_hq_ignore_costs_exclude_source_server": {
      // Vaporframe Fabricator, trashed: "You cannot install that card in
      // the root of this server." Ice protecting it is allowed.
      const here = state.turn.onTrashSourceServerId;
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          ignoreAllCosts: true,
          ...(here ? { excludeRootOfServerId: here } : {}),
        }),
      );
    }

    case "may_install_from_hq_on_other_remote_ignore_costs": {
      // A Teia: "you may install 1 card from HQ in the root of or
      // protecting another remote server, ignoring all costs. You cannot
      // score the second card this turn."
      const first = state.turn.triggerRemoteInstallServerId;
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          ignoreAllCosts: true,
          serverKind: "remote",
          ...(first ? { excludeServerId: first } : {}),
          ...(action.cannotScoreInstalledCardThisTurn
            ? { cannotScoreThisTurn: true }
            : {}),
        }),
      );
    }

    case "install_from_hq_new_remote":
      // New Construction: "you may install 1 card from HQ in the root of a
      // new server. If there are 5 or more hosted advancement counters, rez
      // that card, ignoring all costs."
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          newRemote: true,
          inRoot: true,
          ...((source?.advancementCounters ?? 0) >= 5
            ? { rez: true, rezIgnoringAllCosts: true }
            : {}),
        }),
      );

    case "install_caissa_from_zone_ignore_costs": {
      // Pawn: "install 1 other Caïssa program from your grip or heap,
      // ignoring all costs".
      const cardId = action.cardId;
      const from = state.runner.hand.includes(cardId)
        ? "grip"
        : state.runner.discardPile.includes(cardId)
          ? "heap"
          : null;
      if (!from || state.cards[cardId]?.type !== "program") {
        return { ok: true };
      }
      return evalEffect(
        ctx,
        installRunnerCardEffect(cardId, { from, ignoreCosts: "all" }),
      );
    }

    case "install_corp_card": {
      return applyInstallCorpCard(ctx, action, evalEffect);
    }

    case "install_from_runner_score": {
      // IP Enforcement: "Install 1 agenda from the Runner's score area with
      // a printed agenda point value equal to X. If the Runner is still
      // tagged, place 1 advancement counter on that agenda." The install
      // is the Corp install procedure (CR 8.5.16): any remote, new or not,
      // with the agenda or asset already in its root trashed.
      const x = state.turn.ipEnforcementTagsRemoved ?? 0;
      const install = {
        kind: "install_corp_card" as const,
        required: true,
        advancementsIfRunnerTagged: 1,
      };
      const candidates = state.runner.scoreArea.filter((id) => {
        const c = state.cards[id];
        return (
          c?.type === "agenda" &&
          // "Printed agenda point value" (CR 1.2.1).
          ((c.defId ? getCardDef(c.defId).agendaPoints : c.agendaPoints) ??
            0) === x &&
          corpCanInstallByAbility(state, id, install)
        );
      });
      if (candidates.length === 0) {
        log(
          state,
          `IP Enforcement — no agenda in the Runner's score area with ${x} printed agenda point(s) can be installed.`,
        );
        return { ok: true };
      }
      if (candidates.length === 1) {
        return evalEffect(ctx, fx.do({ ...install, cardId: candidates[0]! }));
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: candidates.map((cardId) => ({
          id: `install-from-runner-score:${cardId}`,
          label: `Install ${state.cards[cardId]!.title}`,
          effect: fx.do({ ...install, cardId }),
        })),
        logLine: `IP Enforcement — install an agenda with ${x} printed agenda point(s) from the Runner's score area.`,
      });
      return { ok: true };
    }

    case "install_picked": {
      // Muse: "If that program is a trojan, install it on a piece of ice.
      // Otherwise, install it on this program." The stack is shuffled once
      // the search is complete, before the install (CR 8.7.3).
      // A search-triggered ability (Personality Profiles) resolves once the
      // stack is shuffled (CR 8.7.5).
      if (action.from === "stack") {
        shuffleRunnerStack(state);
        noteSearchConditionalAbilities(state);
      }
      const card = state.cards[action.cardId];
      if (!card || !museZoneCards(state, action.from).includes(action.cardId)) {
        log(state, `Muse — the Runner finds nothing.`);
        return { ok: true };
      }
      if ((card.subtypes ?? []).includes("trojan")) {
        return evalEffect(
          ctx,
          installRunnerCardEffect(action.cardId, {
            from: action.from,
            onIce: true,
          }),
        );
      }
      return applyPrimitive(ctx, {
        kind: "install_on_daemon",
        cardId: action.cardId,
        from: action.from,
      });
    }

    case "install_resolve": {
      const cardId = action.cardId;
      const lookedIds = action.lookedIds ?? [];
      const discount = action.discount ?? 5;
      const card = state.cards[cardId];
      if (!card || !state.runner.deck.includes(cardId)) {
        log(state, `Frantic Coding — program not in looked cards.`);
        return applyRunnerHandAndDeckTrashKinds(ctx, {
          kind: "trash_frantic_coding_looked",
          lookedIds,
        });
      }
      const cost = Math.max(0, (card.installCost ?? 0) - discount);
      if (state.runner.credits < cost) {
        log(state, `Frantic Coding — cannot afford ${card.title}.`);
        return applyRunnerHandAndDeckTrashKinds(ctx, {
          kind: "trash_frantic_coding_looked",
          lookedIds,
        });
      }
      subtractRunnerCreditPool(state, cost);
      state.runner.deck = state.runner.deck.filter((id) => id !== cardId);
      state.runner.installed.push(cardId);
      card.zone = "runner:installed";
      card.faceup = true;
      log(state, `Frantic Coding — install ${card.title} for ${cost}¢.`);
      const rest = lookedIds.filter((id) => id !== cardId);
      for (const id of rest) {
        if (!state.runner.deck.includes(id)) continue;
        state.runner.deck = state.runner.deck.filter((x) => x !== id);
        trashCard(state, id, { by: controllerOf(state, sourceId) });
      }
      if (rest.length > 0) {
        log(
          state,
          `Frantic Coding — trash ${rest.length} other looked card(s).`,
        );
      }
      return { ok: true };
    }

    case "install_remote": {
      // Psychokinesis: "you may install 1 of those cards in a remote
      // server." The looked-at cards go back on top of R&D in their order,
      // and the card is installed from R&D through the install procedure
      // (CR 8.5.16), in the root of any remote server, new or not.
      const cardId = action.cardId;
      if (!cardId || !state.turn.rdLookedCards.includes(cardId)) {
        log(state, `Psychokinesis — card not in looked set.`);
        return { ok: true };
      }
      returnRdLookedToDeckTop(state);
      return evalEffect(
        ctx,
        fx.do({
          kind: "install_corp_card",
          cardId,
          serverKind: "remote",
          inRoot: true,
        }),
      );
    }

    case "win_remote_enforcement": {
      // Remote Enforcement: "you may search R&D for a piece of ice,
      // install it protecting a remote server (paying its install cost),
      // and rez it, ignoring its rez cost, then shuffle R&D." The Corp
      // finds only ice it can install there (CR 8.7.2b); the install and
      // rez are the install procedure's (CR 8.5.15, 8.5.16).
      const install = {
        serverKind: "remote",
        rez: true,
        required: true,
        ifNotInstalled: "shuffle_into_rd",
      } as const;
      const ice = state.corp.deck.filter(
        (id) =>
          state.cards[id]?.type === "ice" &&
          corpCanInstallByAbility(state, id, install),
      );
      if (action.cardId !== undefined) {
        if (!ice.includes(action.cardId)) {
          // "You may search": the Corp found nothing (CR 8.7.2e).
          log(state, `Remote Enforcement — the Corp finds nothing.`);
          shuffleInPlace(state, state.corp.deck);
          return { ok: true };
        }
        return evalEffect(
          ctx,
          installFoundCorpCard(ctx, action.cardId, install, { reveal: false }),
        );
      }
      // A search: asked even when no ice matches, and the Corp may find
      // nothing; what is on offer and how much is hidden from the Runner
      // (CR 8.7.2e, 10.2.2b).
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          ...ice.map((id) => ({
            id: `re:${id}`,
            label: `Install and rez ${state.cards[id]!.title} protecting a remote`,
            effect: fx.do({ kind: "win_remote_enforcement", cardId: id }),
          })),
          {
            id: "re-none",
            label: "Find nothing",
            effect: fx.do({ kind: "win_remote_enforcement", cardId: "" }),
          },
        ],
        hiddenFromOpponent: true,
        optionCountHidden: true,
      });
      return { ok: true };
    }

    default:
      return null;
  }
}
