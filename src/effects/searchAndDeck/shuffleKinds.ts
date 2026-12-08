/**
 * Primitive kinds whose procedure is shuffle.
 * The effect switch in eval.ts dispatches here.
 */
import { markNotRezzed } from "../../state/rez/active.js";
import { revealCards } from "../../state/visibility/reveal.js";
import type { EffectCtx, EvalResult } from "../eval.js";
import type { Primitive } from "../ir/primitive.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { removeCardFromCurrentZone } from "../../state/turnAndActions/scoring.js";
import { CR } from "../../timing/labels.js";
import {
  heapCardsWithTrashAbilities,
  rfgRunnerSetAside,
} from "./searchAndArrange.js";
import { applyPrimitive, evalEffect } from "../eval.js";
import {
  shuffleRunnerSetAsideIntoStack,
  shuffleRunnerStack,
} from "../install/runnerInstall.js";
import { random } from "../../state/rng.js";
import { pickRandomSubset, shuffleInPlace } from "../../state/rng.js";
import { chooseCards } from "../triggers/chooseCards.js";
import { unhostAllFrom, unhostCard } from "../../state/hostingAndTrash/host.js";
import { uninstallCard } from "../../state/uninstallAndPosition/uninstall.js";
import { moveCard } from "../../state/zones.js";

export function applyShuffleKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "add_hq_to_bottom_rd": {
      // Disposable HQ: "you may add any number of cards from HQ to the
      // bottom of R&D." The Corp, who resolves it, chooses which cards and
      // their order: each pick goes under the ones before it (CR 1.14.5,
      // 1.15.2). The Runner does not see which cards (CR 10.2.2a).
      if (!action.cardIds) {
        if (state.corp.hand.length === 0) {
          log(state, `${source.title} — HQ is empty.`);
          return { ok: true };
        }
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: [...state.corp.hand],
            count: state.corp.hand.length,
            upTo: true,
            purpose: "resume",
            label: "add to the bottom of R&D (each under the last)",
            resume: { ...action },
          }),
        );
      }
      const moved = action.cardIds.filter((id) => state.corp.hand.includes(id));
      for (const id of moved) {
        removeCardFromCurrentZone(state, id);
        state.corp.deck.push(id);
        const card = state.cards[id]!;
        card.zone = "corp:rd";
        card.faceup = false;
      }
      log(
        state,
        `${source.title} — add ${moved.length} HQ card(s) to the bottom of R&D.`,
      );
      return { ok: true };
    }

    case "shuffle_hq_to_rd": {
      // The Corp chooses which cards leave HQ (CR 1.15.2). When the
      // instruction takes all of HQ there is nothing to choose.
      return evalEffect(
        ctx,
        chooseCards({
          chooser: "corp",
          candidates: [...state.corp.hand],
          count: action.amount,
          purpose: "shuffle_hq_to_rd",
        }),
      );
    }

    case "shuffle_any_number_hq_to_rd": {
      if (state.corp.hand.length === 0) {
        log(state, `Shuffle from HQ into R&D — HQ empty.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          ...state.corp.hand.map((id) => {
            const c = state.cards[id]!;
            return {
              id: `shuffle-hq:${id}`,
              label: `Shuffle ${c.title} into R&D`,
              effect: {
                op: "seq" as const,
                effects: [
                  {
                    op: "do" as const,
                    action: {
                      kind: "shuffle_hq_card_into_rd" as const,
                      cardId: id,
                    },
                  },
                  {
                    op: "do" as const,
                    action: { kind: "shuffle_any_number_hq_to_rd" as const },
                  },
                ],
              },
            };
          }),
          {
            id: "shuffle-done",
            label: "Done",
            effect: {
              op: "do" as const,
              action: { kind: "gain_credits", side: "corp", amount: 0 },
            },
          },
        ],
        logLine: `May shuffle any number of cards from HQ into R&D.`,
      });
      return { ok: true };
    }

    case "shuffle_hq_card_into_rd": {
      const cardId = action.cardId;
      const idx = state.corp.hand.indexOf(cardId);
      if (idx < 0) {
        log(state, `Shuffle HQ card into R&D — not in HQ.`);
        return { ok: true };
      }
      state.corp.hand.splice(idx, 1);
      state.corp.deck.push(cardId);
      const card = state.cards[cardId];
      card.zone = "corp:rd";
      card.faceup = false;
      shuffleInPlace(state, state.corp.deck);
      log(
        state,
        `Shuffle ${card.title} from HQ into R&D (CR ${CR.drawing.number}).`,
      );
      return { ok: true };
    }

    case "shuffle_archives_to_rd": {
      // "Shuffle up to N cards from Archives into R&D": the Corp chooses
      // the cards (CR 1.15.2) and R&D is shuffled even when none move.
      // Without "up to" the Corp shuffles N, or as many as it can
      // (CR 1.15.2e).
      return evalEffect(
        ctx,
        chooseCards({
          chooser: "corp",
          candidates: [...state.corp.discardPile],
          count: action.amount,
          upTo: !action.exactly,
          purpose: "shuffle_archives_to_rd",
        }),
      );
    }

    case "shuffle_n_installed_runner_remaining": {
      // Neurostasis: "choose 1 installed Runner card for each advancement
      // token ... The Runner must shuffle the chosen cards into the stack."
      // The Corp chooses every card first, then they are shuffled in
      // together, so a host shuffled in cannot take a chosen hosted card
      // with it before it is chosen (CR 1.2.1, 1.13.13).
      const remaining = Math.max(0, action.remaining ?? 0);
      if (remaining <= 0) return { ok: true };
      const installed: string[] = [];
      for (const id of state.runner.installed) {
        if (!state.cards[id]?.hostId) installed.push(id);
      }
      for (const card of Object.values(state.cards)) {
        if (
          card.side === "runner" &&
          card.hostId &&
          card.zone !== "runner:stack" &&
          !installed.includes(card.id)
        ) {
          installed.push(card.id);
        }
      }
      if (action.cardIds) {
        // Hosted picks move before their hosts, so uninstalling a host
        // does not release a chosen card first (CR 1.13.13).
        const chosen = action.cardIds
          .filter((id) => installed.includes(id))
          .sort(
            (a, b) =>
              Number(Boolean(state.cards[b]?.hostId)) -
              Number(Boolean(state.cards[a]?.hostId)),
          );
        for (const id of chosen) {
          const r = applyPrimitive(ctx, {
            kind: "shuffle_runner_card_into_stack",
            cardId: id,
          });
          if (!r.ok) return r;
        }
        return { ok: true };
      }
      if (installed.length === 0) {
        log(state, `Shuffle installed Runner cards — none installed.`);
        return { ok: true };
      }
      return evalEffect(
        ctx,
        chooseCards({
          chooser: "corp",
          candidates: installed,
          count: Math.min(remaining, installed.length),
          purpose: "resume",
          label: "shuffle into the stack",
          open: true,
          resume: { kind: "shuffle_n_installed_runner_remaining", remaining },
        }),
      );
    }

    case "shuffle_pick_continue": {
      const need = action.need;
      const selected = [...action.selected];
      const aside = state.runner.setAside ?? [];
      if (selected.length >= need) {
        return applyPrimitive(ctx, {
          kind: "shuffle_selected_rfg_rest",
          cardIds: selected.slice(0, need),
        });
      }
      const remaining = aside.filter((id) => !selected.includes(id));
      const left = need - selected.length;
      if (remaining.length <= left) {
        return applyPrimitive(ctx, {
          kind: "shuffle_selected_rfg_rest",
          cardIds: [...selected, ...remaining],
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: remaining.map((id) => ({
          id: `gacha-shuf:${id}`,
          label: `Shuffle ${state.cards[id]!.title} into stack (${selected.length + 1}/${need})`,
          effect: {
            op: "do" as const,
            action: {
              kind: "shuffle_pick_continue" as const,
              need,
              selected: [...selected, id],
            },
          },
        })),
      });
      return { ok: true };
    }

    case "shuffle_selected_rfg_rest": {
      const pick = new Set(action.cardIds);
      const aside = [...(state.runner.setAside ?? [])];
      const toStack: string[] = [];
      for (const id of aside) {
        if (pick.has(id)) toStack.push(id);
      }
      // Move selected to stack first, then RFG the rest still set-aside.
      state.runner.setAside = aside.filter((id) => !pick.has(id));
      for (const id of toStack) {
        state.runner.deck.push(id);
        state.cards[id]!.zone = "runner:stack";
        state.cards[id]!.faceup = false;
      }
      const rfgCount = (state.runner.setAside ?? []).length;
      rfgRunnerSetAside(state);
      if (toStack.length > 0) shuffleRunnerStack(state);
      log(
        state,
        `Gachapon — shuffle ${toStack.length} into stack; remove ${rfgCount} from the game.`,
      );
      return { ok: true };
    }

    case "shuffle_up_to_n_heap_cards_with_trash_abilities_into_stack": {
      const per = Math.max(0, action.nPerPowerCounter ?? 2);
      const power = source.powerCounters ?? 0;
      const max = per * power;
      if (max <= 0) {
        log(
          state,
          `${source.title} — no power counters; nothing to shuffle from heap.`,
        );
        return { ok: true };
      }
      const withTrash = heapCardsWithTrashAbilities(state);
      if (withTrash.length === 0) {
        log(state, `${source.title} — no heap cards with [trash] abilities.`);
        return { ok: true };
      }
      return applyPrimitive(ctx, {
        kind: "shuffle_up_to_n_heap_cards_with_trash_abilities_into_stack_continue",
        maxRemaining: max,
        selected: [],
      });
    }

    case "shuffle_up_to_n_heap_cards_with_trash_abilities_into_stack_continue": {
      const selected = [...action.selected];
      const withTrash = heapCardsWithTrashAbilities(state).filter(
        (id) => !selected.includes(id),
      );
      if (action.maxRemaining <= 0 || withTrash.length === 0) {
        for (const id of selected) {
          if (!state.runner.discardPile.includes(id)) continue;
          state.runner.discardPile = state.runner.discardPile.filter(
            (x) => x !== id,
          );
          state.runner.deck.push(id);
          state.cards[id]!.zone = "runner:stack";
          state.cards[id]!.faceup = false;
        }
        if (selected.length > 0) shuffleRunnerStack(state);
        log(
          state,
          `${source.title} — shuffle ${selected.length} heap card(s) with [trash] into stack.`,
        );
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "heap-trash-done",
            label: "Done",
            effect: {
              op: "do" as const,
              action: {
                kind: "shuffle_up_to_n_heap_cards_with_trash_abilities_into_stack_continue" as const,
                maxRemaining: 0,
                selected,
              },
            },
          },
          ...withTrash.map((id) => ({
            id: `heap-trash:${id}`,
            label: `Shuffle ${state.cards[id]!.title} into stack`,
            effect: {
              op: "do" as const,
              action: {
                kind: "shuffle_up_to_n_heap_cards_with_trash_abilities_into_stack_continue" as const,
                maxRemaining: action.maxRemaining - 1,
                selected: [...selected, id],
              },
            },
          })),
        ],
        logLine: `${source.title} — choose up to ${action.maxRemaining} more heap card(s) with [trash] to shuffle.`,
      });
      return { ok: true };
    }

    case "shuffle_up_to_n_distinct_heap_titles_into_stack": {
      const max = Math.max(0, action.max);
      if (max <= 0 || state.runner.discardPile.length === 0) {
        log(
          state,
          `${source.title} — shuffle up to ${max} distinct heap titles: nothing to do.`,
        );
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "heap-titles-done",
            label: "Done",
            effect: {
              op: "do" as const,
              action: {
                kind: "shuffle_up_to_n_distinct_heap_titles_into_stack_continue" as const,
                maxRemaining: 0,
                selected: [],
                usedTitles: [],
              },
            },
          },
          ...state.runner.discardPile.map((id) => {
            const title = state.cards[id]!.title;
            return {
              id: `heap-title:${id}`,
              label: `Shuffle ${title} into stack`,
              effect: {
                op: "do" as const,
                action: {
                  kind: "shuffle_up_to_n_distinct_heap_titles_into_stack_continue" as const,
                  maxRemaining: max - 1,
                  selected: [id],
                  usedTitles: [title],
                },
              },
            };
          }),
        ],
        logLine: `${source.title} — shuffle up to ${max} cards with distinct titles from heap into stack.`,
      });
      return { ok: true };
    }

    case "shuffle_up_to_n_distinct_heap_titles_into_stack_continue": {
      const selected = [...action.selected];
      const usedTitles = new Set(action.usedTitles);
      const offerMore = action.maxRemaining > 0;
      const candidates = offerMore
        ? state.runner.discardPile.filter((id) => {
            if (selected.includes(id)) return false;
            const title = state.cards[id]?.title;
            if (!title || usedTitles.has(title)) return false;
            return true;
          })
        : [];
      if (!offerMore || candidates.length === 0) {
        for (const id of selected) {
          if (!state.runner.discardPile.includes(id)) continue;
          state.runner.discardPile = state.runner.discardPile.filter(
            (x) => x !== id,
          );
          state.runner.deck.push(id);
          state.cards[id]!.zone = "runner:stack";
          state.cards[id]!.faceup = false;
        }
        if (selected.length > 0) shuffleRunnerStack(state);
        log(
          state,
          `Shuffle ${selected.length} distinct-title heap card(s) into stack.`,
        );
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "heap-titles-done",
            label: "Done",
            effect: {
              op: "do" as const,
              action: {
                kind: "shuffle_up_to_n_distinct_heap_titles_into_stack_continue" as const,
                maxRemaining: 0,
                selected,
                usedTitles: [...usedTitles],
              },
            },
          },
          ...candidates.map((id) => {
            const title = state.cards[id]!.title;
            return {
              id: `heap-title:${id}`,
              label: `Shuffle ${title} into stack`,
              effect: {
                op: "do" as const,
                action: {
                  kind: "shuffle_up_to_n_distinct_heap_titles_into_stack_continue" as const,
                  maxRemaining: action.maxRemaining - 1,
                  selected: [...selected, id],
                  usedTitles: [...usedTitles, title],
                },
              },
            };
          }),
        ],
      });
      return { ok: true };
    }

    case "shuffle_installed_runner_into_stack": {
      // Installed Runner cards only, hosted ones included. A card hosted
      // without being installed (Read-Write Share's facedown cards) is not
      // an installed card (CR 1.13.2, 1.13.2a).
      const installed = state.runner.installed.filter(
        (id) => state.cards[id]?.zone === "runner:installed",
      );
      if (installed.length === 0) {
        log(state, `Shuffle installed into stack — none installed.`);
        return { ok: true };
      }
      if (installed.length === 1) {
        return applyPrimitive(ctx, {
          kind: "shuffle_runner_card_into_stack",
          cardId: installed[0]!,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: installed.map((id) => ({
          id: `shuffle-stack:${id}`,
          label: `Shuffle ${state.cards[id]!.title} into the stack`,
          effect: {
            op: "do" as const,
            action: {
              kind: "shuffle_runner_card_into_stack" as const,
              cardId: id,
            },
          },
        })),
        logLine: `${source.title} — choose an installed Runner card to shuffle into the stack.`,
      });
      return { ok: true };
    }

    case "shuffle_runner_card_into_stack": {
      const cardId = action.cardId;
      const card = state.cards[cardId];
      if (!card || card.side !== "runner") {
        log(state, `Shuffle into stack — invalid card.`);
        return { ok: true };
      }
      if (!uninstallCard(state, cardId, "deck-bottom")) {
        removeCardFromCurrentZone(state, cardId);
        unhostCard(state, card.id);
        state.runner.deck.push(cardId);
        card.zone = "runner:stack";
        card.faceup = false;
        markNotRezzed(card);
      }
      // Shuffle the stack.
      for (let i = state.runner.deck.length - 1; i > 0; i--) {
        const j = Math.floor(random(state) * (i + 1));
        const tmp = state.runner.deck[i]!;
        state.runner.deck[i] = state.runner.deck[j]!;
        state.runner.deck[j] = tmp;
      }
      log(state, `Shuffle ${card.title} into the stack.`);
      return { ok: true };
    }

    case "shuffle_hosted_cards_into_stack": {
      const hosted = [...(source.hostedCardIds ?? [])];
      unhostAllFrom(state, source.id);
      for (const id of hosted) {
        const card = state.cards[id];
        if (!card) continue;
        // Set aside as the [trash] cost was paid (CR 9.5.5): leave set-aside.
        removeCardFromCurrentZone(state, id);
        unhostCard(state, card.id);
        card.faceup = false;
        card.zone = "runner:stack";
        state.runner.deck.push(id);
      }
      // Fisher-Yates shuffle stack
      for (let i = state.runner.deck.length - 1; i > 0; i--) {
        const j = Math.floor(random(state) * (i + 1));
        const tmp = state.runner.deck[i]!;
        state.runner.deck[i] = state.runner.deck[j]!;
        state.runner.deck[j] = tmp;
      }
      log(
        state,
        `${source.title} — shuffle ${hosted.length} hosted card(s) into stack.`,
      );
      return { ok: true };
    }

    case "shuffle_grip_of_type": {
      // Touch-ups: "choose a card type and reveal the grip. Choose up to 2
      // revealed cards of that type. The Runner shuffles those cards into
      // the stack." The Corp chooses (CR 1.15.2); the grip is revealed even
      // when no card matches (CR 1.21.3).
      const cardType = action.cardType;
      revealCards(state, state.runner.hand, sourceId);
      log(
        state,
        `Touch-ups — reveal grip (${state.runner.hand.length} cards).`,
      );
      const matching = state.runner.hand.filter(
        (id) => state.cards[id]?.type === cardType,
      );
      if (matching.length === 0) {
        log(state, `Touch-ups — no ${cardType} cards in grip to shuffle.`);
        return { ok: true };
      }
      return evalEffect(
        ctx,
        chooseCards({
          chooser: "corp",
          candidates: matching,
          count: action.maxCards,
          upTo: true,
          open: true,
          purpose: "shuffle_grip_to_stack",
        }),
      );
    }

    case "shuffle_grip_card_into_stack": {
      const idx = state.runner.hand.indexOf(action.cardId);
      if (idx < 0) {
        log(state, `Shuffle grip — card not in hand.`);
        return { ok: true };
      }
      state.runner.hand.splice(idx, 1);
      const insertAt = Math.floor(
        random(state) * (state.runner.deck.length + 1),
      );
      state.runner.deck.splice(insertAt, 0, action.cardId);
      state.cards[action.cardId]!.zone = "runner:stack";
      log(
        state,
        `Shuffle ${state.cards[action.cardId]!.title} into stack (Touch-ups).`,
      );
      return { ok: true };
    }

    case "shuffle_runner_set_aside_into_stack": {
      shuffleRunnerSetAsideIntoStack(state);
      return { ok: true };
    }

    case "shuffle_source_into_rd": {
      // 15 Minutes is usable from either score area; Oracle Thinktank only
      // from the Runner's.
      const inCorpScore =
        action.fromCorpScoreArea === true &&
        state.corp.scoreArea.includes(sourceId);
      if (!state.runner.scoreArea.includes(sourceId) && !inCorpScore) {
        log(state, `Shuffle into R&D — source not in a score area it can use.`);
        return { ok: true };
      }
      removeCardFromCurrentZone(state, sourceId);
      state.corp.deck.push(sourceId);
      source.zone = "corp:rd";
      source.faceup = false;
      markNotRezzed(source);
      shuffleInPlace(state, state.corp.deck);
      log(state, `${source.title} — shuffle from a score area into R&D.`);
      return { ok: true };
    }

    case "shuffle_random_grip_into_stack": {
      // Bring Them Home (threat): "reveal 1 card in the grip at random. The
      // Runner shuffles it into the stack."
      const moved = pickRandomSubset(
        state,
        state.runner.hand,
        Math.min(Math.max(0, action.count), state.runner.hand.length),
      );
      for (const id of moved) {
        state.runner.hand = state.runner.hand.filter((x) => x !== id);
        state.runner.deck.push(id);
        state.cards[id].zone = "runner:stack";
        state.cards[id].faceup = false;
      }
      if (moved.length > 0) shuffleInPlace(state, state.runner.deck);
      revealCards(state, moved, sourceId);
      log(
        state,
        moved.length > 0
          ? `${moved.length} card(s) at random from the grip are shuffled into the stack.`
          : `No cards in the grip to reveal.`,
      );
      return { ok: true };
    }

    case "shuffle_grip_and_heap_into_stack": {
      const fromGrip = [...state.runner.hand];
      const fromHeap = [...state.runner.discardPile];
      state.runner.hand = [];
      state.runner.discardPile = [];
      for (const id of [...fromGrip, ...fromHeap]) {
        state.runner.deck.push(id);
        state.cards[id].zone = "runner:stack";
        state.cards[id].faceup = false;
      }
      shuffleRunnerStack(state);
      log(
        state,
        `Shuffle grip (${fromGrip.length}) and heap (${fromHeap.length}) into stack.`,
      );
      return { ok: true };
    }

    case "may_shuffle_register_title_from_heap_on_successful_run_end": {
      if (!state.run) {
        log(state, `Register heap shuffle — no run.`);
        return { ok: true };
      }
      if (!state.run.mayShuffleTitlesFromHeapOnSuccessfulRunEnd) {
        state.run.mayShuffleTitlesFromHeapOnSuccessfulRunEnd = [];
      }
      state.run.mayShuffleTitlesFromHeapOnSuccessfulRunEnd.push(action.title);
      log(
        state,
        `Register: if this run is successful, may shuffle ${action.title} from heap into stack.`,
      );
      return { ok: true };
    }

    case "may_shuffle_title_from_heap_into_stack": {
      // "Shuffle this event into your stack" (Direct Access): a run event
      // stays in the play area until its run ends and the abilities that
      // trigger then have resolved (CR 8.6.5), so at its run-end ability
      // the event is still there; it is not trashed once it has left
      // (CR 8.6.6a). Only this event: once it has left the play area it is
      // a new object (CR 1.12.1), and another copy is not "this event"
      // (CR 1.2.1). "1 copy of Boomerang from your heap" (`fromHeap`)
      // is any copy there (CR 10.1.5).
      const source = state.cards[sourceId];
      const matches = action.fromHeap
        ? state.runner.discardPile.filter(
            (id) => state.cards[id]?.title === action.title,
          )
        : source?.title === action.title && source.zone === "runner:play-area"
          ? [sourceId]
          : [];
      if (matches.length === 0) {
        log(
          state,
          action.fromHeap
            ? `May shuffle ${action.title} from heap — none in heap.`
            : `May shuffle ${action.title} — it is no longer in play.`,
        );
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "decline-shuffle",
            label: "Decline",
            effect: {
              op: "do" as const,
              action: { kind: "gain_credits", side: "runner", amount: 0 },
            },
          },
          {
            id: `shuffle-heap:${matches[0]!}`,
            label: `Shuffle ${action.title} into stack`,
            effect: {
              op: "do" as const,
              action: {
                kind: "shuffle_heap_card_into_stack" as const,
                cardId: matches[0]!,
              },
            },
          },
        ],
        logLine: `May shuffle ${action.title} into stack.`,
      });
      return { ok: true };
    }

    case "shuffle_heap_card_into_stack": {
      const id = action.cardId;
      // From the heap, or the resolving run event itself from the play
      // area (CR 8.6.5).
      const zone = state.cards[id]?.zone;
      if (zone !== "runner:heap" && zone !== "runner:play-area") {
        log(state, `Shuffle heap card — not in heap.`);
        return { ok: true };
      }
      moveCard(state, id, "runner:stack");
      state.cards[id]!.faceup = false;
      shuffleRunnerStack(state);
      log(state, `Shuffle ${state.cards[id]!.title} into stack.`);
      return { ok: true };
    }
    default:
      return null;
  }
}
