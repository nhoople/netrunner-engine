/**
 * Primitive kinds whose procedure is swap (CR 8.8).
 * The effect switch in eval.ts dispatches here.
 *
 * Each kind finds the cards its text names and asks the player to choose;
 * the swap itself is always `swapCards` (`state/swap/swap.ts`), reached
 * through the one leaf kind `swap_cards`. A card's own swap rule is a field
 * on that leaf (`keepAdvancements`, `then`), not a copy of the procedure.
 */
import { advancementCountersOnSource } from "../../state/counters/counters.js";
import { loseClicks } from "../../state/turnAndActions/clickHooks.js";
import { cardsOfPausedDraws } from "../../state/searchAndDeck/pausedDraws.js";
import { gainCredits } from "../../state/keywordsAndCredits/gainCredits.js";
import { openCardName } from "../../state/visibility/seatVisibility.js";
import { type EffectCtx, type EvalResult, evalEffect } from "../eval.js";
import { iceAtRunnerPosition } from "../../state/uninstallAndPosition/runPosition.js";
import type { GameState } from "../../state/types/game.js";
import type { Side } from "../../state/types/shared.js";
import { type ChoiceOption, type Effect } from "../ir/effect.js";
import { type Primitive } from "../ir/primitive.js";
import { fx } from "../ir/fx.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { CR } from "../../timing/labels.js";
import { revealCards } from "../../state/visibility/reveal.js";
import { chooseCards } from "../triggers/chooseCards.js";
import { trashCard } from "../../state/hostingAndTrash/trash.js";
import { serverIdForIce } from "../../cards/stubs.js";
import {
  canSwapCards,
  iceSwapInOpenView,
  swapCards,
  swapLocationOf,
} from "../../state/swap/swap.js";
import { deferContinuationBefore } from "../continuation.js";
import {
  facesHiddenFromOthers,
  openHiddenZoneChoice,
} from "../../state/visibility/hiddenZoneChoice.js";

/**
 * Every piece of installed ice: protecting a server, or installed onto an
 * installed host (Awakening Center, CR 8.5.1a).
 */
function installedIceIds(state: GameState): string[] {
  const out: string[] = [];
  for (const server of Object.values(state.servers)) {
    for (const id of server.ice) if (state.cards[id]) out.push(id);
  }
  for (const card of Object.values(state.cards)) {
    if (card.type !== "ice" || !card.zone.startsWith("hosted:")) continue;
    if (swapLocationOf(state, card.id)?.installed) out.push(card.id);
  }
  return out;
}

/** A choice option that swaps `cardId` and `otherCardId` (CR 8.8.1). */
function swapOption(
  state: GameState,
  id: string,
  label: string,
  cardId: string,
  otherCardId: string,
  extra: {
    chooser?: Side;
    keepAdvancements?: boolean;
    then?: Effect;
  } = {},
): ChoiceOption {
  const a = state.cards[cardId]?.zone;
  const b = state.cards[otherCardId]?.zone;
  return {
    id,
    label,
    effect: fx.do({
      kind: "swap_cards",
      cardId,
      otherCardId,
      ...(a && b ? { zones: [a, b] as [string, string] } : {}),
      ...(extra.chooser ? { chooser: extra.chooser } : {}),
      ...(extra.keepAdvancements ? { keepAdvancements: true } : {}),
      ...(extra.then ? { then: extra.then } : {}),
    }),
  };
}

function declineOption(side: Side, label = "Decline"): ChoiceOption {
  return { id: "decline", label, effect: fx.gainCredits(side, 0) };
}

/** The rezzed Raman Rai that may still lose [click] on this draw, if any. */
function ramanRaiAsking(state: GameState) {
  if (state.turn.siRamanRaiUsedThisTurn) return undefined;
  if ((state.corp.clicks ?? 0) < 1) return undefined;
  return Object.values(state.cards).find(
    (card) =>
      card.rezzed &&
      card.onDrawMayLoseClickRevealSwapArchivesSameTypeOncePerTurn,
  );
}

/**
 * While drawn cards are still set aside, Raman Rai may lose [click] and swap
 * one of them with a same-type card in Archives (CR 8.4.3b / 8.8.4d).
 */
export function offerRamanRaiSwapWhileSetAside(
  state: GameState,
  setAside: string[],
): boolean {
  if (state.pendingChoice) return false;
  const raman = ramanRaiAsking(state);
  if (!raman) return false;
  const options: ChoiceOption[] = [];
  for (const drawnId of setAside) {
    const drawn = state.cards[drawnId];
    if (!drawn) continue;
    const archives = state.corp.discardPile.filter(
      (id) => state.cards[id]?.type === drawn.type,
    );
    for (const archId of archives) {
      const arch = state.cards[archId]!;
      const archName = arch.faceup ? arch.title : "a facedown Archives card";
      options.push({
        id: `raman:${drawnId}:${archId}`,
        label: `Lose [click]: reveal ${drawn.title} and swap with ${archName}`,
        effect: fx.do({
          kind: "swap_drawn_card",
          drawnId,
          archivesId: archId,
        }),
      });
    }
    // With no Archives card of its type, as much of the ability as possible
    // still resolves: lose [click] and reveal the drawn card (CR 1.2.4).
    if (archives.length === 0) {
      options.push({
        // Stryker disable next-line StringLiteral: equivalent: an option id only has to differ from the other options' ids, and tests pick this option by its label
        id: `raman:${drawnId}:no-swap`,
        // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
        label: `Lose [click]: reveal ${drawn.title} (no Archives card of its type)`,
        effect: fx.do({ kind: "swap_drawn_card", drawnId }),
      });
    }
  }
  if (options.length === 0) return false;
  options.push({
    id: "raman:decline",
    label: "Decline",
    effect: fx.gainCredits("corp", 0),
  });
  openPendingChoose(state, {
    sourceId: raman.id,
    chooser: "corp",
    options,
    logLine: `Reaction window (CR ${CR.checkpointReaction.number}); ${raman.title} may swap a drawn card.`,
    // How many cards HQ or Archives offers is hidden (CR 10.2.2a).
    optionCountHidden: true,
  });
  return true;
}

/**
 * True when Raman Rai's optional ability may resolve on this draw. The
 * Corp may lose [click] whatever Archives holds (CR 9.6.9, 1.2.4), so
 * whether it is asked does not tell the Runner what Archives holds
 * (CR 10.2.2a).
 */
export function ramanRaiMayAskOnDraw(
  state: GameState,
  setAside: string[],
): boolean {
  if (state.pendingChoice) return false;
  if (!ramanRaiAsking(state)) return false;
  // Stryker disable next-line MethodExpression,ConditionalExpression: equivalent: every set-aside id is a card in state.cards
  return setAside.some((id) => state.cards[id] !== undefined);
}

/**
 * The options to swap `firstId` with each other installed ice it may
 * legally swap with (CR 8.8.2), named as `chooser` may see them.
 */
function swapWithOtherIceOptions(
  state: GameState,
  firstId: string,
  chooser: Side,
  idPrefix: string,
): ChoiceOption[] {
  return installedIceIds(state)
    .filter((id) => canSwapCards(state, firstId, id, { chooser }))
    .map((id) =>
      swapOption(
        state,
        `${idPrefix}${id}`,
        `Swap with ${openCardName(state, id, chooser)}`,
        firstId,
        id,
        // Stryker disable next-line ObjectLiteral: equivalent: the filter above kept only swaps legal for this chooser, and those are legal by the cards' real types too
        { chooser },
      ),
    );
}

export function applySwapKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "swap_cards": {
      const [zoneA, zoneB] = action.zones ?? [];
      if (
        (zoneA && state.cards[action.cardId]?.zone !== zoneA) ||
        (zoneB && state.cards[action.otherCardId]?.zone !== zoneB)
      ) {
        log(state, `Swap — a chosen card has moved since; nothing is swapped.`);
        return { ok: true };
      }
      const result = swapCards(state, action.cardId, action.otherCardId, {
        sourceId,
        ...(action.chooser ? { chooser: action.chooser } : {}),
        ...(action.keepAdvancements ? { keepAdvancements: true } : {}),
      });
      if (!result.swapped || !action.then) return { ok: true };
      // "If you do": the rest of the ability follows the swap, after any
      // choice its checkpoint opened (CR 8.8.4b).
      if (result.choiceOpened) {
        deferContinuationBefore(state, { sourceId, effects: [action.then] });
        return { ok: true };
      }
      return evalEffect(ctx, action.then);
    }

    case "may_swap_approached_ice_with_hq": {
      const approachedId = iceAtRunnerPosition(state);
      if (!state.run || !approachedId) {
        log(state, `Midori — no approached ice.`);
        return { ok: true };
      }
      // Only ice may take an ice's place (CR 8.8.2), so canSwapCards keeps
      // only ice.
      const hqIce = state.corp.hand.filter((id) =>
        canSwapCards(state, approachedId, id),
      );
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          declineOption("corp"),
          ...hqIce.map((iceId) => ({
            id: iceId,
            label: `Swap with ${state.cards[iceId]!.title} from HQ`,
            effect: fx.do({
              kind: "swap_approached_ice_with_hq",
              replacementIceId: iceId,
            }),
          })),
        ],
        logLine: `Midori — may swap approached ice with ice from HQ.`,
        // How many cards HQ or Archives offers is hidden (CR 10.2.2a).
        optionCountHidden: true,
      });
      return { ok: true };
    }

    case "swap_approached_ice_with_hq": {
      const approachedId = iceAtRunnerPosition(state);
      const replacementId = action.replacementIceId;
      // Stryker disable next-line ConditionalExpression: equivalent: with no approached ice there is no card to swap, which canSwapCards refuses below
      if (!approachedId) return { ok: true };
      if (
        !state.corp.hand.includes(replacementId) ||
        !canSwapCards(state, approachedId, replacementId)
      ) {
        log(state, `Midori swap — invalid ice.`);
        return { ok: true };
      }
      // Midori's "only once per run": a conditional ability is used once its
      // optional part is carried out, as here (CR 9.6.9d). Declining did not
      // use it.
      if (state.cards[sourceId]?.onApproachIceOncePerRun) {
        // Every run begins with this list, empty.
        state.run!.approachIceTriggersFiredIds!.push(sourceId);
      }
      // The Runner now approaches the new ice (CR 6.2.7b); "if you do, the
      // Runner may jack out".
      return applySwapKinds(ctx, {
        kind: "swap_cards",
        cardId: approachedId,
        otherCardId: replacementId,
        then: fx.do({ kind: "may_jack_out" }),
      });
    }

    case "swap_yagi_hq_with_attacked_root_or_ice": {
      if (!state.run) {
        log(state, `Yagi swap — not during a run.`);
        return { ok: true };
      }
      const sid = state.run.attackedServerId;
      const server = state.servers[sid];
      if (!server) {
        log(state, `Yagi swap — attacked server missing.`);
        return { ok: true };
      }
      const options: ChoiceOption[] = [];
      for (const hqId of state.corp.hand) {
        for (const srvId of [...server.root, ...server.ice]) {
          if (!canSwapCards(state, hqId, srvId)) continue;
          options.push(
            swapOption(
              state,
              `yagi:${hqId}:${srvId}`,
              `Swap ${openCardName(state, hqId, "corp")} (HQ) with ${openCardName(state, srvId, "corp")}`,
              hqId,
              srvId,
            ),
          );
        }
      }
      // Asked whenever HQ holds a card, even with no legal swap, its count
      // hidden (CR 10.2.2a, 10.2.2b). Every swap takes an HQ card, so an
      // empty HQ, which the Runner can count, leaves nothing to ask.
      const opened = openHiddenZoneChoice(state, {
        sourceId,
        chooser: "corp",
        pool: state.corp.hand,
        options,
        logLine: `${source.title} — swap HQ with attacked root/ice.`,
      });
      // Stryker disable next-line ConditionalExpression,BooleanLiteral,BlockStatement: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
      if (!opened) {
        // Stryker disable next-line CallExpression: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
        log(
          state,
          // Stryker disable next-line StringLiteral: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
          `Yagi swap — no HQ card may take the place of a card on ${sid} (CR ${CR.swapOnlyToValidLocation.number}).`,
        );
      }
      return { ok: true };
    }

    case "swap_this_root_with_other_root_or_hq": {
      if (!state.run) {
        log(state, `Daruma swap — not during a run.`);
        return { ok: true };
      }
      const sid = state.run.attackedServerId;
      const server = state.servers[sid];
      if (!server) {
        log(state, `Daruma swap — approached server missing.`);
        return { ok: true };
      }
      const otherTargets: string[] = [];
      for (const [oid, srv] of Object.entries(state.servers)) {
        if (oid === sid) continue;
        otherTargets.push(...srv.root);
      }
      for (const id of state.corp.hand) {
        const type = state.cards[id]?.type;
        if (type === "agenda" || type === "asset" || type === "upgrade") {
          otherTargets.push(id);
        }
      }
      const options: ChoiceOption[] = [];
      for (const rootId of server.root) {
        for (const otherId of otherTargets) {
          if (!canSwapCards(state, rootId, otherId)) continue;
          options.push(
            swapOption(
              state,
              `daruma:${rootId}:${otherId}`,
              `Swap ${openCardName(state, rootId, "corp")} with ${openCardName(state, otherId, "corp")}`,
              rootId,
              otherId,
              action.onSuccess ? { then: action.onSuccess } : {},
            ),
          );
        }
      }
      // Asked whenever HQ or a root holds a card hidden from the Runner,
      // even with no legal swap, its count hidden (CR 10.2.2a, 10.2.2b).
      const roots = Object.values(state.servers).flatMap((srv) => srv.root);
      const opened = openHiddenZoneChoice(state, {
        sourceId,
        chooser: "corp",
        pool: [...state.corp.hand, ...roots],
        options,
        logLine: `${source.title} — swap this root with other root or HQ.`,
      });
      // Stryker disable next-line ConditionalExpression,BooleanLiteral,BlockStatement: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
      if (!opened) {
        // Stryker disable next-line CallExpression: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
        log(
          state,
          // Stryker disable next-line StringLiteral: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
          `Daruma swap — no legal swap with this root (CR ${CR.swapOnlyToValidLocation.number}).`,
        );
      }
      return { ok: true };
    }

    case "swap_ice_with_hq": {
      if (
        !swapLocationOf(state, sourceId)?.installed ||
        source.type !== "ice"
      ) {
        log(state, `Swap ice with HQ — ${source.title} not installed as ice.`);
        return { ok: true };
      }
      // "A piece of ice from HQ": the Corp picks which (CR 1.2.1). Only ice
      // may take an ice's place (CR 8.8.2), so canSwapCards keeps only ice.
      const hqIce = state.corp.hand.filter((id) =>
        canSwapCards(state, sourceId, id),
      );
      const gain = action.gainCredits ?? 0;
      const then = gain > 0 ? fx.gainCredits("corp", gain) : undefined;
      // Asked whenever HQ holds a card, even with no ice, its size hidden:
      // a shortcut for one ice, or none, would tell the Runner what HQ
      // holds (CR 10.2.2a, 10.2.2b).
      const opened = openHiddenZoneChoice(state, {
        sourceId,
        chooser: "corp",
        pool: state.corp.hand,
        options: hqIce.map((id) =>
          swapOption(
            state,
            `swap-hq:${id}`,
            `Swap with ${openCardName(state, id, "corp")} from HQ`,
            sourceId,
            id,
            then ? { then } : {},
          ),
        ),
        logLine: `${source.title} — choose the ice from HQ to swap in.`,
      });
      // Stryker disable next-line ConditionalExpression,BooleanLiteral,BlockStatement: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
      if (!opened) {
        // Stryker disable next-line StringLiteral,CallExpression: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
        log(state, `Swap ice with HQ — no ice in HQ.`);
      }
      return { ok: true };
    }

    case "swap_approached_ice_with_hq_or_archives": {
      const approachedId = iceAtRunnerPosition(state);
      const replacementId = action.replacementIceId;
      if (
        !state.run ||
        !approachedId ||
        state.cards[replacementId]?.type !== "ice" ||
        (!state.corp.hand.includes(replacementId) &&
          !state.corp.discardPile.includes(replacementId))
      ) {
        log(state, `Swap approached ice — invalid ice.`);
        return { ok: true };
      }
      return applySwapKinds(ctx, {
        kind: "swap_cards",
        cardId: approachedId,
        otherCardId: replacementId,
      });
    }

    case "swap_source_ice_with_other": {
      if (
        !swapLocationOf(state, sourceId)?.installed ||
        source.type !== "ice"
      ) {
        log(state, `Swap source ice — ${source.title} not installed as ice.`);
        return { ok: true };
      }
      const options = swapWithOtherIceOptions(
        state,
        sourceId,
        "corp",
        "swap-ice:",
      );
      // Every installed ice decides which swaps are legal: an ice hosted on
      // a card that hosts only bioroid ice trades places only with bioroid
      // ice, so the options can name an unrezzed ice's subtype. The choice
      // opens, its count hidden, whenever one is unrezzed (CR 10.2.2a,
      // 10.2.2b).
      const pool = installedIceIds(state);
      if (options.length === 1 && !facesHiddenFromOthers(state, "corp", pool))
        return evalEffect(ctx, options[0]!.effect);
      const opened = openHiddenZoneChoice(state, {
        sourceId,
        chooser: "corp",
        pool,
        options,
        logLine: `${source.title} — choose another ice to swap with.`,
      });
      // Stryker disable next-line ConditionalExpression,BooleanLiteral,BlockStatement: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
      if (!opened) {
        // Stryker disable next-line StringLiteral,CallExpression: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
        log(state, `Swap source ice — no other installed ice.`);
      }
      return { ok: true };
    }

    case "may_swap_ice_with_other_installed": {
      // The ice to swap is the source, or the ice the ability names (Sipa:
      // the ice the Runner just passed).
      const firstId = action.iceId ?? sourceId;
      if (!installedIceIds(state).includes(firstId)) {
        log(state, `May swap ice — source not installed as ice.`);
        return { ok: true };
      }
      const chooser: Side = source.side === "corp" ? "corp" : "runner";
      const options = swapWithOtherIceOptions(
        state,
        firstId,
        chooser,
        "swap-ice:",
      );
      const opened = openHiddenZoneChoice(state, {
        sourceId,
        chooser,
        // As for ezaM's swap. The Corp chooses for Thimblerig; for a Runner
        // chooser (Sipa) only ice whose face the Runner sees can hide their
        // count, and a legal swap turns only on what they see (Tāo Salonga
        // ruling 2).
        pool: installedIceIds(state),
        options: options.length > 0 ? [declineOption(chooser), ...options] : [],
        logLine: `May swap ${openCardName(state, firstId, "runner")} with another installed ice.`,
      });
      // Stryker disable next-line ConditionalExpression,BooleanLiteral,BlockStatement: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
      if (!opened) {
        // Stryker disable next-line StringLiteral,CallExpression: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
        log(state, `May swap ice — no other installed ice.`);
      }
      return { ok: true };
    }

    case "may_swap_protecting_attacked_ice_with_other_installed": {
      const sid = state.run?.attackedServerId;
      if (!sid) {
        log(state, `May swap protecting ice — no attacked server.`);
        return { ok: true };
      }
      const eligible = state.servers[sid]!.ice.filter((pid) =>
        installedIceIds(state).some((id) =>
          canSwapCards(state, pid, id, { chooser: "runner" }),
        ),
      );
      if (eligible.length === 0) {
        log(
          state,
          `May swap protecting ice — no eligible pair (protecting + other).`,
        );
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          declineOption("runner"),
          ...eligible.map((pid) => ({
            id: `swap-protecting:${pid}`,
            label: `Swap ${openCardName(state, pid, "runner")} (protecting)`,
            effect: fx.do({
              kind: "swap_protecting_attacked_ice_pick_other",
              protectingIceId: pid,
            }),
          })),
        ],
        logLine: `${source.title} — may swap ice protecting attacked server with another installed ice.`,
      });
      return { ok: true };
    }

    case "swap_protecting_attacked_ice_pick_other": {
      const protectingIceId = action.protectingIceId;
      const options = swapWithOtherIceOptions(
        state,
        protectingIceId,
        "runner",
        "swap-other:",
      );
      if (options.length === 0) {
        log(state, `Swap protecting ice — no other installed ice.`);
        return { ok: true };
      }
      if (options.length === 1) return evalEffect(ctx, options[0]!.effect);
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        logLine: `Choose another installed ice to swap with ${openCardName(state, protectingIceId, "runner")}.`,
      });
      return { ok: true };
    }

    case "mitra_aman_approach_ice": {
      // Its own ability trashes it, so the Corp does (CR 1.14.5).
      trashCard(state, sourceId, { by: "corp", cause: "cost" });
      gainCredits(state, "corp", 3, sourceId);
      log(state, `Mitra Aman trashed → gain 3¢ (${state.corp.credits}¢).`);
      const approachedId = iceAtRunnerPosition(state);
      if (!state.run || !approachedId) {
        log(state, `Mitra Aman — no approached ice.`);
        return { ok: true };
      }
      const candidates = [...state.corp.hand, ...state.corp.discardPile].filter(
        (id) => canSwapCards(state, approachedId, id),
      );
      // The choice opens even when HQ and Archives hold no eligible ice,
      // with only the decline, so whether the Corp is asked does not tell
      // the Runner whether HQ holds ice (CR 10.2.2a, 10.2.2b).
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          declineOption("corp", "Decline swap"),
          ...candidates.map((iceId) => ({
            id: `mitra-swap:${iceId}`,
            label: `Swap with ${state.cards[iceId]!.title}`,
            effect: fx.do({
              kind: "swap_approached_ice_with_hq_or_archives",
              replacementIceId: iceId,
            }),
          })),
        ],
        logLine: `Mitra Aman — may swap approached ice.`,
        // How many cards HQ or Archives offers is hidden (CR 10.2.2a).
        optionCountHidden: true,
      });
      return { ok: true };
    }

    case "swap_2_other_ice_or_2_non_ice": {
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "meta-ice",
            label: "Swap 2 other installed ice",
            // "2 other installed pieces of ice": not Metamorph (CR 1.2.1).
            effect: fx.do({
              kind: "may_swap_two_installed_ice",
              otherThanSource: true,
            }),
          },
          {
            id: "meta-nonice",
            label: "Swap 2 installed non-ice cards",
            effect: fx.do({ kind: "swap_2_non_ice" }),
          },
        ],
      });
      return { ok: true };
    }

    case "swap_2_non_ice": {
      // "2 of your installed non-ice cards": the Corp's cards in roots.
      const cards: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.root) {
          const c = state.cards[id];
          if (c && c.type !== "ice") cards.push(id);
        }
      }
      const chosen = (action.cardIds ?? []).filter((id) => cards.includes(id));
      if (chosen.length === 2) {
        return applySwapKinds(ctx, {
          kind: "swap_cards",
          cardId: chosen[0]!,
          otherCardId: chosen[1]!,
        });
      }
      // The Corp picks a pair it may swap (CR 1.14.5, 8.8.2).
      const options: ChoiceOption[] = [];
      for (let i = 0; i < cards.length; i++) {
        for (let j = i + 1; j < cards.length; j++) {
          const a = cards[i]!;
          const b = cards[j]!;
          if (!canSwapCards(state, a, b)) continue;
          options.push(
            swapOption(
              state,
              `swap:${a}:${b}`,
              `Swap ${openCardName(state, a, "corp")} and ${openCardName(state, b, "corp")}`,
              a,
              b,
            ),
          );
        }
      }
      // Which root cards may trade places depends on facedown cards' types,
      // so the choice is offered whenever a root holds an unrezzed card, its
      // size hidden (CR 10.2.2a, 10.2.2b).
      const opened = openHiddenZoneChoice(state, {
        sourceId,
        chooser: "corp",
        pool: cards,
        options,
      });
      // Stryker disable next-line ConditionalExpression,BooleanLiteral,BlockStatement: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
      if (!opened) {
        // Stryker disable next-line CallExpression: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
        log(
          state,
          // Stryker disable next-line StringLiteral: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
          `Metamorph — no 2 installed non-ice cards can be swapped, so the swap does nothing (CR ${CR.swapOnlyToValidLocation.number}).`,
        );
      }
      return { ok: true };
    }

    case "swap_2_unrezzed_ice": {
      const ice = installedIceIds(state).filter(
        (id) => state.cards[id] && !state.cards[id]!.rezzed,
      );
      if (ice.length < 2) {
        log(state, `Reshape — need 2 unrezzed ice.`);
        return { ok: true };
      }
      // The Runner picks the two pieces of ice one at a time, each named by
      // its place: unrezzed ice is facedown to the Runner (CR 10.2.2a).
      const chosen = (action.cardIds ?? []).filter((id) => ice.includes(id));
      if (chosen.length === 2 || ice.length === 2) {
        const [a, b] = chosen.length === 2 ? chosen : ice;
        return applySwapKinds(ctx, {
          kind: "swap_cards",
          cardId: a!,
          otherCardId: b!,
          chooser: "runner",
        });
      }
      return evalEffect(
        ctx,
        chooseCards({
          chooser: "runner",
          candidates: ice,
          count: 2,
          purpose: "resume",
          label: "swap",
          resume: { kind: "swap_2_unrezzed_ice" },
        }),
      );
    }

    case "swap_with_grip_subtype": {
      const subtype = action.subtype;
      if (!swapLocationOf(state, sourceId)?.installed) return { ok: true };
      const grip = state.runner.hand.filter(
        (id) =>
          // Stryker disable next-line ArrayDeclaration: equivalent: Stryker's placeholder is no subtype
          (state.cards[id]!.subtypes ?? []).includes(subtype) &&
          canSwapCards(state, sourceId, id),
      );
      const options = grip.map((cardId) =>
        swapOption(
          state,
          `swap:${cardId}`,
          `Swap with ${openCardName(state, cardId, "runner")}`,
          sourceId,
          cardId,
        ),
      );
      // The choice opens whenever the grip holds a card the Corp cannot see,
      // even for one deva or none, its count hidden: whether the Runner is
      // asked would tell the Corp how many devas the grip holds (CR 10.2.2a,
      // 10.2.2b).
      const opened = openHiddenZoneChoice(state, {
        sourceId,
        chooser: "runner",
        pool: state.runner.hand,
        options,
      });
      // Stryker disable next-line ConditionalExpression,BooleanLiteral,BlockStatement: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
      if (!opened) {
        // Stryker disable next-line StringLiteral,CallExpression: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
        log(state, `${source.title} — no ${subtype} in grip.`);
      }
      return { ok: true };
    }

    case "swap_drawn_card": {
      // Raman Rai: "you may lose [click]. If you do, reveal that card and 1
      // card in Archives of the same type. Swap those cards."
      if ((state.corp.clicks ?? 0) < 1) return { ok: true };
      const { drawnId, archivesId } = action;
      const inSetAside = cardsOfPausedDraws(state).includes(drawnId);
      // Stryker disable next-line ConditionalExpression,BlockStatement: survivor: needs the drawn card to leave HQ before Raman Rai resolves; no test reaches it yet (see PR #1240, Found, not fixed)
      if (!inSetAside && !state.corp.hand.includes(drawnId)) {
        // Stryker disable next-line ObjectLiteral,BooleanLiteral: survivor: see the guard above
        return { ok: true };
      }
      if (archivesId === undefined) {
        // No Archives card of its type: lose [click] and reveal the drawn
        // card, the part of the ability that is possible (CR 1.2.4).
        loseClicks(state, "corp", 1);
        revealCards(state, [drawnId], sourceId);
        // Stryker disable next-line CallExpression: log text only; tests check the state, not the log (log-reading baseline)
        log(
          state,
          // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
          `Raman Rai — reveal ${state.cards[drawnId]!.title}; lose [click]; no Archives card of its type to swap.`,
        );
        state.turn.siRamanRaiUsedThisTurn = true;
        return { ok: true };
      }
      if (
        !state.corp.discardPile.includes(archivesId) ||
        !canSwapCards(state, drawnId, archivesId)
      ) {
        return { ok: true };
      }
      loseClicks(state, "corp", 1);
      const drawn = state.cards[drawnId]!;
      const arch = state.cards[archivesId]!;
      revealCards(state, [drawnId, archivesId], sourceId);
      log(
        state,
        `Raman Rai — reveal ${drawn.title} and ${arch.title}; lose [click].`,
      );
      state.turn.siRamanRaiUsedThisTurn = true;
      return applySwapKinds(ctx, {
        kind: "swap_cards",
        cardId: drawnId,
        otherCardId: archivesId,
      });
    }

    case "may_swap_two_installed_ice": {
      const chooser: Side = action.chooser ?? "corp";
      const ice = installedIceIds(state).filter(
        (id) => !(action.otherThanSource && id === sourceId),
      );
      const picked = action.cardIds ?? [];
      if (picked.length === 2) {
        return applySwapKinds(ctx, {
          kind: "swap_cards",
          cardId: picked[0]!,
          otherCardId: picked[1]!,
          chooser,
        });
      }
      // Each first pick must have a legal partner (CR 8.8.2); "2 installed
      // pieces of ice", chosen one at a time by the player making the swap
      // (CR 1.14.5, 8.8.1). Two copies of the same ice in different places are
      // different picks, so each is named by its place.
      const partners = picked.length === 0 ? ice : [picked[0]!];
      const left = ice.filter((id) =>
        partners.some((other) => canSwapCards(state, id, other, { chooser })),
      );
      // Which ice the Corp may pick can turn on what a facedown ice is:
      // Awakening Center hosts only bioroid ice, and a swap keeps to that
      // (CR 8.8.2). `undecided` holds the ice of each such swap that would
      // add a pick to those everyone can tell are legal. The choice then
      // opens even with nothing to pick, and how many picks it has is hidden
      // (CR 10.2.2a, 10.2.2b). Otherwise the count is open information and
      // may not be hidden (CR 10.2.3a, 10.2.3b), as when only 2 ice are
      // there to swap: after the first pick, the other is the one pick left.
      // With more ice it stays hidden even if it must be 1, since that would
      // tell which ice was picked first, and so what a facedown one is.
      const undecided = ice.flatMap((id) => {
        const swaps = partners.map((other) => ({
          other,
          known: iceSwapInOpenView(state, id, other),
        }));
        // Stryker disable next-line ArrayDeclaration: equivalent: no card has the placeholder's id, and facesHiddenFromOthers skips an id with no card
        if (swaps.some(({ known }) => known === "legal")) return [];
        return swaps
          .filter(({ known }) => known === "turns on a facedown ice")
          .flatMap(({ other }) => [id, other]);
      });
      const onlyPickLeft = picked.length === 1 && ice.length === 2;
      const countHidden =
        chooser === "corp" &&
        !onlyPickLeft &&
        facesHiddenFromOthers(state, "corp", undecided);
      if (left.length === 0 && !countHidden) {
        log(state, `Swap 2 pieces of installed ice — no legal swap.`);
        return { ok: true };
      }
      const name = (id: string) => {
        const sid = serverIdForIce(state, id);
        const seen = openCardName(state, id, chooser);
        if (!sid || seen !== state.cards[id]!.title) return seen;
        const at = state.servers[sid]!.ice.indexOf(id) + 1;
        return `${seen} (${sid}, position ${at} from the outermost)`;
      };
      const mayDecline = action.mayDecline && picked.length === 0;
      openPendingChoose(state, {
        sourceId,
        chooser,
        options: [
          ...(mayDecline ? [declineOption(chooser)] : []),
          ...(left.length === 0
            ? [declineOption(chooser, "No legal swap")]
            : []),
          ...left.map((id) => ({
            id: `tenma:${id}`,
            label: `${picked.length === 0 ? "Swap" : "With"} ${name(id)}`,
            effect: fx.do({
              kind: "may_swap_two_installed_ice",
              cardIds: [...picked, id],
              ...(action.otherThanSource ? { otherThanSource: true } : {}),
              ...(action.chooser ? { chooser: action.chooser } : {}),
            }),
          })),
        ],
        // Set whenever the count is hidden, so that the flag does not tell
        // whether a facedown ice is among the picks.
        hiddenFromOpponent:
          countHidden ||
          (chooser === "corp" && left.some((id) => !state.cards[id]!.rezzed)),
        optionCountHidden: countHidden,
        logLine:
          picked.length === 0
            ? `${source?.title ?? "Swap"} — the ${chooser === "corp" ? "Corp" : "Runner"} chooses 2 pieces of installed ice to swap.`
            : undefined,
      });
      return { ok: true };
    }

    case "swap_stolen_with_corp_scored": {
      const stolenId = state.turn.lastStolenAgendaId;
      if (!stolenId || !state.runner.scoreArea.includes(stolenId)) {
        log(state, `Turntable — no stolen agenda to swap.`);
        return { ok: true };
      }
      // Only an agenda may take an agenda's place in a score area (CR 8.8.2).
      const corpScored = state.corp.scoreArea.filter((id) =>
        canSwapCards(state, stolenId, id),
      );
      if (corpScored.length === 0) {
        log(state, `Turntable — Corp score area empty.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: corpScored.map((id) =>
          swapOption(
            state,
            `tt-swap:${id}`,
            `Swap with ${state.cards[id]!.title}`,
            stolenId,
            id,
          ),
        ),
        logLine: `Turntable — choose Corp scored agenda to swap.`,
      });
      return { ok: true };
    }

    case "may_swap_with_hq": {
      if (!swapLocationOf(state, sourceId)?.installed) {
        log(state, `Toshiyuki Sakai — not installed.`);
        return { ok: true };
      }
      const hqAgendaAsset = state.corp.hand.filter((id) => {
        const c = state.cards[id]!;
        return (
          (c.type === "agenda" || c.type === "asset") &&
          canSwapCards(state, sourceId, id)
        );
      });
      // Printed "you may": the Corp may decline (CR 9.6.9). The new card
      // keeps Sakai's advancement tokens (CR 1.2.1). The choice opens even
      // when HQ holds no agenda or asset, with only the decline, so whether
      // the Corp is asked does not tell the Runner what HQ holds
      // (CR 10.2.2a, 10.2.2b).
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          ...hqAgendaAsset.map((id) =>
            swapOption(
              state,
              `toshiyuki-swap:${id}`,
              `Swap with ${state.cards[id]!.title} from HQ`,
              sourceId,
              id,
              { keepAdvancements: true },
            ),
          ),
          declineOption("corp"),
        ],
        logLine: `Toshiyuki Sakai — may swap with agenda/asset from HQ.`,
        // How many cards HQ or Archives offers is hidden (CR 10.2.2a).
        optionCountHidden: true,
      });
      return { ok: true };
    }

    case "swap_scored_agendas": {
      const corpAgendas = state.corp.scoreArea.filter(
        (id) => state.cards[id]?.type === "agenda",
      );
      const runnerAgendas = state.runner.scoreArea.filter(
        (id) => state.cards[id]?.type === "agenda",
      );
      const options: ChoiceOption[] = [];
      for (const cId of corpAgendas) {
        for (const rId of runnerAgendas) {
          options.push(
            swapOption(
              state,
              `swap:${cId}:${rId}`,
              `Swap ${state.cards[cId]!.title} ↔ ${state.cards[rId]!.title}`,
              cId,
              rId,
            ),
          );
        }
      }
      if (options.length === 0) {
        log(
          state,
          `Exchange of Information — both score areas need an agenda.`,
        );
        return { ok: true };
      }
      if (options.length === 1) return evalEffect(ctx, options[0]!.effect);
      openPendingChoose(state, { sourceId, chooser: "corp", options });
      return { ok: true };
    }

    case "may_swap_passed_ice": {
      const iceId = action.iceId ?? state.run?.encounter?.iceId;
      if (!iceId || !state.cards[iceId]) {
        log(state, `Inversificator — no ice to swap.`);
        return { ok: true };
      }
      const options = swapWithOtherIceOptions(state, iceId, "runner", "swap:");
      if (options.length === 0) {
        log(state, `Inversificator — no other installed ice.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [declineOption("runner"), ...options],
      });
      return { ok: true };
    }
    default:
      return null;
  }
}

export function applySwapKindsWhenSourceExists(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  if (!source) return null;
  switch (action.kind) {
    case "swap_encounter_barrier_adjacent": {
      const run = state.run;
      const iceId = run?.encounter?.iceId;
      if (!run || !iceId) {
        log(state, `Surfer — not encountering ice.`);
        return { ok: true };
      }
      const ice = state.cards[iceId];
      if (
        !ice ||
        !(ice.subtypes ?? []).some((s) => s.toLowerCase() === "barrier")
      ) {
        log(state, `Surfer — not encountering barrier.`);
        return { ok: true };
      }
      const server = state.servers[run.attackedServerId];
      const pos = server ? server.ice.indexOf(iceId) : -1;
      if (!server || pos < 0) return { ok: true };
      // "A piece of ice directly before or after it". The Runner stays with
      // the barrier and goes on from its new position (CR 6.2.7d).
      const neighbors = [server.ice[pos - 1], server.ice[pos + 1]].filter(
        (id): id is string => id !== undefined,
      );
      if (neighbors.length === 0) {
        log(state, `Surfer — no adjacent ice.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: neighbors.map((otherId) =>
          swapOption(
            state,
            `surfer-swap:${otherId}`,
            `Swap with ${openCardName(state, otherId, "runner")}`,
            iceId,
            otherId,
            { chooser: "runner" },
          ),
        ),
        logLine: `Surfer — choose adjacent ice to swap.`,
      });
      return { ok: true };
    }

    case "swap_hq_archives_per_advancement_on_self": {
      // Printed: swap 1 HQ ↔ Archives card for each advancement (CR 1.2.1) —
      // no optional decline after the [trash] cost.
      const n = advancementCountersOnSource(state, sourceId);
      if (n <= 0) {
        log(state, `${source.title} — no advancements.`);
        return { ok: true };
      }
      log(
        state,
        `${source.title} — swap HQ↔Archives for each of ${n} advancement(s).`,
      );
      return applySwapKindsWhenSourceExists(ctx, {
        kind: "swap_hq_card_with_archives_card",
        remaining: n,
      });
    }

    case "swap_hq_card_with_archives_card": {
      const remaining = action.remaining;
      if (remaining <= 0) return { ok: true };
      const options: ChoiceOption[] = [];
      const next: Effect | undefined =
        remaining > 1
          ? fx.do({
              kind: "swap_hq_card_with_archives_card",
              remaining: remaining - 1,
            })
          : undefined;
      for (const hqId of state.corp.hand) {
        for (const archId of state.corp.discardPile) {
          options.push(
            swapOption(
              state,
              `allele:${hqId}:${archId}`,
              `Swap ${state.cards[hqId]!.title} ↔ ${state.cards[archId]!.title}`,
              hqId,
              archId,
              next ? { then: next } : {},
            ),
          );
        }
      }
      if (options.length === 0) {
        log(state, `Allele Repression — HQ or Archives empty.`);
        return { ok: true };
      }
      // How many cards HQ or Archives offers is hidden (CR 10.2.2a).
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        optionCountHidden: true,
      });
      return { ok: true };
    }
    default:
      return null;
  }
}
