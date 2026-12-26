/**
 * Primitive kinds whose procedure is play.
 * The effect switch in eval.ts dispatches here.
 */
import {
  canSpendCredits,
  spendCredits,
} from "../../state/keywordsAndCredits/spendCredits.js";
import { corpCardsHiddenFromOpponent } from "../../state/visibility/seatVisibility.js";
import type { EffectCtx, EvalResult } from "../eval.js";
import type { Primitive } from "../ir/primitive.js";
import { corpCanInstallByAbility } from "../install/corpAbilityInstall.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { fireCorpIdentityFlippedFirstOperationPlay } from "../../state/setupAndEnd/identityFlipHooks.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { enterLingeringPlayArea } from "../../state/zones.js";
import { CR } from "../../timing/labels.js";
import { fireOnAfterOperationOrExpendable } from "./breakAndPlayHooks.js";

import { noteCheckpointAndResolvePlay } from "../eval.js";
import { trashCard } from "../../state/hostingAndTrash/trash.js";
import { removeCardFromGame } from "../../state/uninstallAndPosition/uninstall.js";

export function applyPlayKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "may_play_or_install_from_hq": {
      // Pivot: "You may play or install 1 card from HQ." An install goes
      // through the install procedure, the Corp choosing its destination
      // (CR 8.5.2a, 8.5.16).
      const affordableInstall = state.corp.hand.filter((id) =>
        corpCanInstallByAbility(state, id),
      );
      const playableOps = state.corp.hand.filter((id) => {
        const c = state.cards[id];
        return (
          c.type === "operation" &&
          // Stryker disable next-line ObjectLiteral: equivalent: no card in the pinned data pays for operations
          canSpendCredits(state, "corp", c.playCost ?? 0, {
            // Stryker disable next-line StringLiteral: equivalent: no card in the pinned data pays for operations
            for: "play",
            cardId: id,
          })
        );
      });
      // Whether the choice opens, and how many cards it offers, would tell
      // the Runner what hidden HQ holds (CR 10.2.2a, 10.2.2b): while HQ
      // holds a card they may not see, it opens with its count hidden.
      const countHidden = corpCardsHiddenFromOpponent(state, state.corp.hand);
      if (
        affordableInstall.length === 0 &&
        playableOps.length === 0 &&
        !countHidden
      ) {
        log(state, `Play or install from HQ — no eligible cards.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        ...(countHidden ? { optionCountHidden: true } : {}),
        options: [
          {
            id: "decline",
            label: "Decline",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "corp", amount: 0 },
            },
          },
          ...affordableInstall.map((id) => ({
            id: `hq-install:${id}`,
            label: `Install ${state.cards[id].title}`,
            effect: {
              op: "do" as const,
              action: { kind: "install_corp_card" as const, cardId: id },
            },
          })),
          ...playableOps.map((id) => ({
            id: `hq-play:${id}`,
            label: `Play ${state.cards[id].title} for ${state.cards[id].playCost ?? 0}¢`,
            effect: {
              op: "do" as const,
              action: {
                kind: "play_hq_operation_paying_costs" as const,
                cardId: id,
              },
            },
          })),
        ],
        logLine: `May play an operation or install from HQ.`,
      });
      return { ok: true };
    }

    case "play_hq_operation_paying_costs": {
      const cardId = action.cardId;
      const card = state.cards[cardId];
      if (!card || card.type !== "operation") {
        log(state, `Play from HQ — not an operation.`);
        return { ok: true };
      }
      if (!state.corp.hand.includes(cardId)) {
        log(state, `Play from HQ — operation not in HQ.`);
        return { ok: true };
      }
      const cost = card.playCost ?? 0;
      // The offer lists only operations the Corp can pay for.
      // Stryker disable next-line ObjectLiteral,StringLiteral: equivalent: no card in the pinned data pays for operations
      spendCredits(state, "corp", cost, { for: "play", cardId });
      // The played operation is trashed by the Corp (CR 3.5.1, 8.6.7g).
      trashCard(state, cardId, { by: "corp", faceup: true });
      log(state, `Corp plays ${card.title} from HQ for ${cost}¢.`);
      noteCheckpointAndResolvePlay(state, cardId, "effect.play");
      return { ok: true };
    }

    case "play_event_from_heap_paying_costs": {
      const candidates = state.runner.discardPile.filter((id) => {
        const c = state.cards[id];
        return (
          c?.type === "event" &&
          canSpendCredits(state, "runner", c.playCost ?? 0, {
            for: "play",
            cardId: id,
          })
        );
      });
      if (candidates.length === 0) {
        log(state, `${source.title} — play event from heap: none affordable.`);
        return { ok: true };
      }
      // "Play an event from your heap" has no "may": once the cost is paid
      // the Runner plays one if able, and chooses which (CR 1.2.4, 1.15.2).
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: candidates.map((id) => {
          const c = state.cards[id]!;
          return {
            id: `play-heap:${id}`,
            label: `Play ${c.title} (${c.playCost ?? 0}¢)`,
            effect: {
              op: "do" as const,
              action: { kind: "play_heap_event_card" as const, cardId: id },
            },
          };
        }),
        logLine: `${source.title} — play an event from the heap.`,
      });
      return { ok: true };
    }

    case "play_heap_event_card": {
      const cardId = action.cardId;
      const card = state.cards[cardId];
      if (
        !card ||
        card.type !== "event" ||
        !state.runner.discardPile.includes(cardId)
      ) {
        log(state, `play_heap_event_card — ${cardId} not in heap.`);
        return { ok: true };
      }
      const cost = card.playCost ?? 0;
      // The offer lists only events the Runner can pay for.
      spendCredits(state, "runner", cost, { for: "play", cardId });
      log(
        state,
        `Runner plays ${card.title} from heap for ${cost}¢ (CR ${CR.playEvent.number}).`,
      );
      noteCheckpointAndResolvePlay(state, cardId, "effect.play");
      return { ok: true };
    }

    case "may_play_transaction_from_archives": {
      const ops = state.corp.discardPile.filter((id) => {
        const c = state.cards[id];
        return (
          c?.type === "operation" && (c.subtypes ?? []).includes("transaction")
        );
      });
      // Asked whenever a transaction is in Archives or Archives holds a
      // facedown card, with the count hidden in the second case: which
      // facedown cards are transactions is hidden from the Runner
      // (CR 4.4.6c, 10.2.2a, 10.2.2b).
      const countHidden = corpCardsHiddenFromOpponent(
        state,
        state.corp.discardPile,
      );
      if (ops.length === 0 && !countHidden) {
        // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
        log(state, `Plutus — no transaction operations in Archives.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        ...(countHidden ? { optionCountHidden: true } : {}),
        options: [
          {
            id: "decline",
            label: "Decline",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "corp", amount: 0 },
            },
          },
          ...ops.map((cardId) => ({
            id: cardId,
            label: `Play ${state.cards[cardId]!.title} from Archives`,
            effect: {
              op: "do" as const,
              action: {
                kind: "play_archives_transaction_then_rfg" as const,
                cardId,
              },
            },
          })),
        ],
        logLine: `Plutus — may play 1 transaction operation from Archives.`,
      });
      return { ok: true };
    }

    case "play_archives_transaction_then_rfg": {
      const cardId = action.cardId;
      const card = state.cards[cardId];
      if (
        !card ||
        card.type !== "operation" ||
        !state.corp.discardPile.includes(cardId)
      ) {
        log(state, `play_archives_transaction_then_rfg — not in Archives.`);
        return { ok: true };
      }
      const cost = card.playCost ?? 0;
      // Stryker disable next-line ObjectLiteral,StringLiteral: equivalent: no card in the pinned data pays for operations
      if (!spendCredits(state, "corp", cost, { for: "play", cardId })) {
        return {
          ok: false,
          error: "Insufficient credits to play operation from Archives.",
          cites: [CR.playOperation],
        };
      }
      state.corp.discardPile = state.corp.discardPile.filter(
        (id) => id !== cardId,
      );
      enterLingeringPlayArea(state, cardId, "corp");
      log(
        state,
        `Corp plays ${card.title} from Archives for ${cost}¢ (Plutus).`,
      );
      noteCheckpointAndResolvePlay(state, cardId, "effect.play");
      removeCardFromGame(state, cardId);
      log(state, `${card.title} removed from the game after resolving.`);
      return { ok: true };
    }

    case "play_self_from_archives_then_rfg": {
      if (
        !state.corp.discardPile.includes(sourceId) ||
        source.type !== "operation"
      ) {
        log(state, `play_self_from_archives_then_rfg — not in Archives.`);
        return { ok: true };
      }
      if (
        source.playRequiresNoCorpActionFinished &&
        (state.turn.corpActionsCompletedThisTurn ?? 0) > 0
      ) {
        log(state, `play_self_from_archives_then_rfg — Corp already acted.`);
        return { ok: true };
      }
      const cost = source.playCost ?? 0;
      if (
        // Stryker disable next-line ObjectLiteral,StringLiteral: equivalent: no card in the pinned data pays for operations
        !spendCredits(state, "corp", cost, { for: "play", cardId: sourceId })
      ) {
        return {
          ok: false,
          error: "Insufficient credits to play operation from Archives.",
          cites: [CR.playOperation],
        };
      }
      state.corp.discardPile = state.corp.discardPile.filter(
        (id) => id !== sourceId,
      );
      enterLingeringPlayArea(state, sourceId, "corp");
      state.turn.operationPlayedFromNonHq = true;
      log(state, `Corp plays ${source.title} from Archives for ${cost}¢.`);
      noteCheckpointAndResolvePlay(state, sourceId, "effect.play");
      state.turn.operationPlayedFromNonHq = false;
      log(
        state,
        `${source.title} is not trashed; it remains in the play area until it is removed from the game (CR ${CR.playNoTrashIfPlayEffectWillRfg.number}).`,
      );
      removeCardFromGame(state, sourceId);
      log(state, `${source.title} is removed from the game.`);
      fireCorpIdentityFlippedFirstOperationPlay(state);
      fireOnAfterOperationOrExpendable(state);
      return { ok: true };
    }

    case "may_play_operation_from_hq": {
      const ops = state.corp.hand.filter(
        (id) => state.cards[id]?.type === "operation",
      );
      // Asked whenever HQ holds a card, with the count hidden: whether an
      // operation there qualifies is hidden from the Runner (CR 10.2.2a,
      // 10.2.2b). An empty HQ is open (CR 10.2.3a).
      if (state.corp.hand.length === 0) {
        log(state, `May play operation from HQ — HQ is empty.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        optionCountHidden: true,
        options: [
          ...ops.map((id) => {
            const c = state.cards[id]!;
            return {
              id: `play:${id}`,
              label: `Play ${c.title}`,
              effect: {
                op: "do" as const,
                action: {
                  kind: "play_hq_operation_card" as const,
                  cardId: id,
                },
              },
            };
          }),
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
        logLine: `${source.title} — may play an operation from HQ.`,
      });
      return { ok: true };
    }

    case "may_play_nonterminal_operation_from_hq": {
      const ops = state.corp.hand.filter((id) => {
        const c = state.cards[id];
        return (
          c?.type === "operation" &&
          !(c.subtypes ?? []).includes("terminal") &&
          !c.endsActionPhase
        );
      });
      // Asked whenever HQ holds a card, with the count hidden: whether an
      // operation there qualifies is hidden from the Runner (CR 10.2.2a,
      // 10.2.2b). An empty HQ is open (CR 10.2.3a).
      if (state.corp.hand.length === 0) {
        log(state, `May play non-terminal operation — HQ is empty.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        optionCountHidden: true,
        options: [
          ...ops.map((id) => {
            const c = state.cards[id]!;
            return {
              id: `play:${id}`,
              label: `Play ${c.title}`,
              effect: {
                op: "do" as const,
                action: {
                  kind: "play_hq_operation_card" as const,
                  cardId: id,
                },
              },
            };
          }),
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
        logLine: `${source.title} — may play a non-terminal operation from HQ.`,
      });
      return { ok: true };
    }

    case "play_hq_operation_card": {
      // Minimal play: pay playCost from Corp credits and eval onPlay (no click).
      const cardId = action.cardId;
      const card = state.cards[cardId];
      const idx = state.corp.hand.indexOf(cardId);
      if (!card || idx < 0 || card.type !== "operation") {
        log(state, `play_hq_operation_card — invalid target.`);
        return { ok: true };
      }
      const cost = card.playCost ?? 0;
      // Stryker disable next-line ObjectLiteral,StringLiteral: equivalent: no card in the pinned data pays for operations
      if (!spendCredits(state, "corp", cost, { for: "play", cardId })) {
        return {
          ok: false,
          error: "Insufficient credits to play operation.",
          cites: [CR.playOperation],
        };
      }
      // The played operation is trashed by the Corp (CR 3.5.1, 8.6.7g).
      trashCard(state, cardId, { by: "corp", faceup: true });
      if ((card.subtypes ?? []).includes("mandate")) {
        state.turn.mandatesPlayedThisTurn =
          (state.turn.mandatesPlayedThisTurn ?? 0) + 1;
      }
      log(
        state,
        `Corp plays ${card.title} for ${cost}¢ (from ${source.title}).`,
      );
      noteCheckpointAndResolvePlay(state, cardId, "effect.play");
      return { ok: true };
    }
    default:
      return null;
  }
}
