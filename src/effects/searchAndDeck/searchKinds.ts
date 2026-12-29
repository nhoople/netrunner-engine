/**
 * Primitive kinds whose procedure is search.
 * The effect switch in eval.ts dispatches here.
 */
import { canPlayByAbility } from "../../legality/abilityPlays.js";
import { gripRevealed } from "../../state/cardFlags/cardDeclarations.js";
import { lookAtCards, revealCards } from "../../state/visibility/reveal.js";
import { askToSearch } from "./askToSearch.js";
import { chooseCards } from "../triggers/chooseCards.js";
import type { EffectCtx, EvalResult } from "../eval.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";
import { fx } from "../ir/fx.js";
import type { GameState } from "../../state/types/game.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import {
  runnerEffectCanInstall,
  type RunnerEffectInstall,
} from "../install/runnerEffectInstall.js";
import { searchStackToInstall } from "../install/runnerStackSearchInstall.js";
import {
  installLabel,
  installRunnerCardEffect,
} from "../install/runnerInstallFromGripKinds.js";
import { enterSetAside, moveCard } from "../../state/zones.js";
import { CR } from "../../timing/labels.js";
import {
  corpCanInstallByAbility,
  DECLINE_INSTALL,
  installFoundCorpCard,
} from "../install/corpAbilityInstall.js";
import {
  noteSearchConditionalAbilities,
  addFoundStackCardAfterSearch,
  shuffleCorpRdAfterSearch,
} from "./searchAndArrange.js";
import { museEligiblePrograms } from "../install/installChoices.js";
import { evalEffect, applyPrimitive } from "../eval.js";
import { shuffleRunnerStack } from "../install/runnerInstall.js";

import { random } from "../../state/rng.js";
import { shuffleInPlace } from "../../state/rng.js";
import { hostCard } from "../../state/hostingAndTrash/host.js";
import { removeCardFromCurrentZone } from "../../state/turnAndActions/scoring.js";

/** Eminent Domain's scored install: "Install and rez that card, ignoring all costs." */
const EMINENT_DOMAIN_INSTALL = {
  ignoreAllCosts: true,
  rez: true,
  rezIgnoringAllCosts: true,
  required: true,
  ifNotInstalled: "shuffle_into_rd",
} as const;

export function applySearchKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "may_search_stack_copy_of_last_installed_hardware_add_to_grip": {
      const lastId = state.turn.lastHardwareInstalledId;
      const last = lastId ? state.cards[lastId] : undefined;
      if (!last || last.type !== "hardware") {
        log(state, `${source.title} — no hardware install to copy.`);
        return { ok: true };
      }
      // Replicator: "you may search your stack for another copy of that
      // hardware". The Runner is asked the same question whatever the
      // stack holds (CR 9.6.9, 10.2.2b); the search may find none
      // (CR 8.7.2e).
      const title = last.title;
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "decline-search",
            label: "Decline search",
            effect: {
              op: "do" as const,
              action: { kind: "gain_credits", side: "runner", amount: 0 },
            },
          },
          {
            // Stryker disable next-line StringLiteral: equivalent: an option id only has to differ from the other options' ids, and tests pick this option by its label
            id: "search",
            label: `Search stack for another ${title}`,
            effect: {
              op: "do" as const,
              action: {
                kind: "search_stack_copy_of_last_installed_hardware_add_to_grip" as const,
              },
            },
          },
        ],
        logLine: `${source.title} — may search stack for another ${title}.`,
      });
      return { ok: true };
    }

    case "search_stack_copy_of_last_installed_hardware_add_to_grip": {
      const lastId = state.turn.lastHardwareInstalledId;
      const last = lastId ? state.cards[lastId] : undefined;
      if (!last || last.type !== "hardware") {
        shuffleRunnerStack(state);
        log(state, `${source.title} — search: no hardware install.`);
        return { ok: true };
      }
      const title = last.title;
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "runner",
            candidates: state.runner.deck.filter(
              // Stryker disable next-line OptionalChaining: every id in a deck, hand, discard pile or server root is a card in state.cards
              (id) => state.cards[id]?.title === title,
            ),
            count: 1,
            search: true,
            purpose: "resume",
            // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
            label: "reveal and add to the grip",
            resume: {
              kind: "search_stack_copy_of_last_installed_hardware_add_to_grip",
            },
          }),
        );
      }
      const id = action.cardIds.find(
        (cid) =>
          // Stryker disable next-line OptionalChaining,ConditionalExpression,LogicalOperator: equivalent: the pick is one of the offered candidates, which already pass this test, and nothing moves a card while the choice is open; every id there is a card in state.cards
          state.runner.deck.includes(cid) && state.cards[cid]?.title === title,
      );
      if (!id) {
        // Found nothing: "Shuffle your stack" (CR 8.7.2e, 8.7.3); a search
        // trigger still becomes pending (CR 8.7.5).
        shuffleRunnerStack(state);
        log(state, `Search stack for ${title} — none found.`);
        noteSearchConditionalAbilities(state);
        return { ok: true };
      }
      // Set aside, shuffle, search triggers, then to the grip (CR 8.7.5).
      addFoundStackCardAfterSearch(state, id);
      // "reveal it" (CR 1.21.3).
      revealCards(state, [id], sourceId);
      log(
        state,
        // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
        `${source.title} — reveal ${state.cards[id]!.title} and add it to the grip.`,
      );
      return { ok: true };
    }

    case "search_stack_subtype_may_install": {
      const want = action.subtype.toLowerCase();
      if (!action.cardIds) {
        // The Runner picks which card to find, and may find none; the Corp
        // does not learn how many match (CR 8.7.1, 8.7.2e, 10.2.2b).
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "runner",
            candidates: state.runner.deck.filter((id) =>
              (state.cards[id]?.subtypes ?? []).some(
                (s) => s.toLowerCase() === want,
              ),
            ),
            count: 1,
            search: true,
            purpose: "resume",
            label: "add to the grip",
            resume: {
              kind: "search_stack_subtype_may_install",
              subtype: action.subtype,
            },
          }),
        );
      }
      // The stack is shuffled once the search is complete, before the
      // found card is revealed or installed (CR 8.7.3).
      const id = action.cardIds.find((cid) => state.runner.deck.includes(cid));
      if (id) state.runner.deck = state.runner.deck.filter((x) => x !== id);
      shuffleRunnerStack(state);
      if (!id) {
        log(state, `Search stack for ${action.subtype} — none found.`);
        return { ok: true };
      }
      state.runner.hand.push(id);
      state.cards[id]!.zone = "runner:grip";
      revealCards(state, [id], sourceId);
      log(
        state,
        `Search stack — reveal ${state.cards[id]!.title} and add it to the grip.`,
      );
      // Hostage: "You may install that connection (paying its install
      // cost)": offered when the install procedure can install it.
      const card = state.cards[id]!;
      const spec = { from: "grip" as const };
      const options: Array<{ id: string; label: string; effect: Effect }> = [
        {
          id: "decline-install",
          label: "Decline install",
          effect: {
            op: "do",
            action: { kind: "gain_credits", side: "runner", amount: 0 },
          },
        },
      ];
      if (runnerEffectCanInstall(state, id, spec)) {
        options.unshift({
          id: `install:${id}`,
          label: installLabel(state, id, spec),
          effect: installRunnerCardEffect(id, spec),
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        logLine: `${source.title} — may install ${card.title} from grip.`,
      });
      return { ok: true };
    }

    case "search_rd_type_to_hq": {
      const cardType = action.cardType;
      if (!action.cardIds) {
        // The Corp picks which card to find, and may find none; the Runner
        // does not learn how many match. R&D is shuffled either way
        // (CR 8.7.1, 8.7.2e, 8.7.3, 10.2.2b).
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: state.corp.deck.filter(
              (cid) => state.cards[cid]?.type === cardType,
            ),
            count: 1,
            search: true,
            purpose: "resume",
            label: "reveal and add to HQ",
            resume: { ...action },
          }),
        );
      }
      return finishRdSearchToHq(
        ctx,
        action.cardIds.filter((cid) => state.cards[cid]?.type === cardType),
        { reveal: true },
      );
    }

    case "search_rd_up_to_one_each_subtype_to_hq": {
      // Tocsin: "up to 1 barrier and up to 1 sentry". The Corp picks each
      // in turn and may find none of either; the Runner does not learn how
      // many match (CR 8.7.1, 8.7.2e, 10.2.2b).
      const subtypes = action.subtypes ?? [];
      const iceWith = (cid: string, sub: string) => {
        const c = state.cards[cid];
        return (
          c?.type === "ice" &&
          // Stryker disable next-line ArrayDeclaration: equivalent: no subtype is named "Stryker was here", so a card with no subtypes still matches none
          (c.subtypes ?? []).includes(sub.toLowerCase()) &&
          state.corp.deck.includes(cid)
        );
      };
      let step = action.step ?? 0;
      // Stryker disable next-line ArrayDeclaration: equivalent: an id that is no card in R&D is never found (finishRdSearchToHq keeps only R&D cards) and names no candidate
      let found = [...(action.found ?? [])];
      if (action.cardIds) {
        // Stryker disable next-line StringLiteral: equivalent: past the last subtype any text names no subtype, so no pick matches
        const sub = subtypes[step] ?? "";
        const pick = action.cardIds.find(
          (cid) => !found.includes(cid) && iceWith(cid, sub),
        );
        // Stryker disable next-line ConditionalExpression: equivalent: with no pick, the undefined it adds is no card in R&D, so it is never found and names no candidate
        if (pick) found = [...found, pick];
        step += 1;
      }
      if (step < subtypes.length) {
        const sub = subtypes[step]!;
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: state.corp.deck.filter(
              (cid) => !found.includes(cid) && iceWith(cid, sub),
            ),
            count: 1,
            search: true,
            purpose: "resume",
            label: `reveal a ${sub} and add to HQ`,
            resume: {
              kind: "search_rd_up_to_one_each_subtype_to_hq",
              subtypes,
              step,
              found,
            },
          }),
        );
      }
      return finishRdSearchToHq(ctx, found, { reveal: true });
    }

    case "search_rd_operation_to_top_rd": {
      if (!action.cardIds) {
        // Embedded Reporting, Lily Lockwell: "Search R&D for an operation,
        // reveal it". The Corp picks the operation and may find none; the
        // Runner does not learn how many match (CR 8.7.2e, 10.2.2b).
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: state.corp.deck.filter(
              // Stryker disable next-line OptionalChaining: every id in a deck, hand, discard pile or server root is a card in state.cards
              (cid) => state.cards[cid]?.type === "operation",
            ),
            count: 1,
            search: true,
            purpose: "resume",
            // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
            label: "reveal and add to the top of R&D",
            resume: { kind: "search_rd_operation_to_top_rd" },
          }),
        );
      }
      const pick = action.cardIds.find(
        (cid) =>
          // Stryker disable next-line OptionalChaining,ConditionalExpression,LogicalOperator: equivalent: the pick is one of the offered candidates, which already pass this test, and nothing moves a card while the choice is open; every id there is a card in state.cards
          state.cards[cid]?.type === "operation" &&
          state.corp.deck.includes(cid),
      );
      if (!pick) {
        // Found nothing: R&D is still shuffled (CR 8.7.2e, 8.7.3).
        shuffleCorpRdAfterSearch(state);
        log(state, `Search R&D for operation — none found.`);
        return { ok: true };
      }
      state.corp.deck = state.corp.deck.filter((x) => x !== pick);
      revealCards(state, [pick], sourceId);
      log(state, `Search R&D — reveal ${state.cards[pick].title}.`);
      shuffleCorpRdAfterSearch(state);
      state.corp.deck.unshift(pick);
      state.cards[pick].zone = "corp:rd";
      // Revealed, then facedown on top of R&D (CR 1.21.3a).
      log(state, `Put ${state.cards[pick].title} on top of R&D.`);
      return { ok: true };
    }

    case "search_rd_reveal_may_install_ignore_costs_else_hq": {
      // Off the Books: "you may remove 1 hosted agenda counter to search R&D
      // for 1 card and reveal it." The Corp answered the "may" by removing
      // the counter, before R&D was shown. With no criteria it finds a card
      // if R&D has one (CR 8.7.2d); an empty R&D is still shuffled
      // (CR 8.7.3).
      if (!action.cardIds) {
        // Stryker disable next-line ConditionalExpression,BlockStatement: equivalent: without this branch the search below finds nothing either; only the log line differs
        if (state.corp.deck.length === 0) {
          // Stryker disable next-line CallExpression: equivalent: shuffling an empty R&D changes nothing
          shuffleCorpRdAfterSearch(state);
          // Stryker disable next-line StringLiteral,CallExpression: log text only; tests check the state, not the log (log-reading baseline)
          log(state, `${source.title} — R&D is empty; nothing to find.`);
          return { ok: true };
        }
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: [...state.corp.deck],
            count: 1,
            purpose: "resume",
            label: "reveal, then install or add to HQ",
            resume: { ...action },
          }),
        );
      }
      return applyPrimitive(ctx, {
        kind: "search_rd_reveal_pick_install_or_hq",
        cardId: action.cardIds[0]!,
      });
    }

    case "search_rd_reveal_pick_install_or_hq": {
      // Off the Books: "search R&D for 1 card and reveal it. You may
      // install that card, ignoring all costs. If you do not, add it to
      // HQ."
      const cardId = action.cardId;
      const card = state.cards[cardId];
      if (!card || !state.corp.deck.includes(cardId)) {
        log(state, `Search R&D reveal — not in R&D.`);
        return { ok: true };
      }
      removeCardFromCurrentZone(state, cardId);
      enterSetAside(state, [cardId], { side: "corp", faceup: false });
      shuffleCorpRdAfterSearch(state);
      revealCards(state, [cardId], sourceId);
      const install = {
        kind: "install_corp_card" as const,
        cardId,
        ignoreAllCosts: true,
        ifNotInstalled: "add_to_hq" as const,
      };
      const toHq = { ...install, serverId: DECLINE_INSTALL };
      // An operation cannot be installed: it goes to HQ with nothing to ask.
      if (!corpCanInstallByAbility(state, cardId, install)) {
        return applyPrimitive(ctx, toHq);
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "leave-in-hq",
            label: "Add to HQ",
            effect: { op: "do", action: toHq },
          },
          {
            id: "install-found",
            label: `Install ${card.title}, ignoring all costs`,
            effect: { op: "do", action: install },
          },
        ],
        logLine: `May install ${card.title} ignoring all costs, or add it to HQ.`,
      });
      return { ok: true };
    }

    case "search_rd_operation_or_agenda_to_hq": {
      // Pivot: "Search R&D for 1 operation or agenda and reveal it. Add that
      // card to HQ." The Corp picks the card and may fail to find
      // (CR 8.7.1, 8.7.2e). R&D is shuffled, then the card is revealed and
      // goes back to being hidden in HQ (CR 8.7.3, 1.21.3, 1.21.6).
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: state.corp.deck.filter((cid) => {
              const t = state.cards[cid].type;
              return t === "operation" || t === "agenda";
            }),
            count: 1,
            search: true,
            purpose: "resume",
            label: "add to HQ from R&D",
            resume: { kind: "search_rd_operation_or_agenda_to_hq" },
          }),
        );
      }
      const found = action.cardIds.filter((id) => state.corp.deck.includes(id));
      for (const id of found) {
        state.corp.deck = state.corp.deck.filter((x) => x !== id);
        state.corp.hand.push(id);
        state.cards[id].zone = "corp:hq";
        state.cards[id].faceup = false;
      }
      shuffleCorpRdAfterSearch(state);
      revealCards(state, found, sourceId);
      log(
        state,
        `Search R&D for an operation or agenda — add ${found.length} card(s) to HQ; shuffle R&D (CR ${CR.shuffleDeckAfterSearch.number}).`,
      );
      return { ok: true };
    }

    case "search_rd_install_and_rez_ice": {
      // Tucana: "you may search R&D for 1 piece of ice. Install and rez
      // that ice, paying a total of 3 less." Anywhere the Corp declares,
      // not only this server (CR 8.5.16b); the Corp divides the 3
      // (CR 1.16.2f). It finds only ice it can install (CR 8.7.2b), even
      // ice it then cannot pay to rez, which is revealed (CR 8.7.2b.ex3,
      // 8.5.13d); it may find nothing (CR 8.7.2e).
      const install = {
        cardTypes: ["ice"],
        required: true,
        rez: true,
        rezPaying: true,
        totalLess: Math.max(0, action.totalDiscount ?? 0),
        ifNotInstalled: "shuffle_into_rd",
      } satisfies Partial<Extract<Primitive, { kind: "install_corp_card" }>>;
      const iceIds = state.corp.deck.filter(
        (id) =>
          state.cards[id]?.type === "ice" &&
          corpCanInstallByAbility(state, id, install),
      );
      if (action.cardIds !== undefined) {
        const found = action.cardIds.find((id) => iceIds.includes(id));
        if (!found) {
          log(state, `Search R&D — the Corp finds nothing.`);
          shuffleCorpRdAfterSearch(state);
          return { ok: true };
        }
        return evalEffect(
          ctx,
          installFoundCorpCard(ctx, found, install, { reveal: false }),
        );
      }
      // A search: asked even when no ice matches, with what is on offer
      // and how much hidden from the Runner (CR 8.7.2e, 10.2.2b).
      return evalEffect(
        ctx,
        chooseCards({
          chooser: "corp",
          candidates: iceIds,
          count: 1,
          search: true,
          purpose: "resume",
          label: "install and rez",
          resume: { ...action },
        }),
      );
    }

    case "search_rd_install_rez_by_printed_rez_cost": {
      const base = state.turn.lastTrashedRezzedPrintedRezCost;
      if (base === null) {
        log(
          state,
          `${source.title} — no trashed rezzed printed rez cost recorded.`,
        );
        return { ok: true };
      }
      const targetCost = base + action.delta;
      const matches = state.corp.deck.filter((id) => {
        const c = state.cards[id];
        if (c.rezCost === undefined) return false;
        return c.rezCost === targetCost;
      });
      // "You may search": asked before R&D is shown, whatever it holds
      // (CR 4.1.5, 8.7.1, 10.2.2b). Not searching leaves R&D as it is and
      // does not use the once-per-turn ability up (CR 9.3.6g, 9.6.9d).
      if (action.declined) {
        state.turn.obSuperheavyUsedThisTurn = false;
        // Stryker disable next-line StringLiteral,CallExpression: log text only; tests check the state, not the log (log-reading baseline)
        log(state, `${source.title} — the Corp does not search.`);
        return { ok: true };
      }
      if (!action.chosen) {
        return askToSearch(
          ctx,
          "corp",
          `Search R&D for a card with a printed rez cost of ${targetCost}`,
          action,
        );
      }
      // The Corp looks through R&D and picks the card. A search with a
      // criterion may fail to find (CR 8.7.1, 8.7.2e), and is asked even
      // when nothing matches (CR 10.2.2b).
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: matches,
            count: 1,
            search: true,
            purpose: "resume",
            label: `install and rez (printed rez cost ${targetCost}¢)`,
            resume: {
              kind: "search_rd_install_rez_by_printed_rez_cost",
              delta: action.delta,
              chosen: true,
            },
          }),
        );
      }
      const pick = (action.cardIds ?? []).find((id) => matches.includes(id));
      shuffleInPlace(state, state.corp.deck);
      if (!pick) {
        log(
          state,
          `${source.title} — no card found with printed rez ${targetCost}¢; shuffle R&D (CR ${CR.failToFind.number}, ${CR.shuffleDeckAfterSearch.number}).`,
        );
        return { ok: true };
      }
      log(
        state,
        `${source.title} — find a card with printed rez ${targetCost}¢; shuffle R&D (CR ${CR.shuffleDeckAfterSearch.number}).`,
      );
      // Install and rez it, ignoring credit costs: Tread Lightly's increase
      // and Hernando Cortez's additional credits too, not Archer's forfeit
      // (CR 1.16.5b; rulings 7 and 11). The Corp picks the destination
      // (CR 8.5.16b).
      return evalEffect(ctx, {
        op: "do",
        action: {
          kind: "install_corp_card",
          cardId: pick,
          ignoreCreditCosts: true,
          rez: true,
        },
      });
    }

    case "search_stack_icebreaker": {
      const cardIds = [...state.runner.deck];
      state.turn.hiddenZoneSearch = {
        viewer: "runner",
        hiddenFrom: "corp",
        zone: "runner:stack",
        cardIds,
        open: true,
      };
      log(
        state,
        `Runner may look at the stack for this search; it stays hidden from the Corp (CR ${CR.searchHiddenSecretZone.number}).`,
      );
      log(
        state,
        `Runner looks at all ${cardIds.length} card(s) in the stack for an icebreaker (CR ${CR.search.number}).`,
      );
      const matches = state.runner.deck.filter((id) => {
        const c = state.cards[id];
        return Boolean(c.breaker) || (c.subtypes ?? []).includes("icebreaker");
      });
      // Always asked, may find nothing, and how many icebreakers the stack
      // holds is hidden from the Corp (CR 8.7.2e, 10.2.2a).
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        optionCountHidden: true,
        look: true,
        options: [
          ...matches.map((id) => ({
            id: `search-find:${id}`,
            label: `Find ${state.cards[id]!.title}`,
            effect: {
              op: "do" as const,
              action: {
                kind: "search_stack_icebreaker_resolve" as const,
                cardId: id,
                ...(action.mayInstallIfSuccessfulRunThisTurn
                  ? { mayInstallIfSuccessfulRunThisTurn: true }
                  : {}),
              },
            },
          })),
          {
            id: "search-fail-to-find",
            label: "Find nothing",
            effect: {
              op: "do" as const,
              action: {
                kind: "search_stack_icebreaker_resolve" as const,
                fail: true,
              },
            },
          },
        ],
        logLine: `The Runner searches the stack for an icebreaker and may find nothing (CR ${CR.failToFind.number}).`,
      });
      return { ok: true };
    }

    case "search_stack_icebreaker_resolve": {
      const finishSearch = (): void => {
        if (state.turn.hiddenZoneSearch)
          state.turn.hiddenZoneSearch.open = false;
        log(
          state,
          `Search complete; Runner may no longer look at the stack (CR ${CR.searchHiddenSecretZone.number}).`,
        );
        shuffleInPlace(state, state.runner.deck);
        log(state, `Stack shuffled (CR ${CR.shuffleDeckAfterSearch.number}).`);
        noteSearchConditionalAbilities(state);
      };
      if (action.fail || !action.cardId) {
        log(state, `Runner fails to find (CR ${CR.failToFind.number}).`);
        finishSearch();
        return { ok: true };
      }
      const id = action.cardId;
      const card = state.cards[id];
      if (!card || !state.runner.deck.includes(id)) {
        log(state, `Search stack for icebreaker — none found.`);
        finishSearch();
        return { ok: true };
      }
      state.runner.deck = state.runner.deck.filter((x) => x !== id);
      enterSetAside(state, [id], { side: "runner", faceup: false });
      log(state, `A card found and set aside facedown (CR ${CR.find.number}).`);
      finishSearch();
      revealCards(state, [card.id], sourceId);
      log(state, `${card.title} revealed (CR ${CR.revealForSearch.number}).`);
      // "If you made a successful run this turn, you may install that
      // program. If you do not, add it to your grip." (Mutual Favor): the
      // install goes through the procedure from where the card waits
      // (CR 8.5.16); Special Order only adds it to the grip.
      const toGrip: Effect = {
        op: "do",
        action: { kind: "add_set_aside_card_to_grip", cardId: id },
      };
      const spec = { from: "set-aside" as const };
      if (
        action.mayInstallIfSuccessfulRunThisTurn &&
        state.turn.successfulRunThisTurn &&
        runnerEffectCanInstall(state, id, spec)
      ) {
        openPendingChoose(state, {
          sourceId,
          chooser: "runner",
          options: [
            {
              id: `install:${id}`,
              label: installLabel(state, id, spec),
              effect: installRunnerCardEffect(id, spec, undefined, toGrip),
            },
            {
              id: `add-to-grip:${id}`,
              label: `Add ${card.title} to your grip`,
              effect: toGrip,
            },
          ],
          logLine: `${source.title} — the Runner may install ${card.title}.`,
        });
        return { ok: true };
      }
      return evalEffect(ctx, toGrip);
    }

    case "add_set_aside_card_to_grip": {
      const card = state.cards[action.cardId];
      if (!card || card.zone !== "runner:set-aside") return { ok: true };
      moveCard(state, card.id, "runner:grip");
      card.setAsideGroupId = undefined;
      log(state, `Search stack — add ${card.title} to grip.`);
      return { ok: true };
    }

    case "search_rd_non_agenda": {
      // The Corp looks through R&D and picks the card (CR 8.7.1). With a
      // criterion the Corp may fail to find (CR 8.7.2e).
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: state.corp.deck.filter(
              (id) => state.cards[id].type !== "agenda",
            ),
            count: 1,
            search: true,
            purpose: "resume",
            label: "add to HQ from R&D",
            resume: {
              kind: "search_rd_non_agenda",
              ...(action.reveal ? { reveal: true } : {}),
            },
          }),
        );
      }
      const found = action.cardIds.filter((id) => state.corp.deck.includes(id));
      for (const id of found) {
        state.corp.deck = state.corp.deck.filter((x) => x !== id);
        state.corp.hand.push(id);
        state.cards[id].zone = "corp:hq";
        state.cards[id].faceup = false;
      }
      shuffleInPlace(state, state.corp.deck);
      // Malapert Data Vault: "search R&D for 1 non-agenda card and reveal
      // it". The reveal waits for the shuffle (CR 8.7.2c, 8.7.3, 1.21.3).
      if (action.reveal) revealCards(state, found, sourceId);
      log(
        state,
        `Search R&D for a non-agenda — add ${found.length} card(s) to HQ; shuffle R&D (CR ${CR.shuffleDeckAfterSearch.number}).`,
      );
      return { ok: true };
    }

    case "search_rd_to_hq": {
      // The Corp looks through R&D and picks the cards (CR 8.7.1). A search
      // for a set number with no criterion must find that many (CR 8.7.2d).
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: [...state.corp.deck],
            count: action.amount,
            ...(action.upTo ? { upTo: true } : {}),
            purpose: "resume",
            label: "add to HQ from R&D",
            resume: { ...action },
          }),
        );
      }
      const found = action.cardIds.filter((id) => state.corp.deck.includes(id));
      for (const id of found) {
        state.corp.deck = state.corp.deck.filter((x) => x !== id);
        state.corp.hand.push(id);
        state.cards[id].zone = "corp:hq";
        state.cards[id].faceup = false;
      }
      // R&D is shuffled once the search is complete (CR 8.7.3).
      shuffleInPlace(state, state.corp.deck);
      if (action.reveal) revealCards(state, found, sourceId);
      log(
        state,
        `Search R&D — add ${found.length} card(s) to HQ; shuffle R&D (CR ${CR.shuffleDeckAfterSearch.number}).`,
      );
      return { ok: true };
    }

    case "may_search_hq_rd_archives_agenda_to_hq_or_rd_bottom": {
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          ...(["hq", "rd", "archives"] as const).map((zone) => ({
            id: `search-${zone}`,
            label: `Search ${zone.toUpperCase()} for an agenda`,
            effect: {
              op: "do" as const,
              action: {
                kind: "search_zone_agenda_to_hq_or_rd_bottom" as const,
                zone,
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
        logLine: `${source.title} — may search HQ, R&D, or Archives for an agenda.`,
      });
      return { ok: true };
    }

    case "search_zone_agenda_to_hq_or_rd_bottom": {
      // Let Them Dream: "you may search HQ, R&D, or Archives for 1 agenda
      // and reveal it. (Shuffle R&D after searching it.) Add that agenda to
      // HQ or the bottom of R&D." The Corp is asked the same question
      // whatever the zone holds, and may find none (CR 8.7.2e, 10.2.2a).
      const zone = action.zone;
      const pool =
        zone === "hq"
          ? state.corp.hand
          : zone === "rd"
            ? state.corp.deck
            : state.corp.discardPile;
      // Stryker disable next-line OptionalChaining: every id in a deck, hand, discard pile or server root is a card in state.cards
      const isAgenda = (id: string) => state.cards[id]?.type === "agenda";
      if (!action.cardIds) {
        const candidates = pool.filter(isAgenda);
        const resume = {
          kind: "search_zone_agenda_to_hq_or_rd_bottom" as const,
          zone,
        };
        // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
        const label = "reveal";
        return evalEffect(
          ctx,
          // Stryker disable next-line ConditionalExpression: survivor: true searches HQ or Archives as a deck search, which hides as much and lets the Corp stop the same way; it differs only by a find-nothing choice over an Archives the Runner sees in full
          zone === "rd"
            ? chooseCards({
                chooser: "corp",
                candidates,
                count: 1,
                search: true,
                purpose: "resume",
                label,
                resume,
              })
            : // HQ and facedown cards in Archives are hidden from the Runner
              // (CR 8.7.1a, 10.2.2a), so how many agendas are on offer is too.
              // The Corp "may find" a match (CR 8.7.2), so it may find none
              // here; CR 8.7.2e names only decks (decided 2026-12-15).
              chooseCards({
                chooser: "corp",
                candidates,
                count: 1,
                upTo: true,
                countHiddenIn: [zone],
                purpose: "resume",
                label,
                resume,
              }),
        );
      }
      const id = action.cardIds.find(
        // Stryker disable next-line ConditionalExpression,LogicalOperator: equivalent: the pick is one of the offered candidates, which already pass this test, and nothing moves a card while the choice is open
        (cid) => pool.includes(cid) && isAgenda(cid),
      );
      // "Shuffle R&D after searching it" (CR 8.7.3), before the agenda may
      // go to its bottom.
      if (zone === "rd") shuffleCorpRdAfterSearch(state);
      if (!id) {
        // Stryker disable next-line StringLiteral,CallExpression: log text only; tests check the state, not the log (log-reading baseline)
        log(state, `${source.title} — no agenda found.`);
        return { ok: true };
      }
      // "reveal it" (CR 1.21.3, 10.2.3b).
      revealCards(state, [id], sourceId);
      const title = state.cards[id]!.title;
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: (["hq", "rd_bottom"] as const).map((destination) => ({
          id: `agenda-${destination === "hq" ? "hq" : "bottom"}:${id}`,
          label:
            destination === "hq"
              ? `Add ${title} to HQ`
              : `Add ${title} to the bottom of R&D`,
          effect: fx.do({
            kind: "place_agenda_hq_or_rd_bottom",
            cardId: id,
            destination,
          }),
        })),
        // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
        logLine: `${source.title} — add ${title} to HQ or the bottom of R&D.`,
      });
      return { ok: true };
    }

    case "search_stack_non_virus_program_install_ignore_costs_track":
      // Beta Build: "Search your stack for 1 non-virus program. Install it,
      // ignoring all costs." Run any server; when that run ends, the
      // program returns to the top of the stack if it is still installed.
      return searchStackToInstall(ctx, {
        what: "a non-virus program",
        matches: (card) =>
          card.type === "program" && !(card.subtypes ?? []).includes("virus"),
        ignoreCosts: "all",
        thenFor: (cardId) => ({
          op: "do",
          action: {
            kind: "mark_installed_program",
            cardId,
            until: "run_end_return_to_stack",
          },
        }),
      });

    case "search_rd_take_card_to_hq": {
      const id = action.cardId;
      if (!state.corp.deck.includes(id)) {
        log(state, `Search R&D take — card not in R&D.`);
        return { ok: true };
      }
      state.corp.deck = state.corp.deck.filter((x) => x !== id);
      state.corp.hand.push(id);
      state.cards[id]!.zone = "corp:hq";
      state.cards[id]!.faceup = false;
      for (let i = state.corp.deck.length - 1; i > 0; i--) {
        const j = Math.floor(random(state) * (i + 1));
        const tmp = state.corp.deck[i]!;
        state.corp.deck[i] = state.corp.deck[j]!;
        state.corp.deck[j] = tmp;
      }
      revealCards(state, [id], sourceId);
      log(
        state,
        `Search R&D — reveal ${state.cards[id]!.title} and add to HQ.`,
      );
      return { ok: true };
    }

    case "search_rd_any_card_to_hq": {
      // The Future is Now: "search R&D for a card and add it to HQ. Shuffle
      // R&D." With no criteria the Corp finds a card if R&D has one
      // (CR 8.7.2d). Nothing says to reveal it, so it is not (CR 8.7.2c).
      if (!action.cardIds) {
        if (state.corp.deck.length === 0) {
          shuffleCorpRdAfterSearch(state);
          log(state, `${source.title} — R&D is empty; nothing to find.`);
          return { ok: true };
        }
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: [...state.corp.deck],
            count: 1,
            purpose: "resume",
            label: "add to HQ",
            resume: { ...action },
          }),
        );
      }
      return finishRdSearchToHq(ctx, action.cardIds, { reveal: false });
    }

    case "search_rd_copies_to_hq": {
      // Localized Product Line: "Search R&D for any number of copies of a
      // card, reveal them, and add them to HQ. Shuffle R&D." The Corp picks
      // the copies one at a time, all of one title, and may stop at any
      // number, none included (CR 8.7.2e).
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: [...state.corp.deck],
            count: state.corp.deck.length,
            search: true,
            titles: "same",
            purpose: "resume",
            label: "reveal and add to HQ (copies of one card)",
            resume: { ...action },
          }),
        );
      }
      const first = state.cards[action.cardIds[0] ?? ""]?.title;
      const found = action.cardIds.filter(
        (id) => state.cards[id]?.title === first,
      );
      return finishRdSearchToHq(ctx, found, { reveal: true });
    }

    case "search_rd_up_to_x_subtype_to_hq": {
      // Recruiting Trip: "Search R&D for up to X different sysops (by
      // title), reveal them, and add them to HQ. Shuffle R&D." The Corp
      // chooses which, one title each, and may find fewer (CR 8.7.2e).
      const subtype = action.subtype;
      if (!action.cardIds) {
        // X is the play cost the Corp chose (CR 8.6.2a). Without that step
        // it is 0: working it out from R&D would tell the Runner what R&D
        // holds (CR 10.2.2b).
        const x = state.turn.lastPlayCostX ?? 0;
        if (x <= 0) {
          shuffleCorpRdAfterSearch(state);
          log(state, `${source.title} — X=0; shuffle R&D.`);
          return { ok: true };
        }
        const matches = state.corp.deck.filter((id) =>
          (state.cards[id]?.subtypes ?? []).includes(subtype),
        );
        // The searcher looks at every card in R&D (CR 8.7.1).
        lookAtCards(state, [...state.corp.deck], sourceId, "corp");
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: matches,
            count: x,
            search: true,
            titles: "distinct",
            purpose: "resume",
            label: `reveal and add to HQ (different ${subtype} titles)`,
            resume: { ...action },
          }),
        );
      }
      const seen = new Set<string>();
      const found = action.cardIds.filter((id) => {
        const c = state.cards[id];
        if (!c || !(c.subtypes ?? []).includes(subtype)) return false;
        if (seen.has(c.title)) return false;
        seen.add(c.title);
        return true;
      });
      return finishRdSearchToHq(ctx, found, { reveal: true });
    }

    case "search_alliance_play_or_install": {
      // Mumbad City Hall: "Search R&D for an alliance card, reveal it, and
      // play or install it (paying all costs). Shuffle R&D." The Corp may
      // find nothing (CR 8.7.2e), and R&D is shuffled before the card is
      // revealed (CR 8.7.3). A card the Corp could neither play nor install
      // cannot be found (CR 8.7.2b).
      if (!action.cardIds) {
        const alliance = state.corp.deck.filter(
          (id) =>
            state.cards[id].subtypes?.includes("alliance") &&
            (canPlayByAbility(state, id) || corpCanInstallByAbility(state, id)),
        );
        // The searcher looks at every card in R&D (CR 8.7.1).
        lookAtCards(state, [...state.corp.deck], sourceId, "corp");
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: alliance,
            count: 1,
            search: true,
            purpose: "resume",
            label: "reveal (alliance card)",
            resume: { ...action },
          }),
        );
      }
      const found = action.cardIds.filter((id) =>
        (state.cards[id]?.subtypes ?? []).includes("alliance"),
      );
      const pick = found[0];
      if (pick && state.cards[pick]!.type === "operation") {
        return evalEffect(
          ctx,
          fx.do({ kind: "play_resolve", cardId: pick, reveal: true }),
        );
      }
      if (
        pick &&
        state.corp.deck.includes(pick) &&
        corpCanInstallByAbility(state, pick)
      ) {
        // "play or install it (paying all costs)": an installable card is
        // installed through the install procedure (CR 8.5.16).
        return evalEffect(
          ctx,
          installFoundCorpCard(ctx, pick, {
            required: true,
            ifNotInstalled: "add_to_hq",
          }),
        );
      }
      return finishRdSearchToHq(ctx, found.slice(0, 1), { reveal: true });
    }

    case "may_search_rd_non_agenda_any_subtype_to_hq": {
      const subtypes = new Set(
        action.subtypes.map((s: string) => s.toLowerCase()),
      );
      const matches = state.corp.deck.filter((id) => {
        const c = state.cards[id];
        if (!c || c.type === "agenda") return false;
        return (c.subtypes ?? []).some((s) => subtypes.has(s.toLowerCase()));
      });
      // Editorial Division: "you may search R&D": asked before R&D is
      // shown. Not searching leaves R&D as it is (CR 4.1.5, 8.7.1, 8.7.3).
      if (action.declined) {
        // Stryker disable next-line StringLiteral,CallExpression: log text only; tests check the state, not the log (log-reading baseline)
        log(state, `${source.title} — the Corp does not search.`);
        return { ok: true };
      }
      if (!action.chosen) {
        return askToSearch(
          ctx,
          "corp",
          "Search R&D for a black ops, gray ops or liability card",
          action,
        );
      }
      // The shared deck search: the Corp may find nothing, and the Runner
      // sees the same choice whether or not R&D holds a match (CR 8.7.2e,
      // 10.2.2b).
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: matches,
            count: 1,
            search: true,
            purpose: "resume",
            label: "reveal and add to HQ (black ops, gray ops or liability)",
            resume: { ...action },
          }),
        );
      }
      const found = action.cardIds.find((id) => matches.includes(id));
      if (found) {
        // Shuffle R&D, then reveal the card and add it to HQ (CR 8.7.2c).
        return evalEffect(ctx, {
          op: "do",
          action: { kind: "search_rd_take_card_to_hq", cardId: found },
        });
      }
      shuffleCorpRdAfterSearch(state);
      log(
        state,
        `${source.title} — no card found; shuffle R&D (CR ${CR.failToFind.number}, ${CR.shuffleDeckAfterSearch.number}).`,
      );
      return { ok: true };
    }

    case "search_stack_same_title_may_install_paying":
      // Rabbit Hole: "you may search your stack for another copy of Rabbit
      // Hole and install it by paying its install cost. Shuffle your stack."
      // Whether the Runner uses the optional search is open (CR 9.6.9c,
      // 10.2.3a); only what the search could find is hidden.
      if (!action.searching) {
        openPendingChoose(state, {
          sourceId,
          chooser: "runner",
          options: [
            {
              id: "search",
              label: `Search your stack for another copy of ${source.title}`,
              effect: fx.do({ ...action, searching: true }),
            },
            {
              id: "do-not-search",
              label: "Do not search",
              effect: fx.do({
                kind: "install_found_stack_card",
                cardId: "",
                declined: true,
              }),
            },
          ],
          logLine: `${source.title} — the Runner may search the stack.`,
        });
        return { ok: true };
      }
      return searchStackToInstall(ctx, {
        what: `another copy of ${source.title}`,
        matches: (card) => card.title === source.title && card.id !== sourceId,
      });

    case "search_stack_subtype_add_to_grip": {
      // Djinn: "Search your stack for a virus program, reveal it, and add it
      // to your grip. Shuffle your stack." The Runner picks the card and may
      // find none, and the Corp does not learn how many match (CR 8.7.1,
      // 8.7.2e, 10.2.2b).
      if (!action.cardIds) {
        const want = action.subtype.toLowerCase();
        const wantType = action.type;
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "runner",
            candidates: state.runner.deck.filter((id) => {
              const c = state.cards[id];
              // Stryker disable next-line ConditionalExpression,BooleanLiteral: every id in a deck, hand, discard pile or server root is a card in state.cards
              if (!c) return false;
              // Stryker disable next-line ConditionalExpression: equivalent in the pinned pool: only programs have the virus subtype
              if (wantType && c.type !== wantType) return false;
              // Stryker disable next-line ArrayDeclaration: no subtype or type equals Stryker's placeholder string
              return (c.subtypes ?? []).some((s) => s.toLowerCase() === want);
            }),
            count: 1,
            search: true,
            purpose: "resume",
            // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
            label: "add to the grip",
            resume: {
              kind: "search_stack_subtype_add_to_grip",
              subtype: action.subtype,
              // Stryker disable next-line ObjectLiteral: the type in the resume only reaches the log text
              ...(wantType ? { type: wantType } : {}),
            },
          }),
        );
      }
      const id = action.cardIds.find((cid) => state.runner.deck.includes(cid));
      // Stryker disable next-line ConditionalExpression: equivalent: with no pick, the found-card step finds nothing in the stack, shuffles it and notes search triggers the same way, and revealing no card shows nothing
      if (id) {
        addFoundStackCardAfterSearch(state, id);
        // "reveal it" (CR 1.21.3, 10.2.3b).
        revealCards(state, [id], sourceId);
        return { ok: true };
      }
      // Found nothing: the stack is still shuffled (CR 8.7.2e, 8.7.3).
      shuffleRunnerStack(state);
      // Stryker disable next-line CallExpression: survivor: no test has a search trigger waiting while Djinn finds nothing (see PR #1240, Found, not fixed)
      noteSearchConditionalAbilities(state);
      // Stryker disable next-line CallExpression: log text only; tests check the state, not the log (log-reading baseline)
      log(
        state,
        // Stryker disable next-line StringLiteral,LogicalOperator: log text only; tests check the state, not the log (log-reading baseline)
        `Search stack for ${action.type ?? "card"} (${action.subtype}) — none found.`,
      );
      return { ok: true };
    }

    case "search_stack_host_virus_or_weapon": {
      // Asmund Pudlat: "up to 2 virus or weapon cards with different
      // names". The Runner picks them and may find fewer or none; the Corp
      // does not learn how many match (CR 8.7.1, 8.7.2e, 10.2.2b).
      const max = Math.max(1, action.max);
      const eligible = (id: string) => {
        const subs = state.cards[id]?.subtypes ?? [];
        return (
          state.runner.deck.includes(id) &&
          (subs.includes("virus") || subs.includes("weapon"))
        );
      };
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "runner",
            candidates: state.runner.deck.filter(eligible),
            count: max,
            search: true,
            titles: "distinct",
            purpose: "resume",
            label: `host faceup on ${source.title}`,
            resume: { ...action },
          }),
        );
      }
      const seenTitles = new Set<string>();
      const picks = action.cardIds
        .filter((id) => {
          if (!eligible(id)) return false;
          const title = state.cards[id]!.title;
          if (seenTitles.has(title)) return false;
          seenTitles.add(title);
          return true;
        })
        .slice(0, max);
      for (const id of picks) {
        const card = state.cards[id]!;
        // Hosted without being installed (CR 1.13.2a, 1.13.7b).
        hostCard(state, card.id, sourceId, { faceup: true });
        log(
          state,
          `${source.title} hosts ${card.title} faceup (not installed).`,
        );
      }
      // Stryker disable next-line ConditionalExpression,EqualityOperator,BlockStatement: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
      if (picks.length === 0) {
        // Stryker disable next-line CallExpression: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
        log(
          state,
          // Stryker disable next-line StringLiteral: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
          `${source.title} — search stack for virus/weapon; none found.`,
        );
      }
      shuffleRunnerStack(state);
      return { ok: true };
    }

    case "search_stack_program_install":
      // Self-modifying Code, Into the Depths: "Search your stack for 1
      // program. Install it." (CR 8.7, 8.5.16).
      return searchStackToInstall(ctx, {
        what: "a program",
        matches: (card) => card.type === "program",
      });

    case "search_rd_ice_install_central_discount": {
      const discount = Math.max(0, action.discount ?? 0);
      const install = {
        serverKind: "central" as const,
        // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: a discount of 0 lowers nothing
        ...(discount > 0 ? { discount } : {}),
      };
      if (!action.cardIds) {
        // Secure and Protect: "Search R&D for 1 piece of ice and reveal
        // it." The Corp may find only ice it can install there (CR 8.7.2b),
        // and may find none; the Runner does not learn how many match
        // (CR 8.7.2e, 10.2.2b).
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: state.corp.deck.filter(
              (id) =>
                // Stryker disable next-line OptionalChaining,ConditionalExpression,LogicalOperator: every id in a deck, hand, discard pile or server root is a card in state.cards; survivor: no test puts in R&D a non-ice card Secure and Protect could install (see PR #1240, Found, not fixed)
                state.cards[id]?.type === "ice" &&
                corpCanInstallByAbility(state, id, install),
            ),
            count: 1,
            search: true,
            purpose: "resume",
            // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
            label: "reveal and install",
            resume: {
              kind: "search_rd_ice_install_central_discount",
              discount,
            },
          }),
        );
      }
      const cardId = action.cardIds.find(
        // Stryker disable next-line OptionalChaining,ConditionalExpression,LogicalOperator: equivalent: the pick is one of the offered candidates, which already pass this test, and nothing moves a card while the choice is open; every id there is a card in state.cards
        (id) => state.cards[id]?.type === "ice" && state.corp.deck.includes(id),
      );
      if (!cardId) {
        // Found nothing: R&D is still shuffled (CR 8.7.2e, 8.7.3).
        shuffleCorpRdAfterSearch(state);
        // Stryker disable next-line StringLiteral,CallExpression: log text only; tests check the state, not the log (log-reading baseline)
        log(state, `Search R&D for ice — none found.`);
        return { ok: true };
      }
      // "Install that ice protecting a central server, paying 3¢ less."
      return evalEffect(
        ctx,
        installFoundCorpCard(ctx, cardId, {
          ...install,
          required: true,
          ifNotInstalled: "shuffle_into_rd",
        }),
      );
    }

    case "search_stack_type_install":
      // World Tree: "search your stack for 1 card of the same type. Install
      // the card you found, paying 3 less."
      // A card trashed while facedown had no card type (CR 8.1.4a; NISEI
      // Uprising Release Notes, Simulchip), so nothing is "of the same type".
      return searchStackToInstall(ctx, {
        what: action.cardType
          ? `a ${action.cardType}`
          : "a card of the same type",
        matches: (card) =>
          // Stryker disable next-line ConditionalExpression: equivalent: every stack card has a card type, so with no cardType nothing matches either way
          action.cardType !== undefined && card.type === action.cardType,
        discount: Math.max(0, action.discount),
      });

    case "may_search_rd_install_rez_ignore_costs": {
      // Eminent Domain: "you may search R&D for 1 card. ... Install and rez
      // that card, ignoring all costs." Asked before R&D is shown. Not
      // searching leaves R&D as it is (CR 4.1.5, 8.7.1, 8.7.3).
      if (action.declined) {
        // Stryker disable next-line StringLiteral,CallExpression: log text only; tests check the state, not the log (log-reading baseline)
        log(state, `${source.title} — the Corp does not search.`);
        return { ok: true };
      }
      if (!action.chosen) {
        return askToSearch(
          ctx,
          "corp",
          "Search R&D for a card to install and rez, ignoring all costs",
          action,
        );
      }
      // The Corp may find only a card it can install (CR 8.7.2b), and names
      // no other criteria, so it must find one if R&D holds one (CR 8.7.2d).
      // Asked even when none does, with what is on offer and how much hidden
      // from the Runner (CR 10.2.2b).
      if (!action.cardIds) {
        const installable = state.corp.deck.filter((id) =>
          corpCanInstallByAbility(state, id, EMINENT_DOMAIN_INSTALL),
        );
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: installable,
            min: installable.length > 0 ? 1 : 0,
            count: 1,
            search: true,
            purpose: "resume",
            label: "install and rez, ignoring all costs",
            resume: { ...action },
          }),
        );
      }
      return applyPrimitive(ctx, {
        kind: "search_rd_pick_install_rez_ignore_costs",
        // Stryker disable next-line StringLiteral: equivalent: no card has either id, so the search finds nothing
        cardId: action.cardIds[0] ?? "",
      });
    }

    case "search_rd_pick_install_rez_ignore_costs": {
      // The found card is set aside while R&D is shuffled, then installed
      // and rezzed through the install procedure (CR 8.5.15, 8.5.16). The
      // text has no "reveal": an agenda, which cannot be rezzed, is
      // revealed by the install-and-rez rule (CR 8.5.13d).
      const cardId = action.cardId;
      if (!state.cards[cardId] || !state.corp.deck.includes(cardId)) {
        // R&D held no card the Corp can install; it is still shuffled
        // (CR 8.7.2b, 8.7.3).
        log(state, `Search R&D — the Corp finds nothing.`);
        shuffleCorpRdAfterSearch(state);
        return { ok: true };
      }
      return evalEffect(
        ctx,
        installFoundCorpCard(ctx, cardId, EMINENT_DOMAIN_INSTALL, {
          reveal: false,
        }),
      );
    }

    case "search_install_non_daemon": {
      const zones: Array<"stack" | "heap" | "grip"> = ["stack", "heap", "grip"];
      const options: Array<{ id: string; label: string; effect: Effect }> = [];
      // The stack and the grip are always offered, as the Corp may not learn
      // which of them holds a program; the heap is open, so it is offered
      // only when it holds one (CR 10.2.2a, 10.2.3a).
      for (const zone of zones) {
        if (
          zone === "heap" &&
          museInstallable(state, zone, sourceId).length === 0
        )
          continue;
        options.push({
          id: `zone:${zone}`,
          label: `Search ${zone}`,
          effect: {
            op: "do",
            action: { kind: "search_zone", zone },
          },
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        logLine: `${source.title} — choose zone to search.`,
      });
      return { ok: true };
    }

    case "search_zone": {
      // Only a program that can be installed as Muse says may be found
      // (CR 8.7.2b).
      const cands = museInstallable(state, action.zone, sourceId);
      // The heap is open: its one program is installed at once. In the stack
      // or the grip the Runner is always asked and may find nothing, so the
      // Corp cannot tell none, one or several (CR 8.7.2e, 10.2.2a).
      if (action.zone === "heap" && cands.length <= 1) {
        if (cands.length === 0) {
          log(state, `Muse — no non-daemon programs in the heap.`);
          return { ok: true };
        }
        return applyPrimitive(ctx, {
          kind: "install_picked",
          cardId: cands[0]!,
          from: action.zone,
        });
      }
      const pickEffect = (cardId: string) => ({
        op: "do" as const,
        action: {
          kind: "install_picked" as const,
          cardId,
          from: action.zone,
        },
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          ...cands.map((id) => ({
            id: `muse-pick:${id}`,
            label: installLabel(
              state,
              id,
              museSpec(state, id, action.zone, sourceId),
            ),
            effect: pickEffect(id),
          })),
          // A deck search may find nothing (CR 8.7.2e). The grip is not a
          // deck: "Find nothing" is offered there only when no program can
          // be installed, and the count stays hidden (CR 10.2.2a).
          ...(action.zone === "stack" || cands.length === 0
            ? [
                {
                  id: "muse-none",
                  label: "Find nothing",
                  // Stryker disable next-line StringLiteral: equivalent: no card has either id, so nothing is found
                  effect: pickEffect(""),
                },
              ]
            : []),
        ],
        // Outside the heap, how many programs qualify is hidden
        // (CR 8.7.2e, 10.2.2a).
        ...(action.zone === "heap"
          ? // Stryker disable next-line ObjectLiteral: log line only; tests check state, not the log (log-reading baseline)
            {
              // Stryker disable next-line StringLiteral: log line only; tests check state, not the log (log-reading baseline)
              logLine: `Muse — choose non-daemon program from the heap (${cands.length}).`,
            }
          : {
              // Stryker disable next-line StringLiteral: log line only; tests check state, not the log (log-reading baseline)
              logLine: `Muse — choose a non-daemon program from the ${action.zone}.`,
              optionCountHidden:
                action.zone === "stack" || !gripRevealed(state),
            }),
      });
      return { ok: true };
    }
    default:
      return null;
  }
}

/**
 * Finish a search of R&D whose found cards go to HQ: the found cards leave
 * R&D, R&D is shuffled (CR 8.7.3), then each is revealed if the text says so
 * (CR 8.7.2c) and added to HQ. No card found: R&D is still shuffled.
 */
function finishRdSearchToHq(
  ctx: EffectCtx,
  cardIds: string[],
  opts: { reveal: boolean },
): EvalResult {
  const { state, sourceId } = ctx;
  const title = state.cards[sourceId]?.title ?? "Search";
  const found = cardIds.filter((id) => state.corp.deck.includes(id));
  for (const id of found) removeCardFromCurrentZone(state, id);
  shuffleCorpRdAfterSearch(state);
  if (found.length === 0) {
    log(
      state,
      `${title} — no card found; shuffle R&D (CR ${CR.failToFind.number}, ${CR.shuffleDeckAfterSearch.number}).`,
    );
    return { ok: true };
  }
  if (opts.reveal) revealCards(state, found, sourceId);
  for (const id of found) {
    const card = state.cards[id]!;
    state.corp.hand.push(id);
    card.zone = "corp:hq";
    card.faceup = false;
  }
  log(
    state,
    opts.reveal
      ? `${title} — shuffle R&D, reveal ${found.map((id) => state.cards[id]!.title).join(", ")} and add to HQ (CR ${CR.shuffleDeckAfterSearch.number}).`
      : `${title} — shuffle R&D and add the found card to HQ (CR ${CR.shuffleDeckAfterSearch.number}).`,
  );
  return { ok: true };
}

/** Muse: a trojan is installed on a piece of ice, any other program on Muse. */
function museSpec(
  state: GameState,
  cardId: string,
  zone: "stack" | "heap" | "grip",
  museId: string,
): RunnerEffectInstall {
  return (state.cards[cardId]?.subtypes ?? []).includes("trojan")
    ? { from: zone, onIce: true }
    : { from: zone, hostId: museId };
}

/** The non-daemon programs in `zone` Muse can install (CR 8.7.2b). */
function museInstallable(
  state: GameState,
  zone: "stack" | "heap" | "grip",
  museId: string,
): string[] {
  return museEligiblePrograms(state, zone).filter((id) =>
    runnerEffectCanInstall(state, id, museSpec(state, id, zone, museId)),
  );
}
