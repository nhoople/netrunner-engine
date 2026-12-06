import {
  mandatoryTrashInterruptPending,
  trashInterruptRelevant,
} from "../state/hostingAndTrash/trashPrevent.js";
import type { Action } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import { runnerTrashCostForCard } from "../cards/stubs.js";
import { abilityCost, canPayCost } from "../state/keywordsAndCredits/costs.js";
import { runnerCreditsFor } from "../state/keywordsAndCredits/runnerCredits.js";
import {
  allButNDamageRelevant,
  firstNetDamageWouldAllows,
  firstTagsOrNetDamageThisTurnAllows,
} from "../state/damageAndPrevention/damage.js";
import { corpCreditsForTrace } from "../state/turnAndActions/trace.js";
import {
  corpPsiSpendable,
  runnerPsiSpendable,
} from "../state/turnAndActions/psi.js";
import {
  programBannedThisRun,
  wasAbilityUsed,
} from "../state/turnAndActions/turn.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import { runnerCannotTrashWhileRezzed } from "../state/cardFlags/cardDeclarations.js";
import { conditionalInterruptRequiresActiveAtOpen } from "../state/keywordsAndCredits/tags.js";
import { stealAdditionalCreditsFromActiveLockdowns } from "../state/continuous/lockdowns.js";
import { applyTakes } from "./trial.js";
import { breakInterruptPriorityHolder } from "./priority.js";
import {
  basicTrashRefusal,
  printedRezOrPlayCost,
  stealAdditionalCosts,
  stealForbiddenThisAccess,
  stealNetOrMeatPrevented,
  stealOrTrashBlocked,
} from "../actions/access.js";

/**
 * Offer a paid interrupt in a pending window when apply takes it. The window
 * filters above say which abilities are relevant (CR 9.2.9d, 9.9.4d); apply
 * owns the rest (once per turn, costs, which zone the card is in), so a
 * relevant interrupt is listed exactly when it can be used.
 */
function offerInterrupt(
  state: GameState,
  actions: Action[],
  cardId: string,
  abilityId: string,
): void {
  const action: Action = { type: "use_paid_ability", cardId, abilityId };
  if (applyTakes(state, action)) actions.push(action);
}

/**
 * True when a pending step (an interrupt window, a trace, a psi game, a
 * choice, an access) owns the position's moves instead of the step's paid
 * ability window, so that window's priority does not limit them. An
 * interrupt window has its own priority (CR 9.2.9c), and a paid interrupt
 * needs no paid ability window (CR 9.9.4d).
 */
export function pendingStepOpen(state: GameState): boolean {
  return collectPendingCandidates(state) !== null;
}

export function collectPendingCandidates(state: GameState): Action[] | null {
  const actions: Action[] = [];

  // A cost waiting for its payer's cards comes before everything else (CR 1.16.1).
  if (state.pendingCost && state.pendingChoice) {
    for (const opt of state.pendingChoice.options) {
      actions.push({ type: "choose_option", optionId: opt.id });
    }
    return actions;
  }

  if (state.psi) {
    const psi = state.psi;
    if (psi.runnerBid === null) {
      const spendable = runnerPsiSpendable(state);
      for (let b = 0; b <= psi.maxBid; b++) {
        if (b <= spendable) actions.push({ type: "psi_runner_bid", amount: b });
      }
    } else if (psi.corpBid === null) {
      const spendable = corpPsiSpendable(state);
      for (let b = 0; b <= psi.maxBid; b++) {
        if (b <= spendable) actions.push({ type: "psi_corp_bid", amount: b });
      }
    }
    return actions;
  }

  if (state.trace) {
    const runnerFirst = Boolean(
      state.trace.runnerSpendsFirst && !state.trace.runnerSpendLocked,
    );
    if (!runnerFirst) {
      actions.push({ type: "boost_trace", credits: 0 });
      const corpTraceCredits = corpCreditsForTrace(state);
      if (corpTraceCredits > 0) {
        for (let c = 1; c <= Math.min(corpTraceCredits, 5); c++) {
          actions.push({ type: "boost_trace", credits: c });
        }
      }
      actions.push({ type: "resolve_trace" });
    }
    // Runner spends credits to raise link strength (CR 10.8.3 / 10.8.6d).
    actions.push({ type: "spend_link", amount: 0 });
    if (state.runner.credits > 0) {
      for (let c = 1; c <= Math.min(state.runner.credits, 5); c++) {
        actions.push({ type: "spend_link", amount: c });
      }
    }
    // Flip Switch-class: trash to set base trace strength to 0.
    for (const id of state.runner.installed) {
      const card = state.cards[id];
      if (abilitiesSuppressed(state, id)) continue;
      for (const ab of card.paidAbilities ?? []) {
        if (!ab.windows.includes("trace_interrupt")) continue;
        if (ab.onlyDuringOwnTurn && state.activeSide !== card.side) continue;
        if (ab.requireDuringRun && !state.run) continue;
        if (ab.forbidDuringRun && state.run) continue;
        if (ab.onlyDuringHqRun && state.run?.attackedServerId !== "hq")
          continue;
        if (
          ab.onlyDuringArchivesRun &&
          state.run?.attackedServerId !== "archives"
        )
          continue;
        const cost = abilityCost(ab, state, card);
        if (!canPayCost(state, "runner", cost, card)) continue;
        offerInterrupt(state, actions, id, ab.id);
      }
    }
    return actions;
  }

  if (state.pendingTags) {
    if (state.pendingChoice) {
      for (const opt of state.pendingChoice.options) {
        actions.push({ type: "choose_option", optionId: opt.id });
      }
      return actions;
    }
    actions.push({ type: "accept_tags" });
    for (const id of state.runner.installed) {
      const card = state.cards[id];
      if (abilitiesSuppressed(state, id)) continue;
      for (const ab of card.paidAbilities ?? []) {
        if (!ab.windows.includes("tag_interrupt")) continue;
        if (
          !firstTagsOrNetDamageThisTurnAllows(
            state,
            ab.onlyFirstTagsOrNetDamageThisTurn,
          )
        ) {
          continue;
        }
        if (
          conditionalInterruptRequiresActiveAtOpen(ab.id) &&
          state.pendingTags.activeAtOpen &&
          !state.pendingTags.activeAtOpen.includes(id)
        ) {
          continue;
        }
        if (ab.onlyDuringOwnTurn && state.activeSide !== card.side) continue;
        if (ab.requireDuringRun && !state.run) continue;
        if (ab.forbidDuringRun && state.run) continue;
        if (ab.onlyDuringHqRun && state.run?.attackedServerId !== "hq")
          continue;
        if (
          ab.onlyDuringArchivesRun &&
          state.run?.attackedServerId !== "archives"
        )
          continue;
        const cost = abilityCost(ab, state, card);
        if (!canPayCost(state, "runner", cost, card)) continue;
        offerInterrupt(state, actions, id, ab.id);
      }
    }
    return actions;
  }

  if (state.pendingExpose && state.pendingExpose.phase === "interrupt") {
    actions.push({ type: "accept_expose" });
    const corpIds: string[] = [state.corp.identityId];
    for (const server of Object.values(state.servers)) {
      for (const id of [...server.root, ...server.ice]) {
        if (state.cards[id]?.rezzed) corpIds.push(id);
      }
    }
    for (const id of corpIds) {
      const card = state.cards[id];
      if (!card || abilitiesSuppressed(state, id)) continue;
      for (const ab of card.paidAbilities ?? []) {
        if (!ab.windows.includes("expose_interrupt")) continue;
        const cost = abilityCost(ab, state, card);
        if (!canPayCost(state, "corp", cost, card)) continue;
        offerInterrupt(state, actions, id, ab.id);
      }
    }
    return actions;
  }

  if (state.pendingTrashPrevent) {
    const pending = state.pendingTrashPrevent;
    // No pass while a mandatory interrupt is still relevant (CR 9.2.9f).
    if (!mandatoryTrashInterruptPending(state)) {
      actions.push({ type: "accept_installed_trash" });
    }
    if (pending.trashExpected !== false) {
      for (const id of pending.pendingInterruptIds ?? []) {
        actions.push({ type: "trigger_pending_trash_interrupt", cardId: id });
      }
      for (const id of state.runner.installed) {
        const card = state.cards[id];
        if (abilitiesSuppressed(state, id)) continue;
        for (const ab of card.paidAbilities ?? []) {
          if (!ab.windows.includes("trash_interrupt")) continue;
          if (!trashInterruptRelevant(state, ab, pending)) continue;
          const cost = abilityCost(ab, state, card);
          if (!canPayCost(state, "runner", cost, card)) continue;
          offerInterrupt(state, actions, id, ab.id);
        }
      }
    }
    return actions;
  }

  if (state.pendingEndTheRun) {
    actions.push({ type: "accept_end_the_run" });
    for (const id of state.runner.installed) {
      const card = state.cards[id];
      if (abilitiesSuppressed(state, id)) continue;
      for (const ab of card.paidAbilities ?? []) {
        if (!ab.windows.includes("end_the_run_interrupt")) continue;
        if (
          ab.requiresSuccessfulHqRunThisTurn &&
          !state.turn.successfulHqRunThisTurn
        ) {
          continue;
        }
        if (ab.requiresRezzedIce) {
          let has = false;
          for (const server of Object.values(state.servers)) {
            for (const id of server.ice) {
              if (state.cards[id]?.rezzed) {
                has = true;
                break;
              }
            }
            if (has) break;
          }
          if (!has) continue;
        }
        const cost = abilityCost(ab, state, card);
        if (!canPayCost(state, "runner", cost, card)) continue;
        offerInterrupt(state, actions, id, ab.id);
      }
    }
    return actions;
  }

  if (state.pendingSubroutineBreak) {
    actions.push({ type: "pass_window" });
    // Only the player holding priority acts (CR 9.2.9c); the Runner has
    // no ability for this window.
    const holder = breakInterruptPriorityHolder(
      state.pendingSubroutineBreak,
      state,
    );
    if (holder !== "corp") return actions;
    const ice = state.cards[state.pendingSubroutineBreak.iceId];
    const server = ice
      ? Object.values(state.servers).find((s) => s.ice.includes(ice.id))
      : undefined;
    for (const id of server?.root ?? []) {
      const card = state.cards[id];
      if (
        !card?.preventSubroutineBreakOnBioroidByTrash ||
        abilitiesSuppressed(state, id)
      ) {
        continue;
      }
      if (
        !card.rezzed &&
        applyTakes(state, { type: "rez_asset", cardId: id })
      ) {
        actions.push({ type: "rez_asset", cardId: id });
      }
      if (card.rezzed && !abilitiesSuppressed(state, id)) {
        for (const ab of card.paidAbilities ?? []) {
          if (!ab.windows.includes("break_interrupt")) continue;
          const cost = abilityCost(ab, state, card);
          if (!canPayCost(state, "corp", cost, card)) continue;
          offerInterrupt(state, actions, id, ab.id);
        }
      }
    }
    return actions;
  }

  if (state.pendingDamage) {
    actions.push({ type: "accept_damage" });
    if (state.pendingDamage.preventByLoseAllClicks) {
      if (state.runner.clicks > 0) {
        actions.push({ type: "prevent_damage_lose_all_clicks" });
      }
      return actions;
    }
    if (!state.pendingDamage.interruptPawOnly) {
      for (let a = 1; a <= state.pendingDamage.remaining; a++) {
        actions.push({ type: "prevent_damage", amount: a });
      }
    }
    // Interrupt PAW applies to net/meat/core (brain alias) prevent abilities.
    const pendingType = state.pendingDamage.type;
    const used = state.pendingDamage.interruptUsedSourceIds ?? [];
    for (const id of state.runner.installed) {
      const card = state.cards[id];
      if (abilitiesSuppressed(state, id)) continue;
      if (used.includes(id)) continue;
      for (const ab of card.paidAbilities ?? []) {
        if (!ab.windows.includes("damage_interrupt")) continue;
        if (ab.onlyDuringOwnTurn && state.activeSide !== card.side) continue;
        if (ab.requireDuringRun && !state.run) continue;
        if (ab.forbidDuringRun && state.run) continue;
        if (ab.onlyDuringHqRun && state.run?.attackedServerId !== "hq")
          continue;
        if (
          ab.onlyDuringArchivesRun &&
          state.run?.attackedServerId !== "archives"
        )
          continue;
        if (
          ab.requirePendingDamageTypes &&
          !ab.requirePendingDamageTypes.includes(pendingType)
        ) {
          continue;
        }
        if (
          !firstNetDamageWouldAllows(
            state,
            id,
            ab.onlyFirstNetDamageWouldThisRun,
          )
        ) {
          continue;
        }
        if (
          !firstTagsOrNetDamageThisTurnAllows(
            state,
            ab.onlyFirstTagsOrNetDamageThisTurn,
          )
        ) {
          continue;
        }
        if (!allButNDamageRelevant(state, ab)) continue;
        const cost = abilityCost(ab, state, card);
        if (!canPayCost(state, "runner", cost, card)) continue;
        offerInterrupt(state, actions, id, ab.id);
      }
    }
    // Corp rezzed sources (Prāna Condenser) during damage interrupt.
    const corpInterruptIds: string[] = [
      state.corp.identityId,
      ...state.corp.scoreArea,
    ];
    for (const server of Object.values(state.servers)) {
      for (const id of [...server.root, ...server.ice]) {
        if (state.cards[id]?.rezzed) corpInterruptIds.push(id);
      }
    }
    for (const id of corpInterruptIds) {
      const card = state.cards[id];
      if (!card || abilitiesSuppressed(state, id)) continue;
      if (used.includes(id)) continue;
      for (const ab of card.paidAbilities ?? []) {
        if (!ab.windows.includes("damage_interrupt")) continue;
        if (ab.onlyDuringOwnTurn && state.activeSide !== card.side) continue;
        if (ab.requireDuringRun && !state.run) continue;
        if (ab.forbidDuringRun && state.run) continue;
        if (ab.onlyDuringHqRun && state.run?.attackedServerId !== "hq")
          continue;
        if (
          ab.onlyDuringArchivesRun &&
          state.run?.attackedServerId !== "archives"
        )
          continue;
        if (
          ab.requirePendingDamageTypes &&
          !ab.requirePendingDamageTypes.includes(pendingType)
        ) {
          continue;
        }
        if (
          !firstNetDamageWouldAllows(
            state,
            id,
            ab.onlyFirstNetDamageWouldThisRun,
          )
        ) {
          continue;
        }
        if (
          !firstTagsOrNetDamageThisTurnAllows(
            state,
            ab.onlyFirstTagsOrNetDamageThisTurn,
          )
        ) {
          continue;
        }
        if (!allButNDamageRelevant(state, ab)) continue;
        const cost = abilityCost(ab, state, card);
        if (!canPayCost(state, "corp", cost, card)) continue;
        offerInterrupt(state, actions, id, ab.id);
      }
    }
    return actions;
  }

  if (state.pendingTrashProgram) {
    for (const id of state.pendingTrashProgram.candidates) {
      actions.push({ type: "choose_trash_program", cardId: id });
    }
    return actions;
  }

  if (state.pendingSabotage) {
    const amount = state.pendingSabotage.amount;
    const hq = [...state.corp.hand];
    const rdLen = state.corp.deck.length;
    const total = hq.length + rdLen;
    if (total === 0 || total < amount) {
      // Only legal resolution is trash-all (empty HQ pick).
      actions.push({ type: "resolve_sabotage", hqCardIds: [] });
      return actions;
    }
    // The Corp picks HQ cards one at a time, then finishes with the picks
    // made so far once enough are chosen (CR 10.12.2, 10.12.3a).
    const picked = state.pendingSabotage.picked ?? [];
    const minFromHq = Math.max(0, amount - rdLen);
    const maxFromHq = Math.min(amount, hq.length);
    if (picked.length < maxFromHq) {
      for (const id of hq) {
        if (picked.includes(id)) continue;
        actions.push({ type: "choose_option", optionId: `sabotage-hq:${id}` });
      }
    }
    if (picked.length >= minFromHq) {
      actions.push({ type: "resolve_sabotage", hqCardIds: [...picked] });
    }
    return actions;
  }

  if (state.pendingChoice) {
    for (const opt of state.pendingChoice.options) {
      actions.push({ type: "choose_option", optionId: opt.id });
    }
    return actions;
  }

  // Nested access-a-card (appendix 11.6): mid-access vs steal steps.
  if (state.run?.accessingCardId) {
    const id = state.run.accessingCardId;
    const card = state.cards[id];
    const accessKey = state.timingKey;

    // 11.6_3 — steal agenda (mandatory when able); decline only when steal blocked.
    if (accessKey === "access.stealAgenda") {
      if (card.type === "agenda") {
        const { stealLegal, additionalCost } = stealDecision(state, id);
        if (stealLegal) actions.push({ type: "steal_agenda", cardId: id });
        if (stealLegal && additionalCost) {
          actions.push({ type: "finish_access" });
        }
        // Film Critic: may host accessed agenda instead of stealing.
        for (const rid of state.runner.installed) {
          if (abilitiesSuppressed(state, rid)) continue;
          const host = state.cards[rid];
          if (!host?.mayHostAccessedAgenda) continue;
          const cap = host.hostAgendaCapacity ?? 1;
          const hostedAgendas = (host.hostedCardIds ?? []).filter(
            (hid) => state.cards[hid]?.type === "agenda",
          ).length;
          if (hostedAgendas >= cap) continue;
          actions.push({
            type: "access_host_agenda_on_film_critic",
            cardId: id,
            hostId: rid,
          });
        }
        if (!stealLegal) {
          actions.push({ type: "finish_access" });
        }
      } else {
        actions.push({ type: "finish_access" });
      }
      return actions;
    }

    // 11.6_2 (and parked 11.6_1 with accessingCardId): mid-access abilities only.
    if (
      accessKey === "access.midAccess" ||
      accessKey === "access.cardAccessed"
    ) {
      if (!basicTrashRefusal(state, id)) {
        const purpose =
          card.type === "asset" ? ("trash_asset" as const) : ("trash" as const);
        if (
          runnerCreditsFor(state, purpose) >= runnerTrashCostForCard(state, id)
        ) {
          actions.push({ type: "trash_accessed", cardId: id });
        }
      }
      if (
        card.trashCost !== undefined &&
        !stealOrTrashBlocked(state, id) &&
        !runnerCannotTrashWhileRezzed(state, id) &&
        !state.turn.siSalsetteSlumsUsedThisTurn
      ) {
        const purpose =
          card.type === "asset" ? ("trash_asset" as const) : ("trash" as const);
        const cost = runnerTrashCostForCard(state, id);
        if (runnerCreditsFor(state, purpose) >= cost) {
          for (const rid of state.runner.installed) {
            if (abilitiesSuppressed(state, rid)) continue;
            const slums = state.cards[rid];
            if (!slums?.accessPayTrashCostRemoveFromGameOncePerTurn) continue;
            actions.push({
              type: "access_rfg_paying_trash_cost",
              cardId: id,
              slumsId: rid,
            });
            break;
          }
        }
      }
      actions.push({ type: "finish_access" });
      const sid = state.run.attackedServerId;
      if (sid === "hq" || sid === "rd") {
        const ids: string[] = [...state.runner.installed];
        if (state.run.runSourceId) ids.push(state.run.runSourceId);
        for (const rid of ids) {
          if (abilitiesSuppressed(state, rid)) continue;
          const spec = state.cards[rid]?.accessTrashFromGrip;
          if (!spec) continue;
          if (spec.oncePerTurn && state.turn.carnivoreAccessTrashUsed) continue;
          if (state.runner.hand.length >= spec.gripCards) {
            actions.push({ type: "access_trash_from_grip" });
            break;
          }
        }
      }
      if (!stealOrTrashBlocked(state, id)) {
        for (const rid of state.runner.installed) {
          if (abilitiesSuppressed(state, rid)) continue;
          const c = state.cards[rid];
          if (
            c.accessTrashWithVirus &&
            (c.virusCounters ?? 0) >= 1 &&
            !wasAbilityUsed(state, rid, "imp-access-trash") &&
            !programBannedThisRun(state, rid)
          ) {
            actions.push({
              type: "access_trash_with_virus",
              cardId: id,
            });
            break;
          }
        }
      }
      if (
        !stealOrTrashBlocked(state, id) &&
        state.run.accessTrashFree &&
        card.side === "corp"
      ) {
        actions.push({
          type: "access_trash_free",
          cardId: id,
        });
      }
      if (!stealOrTrashBlocked(state, id)) {
        for (const rid of state.runner.installed) {
          if (abilitiesSuppressed(state, rid)) continue;
          const c = state.cards[rid];
          if (
            !c?.accessTrashPayingPrintedCostFromStealth ||
            (c.powerCounters ?? 0) < 1
          ) {
            continue;
          }
          const accessed = state.cards[id];
          const printed = accessed ? printedRezOrPlayCost(accessed) : null;
          if (
            printed !== null &&
            canPayCost(
              state,
              "runner",
              { credits: printed, creditsFromStealthOnly: true },
              c,
            )
          ) {
            actions.push({
              type: "access_trash_paying_printed_cost_from_stealth",
              cardId: id,
              lampadesId: rid,
            });
            break;
          }
        }
      }
      if (
        !stealOrTrashBlocked(state, id) &&
        card.type !== "agenda" &&
        card.side === "corp"
      ) {
        for (const rid of state.runner.installed) {
          if (abilitiesSuppressed(state, rid)) continue;
          const c = state.cards[rid];
          if (c?.accessTrashSelfNonAgendaThenDraw) {
            actions.push({
              type: "access_trash_self_non_agenda_draw",
              cardId: id,
              gourmandId: rid,
            });
            break;
          }
        }
      }
      if (card.type !== "agenda" && card.side === "corp") {
        for (const rid of state.runner.installed) {
          const c = state.cards[rid];
          const spec = c?.accessHostNonAgendaFaceup;
          if (!spec) continue;
          const max = c.maxHostedCards ?? Infinity;
          const have = c.hostedCardIds?.length ?? 0;
          if (have >= max) continue;
          if (state.runner.credits < spec.creditCost) continue;
          actions.push({
            type: "access_host_non_agenda_faceup",
            cardId: id,
          });
          break;
        }
      }
      return actions;
    }
  }

  return null;
}

/**
 * Whether the Runner may steal the agenda they are accessing, and whether
 * an additional cost applies to stealing it. The Runner must steal an
 * accessed agenda (CR 7.1.6) unless they cannot, or an additional cost
 * applies, which they may decline to pay (CR 7.1.6a, 1.16.10). The steal
 * candidates and apply's `finish_access` both read this.
 */
export function stealDecision(
  state: GameState,
  id: string,
): { stealLegal: boolean; additionalCost: boolean } {
  const card = state.cards[id]!;
  let stealLegal = false;
  let additionalCost = false;
  if (!stealOrTrashBlocked(state, id) && !stealForbiddenThisAccess(state, id)) {
    // Haarpsichord: cannot steal more than one agenda per turn.
    let haarpsichordBlocks = false;
    const idCard = state.cards[state.corp.identityId];
    if (
      idCard?.cannotStealMoreThanOneAgendaPerTurn &&
      (state.turn.agendasStolenThisTurn ?? 0) >= 1
    ) {
      haarpsichordBlocks = true;
    }
    // Old Hollywood Grid: cannot steal unless Runner has a copy in score.
    let ohGridBlocks = false;
    const attacked = state.run?.attackedServerId;
    if (attacked) {
      const root = state.servers[attacked]?.root ?? [];
      for (const sid of root) {
        const up = state.cards[sid];
        if (!up?.cannotStealUnlessCopyInRunnerScore) continue;
        if (!up.rezzed && !up.persistent) continue;
        const hasCopy = state.runner.scoreArea.some(
          (rid) => state.cards[rid]?.title === card.title,
        );
        if (!hasCopy) ohGridBlocks = true;
      }
    }
    if (!haarpsichordBlocks && !ohGridBlocks) {
      const stealClicks = abilitiesSuppressed(state, id)
        ? 0
        : (card.stealAdditionalClicks ?? 0);
      let stealCredits = abilitiesSuppressed(state, id)
        ? 0
        : (card.stealAdditionalCredits ?? 0);
      for (const server of Object.values(state.servers)) {
        for (const sid of [...server.root, ...server.ice]) {
          if (abilitiesSuppressed(state, sid)) continue;
          const c = state.cards[sid];
          if (!c?.rezzed) continue;
          stealCredits += c.stealAdditionalCreditsWhileRezzed ?? 0;
        }
      }
      for (const c of Object.values(state.cards)) {
        if (c.zone !== "corp:play-area") continue;
        if (abilitiesSuppressed(state, c.id)) continue;
        stealCredits += c.stealAdditionalCreditsWhileRezzed ?? 0;
      }
      for (const rid of state.runner.installed) {
        if (abilitiesSuppressed(state, rid)) continue;
        stealCredits +=
          state.cards[rid]?.stealAdditionalCreditsWhileRezzed ?? 0;
      }
      if (attacked) {
        const root = state.servers[attacked]?.root ?? [];
        for (const sid of root) {
          if (abilitiesSuppressed(state, sid)) continue;
          const c = state.cards[sid];
          if (!c) continue;
          if (!c.rezzed && !c.persistent) continue;
          stealCredits += c.stealAdditionalCreditsFromProtectingServer ?? 0;
        }
      }
      stealCredits += stealAdditionalCreditsFromActiveLockdowns(state, id);
      const damagePrevented = stealNetOrMeatPrevented(
        state,
        id,
        attacked ?? "",
      );
      const hasAdditionalCost =
        stealClicks > 0 ||
        stealCredits > 0 ||
        stealAdditionalCosts(state, attacked ?? "", id).length > 0;
      if (
        !damagePrevented &&
        (stealClicks === 0 || state.runner.clicks >= stealClicks) &&
        (stealCredits === 0 || state.runner.credits >= stealCredits) &&
        (!hasAdditionalCost || stealCostsPayable(state, id))
      ) {
        stealLegal = true;
      }
      additionalCost = hasAdditionalCost;
    }
  }
  return { stealLegal, additionalCost };
}

/**
 * The Runner can pay every additional cost to steal this agenda (CR 1.16.1,
 * 1.16.10b). The costs are effects (SDS Drone Deployment: trash an installed
 * program), so this tries the steal on a copy: legality offers it only when
 * apply would take it.
 */
function stealCostsPayable(state: GameState, agendaId: string): boolean {
  return applyTakes(state, { type: "steal_agenda", cardId: agendaId });
}
