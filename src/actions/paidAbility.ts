/**
 * Paid abilities on installed cards and identities.
 */
import { listCardInRun } from "../state/visibility/runCardNames.js";
import { deferContinuationAfter } from "../effects/continuation.js";
import { trashInterruptRelevant } from "../state/hostingAndTrash/trashPrevent.js";
import {
  paidAbilityBreakBlock,
  subroutinesBrokenByRunnerCount,
  encounterFullyBrokenBy,
} from "../state/turnAndActions/break.js";
import { log } from "../state/setupAndEnd/createGame.js";
import { currentMark } from "../state/keywordsAndCredits/keywords.js";
import { drawCards } from "../effects/searchAndDeck/draw.js";
import {
  abilitiesSuppressed,
  runnerCannotUseProgram,
} from "../state/continuous/abilities.js";
import { facedownInstalledRunnerCard } from "../state/continuous/active.js";
import { firstTagsOrNetDamageThisTurnAllows } from "../state/damageAndPrevention/damage.js";
import { damageInterruptRefusal } from "../state/damageAndPrevention/prevent.js";
import {
  currentWindow,
  effectiveIceSubtypes,
  iceShareServer,
} from "../cards/stubs.js";
import {
  evalEffect,
  serverHostingCard,
  validatePaidEffect,
} from "../effects/eval.js";
import { fireOnAfterOperationOrExpendable } from "../effects/turnAndActions/breakAndPlayHooks.js";
import {
  abilityCost,
  abilityNeedsEncounter,
  encounterBeginsConditional,
  approachedIceMissesStipulation,
  abilityCostsXCredits,
  effectHasKind,
  effectWithChosenX,
  chosenXNote,
  costBeginsWithClick,
  paidAbilityOpenIn,
  payCost,
  releaseSetAsideHostedCards,
  returnSetAsideCounters,
  returnSetAsideVirusCounters,
} from "../state/keywordsAndCredits/costs.js";
import { canPayCost } from "../state/keywordsAndCredits/payability.js";
import { noteCorpActionType } from "../state/turnAndActions/corpActionHooks.js";
import { lacksGainedAbility } from "../state/cardFlags/cardDeclarations.js";
import { runnerIsTagged } from "../state/keywordsAndCredits/tags.js";
import { agendaPointsFor } from "../state/turnAndActions/scoring.js";
import {
  hasAbilityFlag,
  syncPaidAbilitiesFromRecords,
  threatValue,
} from "../effects/abilityRecord.js";
import type { Effect } from "../effects/ir/effect.js";
import type { AbilityRecord } from "../effects/abilityRecord.js";
import {
  markAbilityUsed,
  markAbilityUsedThisEncounter,
  markAbilityUsedThisRun,
  wasAbilityUsed,
  wasAbilityUsedThisEncounter,
  wasAbilityUsedThisRun,
} from "../state/turnAndActions/turn.js";
import {
  ensurePriorityWindow,
  nestPriorityAfterAbility,
} from "../legality/priority.js";
import {
  completePendingAbility,
  createPendingAbilityInstance,
  markPendingAbilityResolving,
  openReactionWindow,
  closeReactionWindow,
  pruneSettledPendingAbilities,
} from "../state/triggers/pendingAbilities.js";
import {
  isServerAllowedForSpec,
  modifiersFromStartsRun,
} from "../state/run/runStart.js";
import { afterBasicAction, enterStep } from "../timing/machine.js";
import type { ApplyResult } from "../state/types/actions.js";
import type { CardInstance } from "../state/types/card.js";
import type { CostSpec, PaidAbility } from "../state/types/abilities.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import type { ServerId } from "../state/types/servers.js";
import { CR } from "../timing/labels.js";
import { approachedIceId } from "./rez.js";
import {
  advanceRunUntilStop,
  finishRunReturnToAction,
  startAccessForAction,
  startPendingRun,
  startPendingNestedBreach,
  startPendingStandaloneBreach,
  startRun,
} from "./run.js";
import {
  fireOnFirstHardwareUseDuringRunEachTurn,
  fireOnFirstResourcePaidAbilityEachTurn,
} from "../state/triggers/miscConditionalHooks.js";
import { fireSiAfterPaidAbilityClicks } from "../effects/turnAndActions/turnAndActionKinds.js";

function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
}

function ok(state: GameState): ApplyResult {
  return { ok: true, state };
}

/** CR 9.3.6g — printed `flag` only. */
function isOncePerTurn(ability: PaidAbility): boolean {
  return hasAbilityFlag(ability.flag, "once_per_turn");
}

/** CR 9.3.6f — printed `flag` only. */
function requiredThreat(ability: PaidAbility): number | undefined {
  return threatValue(ability.flag);
}

function cardProtectsOtherServer(
  state: GameState,
  cardId: string,
  attackedServerId: string,
): boolean {
  for (const [sid, server] of Object.entries(state.servers)) {
    if (sid === attackedServerId) continue;
    if (server.root.includes(cardId)) return true;
  }
  return false;
}

export function findPaidAbility(
  card: {
    abilities?: AbilityRecord[];
    paidAbilities?: PaidAbility[];
    paidAbilitiesOncePerTurn?: boolean;
  },
  abilityId: string,
): PaidAbility | undefined {
  const list = syncPaidAbilitiesFromRecords(card) as unknown as PaidAbility[];
  return list.find((a) => a.id === abilityId);
}

/**
 * A [trash] cost has finished, including its checkpoint. Geist becomes
 * pending and fully resolves (nested reaction) before the ability's next
 * instruction (CR 9.1.2a / 9.6.2 / 9.2.8a).
 */
export function resolveGeistAfterTrashCost(
  state: GameState,
  source: CardInstance | undefined,
  cost: CostSpec,
): void {
  if (!cost.trashSelf || source?.side !== "runner") return;
  const idCard = state.cards[state.runner.identityId];
  const drawN = idCard?.drawOnUseTrashAbility ?? 0;
  if (drawN <= 0 || !idCard) return;
  log(
    state,
    `${idCard.title} becomes pending (CR ${CR.chainReaction.number}).`,
  );
  const inst = createPendingAbilityInstance(state, {
    abilityKey: "geist:draw-on-trash-ability",
    sourceId: idCard.id,
    controller: "runner",
    mandatory: true,
    payload: { kind: "draw_on_trash_ability", amount: drawN },
  });
  const frame = openReactionWindow(state, [inst.id], null);
  markPendingAbilityResolving(state, inst.id);
  drawCards(state, "runner", drawN);
  completePendingAbility(state, inst.id, "done");
  closeReactionWindow(state, frame.id);
  pruneSettledPendingAbilities(state);
}

/** The first time the Runner uses a piece of hardware during a run this turn. */
export function noteHardwareUsedDuringRun(
  state: GameState,
): ApplyResult | null {
  if (!state.run || state.turn.hardwareUsedDuringRunThisTurn) return null;
  state.turn.hardwareUsedDuringRunThisTurn = true;
  for (const id of state.runner.installed) {
    if (!state.cards[id]?.onFirstHardwareUseDuringRunEachTurn) continue;
    fireOnFirstHardwareUseDuringRunEachTurn(state, id);
    if (state.pendingChoice) return ok(state);
  }
  return null;
}

/** Queue virus counters to be set aside when this trash-self cost is paid. */
function armTrashSetAsideVirus(
  state: GameState,
  card: CardInstance,
  cost: CostSpec,
  effect: unknown,
): void {
  state.pendingTrashSetAsideVirus = undefined;
  // Stryker disable next-line ConditionalExpression: equivalent: only paying a cost that trashes the card reads what is noted here
  if (!cost.trashSelf) return;
  if ((card.virusCounters ?? 0) <= 0) return;
  if (!effectRefersToSourceVirusCounters(effect)) return;
  state.pendingTrashSetAsideVirus = { sourceId: card.id };
}

function effectRefersToSourceVirusCounters(effect: unknown): boolean {
  return effectTreeHas(effect, (node) => {
    const tally = (node as { tally?: { count?: string } }).tally;
    return tally?.count === "source_virus_counters";
  });
}

/**
 * Kinds that act on the source's hosted cards. A [trash] cost sets those
 * cards aside instead of leaving them for the hosted-card checkpoint (CR 9.5.5):
 * Street Peddler, Read-Write Share, Bookmark.
 */
const HOSTED_CARD_KINDS = new Set([
  "install_hosted",
  "shuffle_hosted_cards_into_stack",
  "add_all_hosted_to_grip",
]);

function effectActsOnHostedCards(effect: unknown): boolean {
  return effectTreeHas(effect, (node) =>
    HOSTED_CARD_KINDS.has((node as { kind?: string }).kind ?? ""),
  );
}

function effectTreeHas(
  effect: unknown,
  match: (node: object) => boolean,
): boolean {
  const seen = new Set<object>();
  const walk = (node: unknown): boolean => {
    if (!node || typeof node !== "object") return false;
    if (seen.has(node)) return false;
    seen.add(node);
    if (Array.isArray(node)) return node.some(walk);
    if (match(node)) return true;
    return Object.values(node as Record<string, unknown>).some(walk);
  };
  return walk(effect);
}

function armTrashSetAsideHosted(
  state: GameState,
  card: CardInstance,
  cost: CostSpec,
  effect: unknown,
): void {
  state.pendingTrashSetAsideHosted = undefined;
  if (!cost.trashSelf) return;
  if ((card.hostedCardIds ?? []).length === 0) return;
  if (!effectActsOnHostedCards(effect)) return;
  state.pendingTrashSetAsideHosted = { sourceId: card.id };
}

function armTrashSetAsideAdvancements(
  state: GameState,
  card: CardInstance,
  cost: CostSpec,
  effect: unknown,
): void {
  state.pendingTrashSetAsideAdvancements = undefined;
  if (!cost.trashSelf) return;
  if ((card.advancementCounters ?? 0) <= 0) return;
  if (!effectActsOnSourceAdvancements(effect)) return;
  state.pendingTrashSetAsideAdvancements = { sourceId: card.id };
}

/**
 * Power counters are set aside whatever the ability does (CR 9.5.5): those
 * that no ability counts change nothing.
 */
function armTrashSetAsidePower(
  state: GameState,
  card: CardInstance,
  cost: CostSpec,
): void {
  state.pendingTrashSetAsidePower = undefined;
  // Stryker disable next-line ConditionalExpression: equivalent: only trashing the source as the cost reads the mark
  if (!cost.trashSelf) return;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: with no counters, none are set aside
  if ((card.powerCounters ?? 0) <= 0) return;
  state.pendingTrashSetAsidePower = { sourceId: card.id };
}

/** Credits are set aside whatever the ability does, as power counters are (CR 9.5.5). */
function armTrashSetAsideCredits(
  state: GameState,
  card: CardInstance,
  cost: CostSpec,
): void {
  state.pendingTrashSetAsideCredits = undefined;
  // Stryker disable next-line ConditionalExpression: equivalent: only trashing the source as the cost reads the mark
  if (!cost.trashSelf) return;
  state.pendingTrashSetAsideCredits = { sourceId: card.id };
}

function effectActsOnSourceAdvancements(effect: unknown): boolean {
  return effectTreeHas(effect, (node) => {
    const action = node as { kind?: string; tally?: { count?: string } };
    return (
      action.kind === "move_any_advancements_from_self_to_advanceable" ||
      action.tally?.count === "source_advancement_counters"
    );
  });
}

function finishTrashAbilityIfResolved(
  state: GameState,
  card?: CardInstance,
): void {
  if (
    state.pendingChoice ||
    state.pendingEffectContinuation ||
    state.pendingDamage ||
    state.done
  ) {
    return;
  }
  releaseSetAsideHostedCards(state);
  returnSetAsideCounters(state);
  if (card) delete card.thisServerWhileResolving;
}

/**
 * The server a Corp card is in before its [trash] cost moves it. "This
 * server" keeps naming that server while the ability resolves (CR 4.6.6i).
 */
function serverBeforeTrashCost(
  state: GameState,
  card: CardInstance,
  cost: CostSpec,
): string | undefined {
  if (!cost.trashSelf || card.side !== "corp") return undefined;
  return serverHostingCard(state, card.id)?.id;
}

/** A card's paid ability, including one it gains from a hosted icebreaker. */
function paidAbilityOn(
  state: GameState,
  cardId: string,
  abilityId: string,
): PaidAbility | undefined {
  const card = state.cards[cardId];
  if (!card) return undefined;
  let ability = findPaidAbility(card, abilityId);
  // Baba Yaga-class: continuous grant of hosted icebreaker paid abilities
  // (CR 9.12.1d — blanked hosts do not gain them).
  if (
    !ability &&
    card.gainsPaidAbilitiesOfHostedIcebreakers &&
    !abilitiesSuppressed(state, cardId)
  ) {
    for (const hid of card.hostedCardIds ?? []) {
      ability = findPaidAbility(
        state.cards[hid] ?? { paidAbilities: [] },
        abilityId,
      );
      if (ability) break;
    }
  }
  return ability;
}

/**
 * Who pays a paid ability's cost. "Only the Runner can use this ability" on
 * Corp ice (Markus 1.0 and the other bioroids) is paid by the Runner.
 */
function paidAbilityPayer(
  state: GameState,
  card: CardInstance,
  ability: PaidAbility,
): "corp" | "runner" {
  if (ability.usableByAnyPlayer) return state.activeSide;
  if (ability.usableByRunnerOnSelfIce) return "runner";
  return card.side;
}

/** The kinds a cost of losing [click] pays to break a subroutine with. */
const BREAK_KINDS = new Set([
  "break_any_subroutine",
  "break_subroutine_on_self",
]);

/**
 * The Runner lost [click] to break a subroutine with an ability (Markus 1.0:
 * "Lose [click]: Break 1 subroutine on this ice"; Always Be Running). Zed 1.0
 * and 2.0 check that the Runner "has lost [click] to break a subroutine during
 * this run", and Týr adds to the Corp's next allotment, as on the basic
 * bioroid break.
 */
function noteClickLostToBreak(
  state: GameState,
  card: CardInstance,
  payer: "corp" | "runner",
  cost: CostSpec,
  effect: Effect,
): void {
  // Stryker disable next-line ConditionalExpression: equivalent: no ability of the Corp in the pinned card data loses clicks as its trigger cost
  if (payer !== "runner" || (cost.loseClicks ?? 0) < 1 || !state.run) return;
  // Stryker disable next-line ConditionalExpression: equivalent: each card in the pinned data whose trigger cost loses clicks breaks subroutines
  if (!effectHasKind(effect, BREAK_KINDS)) return;
  state.run.lostClickToBreakThisRun = true;
  if (card.bioroidBreakGivesCorpAllottedClickNextTurn) {
    state.corpAllottedClicksDeltaNextTurn =
      (state.corpAllottedClicksDeltaNextTurn ?? 0) + 1;
    log(
      state,
      `${card.title} — Corp allotted clicks next turn +1 → pending ${state.corpAllottedClicksDeltaNextTurn} (CR ${CR.corpAllottedClicks.number}).`,
    );
  }
}

/** The cost of a paid ability and who pays it, before the ability is used. */
export function paidAbilityCostAndPayer(
  state: GameState,
  cardId: string,
  abilityId: string,
): { cost: CostSpec; payer: "corp" | "runner"; card: CardInstance } | null {
  const card = state.cards[cardId];
  const ability = paidAbilityOn(state, cardId, abilityId);
  if (!card || !ability) return null;
  return {
    cost: abilityCost(ability, state, card),
    payer: paidAbilityPayer(state, card, ability),
    card,
  };
}

/**
 * Who pays a paid ability whose cost is X credits (Recon Drone), or null
 * for any other ability (CR 1.16.1).
 */
export function paidAbilityXCostPayer(
  state: GameState,
  cardId: string,
  abilityId: string,
): "corp" | "runner" | null {
  // A card that is not there has no ability either.
  const ability = paidAbilityOn(state, cardId, abilityId);
  if (!ability || !abilityCostsXCredits(ability)) return null;
  return paidAbilityPayer(state, state.cards[cardId], ability);
}

/** What the payer reads beside X, or null when X says it all. */
export function paidAbilityXNote(
  state: GameState,
  cardId: string,
  abilityId: string,
  x: number,
): string | null {
  const ability = paidAbilityOn(state, cardId, abilityId);
  return ability ? chosenXNote(state, ability, x) : null;
}

/**
 * The Runner used a paid ability of an installed program during a run, so
 * they used that program (CR 9.1.6; Cold Read).
 */
function noteProgramUsedThisRun(state: GameState, card: CardInstance): void {
  const run = state.run;
  if (!run || card.side !== "runner" || card.type !== "program") return;
  listCardInRun(run, "programsUsedThisRun", card.id);
}

export function usePaidAbility(
  state: GameState,
  cardId: string,
  abilityId: string,
  serverId?: ServerId,
): ApplyResult {
  const card = state.cards[cardId];
  if (!card) {
    return fail("Unknown card.", [CR.paidAbility]);
  }
  const ability = paidAbilityOn(state, cardId, abilityId);
  if (!ability) {
    return fail("Unknown paid ability.", [CR.paidAbility]);
  }
  if (encounterBeginsConditional(ability)) {
    return fail(
      "This ability triggers when an encounter begins; it is not a paid ability.",
      [CR.encounterBegins, CR.encounterCondition],
    );
  }
  // An unrezzed Corp card is inactive, and so are its abilities (CR 9.1.7),
  // except one that rezzes the card itself (CR 9.1.8c; Formicary).
  const rezzesItsSource =
    Boolean(ability.formicaryApproachAnyServer) ||
    JSON.stringify(ability.effect ?? null).includes('"rez_move_innermost"');
  if (
    card.side === "corp" &&
    !card.rezzed &&
    !rezzesItsSource &&
    Object.values(state.servers).some(
      (server) => server.root.includes(cardId) || server.ice.includes(cardId),
    )
  ) {
    return fail("An unrezzed card's abilities are not active.", [
      CR.abilityActive,
      CR.paidAbility,
    ]);
  }
  // A facedown installed Runner card is inactive too (CR 8.1.4a).
  if (facedownInstalledRunnerCard(state, cardId)) {
    return fail("A facedown card's abilities are not active.", [
      CR.abilityActive,
      CR.paidAbility,
    ]);
  }
  // Vikram 1.0: the Runner cannot use programs this run (CR 9.1.6, 1.2.2).
  if (runnerCannotUseProgram(state, cardId)) {
    return fail("The Runner cannot use programs for the rest of this run.", [
      CR.cannotPrecedence,
      CR.paidAbility,
    ]);
  }
  if (
    card.bioroidWorkCrewRequireAfterOperationPaidWindow &&
    !state.turn.operationPaidWindowOpen
  ) {
    return fail("That ability is only legal after an operation resolves.", [
      CR.paidAbility,
    ]);
  }
  if (
    card.maxwellJamesRequireAfterSuccessfulHqRunPaidWindow &&
    !state.turn.hqRunPaidWindowOpen
  ) {
    return fail("That ability is only legal after a successful HQ run.", [
      CR.paidAbility,
    ]);
  }
  // Damage / tag interrupt PAWs — open while pending awaits prevent/accept,
  // independent of graph timingKey (CR 9.9.3a / 9.9.5 / 9.1.2a). Whether a
  // damage interrupt is relevant is the one check in prevent.ts.
  const damageRefusal =
    state.pendingDamage && ability.windows.includes("damage_interrupt")
      ? damageInterruptRefusal(state, state.pendingDamage, cardId, ability)
      : null;
  if (damageRefusal && !ability.windows.some((w) => w !== "damage_interrupt")) {
    return fail(damageRefusal.reason, damageRefusal.cites);
  }
  const damageInterruptOpen =
    Boolean(state.pendingDamage) &&
    ability.windows.includes("damage_interrupt") &&
    !damageRefusal;
  const tagInterruptOpen =
    Boolean(state.pendingTags) &&
    ability.windows.includes("tag_interrupt") &&
    (!ability.requireDuringRun || Boolean(state.run)) &&
    firstTagsOrNetDamageThisTurnAllows(
      state,
      ability.onlyFirstTagsOrNetDamageThisTurn,
    );
  const exposeInterruptOpen =
    Boolean(state.pendingExpose && state.pendingExpose.phase === "interrupt") &&
    ability.windows.includes("expose_interrupt");
  const trashInterruptOpen =
    Boolean(state.pendingTrashPrevent) &&
    ability.windows.includes("trash_interrupt") &&
    trashInterruptRelevant(state, ability, state.pendingTrashPrevent!, cardId);
  const traceInterruptOpen =
    Boolean(state.trace) &&
    ability.windows.includes("trace_interrupt") &&
    (!ability.requireDuringRun || Boolean(state.run));
  const breakInterruptOpen =
    Boolean(state.pendingSubroutineBreak) &&
    ability.windows.includes("break_interrupt");
  const interruptOpen =
    damageInterruptOpen ||
    tagInterruptOpen ||
    exposeInterruptOpen ||
    trashInterruptOpen ||
    traceInterruptOpen ||
    breakInterruptOpen;

  const window = currentWindow(state.timingKey);
  // startsRun click abilities are also legal at runner.takeAction
  const atTake = state.timingKey === "runner.takeAction";
  const atCorpTake = state.timingKey === "corp.takeAction";
  // CR 5.2.1: cost begins with a click → this is an action (11.2_2_b_ii /
  // 11.3_1_f_ii), not a paid ability used in the action-phase PAW.
  const actionPhaseClick =
    costBeginsWithClick(ability) &&
    ((atCorpTake && ability.windows.includes("corp_action_paw")) ||
      (atTake && ability.windows.includes("runner_action_paw")));
  const deepRedFree =
    state.turn.deepRedAbility?.cardId === cardId &&
    state.turn.deepRedAbility.abilityId === abilityId;
  const clickActionInActionPaw =
    costBeginsWithClick(ability) &&
    (window === "corp_action_paw" || window === "runner_action_paw");
  if (clickActionInActionPaw && !interruptOpen && !deepRedFree) {
    return fail(
      "A paid ability whose cost begins with a click is an action (CR 5.2.1).",
      [CR.actionPhase, CR.basicActions],
    );
  }
  if (
    !interruptOpen &&
    !window &&
    !actionPhaseClick &&
    !(atTake && ability.startsRun) &&
    !deepRedFree
  ) {
    return fail("No paid-ability window open.", [
      CR.paidAbility,
      CR.triggerPaidAbilities,
    ]);
  }
  if (window && !interruptOpen) ensurePriorityWindow(state);
  // AirbladeX: a paid ability interrupt usable while the "when encountered"
  // ability is imminent, with no paid ability window open (CR 9.9.4d,
  // 9.3.6d), as the legal actions offer it.
  const whenEncounteredInterruptOpen =
    ability.windows.includes("when_encountered_interrupt") &&
    state.timingKey === "run.encounterPaw" &&
    Boolean(state.run?.encounter?.onEncounterPending);
  if (
    !interruptOpen &&
    window &&
    !paidAbilityOpenIn(ability, window) &&
    !whenEncounteredInterruptOpen &&
    !ability.startsRun
  ) {
    return fail(`Ability not usable in ${window}.`, [
      CR.paidAbility,
      CR.triggerPaidAbilities,
    ]);
  }
  if (abilityNeedsEncounter(ability) && !state.run?.encounter) {
    return fail("This ability is used while encountering ice.", [
      CR.encounterBreakPaw,
      CR.paidAbility,
    ]);
  }
  // CR 3.9.5g, 9.3.6c: an icebreaker's interface ability needs strength
  // equal to or greater than the encountered ice's, checked before costs.
  {
    const blocked = paidAbilityBreakBlock(state, cardId, ability);
    if (blocked) return fail(blocked.error, blocked.cites);
  }
  // Text-specified timing restrictions (CR 9.5.2f). Candidate generation
  // also filters these; validation must not rely on the offer list.
  if (ability.onlyDuringOwnTurn && state.activeSide !== card.side) {
    return fail("This ability can only be used during your turn.", [
      CR.paidAbilityTextRestriction,
      CR.paidAbility,
    ]);
  }
  if (ability.forbidDuringRun && state.run) {
    return fail("This ability cannot be used during a run.", [
      CR.paidAbilityTextRestriction,
      CR.paidAbility,
    ]);
  }
  if (ability.onlyDuringHqRun && state.run?.attackedServerId !== "hq") {
    return fail("This ability can only be used during a run on HQ.", [
      CR.paidAbilityTextRestriction,
      CR.paidAbility,
    ]);
  }
  if (
    ability.onlyDuringArchivesRun &&
    state.run?.attackedServerId !== "archives"
  ) {
    return fail("This ability can only be used during a run on Archives.", [
      CR.paidAbilityTextRestriction,
      CR.paidAbility,
    ]);
  }
  if (ability.requireThisServer) {
    const sid = state.run?.attackedServerId;
    const server = sid ? state.servers[sid] : undefined;
    if (
      !card.rezzed ||
      !server ||
      (!server.root.includes(cardId) && !server.ice.includes(cardId))
    ) {
      return fail(
        "This ability can only be used during a run on this server.",
        [CR.paidAbilityTextRestriction, CR.paidAbility],
      );
    }
  }
  if (approachedIceMissesStipulation(state, ability)) {
    return fail(
      "This ability can only be used while approaching a rezzed bioroid.",
      [CR.paidAbilityApproachedIce],
    );
  }
  if (ability.startsRun && !atTake && window !== "runner_action_paw") {
    return fail("Run ability only usable during Runner action window.", [
      CR.paidAbility,
    ]);
  }
  if (card.side === "runner" && !state.runner.installed.includes(cardId)) {
    if (
      cardId !== state.runner.identityId &&
      cardId !== state.run?.runSourceId
    ) {
      return fail("Breaker/program not installed.", [CR.paidAbility]);
    }
  }
  if (card.side === "corp") {
    // A card in R&D or removed from the game is inactive, and so are its
    // paid abilities (CR 1.8.3a, 9.1.7): Spin Doctor cannot be used again.
    if (state.corp.deck.includes(cardId) || card.zone === "removed-from-game") {
      return fail("Ability not usable from R&D or from outside the game.", [
        CR.activeCardLocations,
        CR.abilityActive,
        CR.paidAbility,
      ]);
    }
    const inHq = state.corp.hand.includes(cardId);
    if (inHq) {
      if (!ability.usableFromHq) {
        return fail("Ability not usable from HQ.", [CR.paidAbility]);
      }
      if (window !== "corp_action_paw" && !actionPhaseClick) {
        return fail("HQ expendable ability only during Corp action window.", [
          CR.paidAbility,
        ]);
      }
    }
    const inArchives = state.corp.discardPile.includes(cardId);
    if (inArchives) {
      if (!ability.usableFromArchives) {
        return fail("Ability not usable from Archives.", [CR.paidAbility]);
      }
      if (window !== "corp_action_paw" && !actionPhaseClick) {
        return fail("Archives ability only during Corp action window.", [
          CR.paidAbility,
        ]);
      }
    }
    const inRunnerScore = state.runner.scoreArea.includes(cardId);
    if (inRunnerScore) {
      if (!ability.usableFromRunnerScoreArea) {
        return fail("Ability not usable from Runner score area.", [
          CR.paidAbility,
        ]);
      }
      if (window !== "corp_action_paw" && !actionPhaseClick) {
        return fail(
          "Runner score area ability only during Corp action window.",
          [CR.paidAbility],
        );
      }
    }
  }
  if (card.side === "corp" && window === "approach_paw") {
    const approached = approachedIceId(state);
    const scored = state.corp.scoreArea.includes(cardId);
    const otherServerOk =
      ability.requireOtherServer &&
      card.rezzed &&
      !!state.run &&
      cardProtectsOtherServer(state, cardId, state.run.attackedServerId);
    // Any active Corp card may be the source (CR 9.2.7b).
    const active =
      card.rezzed ||
      scored ||
      cardId === state.corp.identityId ||
      otherServerOk;
    if (!active) {
      return fail(
        approached === cardId
          ? "Ice must be rezzed to use this ability."
          : "Paid ability source is not active.",
        [CR.paidAbility],
      );
    }
  }
  if (card.side === "corp" && window === "approach_server_paw") {
    const sid = state.run?.attackedServerId;
    const scored = state.corp.scoreArea.includes(cardId);
    const otherServerOk =
      ability.requireOtherServer &&
      card.rezzed &&
      !!sid &&
      cardProtectsOtherServer(state, cardId, sid);
    const formicaryOk =
      !!ability.formicaryApproachAnyServer &&
      !card.rezzed &&
      card.type === "ice";
    if (
      !scored &&
      !otherServerOk &&
      !formicaryOk &&
      (!sid || !state.servers[sid].root.includes(cardId) || !card.rezzed)
    ) {
      return fail(
        "Approach-server ability must be a rezzed upgrade on the attacked server.",
        [CR.paidAbility],
      );
    }
  }
  if (ability.requireOtherServer) {
    const sid = state.run?.attackedServerId;
    if (!sid || !card.rezzed || !cardProtectsOtherServer(state, cardId, sid)) {
      return fail("Ability requires a run against another server.", [
        CR.paidAbility,
      ]);
    }
  }
  if (
    card.side === "corp" &&
    window === "encounter_paw" &&
    !interruptOpen &&
    !state.corp.scoreArea.includes(cardId)
  ) {
    const encIce = state.run?.encounter?.iceId;
    const isEncounterIce = encIce === cardId && card.rezzed;
    const isRequireDuringRunIce =
      !!ability.requireDuringRun &&
      !!state.run &&
      card.rezzed &&
      (state.servers[state.run.attackedServerId]?.ice.includes(cardId) ??
        false);
    const rezzedRoot = Object.values(state.servers).some((server) =>
      server.root.includes(cardId),
    );
    if (
      !isEncounterIce &&
      !isRequireDuringRunIce &&
      !(card.rezzed && rezzedRoot)
    ) {
      // Encounter window corp abilities: scored agendas, encountered ice
      // (F2P / N-Pot), requireDuringRun ice, or a rezzed card in a server root.
      return fail("Corp encounter ability must be a scored agenda.", [
        CR.paidAbility,
      ]);
    }
  }

  const cost = abilityCost(ability, state, card);
  if (
    state.turn.deepRedAbility?.cardId === cardId &&
    state.turn.deepRedAbility.abilityId === abilityId
  ) {
    cost.clicks = 0;
    state.turn.deepRedAbility = undefined;
  }
  if (card.paidAbilitiesUseStealthCreditsOnly && (cost.credits ?? 0) > 0) {
    cost.creditsFromStealthOnly = true;
  }
  const payer = paidAbilityPayer(state, card, ability);
  // Hákarl 1.0: the Runner cannot use paid abilities printed on bioroid ice
  // this turn (CR 1.2.2 "cannot" wins).
  if (
    payer === "runner" &&
    card.side === "corp" &&
    card.type === "ice" &&
    (card.subtypes ?? []).includes("bioroid") &&
    state.turn.bioroidIcePaidAbilitiesForbidden
  ) {
    return fail(
      "Runner cannot use paid abilities printed on bioroid ice this turn.",
      [CR.paidAbility, CR.cannotPrecedence],
    );
  }
  if (!canPayCost(state, payer, cost, card)) {
    return fail("Cannot pay ability cost.", [CR.paidAbility, CR.cost]);
  }
  if (isOncePerTurn(ability) && wasAbilityUsed(state, cardId, abilityId)) {
    return fail("Ability already used this turn.", [
      CR.paidAbility,
      CR.oncePerTurnFlag,
    ]);
  }
  if (
    card.paidAbilitiesOncePerTurn &&
    (syncPaidAbilitiesFromRecords(card) as unknown as PaidAbility[]).some(
      (ab) => wasAbilityUsed(state, cardId, ab.id),
    )
  ) {
    return fail("A paid ability on this card was already used this turn.", [
      CR.paidAbility,
    ]);
  }
  if (ability.oncePerRun && wasAbilityUsedThisRun(state, cardId, abilityId)) {
    return fail("Ability already used this run.", [CR.paidAbility]);
  }
  if (
    ability.oncePerEncounter &&
    wasAbilityUsedThisEncounter(state, cardId, abilityId)
  ) {
    return fail("Ability already used this encounter.", [CR.paidAbility]);
  }
  if (
    ability.requiresAdvancements !== undefined &&
    (card.advancementCounters ?? 0) < ability.requiresAdvancements
  ) {
    return fail(
      `Need ${ability.requiresAdvancements}+ advancements on ${card.title}.`,
      [CR.paidAbility],
    );
  }
  if (lacksGainedAbility(card)) {
    return fail(`${card.title} does not have that ability now.`, [
      CR.staticGrant,
    ]);
  }
  const threatNeed = requiredThreat(ability);
  if (threatNeed !== undefined) {
    const threatPts = Math.max(
      agendaPointsFor(state, "corp"),
      agendaPointsFor(state, "runner"),
    );
    if (threatPts < threatNeed) {
      return fail(`Need Threat ${threatNeed} (have ${threatPts}).`, [
        CR.paidAbility,
        CR.abilityFlag,
      ]);
    }
  }
  if (
    typeof ability.requiresCorpCreditsGte === "number" &&
    state.corp.credits < ability.requiresCorpCreditsGte
  ) {
    return fail(
      `Need Corp to have at least ${ability.requiresCorpCreditsGte}¢.`,
      [CR.paidAbility],
    );
  }
  if (
    ability.requiresSuccessfulRdRunThisTurn &&
    !state.turn.successfulRdRunThisTurn
  ) {
    return fail("Ability requires a successful run on R&D this turn.", [
      CR.paidAbility,
    ]);
  }
  if (
    ability.requiresSuccessfulHqRunThisTurn &&
    !state.turn.successfulHqRunThisTurn
  ) {
    return fail("Ability requires a successful run on HQ this turn.", [
      CR.paidAbility,
    ]);
  }
  if (ability.requiresRezzedIce) {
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
    if (!has) {
      return fail("Need a rezzed piece of ice.", [CR.paidAbility]);
    }
  }
  if (
    ability.requiresSuccessfulAllCentralsThisTurn &&
    !(
      state.turn.successfulHqRunThisTurn &&
      state.turn.successfulRdRunThisTurn &&
      state.turn.successfulArchivesRunThisTurn
    )
  ) {
    return fail(
      "Ability requires successful runs on HQ, R&D, and Archives this turn.",
      [CR.paidAbility],
    );
  }
  if (ability.requiresUntagged && runnerIsTagged(state)) {
    return fail("Ability requires the Runner to be untagged.", [
      CR.paidAbility,
    ]);
  }
  if (ability.requireEncounterSubtype) {
    const enc = state.run?.encounter;
    if (!enc) {
      return fail("Ability requires an encounter.", [CR.paidAbility]);
    }
    const subs = effectiveIceSubtypes(state, enc.iceId);
    if (!subs.includes(ability.requireEncounterSubtype)) {
      return fail(
        `Encountered ice must be ${ability.requireEncounterSubtype}.`,
        [CR.paidAbility],
      );
    }
  }
  if (ability.requireEncounteredIceRezzed) {
    const enc = state.run?.encounter;
    if (!enc || !state.cards[enc.iceId]?.rezzed) {
      return fail("Ability requires a rezzed piece of ice being encountered.", [
        CR.paidAbility,
      ]);
    }
  }
  if (ability.requireEncounterChosenIce) {
    const enc = state.run?.encounter;
    if (!enc) {
      return fail("Ability requires an encounter.", [CR.paidAbility]);
    }
    if (!card.chosenIceId || enc.iceId !== card.chosenIceId) {
      return fail(
        "Ability requires an encounter with the ice chosen on install.",
        [CR.paidAbility],
      );
    }
  }
  if (ability.requireAttackingMark) {
    const mark = currentMark(state);
    if (!mark || state.run?.attackedServerId !== mark) {
      return fail("Ability requires a run on the mark.", [CR.paidAbility]);
    }
  }
  if (ability.requireBrokenSubThisEncounter) {
    const enc = state.run?.encounter;
    if (subroutinesBrokenByRunnerCount(enc) === 0) {
      return fail(
        "Ability requires a subroutine already broken this encounter.",
        [CR.paidAbility],
      );
    }
  }
  if (ability.requireFullyBrokenThisEncounter) {
    const enc = state.run?.encounter;
    if (!enc?.fullyBrokenByRunner) {
      return fail("Ability requires the encountered ice to be fully broken.", [
        CR.paidAbility,
      ]);
    }
  }
  if (
    ability.requireFullyBrokenBySourceThisEncounter &&
    !encounterFullyBrokenBy(state.run?.encounter, cardId)
  ) {
    return fail(
      "Ability requires this program to have fully broken the encountered ice.",
      [CR.paidAbility],
    );
  }
  if (ability.requireSufferedCorpDamageThisTurn) {
    if (!state.turn.esSufferedCorpDamageThisTurn) {
      return fail(
        "Ability requires suffering damage from a Corp card this turn.",
        [CR.paidAbility],
      );
    }
  }
  // "Use this ability only if you suffered meat damage this turn" is a
  // restriction on using it (CR 1.16.1c).
  if (
    ability.requireSufferedMeatDamageThisTurn &&
    !state.turn.meatDamageSufferedThisTurn
  ) {
    return fail("Ability requires suffering meat damage this turn.", [
      CR.paidAbility,
    ]);
  }
  if (ability.requireSufferedAnyDamageThisTurn) {
    if ((state.turn.damageSufferedThisTurn ?? 0) < 1) {
      return fail("Ability requires suffering damage this turn.", [
        CR.paidAbility,
      ]);
    }
  }
  if (ability.requireNextPawAfterDamage) {
    if (!state.turn.vanadisNextPawArmed) {
      return fail(
        "Ability usable only during the next paid ability window after suffering damage.",
        [CR.paidAbility],
      );
    }
  }
  if (ability.requireProtectingHostServer) {
    const enc = state.run?.encounter;
    const hostId = card.hostId;
    if (!enc || !hostId) {
      return fail("Ability requires host ice on encountered server.", [
        CR.paidAbility,
      ]);
    }
    if (!iceShareServer(state, hostId, enc.iceId)) {
      return fail("Host ice must protect the same server as encountered ice.", [
        CR.paidAbility,
      ]);
    }
  }

  const ctx = {
    state,
    sourceId: cardId,
    payerSide: payer,
  };

  if (ability.startsRun) {
    if (!serverId) {
      return fail("Run ability requires a target server.", [CR.paidAbility]);
    }
    if (!isServerAllowedForSpec(state, ability.startsRun, serverId)) {
      return fail("Illegal run target for this ability.", [CR.paidAbility]);
    }
    // No ability that starts a run reads the counters or cards on its own
    // source, so its cost sets none of them aside (CR 9.5.5).
    const thisServer = serverBeforeTrashCost(state, card, cost);
    // Stryker disable next-line StringLiteral: equivalent: it only names the checkpoint in the log
    payCost(state, payer, cost, `use_paid_ability:${abilityId}`, card);
    if (thisServer) card.thisServerWhileResolving = thisServer;
    if (isOncePerTurn(ability)) {
      markAbilityUsed(state, cardId, abilityId);
    }
    if (state.done) {
      // Flatline (or other game end) while paying costs — do not start the run.
      return ok(state);
    }
    resolveGeistAfterTrashCost(state, card, cost);
    const applied = evalEffect(ctx, ability.effect);
    // Stryker disable next-line CallExpression: equivalent: nothing was set aside above, and only a Corp card notes its server, none of which starts a run
    finishTrashAbilityIfResolved(state, card);
    if (!applied.ok) return fail(applied.error, applied.cites);
    const mods = modifiersFromStartsRun(state, ability.startsRun, cardId);
    log(state, `${card.title} starts a run on ${serverId}.`);
    const walked = startRun(state, serverId, mods);
    if (!walked.ok) {
      state.run = null;
      return walked;
    }
    finishRunReturnToAction(walked.state);
    return walked;
  }

  const effect = effectWithChosenX(state, ability);
  const pre = validatePaidEffect(ctx, effect);
  if (pre !== null) {
    return fail(pre.error, pre.cites);
  }

  armTrashSetAsideVirus(state, card, cost, ability.effect);
  armTrashSetAsideHosted(state, card, cost, ability.effect);
  armTrashSetAsideAdvancements(state, card, cost, ability.effect);
  armTrashSetAsidePower(state, card, cost);
  armTrashSetAsideCredits(state, card, cost);
  const choiceBeforeCost = state.pendingChoice;
  const thisServer = serverBeforeTrashCost(state, card, cost);
  // Stryker disable next-line StringLiteral: equivalent: it only names the checkpoint in the log
  payCost(state, payer, cost, `use_paid_ability:${abilityId}`, card);
  if (thisServer) card.thisServerWhileResolving = thisServer;
  noteClickLostToBreak(state, card, payer, cost, ability.effect);
  if (payer === "corp") {
    fireSiAfterPaidAbilityClicks(state, cost.clicks ?? ability.clickCost ?? 0);
  }
  if (isOncePerTurn(ability)) {
    markAbilityUsed(state, cardId, abilityId);
  }
  if (ability.oncePerRun) {
    markAbilityUsedThisRun(state, cardId, abilityId);
  }
  if (ability.oncePerEncounter) {
    markAbilityUsedThisEncounter(state, cardId, abilityId);
  }

  noteProgramUsedThisRun(state, card);
  resolveGeistAfterTrashCost(state, card, cost);
  // The cost's checkpoint can open a choice for an ability it triggered
  // (Ob Superheavy Logistics' search when Alexa Belsky is trashed as a
  // cost). That reaction window finishes first, then this effect resolves
  // (CR 10.3.4, 10.3.2): it waits on the shared continuation.
  let applied: { ok: true } | { ok: false; error: string; cites: RuleCite[] };
  if (state.pendingChoice && state.pendingChoice !== choiceBeforeCost) {
    deferContinuationAfter(state, {
      sourceId: cardId,
      payerSide: payer,
      effects: [effect],
    });
    applied = { ok: true };
  } else {
    applied = evalEffect(ctx, effect);
  }
  returnSetAsideVirusCounters(state);
  finishTrashAbilityIfResolved(state, card);
  if (!applied.ok) return fail(applied.error, applied.cites);

  if (
    damageInterruptOpen &&
    state.pendingDamage &&
    (card.side === "corp" || ability.oncePerPendingDamageInstance)
  ) {
    if (!state.pendingDamage.interruptUsedSourceIds) {
      state.pendingDamage.interruptUsedSourceIds = [];
    }
    if (!state.pendingDamage.interruptUsedSourceIds.includes(cardId)) {
      state.pendingDamage.interruptUsedSourceIds.push(cardId);
    }
  }

  if (card.type === "hardware" && card.side === "runner") {
    const hardwareUse = noteHardwareUsedDuringRun(state);
    if (hardwareUse) return hardwareUse;
  }

  const standalone = startPendingStandaloneBreach(state);
  if (standalone) return standalone;

  // Hades Shard: a breach during the run, then the run goes on (CR 7.3.1).
  const nested = startPendingNestedBreach(state);
  // Stryker disable next-line ConditionalExpression: equivalent: the breach waits for the Runner to access, so what follows finds nothing to do
  if (nested) return nested;

  // An access the ability asked for (Detente) goes through the access
  // procedure and is not a breach (CR 7.1, 6.7.4b). The action finishes
  // once it is complete.
  if (startAccessForAction(state)) return ok(state);

  // Juli Moreira Lee: "the first time each turn you take an action on an
  // installed resource". Only a paid ability whose cost begins with [click]
  // is an action (CR 5.2.1).
  if (
    card.type === "resource" &&
    costBeginsWithClick(ability) &&
    !state.turn.firstResourcePaidAbilityThisTurn
  ) {
    state.turn.firstResourcePaidAbilityThisTurn = true;
    for (const id of state.runner.installed) {
      fireOnFirstResourcePaidAbilityEachTurn(state, id);
    }
  }

  if (card.side === "corp") {
    // CR 5.2.1: only a cost that begins with a click makes this an action.
    // CR 5.2.5: the same ability on another card is a different action.
    if (costBeginsWithClick(ability)) {
      noteCorpActionType(state, `use_paid_ability:${cardId}:${abilityId}`);
    }
    if (ability.usableFromHq || (card.subtypes ?? []).includes("expendable")) {
      fireOnAfterOperationOrExpendable(state);
    }
  }
  // A run the ability queued (Tracker: "Run the chosen server") starts once
  // the ability has resolved, through the run procedure (CR 6.9.1, 6.3.2a).
  if (state.pendingStartRun && !state.pendingChoice && !state.run) {
    const started = startPendingRun(state);
    if (started) return started;
  }
  // ETR from a paid ability (Nisei MK II) ends the current phase and opens
  // Run Ends — process open priority windows (CR 6.1.4 / 6.8.2 / 11.4_6_a).
  if (state.run?.endedTheRun) {
    enterStep(state, "run.closePriorityWindows");
    const cont = advanceRunUntilStop(state);
    if (!cont.ok) return cont;
    finishRunReturnToAction(cont.state);
    return cont;
  }
  if (actionPhaseClick) {
    // CR 11.2_2 / 11.3_1: after the action, return to the paid ability window.
    if (state.pendingChoice && !state.run) {
      state.deferAfterBasicAction = true;
    } else if (
      !state.run &&
      !state.pendingStandaloneBreach &&
      !state.pendingAccess
    ) {
      afterBasicAction(state);
    }
    return ok(state);
  }
  nestPriorityAfterAbility(state, `use_paid_ability:${abilityId}`);
  return ok(state);
}
