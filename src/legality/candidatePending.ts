import { nextToSpendForTrace } from "../state/turnAndActions/trace.js";
import { canPayAll } from "../state/keywordsAndCredits/payability.js";
import { psiBids } from "../state/turnAndActions/psi.js";
import { FOR_TRACE } from "../state/keywordsAndCredits/creditSources.js";
import { creditsAvailable } from "../state/keywordsAndCredits/spendCredits.js";
import {
  mandatoryTrashInterruptPending,
  trashInterruptRelevant,
} from "../state/hostingAndTrash/trashPrevent.js";
import type { Action } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import { firstTagsOrNetDamageThisTurnAllows } from "../state/damageAndPrevention/damage.js";
import {
  damageInterruptCarriers,
  damageInterruptRefusal,
  pendingMandatoryDamageInterrupts,
} from "../state/damageAndPrevention/prevent.js";
import {
  abilitiesSuppressed,
  installedAbilitiesActive,
} from "../state/continuous/abilities.js";
import { accessHiddenFromASeat } from "../state/visibility/seatVisibility.js";
import { conditionalInterruptRequiresActiveAtOpen } from "../state/keywordsAndCredits/tags.js";
import { applyTakes } from "./trial.js";
import { interruptPriorityHolder } from "../state/turnAndActions/interruptPriority.js";
import { stealCostParts, stealForbiddenThisAccess } from "../actions/access.js";
import {
  midAccessActions,
  stealOrTrashBlocked,
} from "../state/access/accessTrash.js";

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
    if (state.psi.runnerBid === null) {
      for (const amount of psiBids(state, "runner"))
        actions.push({ type: "psi_runner_bid", amount });
    } else {
      for (const amount of psiBids(state, "corp"))
        actions.push({ type: "psi_corp_bid", amount });
    }
    return actions;
  }

  if (state.trace) {
    // The Corp spends, then the Runner, each any amount they can pay
    // (CR 10.8.2, 10.8.3, 10.8.6c-d); then the strengths are compared.
    const spender = nextToSpendForTrace(state.trace);
    if (spender === null) actions.push({ type: "resolve_trace" });
    else {
      const most = creditsAvailable(state, spender, FOR_TRACE);
      for (let c = 0; c <= most; c++) {
        actions.push(
          spender === "corp"
            ? { type: "boost_trace", credits: c }
            : { type: "spend_link", amount: c },
        );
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
          conditionalInterruptRequiresActiveAtOpen(ab) &&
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
          if (!trashInterruptRelevant(state, ab, pending, id)) continue;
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
        offerInterrupt(state, actions, id, ab.id);
      }
    }
    return actions;
  }

  if (state.pendingSubroutineBreak && !state.pendingChoice) {
    actions.push({ type: "pass_window" });
    // Only the player holding priority acts (CR 9.2.9c); the Runner has
    // no ability for this window.
    const holder = interruptPriorityHolder(state.pendingSubroutineBreak, state);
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
          offerInterrupt(state, actions, id, ab.id);
        }
      }
    }
    return actions;
  }

  if (state.pendingDamage) {
    // A choice an interrupt opened is answered first (CR 9.5.7b, 9.9.6b).
    if (state.pendingChoice) {
      for (const opt of state.pendingChoice.options) {
        actions.push({ type: "choose_option", optionId: opt.id });
      }
      return actions;
    }
    // Only the player holding priority acts or passes (CR 9.2.9c); they
    // cannot pass while a mandatory interrupt of theirs is still pending and
    // relevant (CR 9.2.9f, 9.6.9b): Muresh Bodysuit.
    const holder = interruptPriorityHolder(state.pendingDamage, state);
    if (pendingMandatoryDamageInterrupts(state).length === 0) {
      actions.push({ type: "accept_damage" });
    }
    if (holder === "runner" && state.pendingDamage.preventByLoseAllClicks) {
      if (state.runner.clicks > 0) {
        actions.push({ type: "prevent_damage_lose_all_clicks" });
      }
      return actions;
    }
    if (holder === "runner" && !state.pendingDamage.interruptPawOnly) {
      for (let a = 1; a <= state.pendingDamage.remaining; a++) {
        actions.push({ type: "prevent_damage", amount: a });
      }
    }
    // Every damage interrupt of theirs relevant to this damage (CR 9.9.3,
    // 9.9.4d), by the one relevance check.
    for (const { id, payer } of damageInterruptCarriers(state)) {
      // Stryker disable next-line ConditionalExpression: saves work only; offerInterrupt tries the move, and applyAction refuses the other player's
      if (payer !== holder) continue;
      const card = state.cards[id];
      if (!card) continue;
      for (const ab of card.paidAbilities ?? []) {
        // Stryker disable next-line ConditionalExpression,BlockStatement: saves work only; offerInterrupt tries the move, and applyAction refuses it for the same reason
        if (damageInterruptRefusal(state, state.pendingDamage, id, ab)) {
          continue;
        }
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
    const accessKey = state.timingKey;

    // 11.6_3 — steal agenda (mandatory when able); decline only when steal blocked.
    if (accessKey === "access.stealAgenda") {
      actions.push(...stealStepActions(state, id));
      return actions;
    }

    // 11.6_2 (and parked 11.6_1 with accessingCardId): the mid-access
    // abilities the one access-trash point allows (CR 7.1.4, 7.1.5).
    if (
      accessKey === "access.midAccess" ||
      accessKey === "access.cardAccessed"
    ) {
      const mid = midAccessActions(state);
      if (stealAtMidAccess(state, id, mid)) {
        // An agenda some seat may not see: the steal step's choices come at
        // this one stop, in place of passing the mid-access opportunity, so
        // no step tells that seat the card is an agenda (CR 7.1.4, 7.1.6,
        // 10.2.2b).
        actions.push(
          ...mid.filter((a) => a.type !== "finish_access"),
          ...stealStepActions(state, id),
        );
        return actions;
      }
      actions.push(...mid);
      return actions;
    }
  }

  return null;
}

/**
 * The Runner's choices at the steal step (CR 7.1.6): steal the agenda, or
 * decline when an additional cost lets them (CR 7.1.6a, 1.16.10a) or they
 * cannot steal it; Film Critic may host it instead. A card that is not an
 * agenda leaves only the end of the access.
 */
function stealStepActions(state: GameState, id: string): Action[] {
  const card = state.cards[id];
  if (card?.type !== "agenda") return [{ type: "finish_access" }];
  const actions: Action[] = [];
  const { stealLegal, additionalCost } = stealDecision(state, id);
  if (stealLegal) actions.push({ type: "steal_agenda", cardId: id });
  if (stealLegal && additionalCost) actions.push({ type: "finish_access" });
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
  if (!stealLegal) actions.push({ type: "finish_access" });
  return actions;
}

/**
 * Whether the steal step's choices are offered at the mid-access stop: an
 * agenda the Corp or a spectator may not see, while the Runner may pass the
 * mid-access opportunity (a "must trash, if able" comes first, CR 7.1.5c,
 * 7.1.5d). `mid` is the mid-access actions, when the caller has them.
 */
export function stealAtMidAccess(
  state: GameState,
  id: string,
  mid?: Action[],
): boolean {
  // Stryker disable next-line ConditionalExpression: equivalent: the other callers ask at the steal step, and going to it from itself changes nothing
  const atMidAccess = state.timingKey === "access.midAccess";
  const hiddenAgenda =
    atMidAccess &&
    state.cards[id]!.type === "agenda" &&
    accessHiddenFromASeat(state, id);
  if (!hiddenAgenda) return false;
  return (mid ?? midAccessActions(state)).some(
    // Stryker disable next-line ConditionalExpression: equivalent: no agenda has a trash cost or says it must be trashed, so passing is always one of the actions
    (a) => a.type === "finish_access",
  );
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
        if (!installedAbilitiesActive(state, sid)) continue;
        const hasCopy = state.runner.scoreArea.some(
          (rid) => state.cards[rid]?.title === card.title,
        );
        if (!hasCopy) ohGridBlocks = true;
      }
    }
    if (!haarpsichordBlocks && !ohGridBlocks) {
      // Stryker disable next-line StringLiteral: equivalent: neither string is a server's id
      const costs = stealCostParts(state, id, attacked ?? "");
      stealLegal = canPayAll(state, "runner", costs);
      additionalCost = costs.length > 0;
    }
  }
  return { stealLegal, additionalCost };
}
