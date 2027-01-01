/**
 * Accessing one card (CR 7.1, 7.2; appendix 11.6): the one procedure every
 * access goes through. In rule order:
 *
 * 1. "Cannot access" (`accessRefusal`, CR 7.4.2): Holmegaard's and Eater's
 *    "cannot access cards this run", and the cards a run or turn forbids.
 * 2. The card is accessed (`accessCard`, CR 7.2.1): it is noted as accessed
 *    where it is, and its on-access abilities fire (CR 7.1.3), at the step
 *    `resolveCardAccessed` resolves (11.6_1).
 * 3. The Runner's mid-access opportunity (`advanceFromMidAccess`, CR 7.1.4,
 *    7.2.2): the mandatory trashes, then the mid-access abilities, each
 *    trash through the one access-trash point (`accessTrash.ts`).
 * 4. An agenda still accessed is stolen (`stealAccessedAgenda`, CR 7.1.6),
 *    charging every additional cost to steal (CR 1.16.10).
 * 5. The access is complete (CR 7.2.4).
 *
 * A card that moves while it is accessed ends the access at once (CR 7.1.7).
 * The breach (`beginBreachAccess`) chooses which card; this procedure does
 * the rest. Its events: `access_card` when a card is accessed, and
 * `steal_agenda` when one is stolen (recipe step 9).
 */
import { gainCredits } from "../keywordsAndCredits/gainCredits.js";
import { canPayAll } from "../keywordsAndCredits/payability.js";
import { spendCredits } from "../keywordsAndCredits/spendCredits.js";
import type {
  AccessTrashMeans,
  GameState,
  PaidAccessHost,
} from "../types/game.js";
import type { ApplyResult } from "../types/actions.js";
import type { ZoneId } from "../types/shared.js";
import { CR } from "../../timing/labels.js";
import { log } from "../setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { recordEvent } from "../events.js";
import { autoWalk, enterStep } from "../../timing/machine.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";
import { noteInlineConditional } from "../triggers/inlineConditionalHooks.js";
import {
  fireAfterAgendaStolenHooks,
  fireOnAccess,
  fireOnSteal,
} from "../triggers/cardLifecycleHooks.js";
import { fireOnAccessFaceupInstalledAgenda } from "../triggers/miscConditionalHooks.js";
import { onAccessed } from "../cardFlags/cardDeclarations.js";
import { noteAccessedCardAbilities } from "./accessAbilityHooks.js";
import { spendAccessLimitOnChoice } from "./access.js";
import { runAccessCapForbids } from "./candidateZones.js";
import { applyRunAccessRestrictions } from "./accessFilter.js";
import { revealCards } from "../visibility/reveal.js";
import { dealDamage } from "../damageAndPrevention/damage.js";
import {
  removeCardFromGame,
  isInstalled,
} from "../uninstallAndPosition/uninstall.js";
import { setRunnerPosition } from "../uninstallAndPosition/runPosition.js";
import { stealAgenda } from "../turnAndActions/scoring.js";
import {
  noteRunnerClickSpend,
  takeSpentClicks,
} from "../turnAndActions/clickHooks.js";
import { programBannedThisRun } from "../turnAndActions/turn.js";
import { fireTdatdOnAgendaAccessedOrScored } from "../../effects/access/accessKinds.js";
import { evalEffect } from "../../effects/eval.js";
import {
  advanceRunUntilStop,
  finishRunReturnToAction,
} from "../../actions/run.js";
import { fireScoreOrStealSideEffects } from "../../actions/score.js";
import {
  hostCorpCardFaceupOn,
  payStealAdditionalCosts,
  stealAdditionalCreditsForAgenda,
  stealCreditsFromRunnerCards,
  stealForbiddenThisAccess,
  stealAdditionalClicks,
  stealCostParts,
} from "../../actions/access.js";
import {
  stealAtMidAccess,
  stealDecision,
} from "../../legality/candidatePending.js";
import {
  ANY_OTHER_USE,
  creditUseOf,
} from "../keywordsAndCredits/creditSources.js";
import { endAccessWithoutStealOrTrash } from "./accessEnded.js";
import { accessedCardMoved } from "./movedDuringAccess.js";
import { payDuringAccess, takePaidAccess } from "./paidAccess.js";
import { accessHiddenFromASeat } from "../visibility/seatVisibility.js";
import {
  type Refusal,
  accessTrashRefusal,
  trashNowPaidFor,
  finishAccessRefusal,
  meansForAction,
  midAccessActions,
  mustTrashAccessed,
  neutralizeAllThreatsSource,
  printedRezOrPlayCost,
  stealOrTrashBlocked,
  trashAccessedCard,
} from "./accessTrash.js";

function ok(state: GameState): ApplyResult {
  return { ok: true, state };
}

function fail(error: string, cites: Refusal["cites"]): ApplyResult {
  return { ok: false, error, cites };
}

/** A choice, damage or other pause waits for a player. */
function paused(state: GameState): boolean {
  return Boolean(
    state.pendingChoice ||
    state.pendingDamage ||
    state.pendingTrashProgram ||
    state.pendingSabotage ||
    state.done,
  );
}

/** The timing structure is inside one access (appendix 11.6_1–11.6_3). */
export function atAccessStep(state: GameState): boolean {
  return (
    state.timingKey === "access.cardAccessed" ||
    state.timingKey === "access.midAccess" ||
    state.timingKey === "access.stealAgenda"
  );
}

/**
 * The Runner cannot access cards for the rest of this run: Holmegaard's
 * "the Runner cannot access cards or breach the attacked server", Eater's
 * "you cannot access cards" (CR 7.4.2, 1.2.2). An access that replaces the
 * breach is an access too, so it is refused as well.
 */
export function runnerCannotAccessCards(state: GameState): boolean {
  const run = state.run;
  return Boolean(
    run?.cannotAccessCardsThisRun || run?.holmegaardForbidAccessBreach,
  );
}

/** Why the Runner may not access this card now, or null (CR 7.4.2). */
export function accessRefusal(
  state: GameState,
  cardId: string,
): Refusal | null {
  const run = state.run;
  if (!run) return { reason: "No breach in progress.", cites: [CR.breach] };
  const card = state.cards[cardId];
  if (!card) return { reason: "No such card.", cites: [CR.remoteCandidates] };
  if (runnerCannotAccessCards(state)) {
    return {
      reason: "The Runner cannot access cards this run.",
      cites: [CR.prohibitingAccess, CR.cannotPrecedence],
    };
  }
  if (
    run.forbiddenAccessCardIds?.includes(cardId) ||
    state.turn.cannotAccessCardIdsThisTurn.includes(cardId) ||
    // Adrian Seis: "the Runner cannot access cards other than this upgrade
    // for the remainder of that run" holds for any access (CR 7.4.2, 1.2.2).
    (run.accessOnlyCardIds !== undefined &&
      run.accessOnlyCardIds.length > 0 &&
      !run.accessOnlyCardIds.includes(cardId)) ||
    // Hudson 1.0: no card other than those already accessed (CR 7.4.2b).
    runAccessCapForbids(state, cardId)
  ) {
    return {
      reason: `The Runner cannot access ${card.title}.`,
      cites: [CR.prohibitingAccess],
    };
  }
  return null;
}

/**
 * The Runner accesses `cardId` (CR 7.2.1): it is noted as accessed where it
 * is now (the zone `accessedFromZone` and the seat view read, CR 7.3.1a,
 * 7.1.7), its on-access abilities fire, and the access walks on to the
 * mid-access opportunity. The caller has chosen the card; the breach's own
 * bookkeeping (taking it off the candidates) is the caller's.
 */
export function accessCard(state: GameState, cardId: string): ApplyResult {
  const refusal = accessRefusal(state, cardId);
  if (refusal) return fail(refusal.reason, refusal.cites);
  const run = state.run!;
  const card = state.cards[cardId]!;
  const from: ZoneId = card.zone;
  run.accessedCardIds.push(cardId);
  // Hudson 1.0 counts different cards accessed this run (CR 7.4.2b).
  const objectNumber = card.objectNumber ?? 0;
  if (
    !run.accessedObjectsThisRun?.some(
      (o) => o.cardId === cardId && o.objectNumber === objectNumber,
    )
  ) {
    (run.accessedObjectsThisRun ??= []).push({ cardId, objectNumber });
  }
  // Each access counts, the same card twice included (Zahya Sadeghi,
  // Psych Mike: Shiro, then the run's breach).
  run.accessCount = (run.accessCount ?? 0) + 1;
  if (from === "corp:rd") run.rdAccessCount = (run.rdAccessCount ?? 0) + 1;
  run.accessedCardZones = [
    ...(run.accessedCardZones ?? []),
    { cardId, zone: from, objectNumber: card.objectNumber ?? 0 },
  ];
  run.accessingCardId = cardId;
  // A new access: The Future Perfect's lock was for the previous one.
  run.stealForbiddenAccessCardId = undefined;
  state.turn.accessedACardThisTurn = true;
  recordEvent(state, { kind: "access_card", card: cardId, from });
  // Neutralize All Threats: "The first time each turn you access a card with
  // a trash cost ... you must trash that card by paying its trash cost, if
  // able" (CR 7.1.5d). The first such access uses it up wherever the card is.
  const nat = neutralizeAllThreatsSource(state);
  if (
    card.trashCost !== undefined &&
    !state.turn.neutralizeAllThreatsCheckedThisTurn &&
    nat
  ) {
    state.turn.neutralizeAllThreatsCheckedThisTurn = true;
    run.neutralizeAllThreatsCardId = cardId;
    // "... reveal it": shown to both players (CR 1.21.3).
    revealCards(state, [cardId], nat, CR.mustTrashByBasicIfAble, "runner");
  }
  // Edward Kim's and Credit Crash's "the first ... you access": decided as
  // the access begins, so a card that leaves before mid-access still uses
  // it up (the trash itself waits for the mid-access step, CR 7.1.4).
  const kimId = state.runner.identityId;
  if (
    card.type === "operation" &&
    !state.turn.firstAccessedOperationTrashedFreeThisTurn &&
    state.cards[kimId]?.firstAccessedOperationTrashFreeEachTurn &&
    !abilitiesSuppressed(state, kimId)
  ) {
    state.turn.firstAccessedOperationTrashedFreeThisTurn = true;
    run.firstOperationFreeCardId = cardId;
  }
  if (
    run.trashFirstNonAgendaAccessCorpMayPayRezOrPlayCostToPrevent &&
    !run.trashFirstNonAgendaAccessUsed &&
    card.type !== "agenda"
  ) {
    run.trashFirstNonAgendaAccessUsed = true;
    run.trashFirstNonAgendaCardId = cardId;
  }
  // By Any Means: "whenever you access a card that is not in Archives,
  // trash it and suffer 1 meat damage". Met as the access begins, by the
  // card's own place, not the attacked server's (CR 1.2.1): Pinhole
  // Threading's card in a remote root, on a run on Archives, is not in it.
  // The trash and damage wait for the mid-access step, once (CR 7.1.4).
  if (state.turn.ssByAnyMeansActive && from !== "corp:archives") {
    run.byAnyMeansCardId = cardId;
  }
  spendAccessLimitOnChoice(state, cardId);
  // Flagship: re-apply other-than-self access cap after each access.
  applyRunAccessRestrictions(state);
  return fireAccessAbilities(state, cardId);
}

/** The abilities that fire as the card is accessed, then the walk on to 11.6_1. */
function fireAccessAbilities(state: GameState, cardId: string): ApplyResult {
  const run = state.run!;
  const card = state.cards[cardId]!;
  const faceupInstalledAgenda =
    card.type === "agenda" &&
    card.faceup &&
    (card.zone ?? "").includes(":root");
  // Accessing lets the Runner, and the Corp outside R&D, look at the card;
  // it does not turn the card faceup (CR 7.1.2, 4.6.3). The seat view
  // opens it to the Runner for the rest of the breach (CR 7.3.1a,
  // `runnerSeesAccessedCard`).
  if (faceupInstalledAgenda) {
    const idCard = state.cards[state.corp.identityId];
    if (idCard?.onAccessFaceupInstalledAgenda) {
      fireOnAccessFaceupInstalledAgenda(state, state.corp.identityId);
    }
  }
  // "While the Runner is accessing this card in R&D, they must reveal it": a
  // static ability for the whole access, wherever the run was (CR 1.21.7).
  // The seat view shows it to both players while it is accessed
  // (`revealedWhileAccessed`); this records the reveal.
  if (card.mustRevealWhenAccessedFromRd && card.zone === "corp:rd") {
    revealCards(state, [card.id], card.id, CR.ambushText, "runner");
  }
  // RNG Key: "reveal the next card that you access this run": the Runner
  // shows it to all players, from R&D as from anywhere (CR 1.21.3,
  // 10.2.3b). A match with the named number → gain or draw.
  if (run.dtwnRngKeyPendingReveal) {
    run.dtwnRngKeyPendingReveal = false;
    const named = run.dtwnRngKeyNamedNumber;
    const sourceId = run.dtwnRngKeySourceId;
    // The source is the RNG Key, a Runner card: the reveal carries its title
    // and is the Runner's (the source id is set with the pending reveal).
    revealCards(state, [card.id], sourceId ?? card.id);
    const match =
      // Stryker disable next-line ConditionalExpression: the named number is set with the pending reveal (dtwn_rng_key_set_number), so it is always a number here
      typeof named === "number" &&
      (card.rezCost === named ||
        card.playCost === named ||
        card.advancementRequirement === named);
    if (match && sourceId) {
      noteInlineConditional(state, {
        cardId: sourceId,
        abilityKey: "rng-key-reward-on-access-match",
        controller: "runner",
        mandatory: true,
        effect: { op: "do", action: { kind: "dtwn_rng_key_reward" } },
        logLine: `${state.cards[sourceId]?.title ?? "RNG Key"} becomes pending — access match (reward).`,
      });
    }
  }
  // Franchise City: agendas accessed from R&D must be revealed.
  if (card.type === "agenda" && run.attackedServerId === "rd") {
    for (const server of Object.values(state.servers)) {
      for (const id of server.root) {
        if (abilitiesSuppressed(state, id)) continue;
        const up = state.cards[id];
        if (up?.rezzed && up.mustRevealAgendasAccessedFromRd) {
          log(
            state,
            `${up.title} — reveal accessed agenda ${card.title} from R&D.`,
          );
        }
      }
    }
  }
  // Power to the People: first agenda access this turn → gain credits.
  if (
    card.type === "agenda" &&
    typeof state.turn.uotFirstAgendaAccessCredits === "number"
  ) {
    const gain = state.turn.uotFirstAgendaAccessCredits;
    state.turn.uotFirstAgendaAccessCredits = undefined;
    // The event left play long ago: no card of the Runner's to name as source.
    gainCredits(state, "runner", gain, null);
    log(
      state,
      `Power to the People — gain ${gain}¢ on first agenda access → ${state.runner.credits}¢.`,
    );
  }
  // Franchise City: when Runner accesses an agenda, add this to Corp score.
  if (card.type === "agenda") {
    for (const server of Object.values(state.servers)) {
      for (const id of [...server.root]) {
        if (abilitiesSuppressed(state, id)) continue;
        const asset = state.cards[id];
        if (!asset?.rezzed || !asset.addSelfToCorpScoreOnAgendaAccess) continue;
        const pts = asset.addSelfToCorpScoreOnAgendaAccess.agendaPoints;
        noteInlineConditional(state, {
          cardId: id,
          abilityKey: "add-self-to-corp-score-on-agenda-access",
          controller: "corp",
          mandatory: true,
          effect: {
            op: "do",
            action: { kind: "add_to_corp_score_as_agenda", agendaPoints: pts },
          },
          logLine: `${asset.title} becomes pending — agenda accessed (add self to Corp score).`,
        });
      }
    }
  }
  if ((state.turn.inlineConditionalPending ?? []).length > 0) {
    checkpointAfterInstruction(state, "access.cardAccessed");
  }
  log(
    state,
    `Accessed ${card.title} (CR ${CR.cardAccessed.number} / appendix ${CR.accessAppendix1.number}).`,
  );
  if (card.onAccess) {
    // Ambush exemption: Snare!/Behold! do not fire from Archives.
    if (run.attackedServerId === "archives" && card.skipOnAccessFromArchives) {
      log(state, `${card.title} onAccess skipped — accessed from Archives.`);
    } else if (card.onAccessRequiresRezzed && !card.rezzed) {
      log(state, `${card.title} onAccess skipped — requires rezzed.`);
    } else if (card.onAccessRequiresInstalled && !isInstalled(state, cardId)) {
      // "While installed" counts a card installed onto another card, such
      // as an asset on Worlds Plaza (CR 8.5.1a, 9.1.8a).
      log(state, `${card.title} onAccess skipped — requires installed.`);
    } else if (abilitiesSuppressed(state, cardId)) {
      log(state, `${card.title} onAccess skipped — abilities blanked.`);
    } else {
      fireOnAccess(state, cardId);
    }
  }
  // Watch the World Burn: RFG accessed card by lasting title or first non-agenda.
  {
    const lasting = state.rfgPrintedTitlesOnAccess ?? [];
    const lastingHit = lasting.includes(card.title);
    const firstNonAgenda =
      Boolean(run.rfgFirstNonAgendaAccess) &&
      !run.rfgFirstNonAgendaAccessUsed &&
      card.type !== "agenda";
    if (lastingHit || firstNonAgenda) {
      if (firstNonAgenda) run.rfgFirstNonAgendaAccessUsed = true;
      if (run.lastingRfgCopiesOnAccess && !lastingHit) {
        state.rfgPrintedTitlesOnAccess ??= [];
        if (!state.rfgPrintedTitlesOnAccess.includes(card.title)) {
          state.rfgPrintedTitlesOnAccess.push(card.title);
        }
      }
      removeCardFromGame(state, cardId);
      // Removed, not trashed: MaW, Aeneas Informant and Aumakua see a card the
      // Runner accessed and did not trash.
      endAccessWithoutStealOrTrash(state, cardId);
      log(state, `Watch the World Burn — remove ${card.title} from the game.`);
      if (paused(state)) return ok(state);
      return completeAccessAndContinue(state);
    }
  }
  if (card.type === "agenda") {
    state.turn.lastScoredOrStolenAgendaId = cardId;
    fireTdatdOnAgendaAccessedOrScored(state);
  }
  // Ganked!-class: onAccess may schedule a forced encounter immediately
  // (single rezzed ice, no pendingChoice). Divert before mid-access resume.
  if (
    state.run?.reencounterIceId &&
    state.run.resumeAccessAfterReencounter &&
    !state.pendingChoice
  ) {
    const iceId = state.run.reencounterIceId;
    const server = state.servers[state.run.attackedServerId];
    const pos = server?.ice.indexOf(iceId) ?? -1;
    if (pos >= 0) {
      setRunnerPosition(state, pos);
      state.run.reencounterIceId = undefined;
      return walkRunFrom(state, "run.approachIce");
    }
    if (state.cards[iceId]?.type === "ice") {
      state.run.forceEncounterIceId = iceId;
      state.run.reencounterIceId = undefined;
      return walkRunFrom(state, "run.approachIce");
    }
    state.run.reencounterIceId = undefined;
    state.run.resumeAccessAfterReencounter = false;
  }
  // Nested access-a-card appendix 11.6_1 → 11.6_2 (…); park on pending.
  enterStep(state, "access.cardAccessed");
  if (state.pendingChoice || state.pendingDamage || state.pendingTrashProgram) {
    return ok(state);
  }
  autoWalk(state);
  return advanceFromMidAccess(state);
}

function walkRunFrom(state: GameState, step: string): ApplyResult {
  enterStep(state, step);
  autoWalk(state);
  const cont = advanceRunUntilStop(state);
  if (!cont.ok) return cont;
  finishRunReturnToAction(cont.state);
  return cont;
}

/**
 * Step 11.6_1 resolves: the abilities that trigger as the card is accessed
 * become pending (CR 7.1.3, 9.1.8a): the card's own "when accessed"
 * abilities (`onAccessed`), the tags it gives, and its "while installed" or
 * "while not installed" access abilities.
 */
export function resolveCardAccessed(s: GameState): void {
  const accessedId = s.run?.accessingCardId;
  // Stryker disable next-line ConditionalExpression: equivalent: with no card being accessed there is nothing to look up, and `onAccessed` does nothing
  if (accessedId) onAccessed(s, accessedId);
  const accessed = accessedId ? s.cards[accessedId] : undefined;
  if (accessed && (accessed.onAccessGiveTags ?? 0) > 0) {
    const n = accessed.onAccessGiveTags!;
    noteInlineConditional(s, {
      cardId: accessed.id,
      // Stryker disable next-line StringLiteral: survivor: only the accessed card's own abilities, all the Corp's, are pending in this window, so its key, controller and "mandatory" never decide anything
      abilityKey: "on-access-give-tags",
      // Stryker disable next-line StringLiteral: survivor: only the accessed card's own abilities, all the Corp's, are pending in this window, so its key, controller and "mandatory" never decide anything
      controller: "corp",
      // Stryker disable next-line BooleanLiteral: survivor: only the accessed card's own abilities, all the Corp's, are pending in this window, so its key, controller and "mandatory" never decide anything
      mandatory: true,
      effect: { op: "do", action: { kind: "give_tags", amount: n } },
      // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
      logLine: `${accessed.title} — accessed: the Runner takes ${n} tag(s).`,
    });
  }
  noteAccessedCardAbilities(s);
  if (
    // Stryker disable next-line ArrayDeclaration: equivalent: the card or list is always there; the fallback only satisfies the type
    (s.turn.accessAbilityPending ?? []).length > 0 ||
    // Stryker disable next-line ArrayDeclaration: equivalent: the card or list is always there; the fallback only satisfies the type
    (s.turn.inlineConditionalPending ?? []).length > 0
  ) {
    checkpointAfterInstruction(s, "access.cardAccessed");
  }
}

/** Finish nested 11.6 after trash / steal / skip — enter access.complete then walk. */
export function completeAccessAndContinue(state: GameState): ApplyResult {
  enterStep(state, "access.complete");
  autoWalk(state);
  const cont = advanceRunUntilStop(state);
  if (!cont.ok) return cont;
  finishRunReturnToAction(cont.state);
  return cont;
}

/**
 * The mandatory trash that applies as the mid-access opportunity opens, if
 * any (wherever the card is, CR 1.2.1): Edward Kim's first operation each
 * turn, Credit Crash's first non-agenda this run and By Any Means' card
 * outside Archives, which `accessCard` named as the access began. Each is
 * used once, so a mid-access step entered again does not repeat it.
 */
function mandatoryTrash(
  state: GameState,
  cardId: string,
): AccessTrashMeans | null {
  const run = state.run!;
  if (run.firstOperationFreeCardId === cardId) {
    run.firstOperationFreeCardId = undefined;
    return { kind: "first_operation_free", sourceId: state.runner.identityId };
  }
  if (run.trashFirstNonAgendaCardId === cardId) {
    run.trashFirstNonAgendaCardId = undefined;
    return {
      kind: "ability_at_no_cost",
      sourceId: run.runSourceId ?? state.runner.identityId,
    };
  }
  if (run.byAnyMeansCardId === cardId) {
    run.byAnyMeansCardId = undefined;
    return { kind: "by_any_means" };
  }
  return null;
}

/**
 * If the card being accessed has moved (an ability trashed it, as Ganked!
 * does to itself), its access ends (CR 7.1.7): no longer the card being
 * accessed, it goes on to the access's last step. Returns whether it ended.
 */
export function endAccessOfMovedCard(state: GameState): boolean {
  const id = state.run?.accessingCardId;
  if (!id || !accessedCardMoved(state, id)) return false;
  log(
    state,
    `${state.cards[id]?.title ?? id} moved while being accessed — the access ends (CR ${CR.movedWhileAccessing.number}).`,
  );
  // It may have gone somewhere without being stolen or trashed: NBN: Reality
  // Plus draws the card the Runner is accessing. One the Corp trashed was
  // remembered as it was trashed (trash.ts).
  // Stryker disable next-line BlockStatement: survivor: see the call below
  if (state.cards[id]!.zone !== "corp:archives") {
    // Stryker disable next-line CallExpression: survivor: the completed access finds the moved card outside Archives and ends the same way; only a card that left Archives while accessed there would tell them apart
    endAccessWithoutStealOrTrash(state, id);
  } else {
    state.run!.accessingCardId = null;
  }
  return true;
}

/**
 * After landing on access.midAccess (CR 7.1.4, 7.2.2): end the access if the
 * card moved (CR 7.1.7); apply a mandatory trash; then park while the
 * Runner has a mid-access ability to use, or walk on to the steal step.
 */
export function advanceFromMidAccess(state: GameState): ApplyResult {
  if (paused(state)) return ok(state);
  const run = state.run;
  if (!run) return ok(state);
  if (endAccessOfMovedCard(state)) return completeAccessAndContinue(state);
  const id = run.accessingCardId;
  if (!id) {
    // An ability trashed or moved the card (Credit Crash's trash after the
    // Corp declined to pay): the access is over.
    return atAccessStep(state) ? completeAccessAndContinue(state) : ok(state);
  }
  if (state.timingKey === "access.midAccess") {
    const means = mandatoryTrash(state, id);
    if (means) {
      const refusal = accessTrashRefusal(state, id, means);
      if (refusal) {
        log(
          state,
          `${refusal.reason} (CR ${refusal.cites[0]?.number ?? CR.trashing.number}).`,
        );
        // By Any Means: "trash it and suffer 1 meat damage". With the trash
        // impossible, the damage is still suffered (CR 1.2.4).
        if (means.kind === "by_any_means") {
          dealDamage(state, "meat", 1, "by-any-means");
          if (paused(state)) return ok(state);
        }
      } else if (means.kind === "ability_at_no_cost") {
        // Credit Crash: "The Corp can spend credits equal to the rez or play
        // cost of the accessed card to prevent this trash."
        const card = state.cards[id]!;
        const amount = printedRezOrPlayCost(card) ?? 0;
        const r = evalEffect(
          { state, sourceId: means.sourceId },
          {
            op: "do",
            action: {
              kind: "unless",
              payer: "corp",
              cost: {
                op: "do",
                action: { kind: "corp_pay_credits_to_prevent", amount },
              },
              instruction: {
                op: "do",
                action: { kind: "trash_accessed_card" },
              },
            },
          },
        );
        if (!r.ok) return fail(r.error, r.cites);
        if (paused(state)) return ok(state);
        return advanceFromMidAccess(state);
      } else {
        const done = trashAccessedCard(state, id, means);
        if (!done.ok) return fail(done.error, done.cites);
        // Trashed, the access ends. Not trashed for want of its additional
        // cost, By Any Means' card may still be trashed another way (CR 7.1.4).
        return advanceFromMidAccess(state);
      }
    }
    const actions = midAccessActions(state);
    const must = mustTrashAccessed(state, id);
    // A "must trash, if able" with one way to do it leaves the Runner no
    // choice (CR 7.1.5c, 7.1.5d, 9.12.3).
    if (must && actions.length === 1 && actions[0]!.type !== "finish_access") {
      const forced = meansForAction(state, actions[0]!);
      if (forced) {
        log(
          state,
          `${state.cards[id]!.title} must be trashed, if able (CR ${(must === "basic" ? CR.mustTrashByBasicIfAble : CR.mustTrashInstalledIfAble).number}).`,
        );
        return trashAndCompleteAccess(state, id, forced);
      }
    }
    if (must === "basic" && !actions.some((a) => a.type === "trash_accessed")) {
      log(
        state,
        `Neutralize All Threats does not force another ability: the basic trash is not possible (CR ${CR.mustTrashByBasicIfAble.number}, ${CR.mustSpecifiedMeans.number}).`,
      );
    }
    if (must === "any") {
      // A program Wendigo banned cannot use its ability, so a "must trash"
      // cannot force it (CR 9.5.3a).
      for (const rid of state.runner.installed) {
        const c = state.cards[rid];
        if (
          c?.accessTrashWithVirus &&
          (c.virusCounters ?? 0) >= 1 &&
          !abilitiesSuppressed(state, rid) &&
          programBannedThisRun(state, rid)
        ) {
          log(
            state,
            `${c.title}'s ability stays optional (CR ${CR.forcedMidAccessOptional.number}).`,
          );
        }
      }
      if (
        actions.length > 1 &&
        !actions.some((a) => a.type === "finish_access")
      ) {
        log(
          state,
          `${state.cards[id]!.title} must be trashed, if able — the Runner chooses how (CR ${CR.mustTrashInstalledIfAble.number}, ${CR.mustAnyMeans.number}).`,
        );
      }
    }
    if (actions.some((a) => a.type !== "finish_access")) return ok(state);
    // A card the Corp or a spectator may not see: the Runner always gets
    // this stop, so whether the access stops here tells no seat whether the
    // card has a trash cost or is an agenda (CR 7.1.2, 10.2.2b, 10.2.3a).
    if (actions.length > 0 && accessHiddenFromASeat(state, id)) {
      return ok(state);
    }
  }
  return enterStealAgendaOrComplete(state);
}

/** Enter 11.6_3; park for steal when still accessing an agenda, else complete. */
function enterStealAgendaOrComplete(state: GameState): ApplyResult {
  enterStep(state, "access.stealAgenda");
  const id = state.run?.accessingCardId;
  if (id && state.cards[id]?.type === "agenda") {
    if (stealOrTrashBlocked(state, id) || stealForbiddenThisAccess(state, id)) {
      return completeAccessAndContinue(state);
    }
    log(
      state,
      `Access agenda step — steal if able (CR ${CR.midAccessAgenda.number} / appendix 11.6_3).`,
    );
    return ok(state);
  }
  return completeAccessAndContinue(state);
}

/**
 * A mid-access trash action (CR 7.1.5): through the one access-trash point,
 * then the access is complete.
 */
export function trashAccessedCardAction(
  state: GameState,
  action: Parameters<typeof meansForAction>[1],
): ApplyResult {
  const cardId =
    "cardId" in action && typeof action.cardId === "string"
      ? action.cardId
      : state.run?.accessingCardId;
  if (!state.run || !cardId || state.run.accessingCardId !== cardId) {
    return fail("Not accessing that card.", [CR.trashing]);
  }
  const means = meansForAction(state, action);
  if (!means) return fail("No such way to trash it.", [CR.trashing]);
  return trashAndCompleteAccess(state, cardId, means);
}

/** Trash the accessed card; the access is complete unless something waits. */
function trashAndCompleteAccess(
  state: GameState,
  cardId: string,
  means: AccessTrashMeans,
): ApplyResult {
  const done = trashAccessedCard(state, cardId, means);
  if (!done.ok) return fail(done.error, done.cites);
  // Stryker disable next-line ConditionalExpression: equivalent: what a payment makes pending today opens a choice or damage, which the next line sees too
  if (done.paused) return ok(state);
  if (paused(state)) return ok(state);
  return completeAccessAndContinue(state);
}

/**
 * The Runner passes the mid-access opportunity, or declines an agenda whose
 * additional cost to steal they will not pay (CR 7.1.6, 7.1.6a).
 */
export function finishAccess(state: GameState): ApplyResult {
  if (!state.run?.accessingCardId) {
    return fail("Not mid-access.", [CR.breach, CR.midAccessAbility]);
  }
  if (state.timingKey === "access.stealAgenda") {
    // The Runner must steal an accessed agenda they are able to steal; only
    // an additional cost lets them decline (CR 7.1.6, 7.1.6a).
    const id = state.run.accessingCardId;
    if (state.cards[id]?.type === "agenda") {
      const steal = stealDecision(state, id);
      if (steal.stealLegal && !steal.additionalCost) {
        return fail("The Runner must steal the accessed agenda.", [
          CR.midAccessAgenda,
        ]);
      }
    }
    return completeAccessAndContinue(state);
  }
  const refusal = finishAccessRefusal(state);
  if (refusal) return fail(refusal.reason, refusal.cites);
  // An agenda some seat may not see had its steal choices at this stop:
  // passing it declines the steal, when the Runner may (CR 7.1.6a).
  const id = state.run.accessingCardId;
  if (stealAtMidAccess(state, id)) {
    const steal = stealDecision(state, id);
    if (steal.stealLegal && !steal.additionalCost) {
      return fail("The Runner must steal the accessed agenda.", [
        CR.midAccessAgenda,
      ]);
    }
    return completeAccessAndContinue(state);
  }
  return enterStealAgendaOrComplete(state);
}

/**
 * The Runner steals the agenda they are accessing (CR 7.1.6), paying every
 * additional cost to steal it together (CR 1.16.10, 1.16.10b): clicks and
 * credits the agenda or a card asks, and the costs given as effects, such
 * as Strongbox's "the Runner must spend [click]".
 */
export function stealAccessedAgenda(
  next: GameState,
  cardId: string,
): ApplyResult {
  if (next.run) next.run.breachStoleOrTrashed = true;
  if (!next.run || next.run.accessingCardId !== cardId) {
    return fail("Not accessing that agenda.", [CR.stealingAgenda]);
  }
  if (next.timingKey !== "access.stealAgenda") {
    return fail("Steal only after mid-access (CR 7.2.3).", [
      CR.accessAgenda,
      CR.midAccessAgenda,
    ]);
  }
  if (stealOrTrashBlocked(next, cardId)) {
    return fail("Cannot steal Corp cards this run.", [CR.stealingAgenda]);
  }
  if (stealForbiddenThisAccess(next, cardId)) {
    return fail("Cannot steal this agenda during this access.", [
      CR.stealingAgenda,
    ]);
  }
  const agenda = next.cards[cardId];
  const whistleblowerIgnore =
    Boolean(next.run.whistleblowerNamedTitle) &&
    agenda?.title === next.run.whistleblowerNamedTitle;
  if (whistleblowerIgnore) {
    log(next, `Whistleblower — steal ${agenda.title} ignoring all costs.`);
    next.run.whistleblowerNamedTitle = undefined;
    return completeStealAgenda(next, cardId);
  }
  const stealServerId = next.run.attackedServerId;
  // A resumed steal: its costs were paid before the choice paused it.
  if (next.pendingStealAgendaId === cardId) {
    return stealNowPaidFor(next, cardId);
  }
  const costs = stealCostParts(next, cardId, stealServerId);
  if (!canPayAll(next, "runner", costs)) {
    return fail(
      `Cannot pay every additional cost to steal ${agenda.title} (CR ${CR.additionalCostsTogether.number}).`,
      [
        CR.stealingAgenda,
        CR.additionalCost,
        CR.additionalCostsTogether,
        CR.costInterruptStaticMandatory,
      ],
    );
  }
  const stealClicks = stealAdditionalClicks(next, cardId);
  const stealCredits = stealAdditionalCreditsForAgenda(
    next,
    cardId,
    stealServerId,
  );
  if (stealClicks > 0) {
    takeSpentClicks(next, "runner", stealClicks);
    log(
      next,
      `Runner spends ${stealClicks} [click] to steal ${agenda.title} → ${next.runner.clicks} (CR ${CR.spendClicks.number}).`,
    );
  }
  if (stealCredits > 0) {
    spendCredits(
      next,
      "runner",
      stealCredits,
      ANY_OTHER_USE,
      // The Source asks its credits for the Runner, not for the Corp.
      {
        causedBy:
          stealCredits > stealCreditsFromRunnerCards(next) ? cardId : undefined,
      },
    );
    log(
      next,
      `Runner pays ${stealCredits}¢ additional cost to steal ${agenda.title} → ${next.runner.credits}¢.`,
    );
  }
  // The click and the credits are paid at once (CR 1.16.10b), so what a spent
  // click sets off comes after both (CR 1.16.10c).
  if (stealClicks > 0) noteRunnerClickSpend(next);
  next.pendingStealAgendaId = cardId;
  const paid = payStealAdditionalCosts(next, cardId, stealServerId);
  if (!paid.ok || next.pendingChoice) return paid;
  return stealNowPaidFor(next, cardId);
}

/**
 * Every additional cost to steal the agenda is paid: the abilities that
 * started resolve, then the agenda is stolen (CR 1.16.10c).
 */
export function stealNowPaidFor(state: GameState, cardId: string): ApplyResult {
  state.pendingStealAgendaId = null;
  // The costs are already paid, so there is nothing left to pay here.
  const waits = payDuringAccess(
    state,
    // Stryker disable next-line StringLiteral: equivalent: names the checkpoint in the log only
    "steal_agenda",
    { act: "steal", cardId },
    () => {},
  );
  return waits ? ok(state) : carryOutPaidAccess(state);
}

/** Pay to host the accessed card faceup on `hostId`, then host it. */
export function hostAccessedCard(
  state: GameState,
  cardId: string,
  hostId: string,
  cost: number,
): ApplyResult {
  const waits = payDuringAccess(
    state,
    // Stryker disable next-line StringLiteral: equivalent: names the checkpoint in the log only
    "host_accessed",
    { act: "host", cardId, hostId, cost },
    () => spendCredits(state, "runner", cost, creditUseOf(state, hostId)),
  );
  return waits ? ok(state) : carryOutPaidAccess(state);
}

/**
 * Host the accessed card, unless the card to host it on left play while the
 * payment's effects resolved: its ability cannot act on a card that is a new
 * object (CR 9.1.4). The accessed card then stays where it is.
 */
function hostPaidFor(state: GameState, paid: PaidAccessHost): void {
  if (!state.runner.installed.includes(paid.hostId)) return;
  hostCorpCardFaceupOn(state, paid.hostId, paid.cardId);
  endAccessWithoutStealOrTrash(state, paid.cardId);
  log(
    state,
    `${state.cards[paid.hostId]!.title} — pay ${paid.cost}¢ to host accessed ${state.cards[paid.cardId]!.title}.`,
  );
}

/** Do what the Runner paid for during the access, and go on (CR 1.16.3). */
export function carryOutPaidAccess(state: GameState): ApplyResult {
  const paid = takePaidAccess(state);
  if (paid?.act === "steal") return completeStealAgenda(state, paid.cardId);
  if (paid?.act === "trash") {
    trashNowPaidFor(state, paid);
    if (paused(state)) return ok(state);
    // By Any Means' card, when not trashed: the Runner may still use a
    // mid-access ability on it (CR 7.1.4).
    if (paid.means.kind === "by_any_means") return advanceFromMidAccess(state);
  }
  if (paid?.act === "host") {
    hostPaidFor(state, paid);
  }
  return completeAccessAndContinue(state);
}

/** The agenda moves to the Runner's score area and the steal's abilities fire. */
function completeStealAgenda(state: GameState, cardId: string): ApplyResult {
  const stealServerId = state.run?.attackedServerId;
  stealAgenda(state, cardId);
  recordEvent(state, { kind: "steal_agenda", card: cardId });
  state.turn.lastStolenAgendaId = cardId;
  const sideFx = fireScoreOrStealSideEffects(
    state,
    cardId,
    // Stryker disable next-line StringLiteral: equivalent: the kind is only compared with "score"
    "steal",
    stealServerId,
  );
  if (!sideFx.ok) return sideFx;
  fireOnSteal(state, cardId);
  fireAfterAgendaStolenHooks(state, cardId);
  if (state.pendingChoice) return ok(state);
  return completeAccessAndContinue(state);
}

/**
 * A card the Runner accessed in HQ this breach is installed, and the Runner
 * knows which card it is (CR 7.3.1a's example: Poétrï Luxury Brands), so the
 * installed card stays visible to them for the rest of the breach: noted
 * as accessed where it is now.
 */
export function noteAccessedCardFollowed(
  state: GameState,
  cardId: string,
): void {
  const run = state.run;
  const card = state.cards[cardId];
  if (!run || !card) return;
  run.accessedCardZones = [
    ...(run.accessedCardZones ?? []),
    {
      cardId,
      zone: card.zone,
      objectNumber: card.objectNumber ?? 0,
      followed: true,
    },
  ];
}
