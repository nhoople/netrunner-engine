import { placeCounters } from "../counters/counters.js";
import { creditUseOf } from "../keywordsAndCredits/creditSources.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
/** Expose interrupt helpers (CR 1.21.4). */

import { canRez, rezOptionLabel } from "../rez/rez.js";
import { log } from "../setupAndEnd/createGame.js";
import { withCorpCardsInstalledOnThem } from "../hostingAndTrash/host.js";
import { revealCards } from "./reveal.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import type { GameState } from "../types/game.js";
import { canSpendCredits } from "../keywordsAndCredits/spendCredits.js";
import { CR } from "../../timing/labels.js";
import { occurCheckpoint } from "../../legality/checkpoints.js";
import { fireExposeWhileInstalled } from "../triggers/storedTriggers.js";
import {
  allocateEffectIdentity,
  applyActiveReplacementsAtInterruptOpen,
} from "../triggers/replacements.js";

/**
 * Installed, unrezzed Corp cards legal as expose targets (CR 1.21.4),
 * including those installed onto a host (CR 8.5.1a: an asset on Full
 * Immersion RecStudio).
 */
export function exposeLegalTargets(state: GameState): string[] {
  const out: string[] = [];
  for (const [, server] of Object.entries(state.servers)) {
    const blocked = [...server.root, ...server.ice].some((id) => {
      if (abilitiesSuppressed(state, id)) return false;
      const card = state.cards[id];
      return Boolean(card?.rezzed && card.cardsCannotBeExposedThisServer);
    });
    if (blocked) continue;
    for (const id of withCorpCardsInstalledOnThem(state, [
      ...server.root,
      ...server.ice,
    ])) {
      const c = state.cards[id];
      if (!c || c.side !== "corp") continue;
      if (c.rezzed) continue;
      out.push(id);
    }
  }
  return out;
}

function hasPayableExposeInterrupt(state: GameState): boolean {
  const corpIds: string[] = [state.corp.identityId];
  for (const server of Object.values(state.servers)) {
    for (const id of [...server.root, ...server.ice]) {
      const c = state.cards[id];
      if (c?.rezzed) corpIds.push(id);
    }
  }
  for (const id of corpIds) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card) continue;
    for (const ab of card.paidAbilities ?? []) {
      if (!ab.windows.includes("expose_interrupt")) continue;
      const cost = ab.cost
        ? { ...ab.cost }
        : { clicks: ab.clickCost, credits: ab.creditCost };
      // Stryker disable ConditionalExpression,LogicalOperator: equivalent: the only card with a credit cost here, Zaibatsu Loyalty, can always trash itself instead, so the window opens either way
      if (
        !canSpendCredits(
          state,
          "corp",
          cost.credits ?? 0,
          creditUseOf(state, id),
        )
      )
        continue;
      // Stryker restore ConditionalExpression,LogicalOperator
      if (cost.trashSelf && !corpIds.includes(id) && !card.rezzed) continue;
      if (cost.trashSelf) {
        // asset must be rezzed/installed to trash as cost
        let installed = false;
        for (const server of Object.values(state.servers)) {
          if (server.root.includes(id) || server.ice.includes(id)) {
            installed = true;
            break;
          }
        }
        if (!installed) continue;
      }
      return true;
    }
  }
  return false;
}

/**
 * Offer Zaibatsu-class may-rez when a card would be exposed, then open
 * expose interrupt if payable prevent exists; otherwise complete expose.
 */
export function beginExpose(
  state: GameState,
  cardId: string,
): "pending" | "done" {
  const card = state.cards[cardId];
  if (!card || card.side !== "corp" || card.rezzed) {
    log(state, `Expose — invalid target ${cardId}.`);
    return "done";
  }
  // May rez Zaibatsu-class assets first. The offer opens whenever a card
  // in a root, or hosted there, is facedown: whether it opens, and its
  // options, never tell the Runner that a facedown card is Zaibatsu
  // Loyalty or that the Corp could afford it (CR 10.2.2a).
  const rootCards = Object.values(state.servers).flatMap((server) =>
    withCorpCardsInstalledOnThem(state, server.root),
  );
  const mayRez = rootCards.filter((id) => {
    const c = state.cards[id]!;
    return !c.rezzed && c.mayRezWhenCardWouldBeExposed && canRez(state, id);
  });
  // A card the Runner can see (faceup, though unrezzed) is open
  // information: it opens the offer only when it is one the Corp can rez.
  const anyFacedownRoot = rootCards.some((id) => {
    const c = state.cards[id];
    return c && c.side === "corp" && !c.rezzed && !c.faceup;
  });
  if ((anyFacedownRoot || mayRez.length > 0) && !state.pendingExpose) {
    const effectId = allocateEffectIdentity(state, `expose:${cardId}`);
    const expectedEffects = applyActiveReplacementsAtInterruptOpen(
      state,
      { exposeCardIds: [cardId] },
      effectId,
    );
    state.pendingExpose = {
      cardId,
      phase: "may_rez",
      offeredRezIds: mayRez,
      expectedEffects,
    };
    const opened = openPendingChoose(state, {
      sourceId: cardId,
      chooser: "corp",
      // How many options there are would tell how many facedown cards
      // are Zaibatsu Loyalty the Corp could rez (CR 10.2.2a).
      optionCountHidden: true,
      options: [
        ...mayRez.map((id) => ({
          id: `zaibatsu-rez:${id}`,
          label: rezOptionLabel(state, id),
          effect: {
            op: "do" as const,
            action: {
              kind: "rez_for_expose_interrupt" as const,
              cardId: id,
            },
          },
        })),
        {
          id: "decline-rez",
          label: "Decline to rez",
          effect: {
            op: "do" as const,
            action: { kind: "may_expose_after_rez_continue" as const },
          },
        },
      ],
      logLine: `A card would be exposed — the Corp may act first (CR ${CR.expose?.number ?? "1.21.4"}).`,
    });
    // Another choice is open, so the Corp cannot be asked: the expose goes
    // on, the same way whatever the facedown cards are (CR 10.2.2a).
    if (!opened) {
      state.pendingExpose = null;
      return openExposeInterruptOrComplete(state, cardId);
    }
    return "pending";
  }
  return openExposeInterruptOrComplete(state, cardId);
}

export function openExposeInterruptOrComplete(
  state: GameState,
  cardId: string,
): "pending" | "done" {
  if (hasPayableExposeInterrupt(state)) {
    // Stryker disable next-line StringLiteral: equivalent: identities are compared, their text is never read
    const effectId = allocateEffectIdentity(state, `expose:${cardId}`);
    const expectedEffects = applyActiveReplacementsAtInterruptOpen(
      state,
      { exposeCardIds: [cardId] },
      effectId,
    );
    state.pendingExpose = {
      cardId,
      phase: "interrupt",
      expectedEffects,
    };
    log(
      state,
      `Pending expose of ${state.cards[cardId]?.title ?? cardId} — interrupt PAW (CR 1.21.4).`,
    );
    // Stryker disable next-line StringLiteral: equivalent: callers only ask whether this is "done"
    return "pending";
  }
  completeExpose(state, cardId);
  return "done";
}

export function completeExpose(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  if (!card) return;
  // To expose a card is to reveal it (CR 1.21.4): both players see it until
  // the ability finishes, and then it is facedown again, as it was
  // (CR 1.21.3, 1.21.3a, 1.21.6). The Runner carries it out (CR 1.14.5).
  revealCards(state, [cardId], cardId, CR.expose, "runner", "Expose");
  log(state, `Expose ${card.title} (CR ${CR.expose.number}).`);
  noteExposure(state, cardId);
  if (!state.turn.deferBlackguardCheckpoint && blackguardIsActive(state)) {
    occurCheckpoint(
      state,
      "instruction",
      "Exposed cards",
      [CR.conditionMetMultipleTimes],
      cardId,
    );
  }
  state.pendingExpose = null;
  fireExposeWhileInstalled(state, cardId);
  // Aumakua: whenever you expose a card, place 1 virus.
  for (const rid of state.runner.installed) {
    if (abilitiesSuppressed(state, rid)) continue;
    const c = state.cards[rid];
    if (!c?.placeVirusCounterOnExposeAnyCard) continue;
    placeCounters(state, c.id, "virus", 1);
    log(state, `${c.title} — place 1 virus (expose) → ${c.virusCounters}.`);
  }
  // Zamba: whenever a Corp card is exposed, you may gain N¢.
  if (!state.pendingChoice) {
    for (const rid of state.runner.installed) {
      if (abilitiesSuppressed(state, rid)) continue;
      const c = state.cards[rid];
      const n = c?.mayGainCreditsOnCorpCardExposed;
      if (!c || typeof n !== "number" || n <= 0) continue;
      openPendingChoose(state, {
        sourceId: rid,
        chooser: "runner",
        options: [
          {
            id: "accept",
            label: `Gain ${n}¢`,
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "runner", amount: n },
            },
          },
          {
            id: "decline",
            label: "Decline",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "runner", amount: 0 },
            },
          },
        ],
      });
      log(state, `${c.title} — may gain ${n}¢ (Corp card exposed).`);
      break;
    }
  }
}

/** Record an expose for the next checkpoint's Blackguard diff (CR 9.6.4b). */
function noteExposure(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  if (!card || card.rezzed) return;
  if (!state.turn.exposureCounts) state.turn.exposureCounts = {};
  state.turn.exposureCounts[cardId] =
    (state.turn.exposureCounts[cardId] ?? 0) + 1;
}

function blackguardIsActive(state: GameState): boolean {
  return state.runner.installed.some(
    (id) =>
      state.cards[id]?.blackguardForceRezOnExpose &&
      !abilitiesSuppressed(state, id),
  );
}

export function preventPendingExpose(state: GameState, amount: number): void {
  const pending = state.pendingExpose;
  if (!pending || amount < 1) return;
  if (pending.expectedEffects) {
    pending.expectedEffects.exposeCardIds = [];
  }
  log(
    state,
    `Prevent expose of ${state.cards[pending.cardId]?.title ?? pending.cardId}.`,
  );
  state.pendingExpose = null;
}

export function acceptPendingExpose(state: GameState): void {
  const pending = state.pendingExpose;
  if (!pending) return;
  const id = pending.cardId;
  state.pendingExpose = null;
  completeExpose(state, id);
}
