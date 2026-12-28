/**
 * Primitive kinds whose procedure is play.
 * The effect switch in eval.ts dispatches here.
 */
import { canPlayByAbility } from "../../legality/abilityPlays.js";
import {
  additionalCreditsToPlay,
  hasAdditionalPlayCost,
  playPrice,
} from "../../state/keywordsAndCredits/playCosts.js";
import { corpCardsHiddenFromOpponent } from "../../state/visibility/seatVisibility.js";
import type { EffectCtx, EvalResult } from "../eval.js";
import type { Primitive } from "../ir/primitive.js";
import { corpCanInstallByAbility } from "../install/corpAbilityInstall.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { fireCorpIdentityFlippedFirstOperationPlay } from "../../state/setupAndEnd/identityFlipHooks.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { CR } from "../../timing/labels.js";
import { fireOnAfterOperationOrExpendable } from "./breakAndPlayHooks.js";
import { payToPlay } from "./playByAbility.js";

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
      const playableOps = state.corp.hand.filter((id) =>
        canPlayByAbility(state, id),
      );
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
              // Stryker disable next-line StringLiteral: equivalent: gaining 0 credits does nothing for either side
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
            label: `Play ${state.cards[id].title} for ${playPrice(state, state.cards[id])}¢`,
            effect: {
              op: "do" as const,
              action: {
                kind: "play_hq_operation_paying_costs" as const,
                cardId: id,
              },
            },
          })),
        ],
        // Stryker disable next-line StringLiteral: log line only; tests check state, not the log (log-reading baseline)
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
      const paid = payToPlay(state, cardId, action);
      // Stryker disable next-line ConditionalExpression,BlockStatement,ObjectLiteral,BooleanLiteral: defensive: only a card that can be played is offered
      if (!paid) return { ok: true };
      // The played operation is trashed by the Corp (CR 3.5.1, 8.6.7g).
      trashCard(state, cardId, { by: "corp", faceup: true });
      log(state, `Corp plays ${card.title} from HQ.`);
      noteCheckpointAndResolvePlay(state, cardId, "effect.play");
      return { ok: true };
    }

    case "play_event_from_heap_paying_costs": {
      // Only an event can be played from the heap: `canPlayByAbility` says so.
      const candidates = state.runner.discardPile.filter((id) =>
        canPlayByAbility(state, id),
      );
      if (candidates.length === 0) {
        log(
          state,
          `${source.title} — play event from heap: none can be played.`,
        );
        return { ok: true };
      }
      // "Play an event from your heap" has no "may": once the cost is paid
      // the Runner plays one if able, and chooses which (CR 1.2.4, 1.15.2).
      // Only an additional cost may be declined, and then the event is not
      // played and nothing is paid for it (CR 1.16.4c, 1.16.10a).
      const mayDecline = candidates.some((id) =>
        hasAdditionalPlayCost(state, state.cards[id]!),
      );
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          ...candidates.map((id) => {
            const c = state.cards[id]!;
            return {
              id: `play-heap:${id}`,
              label: `Play ${c.title} (${playPrice(state, c) + additionalCreditsToPlay(state, c)}¢)`,
              effect: {
                op: "do" as const,
                action: { kind: "play_heap_event_card" as const, cardId: id },
              },
            };
          }),
          ...(mayDecline
            ? [
                {
                  id: "decline",
                  label: "Decline to pay an additional cost",
                  effect: { op: "seq" as const, effects: [] },
                },
              ]
            : []),
        ],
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
      const paid = payToPlay(state, cardId);
      // Stryker disable next-line ConditionalExpression,BooleanLiteral,ObjectLiteral: defensive: only an event that can be paid for is offered, and nothing is spent between offering and playing it
      if (!paid) return { ok: true };
      // The played event is trashed by the Runner (CR 3.5.1, 8.6.7g).
      trashCard(state, cardId, { by: "runner", faceup: true });
      log(
        state,
        `Runner plays ${card.title} from heap (CR ${CR.playEvent.number}).`,
      );
      noteCheckpointAndResolvePlay(state, cardId, "effect.play");
      return { ok: true };
    }

    case "may_play_transaction_from_archives": {
      const ops = state.corp.discardPile.filter(
        (id) =>
          state.cards[id]!.subtypes?.includes("transaction") &&
          canPlayByAbility(state, id),
      );
      // Asked whenever a transaction it can play is in Archives or Archives holds a
      // facedown card, with the count hidden in the second case: which
      // facedown cards are transactions is hidden from the Runner
      // (CR 4.4.6c, 10.2.2a, 10.2.2b).
      const countHidden = corpCardsHiddenFromOpponent(
        state,
        state.corp.discardPile,
      );
      if (ops.length === 0 && !countHidden) {
        // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
        log(state, `Plutus — no transaction in Archives can be played.`);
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
      if (!payToPlay(state, cardId)) return { ok: true };
      log(state, `Corp plays ${card.title} from Archives (Plutus).`);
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
      if (!payToPlay(state, sourceId)) return { ok: true };
      state.turn.operationPlayedFromNonHq = true;
      log(state, `Corp plays ${source.title} from Archives.`);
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
      // HQ holds no events, so what can be played there is an operation.
      const ops = state.corp.hand.filter((id) => canPlayByAbility(state, id));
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
        // Stryker disable next-line ArrayDeclaration: equivalent: no subtype equals Stryker's placeholder string
        const subtypes = state.cards[id]!.subtypes ?? [];
        return !subtypes.includes("terminal") && canPlayByAbility(state, id);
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
      // Pay what playing it costs, without the basic [click], and resolve it.
      const cardId = action.cardId;
      const card = state.cards[cardId];
      const idx = state.corp.hand.indexOf(cardId);
      if (!card || idx < 0 || card.type !== "operation") {
        log(state, `play_hq_operation_card — invalid target.`);
        return { ok: true };
      }
      if (!payToPlay(state, cardId)) return { ok: true };
      // The played operation is trashed by the Corp (CR 3.5.1, 8.6.7g).
      trashCard(state, cardId, { by: "corp", faceup: true });
      if ((card.subtypes ?? []).includes("mandate")) {
        state.turn.mandatesPlayedThisTurn =
          (state.turn.mandatesPlayedThisTurn ?? 0) + 1;
      }
      log(state, `Corp plays ${card.title} (from ${source.title}).`);
      noteCheckpointAndResolvePlay(state, cardId, "effect.play");
      return { ok: true };
    }
    default:
      return null;
  }
}
