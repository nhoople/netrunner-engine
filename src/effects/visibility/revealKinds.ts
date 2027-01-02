/**
 * Primitive kinds whose procedure is reveal.
 * The effect switch in eval.ts dispatches here.
 */
import { placeCounters } from "../../state/counters/counters.js";
import { gainCredits } from "../../state/keywordsAndCredits/gainCredits.js";
import { gripRevealed } from "../../state/cardFlags/cardDeclarations.js";
import { markNotRezzed } from "../../state/rez/active.js";
import type { GameState } from "../../state/types/game.js";
import { moveCard } from "../../state/zones.js";
import { lookAtCards, revealCards } from "../../state/visibility/reveal.js";
import { corpCardsHiddenFromOpponent } from "../../state/visibility/seatVisibility.js";
import type { EffectCtx, EvalResult } from "../eval.js";
import type { Effect } from "../ir/effect.js";
import { fx } from "../ir/fx.js";
import type { Primitive } from "../ir/primitive.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { removeCardFromCurrentZone } from "../../state/turnAndActions/scoring.js";
import { CR } from "../../timing/labels.js";
import { chooseCards } from "../triggers/chooseCards.js";
import { noteCardRevealed } from "./exposeAndReveal.js";
import { evalEffect, applyPrimitive } from "../eval.js";
import { random } from "../../state/rng.js";
import { shuffleInPlace } from "../../state/rng.js";
import { trashCard } from "../../state/hostingAndTrash/trash.js";
import { runnerEffectCanInstall } from "../install/runnerEffectInstall.js";
import {
  installLabel,
  installRunnerCardEffect,
} from "../install/runnerInstallFromGripKinds.js";

export function applyRevealKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "reveal_install_or_trash": {
      const discount = Math.max(0, action.discount ?? 0);
      const top = state.runner.deck[0];
      if (!top) {
        log(state, `Eureka! — stack empty.`);
        return { ok: true };
      }
      const card = state.cards[top]!;
      revealCards(state, [card.id], sourceId);
      log(state, `Eureka! — reveal ${card.title}.`);
      // "You may install that card, lowering the install cost by 10, if
      // able; otherwise, trash it." Able means the install procedure would
      // go ahead (CR 1.2.3, 8.5.14); a card that cannot be installed, or
      // that the Runner does not install, is trashed.
      const trashIt: Effect = {
        op: "do",
        action: { kind: "trash_top_of_stack" },
      };
      const spec = { from: "stack" as const, discount };
      if (!runnerEffectCanInstall(state, top, spec)) {
        log(state, `Eureka! — ${card.title} cannot be installed; trash it.`);
        return evalEffect(ctx, trashIt);
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "eureka-install",
            label: installLabel(state, top, spec),
            effect: installRunnerCardEffect(top, spec, undefined, trashIt),
          },
          {
            id: "eureka-trash",
            label: `Trash ${card.title}`,
            effect: trashIt,
          },
        ],
      });
      return { ok: true };
    }

    case "may_reveal_peek_rd_top_for_chosen_type_gain": {
      const chosen = action.cardType;
      const credits = action.credits ?? 0;
      if (state.corp.deck.length === 0) {
        log(state, `Look top of R&D — deck empty.`);
        return { ok: true };
      }
      const topId = state.corp.deck[0]!;
      const top = state.cards[topId];
      lookAtCards(state, [topId], sourceId);
      log(state, `Look R&D top; chosen type ${chosen}.`);
      // The choice opens whether or not the card has the chosen type, with
      // only "decline" when it does not: whether a choice opens would tell
      // the Runner the type of a card in R&D (CR 10.2.2a, 10.2.2b, 1.21.2),
      // as FX-hidden-picks settled for the other looks at R&D. The reveal's
      // id names the card, so the seat filter shows the Runner one hidden
      // option either way (choiceCountHiddenFrom).
      const matches = top.type === chosen;
      const revealAndGain: Effect = {
        op: "seq",
        effects: [
          { op: "do", action: { kind: "reveal_top_of_rd" } },
          {
            op: "do",
            // Stryker disable next-line StringLiteral: an empty side falls back to the source card's side, the Corp's (resolveSide)
            action: { kind: "gain_credits", side: "corp", amount: credits },
          },
        ],
      };
      if (
        !openPendingChoose(state, {
          sourceId,
          chooser: "corp",
          options: [
            ...(matches
              ? [
                  {
                    id: `reveal-gain:${topId}`,
                    label: `Reveal ${top.title} and gain ${credits}¢`,
                    effect: revealAndGain,
                  },
                ]
              : []),
            {
              id: "decline",
              label: "Decline to reveal",
              effect: {
                op: "do",
                action: { kind: "gain_credits", side: "corp", amount: 0 },
              },
            },
          ],
        })
      )
        return { ok: true };
      // Stryker disable next-line StringLiteral,CallExpression: log text only; tests check the state, not the log (log-reading baseline)
      log(state, `The Corp looked at the top card of R&D.`);
      return { ok: true };
    }

    case "reveal_corp_hand_card": {
      const cardId = action.cardId;
      const card = state.cards[cardId];
      if (!card || !state.corp.hand.includes(cardId)) {
        log(state, `Reveal HQ card — not in HQ.`);
        return { ok: true };
      }
      // Revealed, not turned faceup (CR 1.21.3a).
      revealCards(state, [card.id], sourceId);
      log(state, `Reveal ${card.title} from HQ.`);
      return { ok: true };
    }

    case "may_corp_reveal_agenda_from_hq": {
      const agendas = state.corp.hand.filter(
        (id) => state.cards[id].type === "agenda",
      );
      const elseEff = action.else;
      const thenEff = action.then;
      // Which HQ cards are agendas is hidden from the Runner, so while HQ
      // holds a card they may not see the Corp is asked, with only Decline
      // when no agenda is there, and the Runner sees neither how many
      // agendas are on offer nor whether any is (CR 10.2.2a, 10.2.2b; as
      // the look at R&D beside it). With every HQ card open, or HQ empty,
      // the Runner knows already (CR 10.2.3a).
      const countHidden = corpCardsHiddenFromOpponent(state, state.corp.hand);
      if (agendas.length === 0 && !countHidden) {
        log(state, `Reveal agenda from HQ — none in HQ.`);
        if (elseEff) return evalEffect(ctx, elseEff);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        ...(countHidden ? { optionCountHidden: true } : {}),
        options: [
          ...agendas.map((id) => ({
            id: `reveal-hq:${id}`,
            label: `Reveal ${state.cards[id].title}`,
            effect: {
              op: "seq" as const,
              effects: [
                {
                  op: "do" as const,
                  action: {
                    kind: "reveal_corp_hand_card" as const,
                    cardId: id,
                  },
                },
                ...(thenEff ? [structuredClone(thenEff)] : []),
              ],
            },
          })),
          {
            id: "decline",
            label: "Decline",
            effect: elseEff
              ? structuredClone(elseEff)
              : {
                  op: "do" as const,
                  action: { kind: "gain_credits", side: "corp", amount: 0 },
                },
          },
        ],
        logLine: `Corp may reveal an agenda from HQ.`,
      });
      return { ok: true };
    }

    case "reveal_installed_to_verify": {
      const card = state.cards[action.cardId];
      if (!card) return { ok: true };
      // Shown to both players, and it stays facedown (CR 1.21.3a).
      revealCards(
        state,
        [card.id],
        sourceId,
        card.type === "agenda" || action.forRez
          ? CR.revealForInstallAndRez
          : CR.revealForAbilityLimitations,
      );
      return { ok: true };
    }

    case "reveal_top_stack_to_grip_place_hosted_credits": {
      const top = state.runner.deck[0];
      if (!top) {
        log(state, `Reveal top of stack — empty.`);
        return { ok: true };
      }
      state.runner.deck.shift();
      const card = state.cards[top]!;
      const cost = card.playCost ?? card.installCost ?? 0;
      placeCounters(state, source.id, "credit", cost);
      state.runner.hand.push(top);
      card.zone = "runner:grip";
      revealCards(state, [card.id], sourceId);
      log(
        state,
        `Reveal ${card.title} — place ${cost}¢ on ${source.title}; add to grip.`,
      );
      return { ok: true };
    }

    case "reveal_top_n_rd": {
      const n = Math.max(0, action.n ?? 1);
      const top = state.corp.deck.slice(0, Math.min(n, state.corp.deck.length));
      if (top.length === 0) {
        log(state, `${source.title} — R&D empty (reveal).`);
        return { ok: true };
      }
      for (const id of top) {
        revealCards(state, [id], sourceId);
        log(state, `${source.title} reveals ${state.cards[id]!.title}.`);
      }
      return { ok: true };
    }

    case "reveal_top_n_rd_trash_one": {
      const n = action.n ?? 1;
      if (state.turn.rdLookedCards.length > 0) {
        return {
          ok: false,
          error: "R&D look already in progress.",
          cites: [],
        };
      }
      const taken = state.corp.deck.splice(
        0,
        Math.min(n, state.corp.deck.length),
      );
      if (taken.length === 0) {
        log(state, `${source.title} — R&D empty.`);
        return { ok: true };
      }
      state.turn.rdLookedCards = taken;
      state.turn.rdArrangePlaced = [];
      state.turn.rdArrangeThenMayDrawIfUnprotected = false;
      for (const id of taken) {
        // Revealed, not turned faceup (CR 1.21.3a).
        revealCards(state, [id], sourceId);
        log(state, `${source.title} reveals ${state.cards[id].title}.`);
      }
      if (taken.length === 1) {
        return applyPrimitive(ctx, {
          kind: "reveal_top_n_rd_trash_picked",
          cardId: taken[0]!,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: taken.map((id) => ({
          id: `stargate-trash:${id}`,
          label: `Trash ${state.cards[id].title}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "reveal_top_n_rd_trash_picked" as const,
              cardId: id,
            },
          },
        })),
        logLine: `${source.title} — choose 1 revealed card to trash.`,
      });
      return { ok: true };
    }

    case "reveal_top_n_rd_trash_picked": {
      const cardId = action.cardId;
      const idx = state.turn.rdLookedCards.indexOf(cardId);
      if (idx < 0) {
        log(state, `Stargate trash — card not in reveal zone.`);
        return { ok: true };
      }
      state.turn.rdLookedCards.splice(idx, 1);
      trashCard(state, cardId, { by: source.side });
      log(state, `${source.title} — trash ${state.cards[cardId]!.title}.`);
      // Remaining revealed cards return to top of R&D in relative order
      // (first revealed stays top).
      const rest = state.turn.rdLookedCards;
      state.turn.rdLookedCards = [];
      for (let i = rest.length - 1; i >= 0; i--) {
        const id = rest[i]!;
        state.cards[id]!.faceup = false;
        state.cards[id]!.zone = "corp:rd";
        state.corp.deck.unshift(id);
      }
      return { ok: true };
    }

    case "reveal_hyoubu_grip_random_or_stack_top": {
      const gripOk = state.runner.hand.length > 0;
      const stackOk = state.runner.deck.length > 0;
      if (!gripOk && !stackOk) {
        log(state, `${source.title} — nothing to reveal.`);
        return { ok: true };
      }
      const options: import("../ir/effect.js").ChoiceOption[] = [];
      if (gripOk) {
        options.push({
          id: "reveal-grip",
          label: "Reveal 1 card from the grip at random",
          effect: {
            op: "do" as const,
            action: { kind: "reveal_hyoubu_grip_random" as const },
          },
        });
      }
      if (stackOk) {
        options.push({
          id: "reveal-stack",
          label: "Reveal the top card of the stack",
          effect: {
            op: "do" as const,
            action: { kind: "reveal_hyoubu_stack_top" as const },
          },
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        logLine: `${source.title} — choose grip-random or stack-top reveal.`,
      });
      return { ok: true };
    }

    case "reveal_hyoubu_grip_random": {
      if (state.runner.hand.length === 0) {
        log(state, `${source.title} — grip empty.`);
        return { ok: true };
      }
      const pick =
        state.runner.hand[
          Math.floor(random(state) * state.runner.hand.length)
        ]!;
      noteCardRevealed(state, pick, sourceId);
      revealCards(state, [pick], sourceId);
      log(
        state,
        `${source.title} — reveal ${state.cards[pick]!.title} from grip.`,
      );
      return { ok: true };
    }

    case "reveal_hyoubu_stack_top": {
      const top = state.runner.deck[0];
      if (!top) {
        log(state, `${source.title} — stack empty.`);
        return { ok: true };
      }
      noteCardRevealed(state, top, sourceId);
      revealCards(state, [top], sourceId);
      log(
        state,
        `${source.title} — reveal ${state.cards[top]!.title} (stack top).`,
      );
      return { ok: true };
    }

    case "reveal_hq_forbid_steal_trash_copies_this_run": {
      if (!state.run) {
        log(state, `${source.title} — reveal HQ requires an active run.`);
        return { ok: true };
      }
      const hq = [...state.corp.hand];
      if (hq.length === 0) {
        log(state, `${source.title} — HQ empty.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: hq.map((id) => ({
          id: `reveal:${id}`,
          label: `Reveal ${state.cards[id]!.title}`,
          effect: {
            op: "seq" as const,
            effects: [
              {
                op: "do" as const,
                action: { kind: "reveal_corp_hand_card" as const, cardId: id },
              },
              {
                op: "do" as const,
                action: {
                  kind: "forbid_steal_trash_title_this_run" as const,
                  title: state.cards[id]!.title,
                },
              },
            ],
          },
        })),
        logLine: `${source.title} — reveal 1 card in HQ.`,
      });
      return { ok: true };
    }

    case "reveal_hq": {
      // Executive Wiretaps: "Reveal all cards in HQ" (CR 1.21.3).
      revealCards(state, [...state.corp.hand], sourceId);
      log(
        state,
        `${source?.title ?? sourceId} — reveal all ${state.corp.hand.length} card(s) in HQ (CR ${CR.reveal.number}).`,
      );
      return { ok: true };
    }

    case "reveal_hq_gain_credits": {
      // "Reveal up to N cards in HQ": the Corp says which, and how many
      // (CR 1.15.2). "Reveal all cards in HQ" leaves nothing to choose; the
      // card data writes it as 99.
      const all = action.maxCards >= 99;
      if (!action.cardIds && !all) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: [...state.corp.hand],
            count: action.maxCards,
            upTo: true,
            purpose: "resume",
            label: "reveal",
            resume: {
              kind: "reveal_hq_gain_credits",
              maxCards: action.maxCards,
              creditsEach: action.creditsEach,
            },
          }),
        );
      }
      const shown = (action.cardIds ?? state.corp.hand).filter((id) =>
        state.corp.hand.includes(id),
      );
      revealCards(state, shown, sourceId);
      const gain = shown.length * action.creditsEach;
      gainCredits(state, "corp", gain, sourceId);
      log(
        state,
        `Reveal ${shown.length} card(s) from HQ → gain ${gain}¢ (${action.creditsEach}¢ each).`,
      );
      return { ok: true };
    }

    case "reveal_runner_stack_top_to_grip": {
      const cardId = action.cardId;
      if (state.runner.deck[0] !== cardId) {
        log(state, `Reveal stack top — card is no longer on top.`);
        return { ok: true };
      }
      state.runner.deck.shift();
      state.runner.hand.push(cardId);
      const card = state.cards[cardId]!;
      card.zone = "runner:grip";
      revealCards(state, [card.id], sourceId);
      log(state, `Reveal ${card.title} from top of stack → grip.`);
      return { ok: true };
    }

    case "reveal_top_of_rd": {
      const topId = state.corp.deck[0];
      if (!topId) {
        log(state, `${source.title} — reveal top of R&D: empty.`);
        return { ok: true };
      }
      const top = state.cards[topId]!;
      // Revealed, not turned faceup; it stays on top (CR 1.21.3, 1.21.3a).
      revealCards(state, [top.id], sourceId);
      log(state, `${source.title} — reveal top of R&D (${top.title}).`);
      return { ok: true };
    }

    case "reveal_top_n": {
      const n = Math.max(0, action.n ?? 0);
      const revealed = state.runner.deck.splice(
        0,
        Math.min(n, state.runner.deck.length),
      );
      if (revealed.length === 0) {
        log(state, `${source.title} — reveal top of stack: empty.`);
        return { ok: true };
      }
      // Revealed, not turned faceup (CR 1.21.3).
      revealCards(state, revealed, sourceId);
      if (revealed.length === 1) {
        return applyPrimitive(ctx, {
          kind: "pick_revealed",
          cardId: revealed[0]!,
          revealedIds: revealed,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: revealed.map((id) => {
          const card = state.cards[id]!;
          const cost = card.playCost ?? card.installCost ?? 0;
          return {
            id: `loot:${id}`,
            label: `Add ${card.title} to grip (Corp gains ${cost}¢)`,
            effect: {
              op: "do" as const,
              action: {
                kind: "pick_revealed" as const,
                cardId: id,
                revealedIds: revealed,
              },
            },
          };
        }),
        logLine: `${source.title} — Corp chooses 1 of ${revealed.length} revealed card(s).`,
      });
      return { ok: true };
    }

    case "reveal_grip_may_trash_chosen_encounter_type": {
      const grip = [...state.runner.hand];
      revealCards(state, grip, sourceId);
      log(state, `${source.title} — reveal grip (${grip.length}).`);
      const chosen = state.run?.encounter?.chosenCardType;
      if (!chosen) {
        log(state, `Reveal grip — no encounter card type chosen.`);
        return { ok: true };
      }
      const matches = grip.filter((id) => state.cards[id]?.type === chosen);
      const options: Array<{ id: string; label: string; effect: Effect }> = [
        {
          id: "decline-trash",
          label: "Decline to trash",
          effect: {
            op: "do",
            action: { kind: "gain_credits", side: "corp", amount: 0 },
          },
        },
      ];
      for (const id of matches) {
        options.push({
          id: `trash-grip:${id}`,
          label: `Trash ${state.cards[id]!.title}`,
          effect: {
            op: "do",
            action: { kind: "trash_grip_card", cardId: id },
          },
        });
      }
      if (matches.length === 0) {
        log(state, `${source.title} — no revealed ${chosen} cards to trash.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        logLine: `${source.title} — may trash 1 revealed ${chosen}.`,
      });
      return { ok: true };
    }

    case "reveal_may_advance": {
      const types: Array<import("../../state/types/shared.js").CardType> = [
        "event",
        "hardware",
        "program",
        "resource",
      ];
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: types.map((t) => ({
          id: `fg-type:${t}`,
          label: `Choose ${t}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "focus_group_after_type" as const,
              cardType: t,
            },
          },
        })),
        logLine: `${source.title} — choose a card type.`,
      });
      return { ok: true };
    }

    case "reveal_gain": {
      const subtype = action.subtype.toLowerCase();
      const inGrip = state.runner.hand.filter((id) =>
        (state.cards[id]?.subtypes ?? []).some(
          (s) => s.toLowerCase() === subtype,
        ),
      );
      // Which grip cards have the subtype is hidden from the Corp, so with
      // any card in the grip the Runner is asked, for up to the grip's size,
      // and the Corp sees neither how many are on offer nor whether any is
      // (CR 10.2.2a, 10.2.2b; as Madani). The grip's size is open
      // (CR 10.2.3a): with an empty grip nothing is asked.
      // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: with an empty grip chooseCards asks for 0 cards and finishes at once with no pick; this return only keeps the log true
      if (state.runner.hand.length === 0) {
        // Stryker disable next-line StringLiteral,CallExpression: log only; tests check the state, not the log (log-reading baseline)
        log(state, `Meeting of Minds — the grip is empty; nothing to reveal.`);
        return { ok: true };
      }
      // "Reveal any number": the Runner says which (CR 1.15.2).
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "runner",
            candidates: inGrip,
            count: state.runner.hand.length,
            optionCountHidden: !gripRevealed(state),
            upTo: true,
            purpose: "resume",
            label: `reveal from the grip (${subtype})`,
            resume: { kind: "reveal_gain", subtype: action.subtype },
          }),
        );
      }
      const shown = action.cardIds.filter((id) => inGrip.includes(id));
      gainCredits(state, "runner", shown.length, sourceId);
      // Revealed cards are shown to both players and stay in the grip (CR 1.21.3).
      revealCards(state, shown, sourceId);
      log(
        state,
        shown.length > 0
          ? `Meeting of Minds — ${shown.length} card(s) revealed from the grip, gain ${shown.length}¢.`
          : `Meeting of Minds — reveal no cards.`,
      );
      return { ok: true };
    }

    case "may_reveal_shuffle_agendas_into_rd": {
      const max = Math.max(0, action.max);
      // Asked whenever an agenda is there or HQ or Archives holds a card
      // the Runner may not see: which of those are agendas is hidden
      // (CR 4.4.6c, 10.2.2a, 10.2.2b).
      if (
        max <= 0 ||
        (agendasInHqOrArchives(state).length === 0 &&
          !hqOrArchivesHidden(state))
      ) {
        // Stryker disable next-line StringLiteral,CallExpression: log only; tests check the state, not the log (log-reading baseline)
        log(state, `Reveal/shuffle agendas into R&D — none available.`);
        return { ok: true };
      }
      offerAgendaReveal(state, sourceId, max, [], action.creditsEach ?? 0);
      return { ok: true };
    }

    case "reveal_shuffle_agenda_into_rd": {
      // Attitude Adjustment, Gatekeeper, Descent: each pick reveals one agenda
      // (CR 1.21.3). The credits for all of them are one gain (CR 9.12.2b).
      // "Then shuffle those agendas into R&D" happens once, after the last pick or Done, so an agenda the Corp
      // chose is never left unshuffled (CR 1.2.1, 1.21.6).
      const creditsEach = action.creditsEach ?? 0;
      const card = action.cardId ? state.cards[action.cardId] : undefined;
      const chosen = [...action.exclude];
      if (card && card.type === "agenda") {
        revealCards(state, [card.id], sourceId);
        log(state, `Reveal ${card.title}.`);
      }
      if (
        action.cardId &&
        action.remainingAfter > 0 &&
        (agendasInHqOrArchives(state, chosen).length > 0 ||
          hqOrArchivesHidden(state))
      ) {
        offerAgendaReveal(
          state,
          sourceId,
          action.remainingAfter,
          chosen,
          creditsEach,
        );
        return { ok: true };
      }
      const gain = creditsEach * chosen.length;
      // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: with nothing revealed, the second part gains and shuffles nothing
      if (gain > 0 && !action.revealsDone) {
        // Attitude Adjustment's reveals are one sentence and its gain and
        // shuffle the next: abilities that met their condition on the reveals
        // resolve between the two (CR 9.11.3, 10.3.5).
        return evalEffect(ctx, {
          op: "seq",
          oneInstruction: false,
          effects: [
            { op: "seq", effects: [] },
            {
              op: "do",
              action: {
                kind: "reveal_shuffle_agenda_into_rd",
                remainingAfter: 0,
                exclude: chosen,
                creditsEach,
                revealsDone: true,
              },
            },
          ],
        });
      }
      // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: a gain of 0 is no gain
      if (gain > 0) {
        gainCredits(state, "corp", gain, sourceId);
        log(state, `Gain ${gain}¢ → ${state.corp.credits}¢.`);
      }
      for (const id of chosen) {
        if (state.cards[id]?.type !== "agenda") continue;
        moveCard(state, id, "corp:rd");
        state.cards[id]!.faceup = false;
      }
      if (chosen.length > 0) {
        shuffleInPlace(state, state.corp.deck);
        log(state, `Shuffle ${chosen.length} revealed agenda(s) into R&D.`);
      }
      return { ok: true };
    }

    case "reveal_agenda_hq_or_archives_gain_ap_shuffle": {
      const agendas: string[] = [];
      for (const id of state.corp.hand) {
        if (state.cards[id]?.type === "agenda") agendas.push(id);
      }
      for (const id of state.corp.discardPile) {
        if (state.cards[id]?.type === "agenda") agendas.push(id);
      }
      // Asked whenever an agenda is there or HQ or Archives holds a card
      // the Runner may not see, with the count hidden in the second case:
      // which of those are agendas is hidden (CR 4.4.6c, 10.2.2a, 10.2.2b).
      // The reveal is not optional, so "none" is offered only when no
      // agenda is there.
      const countHidden = hqOrArchivesHidden(state);
      if (agendas.length === 0 && !countHidden) {
        // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
        log(state, `${source.title} — no agenda in HQ or Archives to reveal.`);
        return { ok: true };
      }
      const finish = (cardId: string): EvalResult => {
        const card = state.cards[cardId];
        if (!card || card.type !== "agenda") {
          log(state, `Reveal agenda — not an agenda.`);
          return { ok: true };
        }
        removeCardFromCurrentZone(state, cardId);
        state.corp.deck.push(cardId);
        card.zone = "corp:rd";
        card.faceup = false;
        markNotRezzed(card);
        const ap = card.agendaPoints ?? 0;
        gainCredits(state, "corp", ap, sourceId);
        shuffleInPlace(state, state.corp.deck);
        revealCards(state, [card.id], sourceId);
        log(
          state,
          `Reveal ${card.title}, gain ${ap}¢ → ${state.corp.credits}¢, shuffle into R&D.`,
        );
        return { ok: true };
      };
      if (agendas.length === 1 && !countHidden) return finish(agendas[0]!);
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        ...(countHidden ? { optionCountHidden: true } : {}),
        options:
          agendas.length === 0
            ? [
                {
                  id: "none",
                  label: "No agenda in HQ or Archives",
                  effect: fx.seq(),
                },
              ]
            : agendas.map((id) => ({
                id: `drudge-agenda:${id}`,
                label: `Reveal ${state.cards[id]!.title} (gain ${state.cards[id]!.agendaPoints ?? 0}¢)`,
                effect: {
                  op: "do" as const,
                  action: {
                    kind: "reveal_shuffle_agenda_into_rd" as const,
                    cardId: id,
                    remainingAfter: 0,
                    exclude: [id],
                    creditsEach: state.cards[id]!.agendaPoints ?? 0,
                  },
                },
              })),
        // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
        logLine: `${source.title} — choose an agenda in HQ or Archives to reveal.`,
      });
      return { ok: true };
    }

    case "reveal_top_stack_may_install_program_or_hardware": {
      const top = state.runner.deck[0];
      if (!top) {
        log(state, `Reveal top of stack — empty.`);
        return { ok: true };
      }
      const card = state.cards[top]!;
      revealCards(state, [card.id], sourceId);
      log(state, `Reveal top of stack — ${card.title}.`);
      if (card.type !== "program" && card.type !== "hardware") {
        card.faceup = false;
        log(
          state,
          `${card.title} is not a program or hardware — leave on top.`,
        );
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "decline-install",
            label: `Leave ${card.title} on top of stack`,
            effect: {
              op: "do" as const,
              action: { kind: "gain_credits", side: "runner", amount: 0 },
            },
          },
          {
            id: `install-top:${top}`,
            label: `Install ${card.title}`,
            effect: {
              op: "do" as const,
              action: {
                kind: "install_stack_card" as const,
                cardId: top,
                discount: 0,
              },
            },
          },
        ],
        logLine: `${source.title} — may install revealed ${card.title} from stack.`,
      });
      return { ok: true };
    }

    case "reveal_top_rd_corp_may_draw": {
      if (state.corp.deck.length === 0) {
        log(state, `${source.title} — R&D empty.`);
        return { ok: true };
      }
      // Deck top is index 0 (commitDraw shifts); the bottom is the last card.
      const topId = state.corp.deck[0]!;
      const top = state.cards[topId]!;
      // Revealed, not turned faceup (CR 1.21.3a).
      revealCards(state, [top.id], sourceId);
      log(state, `${source.title} — reveal top of R&D: ${top.title}.`);
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "draw",
            label: `Draw ${top.title}`,
            effect: {
              op: "do",
              action: { kind: "draw_top_rd_to_hand" as const },
            },
          },
          {
            id: "decline",
            label: "Leave on top",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "corp", amount: 0 },
            },
          },
        ],
      });
      return { ok: true };
    }

    case "reveal_grip": {
      revealCards(state, state.runner.hand, sourceId);
      log(
        state,
        `${source.title} — reveal grip (${state.runner.hand.length}).`,
      );
      return { ok: true };
    }

    case "reveal_grip_may_trash_one": {
      if (state.runner.hand.length === 0) {
        log(state, `${source.title} — grip empty.`);
        return { ok: true };
      }
      revealCards(state, state.runner.hand, sourceId);
      log(
        state,
        `${source.title} — reveal grip (${state.runner.hand.length}).`,
      );
      if (state.runner.hand.length === 1) {
        return applyPrimitive(ctx, {
          kind: "trash_from_grip",
          cardId: state.runner.hand[0]!,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: state.runner.hand.map((id) => ({
          id: `trash-grip:${id}`,
          label: `Trash ${state.cards[id]!.title}`,
          effect: {
            op: "do" as const,
            action: { kind: "trash_from_grip" as const, cardId: id },
          },
        })),
      });
      return { ok: true };
    }
    default:
      return null;
  }
}

/** Agendas in HQ and Archives not yet chosen (Attitude Adjustment and the rest). */
function agendasInHqOrArchives(
  state: GameState,
  // Stryker disable next-line ArrayDeclaration: Stryker's placeholder string is no card id, so it excludes nothing
  exclude: readonly string[] = [],
): string[] {
  return [...state.corp.hand, ...state.corp.discardPile].filter(
    (id) => !exclude.includes(id) && state.cards[id]?.type === "agenda",
  );
}

/** HQ or Archives holds a card the Runner or a spectator may not see. */
function hqOrArchivesHidden(state: GameState): boolean {
  return corpCardsHiddenFromOpponent(state, [
    ...state.corp.hand,
    ...state.corp.discardPile,
  ]);
}

/**
 * Offer the next agenda to reveal, or Done. Done carries the picks so far,
 * so it still shuffles them into R&D.
 */
function offerAgendaReveal(
  state: GameState,
  sourceId: string,
  remaining: number,
  chosen: string[],
  creditsEach: number,
): void {
  const left = agendasInHqOrArchives(state, chosen);
  openPendingChoose(state, {
    sourceId,
    chooser: "corp",
    ...(hqOrArchivesHidden(state) ? { optionCountHidden: true } : {}),
    options: [
      {
        id: "done-agendas",
        label: "Done",
        effect: {
          op: "do",
          action: {
            kind: "reveal_shuffle_agenda_into_rd",
            remainingAfter: 0,
            exclude: chosen,
            creditsEach,
          },
        },
      },
      ...left.map((id) => ({
        id: `shuffle-agenda:${id}`,
        label: `Reveal ${state.cards[id]!.title} and shuffle into R&D`,
        effect: {
          op: "do" as const,
          action: {
            kind: "reveal_shuffle_agenda_into_rd" as const,
            cardId: id,
            remainingAfter: remaining - 1,
            exclude: [...chosen, id],
            creditsEach,
          },
        },
      })),
    ],
    // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
    logLine: `Reveal up to ${remaining} agenda(s) in HQ/Archives and shuffle into R&D.`,
  });
}
