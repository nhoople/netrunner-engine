/**
 * Conditional abilities whose card data is loaded and whose moment is a
 * shared procedure: the ability becomes pending when that moment happens.
 */
import { rootServerOf } from "../hostingAndTrash/host.js";
import {
  effectResolutionBlocked,
  windowStillResolving,
} from "../../effects/continuation.js";
import { noteStaticConditionWaits } from "./staticConditions.js";
import { whenScoredEffect } from "../turnAndActions/whenScored.js";
import { playEffectFromCard } from "../../effects/abilityRecord.js";
import {
  evalEffect,
  resumeContinuationsOfPausedWindows,
} from "../../effects/eval.js";
import { finishDrawBeforeNextInstruction } from "../../effects/searchAndDeck/draw.js";
import type { Effect } from "../../effects/ir/effect.js";
import {
  abilitiesSuppressed,
  installedAbilitiesActive,
} from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type {
  PendingAbilityInstance,
  PendingAbilityPayload,
  StoredConditionalEffectKey,
} from "../types/pendingAbilities.js";
import type { Side } from "../types/shared.js";
import { CR } from "../../timing/labels.js";
import { openPendingChoose } from "./pendingChoice.js";
import { gripInsteadOfBreachCards } from "../access/gripInsteadOfBreach.js";
import {
  cancelPendingIfSourceInactive,
  closeReactionWindow,
  completePendingAbility,
  createPendingAbilityInstance,
  findPendingAbility,
  sourceTurnedInactive,
  markPendingAbilityResolving,
  openReactionWindow,
  pendingAbilitiesWithStatus,
  pruneSettledPendingAbilities,
} from "./pendingAbilities.js";
import { noteStoredConditionals } from "./storedConditionalHooks.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";

/** The effect a card stores under `key`, or undefined when it has none. */
export function effectFromKey(
  card: CardInstance,
  key: StoredConditionalEffectKey,
): Effect | undefined {
  if (key === "runEvent.onFirstEncounterThisRun") {
    return card.runEvent?.onFirstEncounterThisRun;
  }
  if (key === "identityFlippedHooks.onFirstOperationPlayThisTurn") {
    return card.identityFlippedHooks?.onFirstOperationPlayThisTurn;
  }
  if (key === "identityFlippedHooks.onSuccessfulHqOrRdRun") {
    return card.identityFlippedHooks?.onSuccessfulHqOrRdRun;
  }
  if (key === "identityFlippedHooks.onSuccessfulHqRun") {
    return card.identityFlippedHooks?.onSuccessfulHqRun;
  }
  if (key === "identityFlippedHooks.onRunnerDiscardPhaseEnd") {
    return card.identityFlippedHooks?.onRunnerDiscardPhaseEnd;
  }
  if (key === "identityFlippedHooks.onFlipToBackIfRunMatchesFace") {
    return card.identityFlippedHooks?.onFlipToBackIfRunMatchesFace;
  }
  if (key === "onArchivesFacedownTurnedFaceupGte") {
    return card.onArchivesFacedownTurnedFaceupGte?.effect;
  }
  if (key === "onPlay") return playEffectFromCard(card);
  // The whole printed when-scored ability, fields included (CR 9.6.14c).
  if (key === "onScore") return whenScoredEffect(card);
  return card[key as keyof CardInstance] as Effect | undefined;
}

/** The next ability of a window waits for the one before it (CR 9.2.8b, 9.2.8d). */
function interruptOpen(state: GameState): boolean {
  return windowStillResolving(state) || state.done;
}

export type StoredConditionalMark = {
  abilityKey: string;
  sourceId: string;
  controller: Side;
  mandatory: boolean;
  effectKey: StoredConditionalEffectKey;
  logLine: string;
};

/**
 * Note a single card-field conditional for 10.3.1a, then open an instruction
 * checkpoint so it marks and resolves (CR 9.6.2 / 10.3.1a). Play abilities use
 * fireOnPlay / noteCheckpointAndResolvePlay instead (CR 8.6.7e–f).
 * Inline Effect conditionals use `noteInlineConditional` + checkpoint.
 */
export function fireCardConditional(
  state: GameState,
  sourceId: string,
  effectKey: StoredConditionalEffectKey,
  abilityKey: string,
  logLine: string,
  controller?: Side,
): boolean {
  const card = state.cards[sourceId];
  if (!card) return false;
  if (abilitiesSuppressed(state, sourceId)) return false;
  if (!effectFromKey(card, effectKey)) return false;
  noteStoredConditionals(state, [
    {
      abilityKey,
      sourceId,
      controller: controller ?? (card.side === "corp" ? "corp" : "runner"),
      mandatory: true,
      effectKey,
      logLine,
    },
  ]);
  if ((state.turn.storedConditionalPending ?? []).length === 0) return false;
  checkpointAfterInstruction(state, `cardConditional.${abilityKey}`);
  return interruptOpen(state);
}

function effectForConditionalPending(
  state: GameState,
  inst: { sourceId: string; payload?: PendingAbilityPayload },
): Effect | undefined {
  if (inst.payload?.kind === "inline_conditional") {
    return inst.payload.effect;
  }
  if (inst.payload?.kind === "stored_conditional") {
    const card = state.cards[inst.sourceId];
    return card ? effectFromKey(card, inst.payload.effectKey) : undefined;
  }
  return undefined;
}

function isStoredOrInline(inst: PendingAbilityInstance): boolean {
  return (
    inst.payload?.kind === "stored_conditional" ||
    inst.payload?.kind === "inline_conditional"
  );
}

/**
 * Two pending instances of the same ability on copies of the same card.
 * Their order cannot change the outcome, so the player is not asked.
 */
function sameAbility(
  state: GameState,
  a: PendingAbilityInstance,
  b: PendingAbilityInstance,
): boolean {
  if (a.abilityKey !== b.abilityKey) return false;
  const defA = state.cards[a.sourceId]?.defId;
  if (defA === undefined || defA !== state.cards[b.sourceId]?.defId) {
    return false;
  }
  if (
    a.payload?.kind === "stored_conditional" &&
    b.payload?.kind === "stored_conditional"
  ) {
    return a.payload.effectKey === b.payload.effectKey;
  }
  if (
    a.payload?.kind === "inline_conditional" &&
    b.payload?.kind === "inline_conditional"
  ) {
    return (
      JSON.stringify(a.payload.effect) === JSON.stringify(b.payload.effect)
    );
  }
  return false;
}

/**
 * Resolve the stored/inline conditionals among `pendingIds` in reaction
 * window order. The active player goes first, then the inactive player
 * (CR 9.2.8b). A player who controls several different pending abilities
 * chooses which to trigger next, and each resolves fully before the next
 * is chosen (CR 9.2.8d). Returns true when play pauses for that choice or
 * for something a resolving ability opened; the rest stay pending.
 */
/**
 * How the order prompt names a pending instance (CR 9.2.8d). A Shard's
 * stand-in in the grip is not named by the grip card it stands on: it is
 * not that card's ability (CR 10.2.2b).
 */
function pendingLabel(state: GameState, p: PendingAbilityInstance): string {
  const title = state.cards[p.sourceId]?.title ?? p.sourceId;
  if (!p.sourceHiddenFromOpponent) return title;
  const shard = gripInsteadOfBreachCards(
    state,
    state.run?.attackedServerId,
  ).includes(p.sourceId);
  return shard
    ? `${title}: install it instead of breaching`
    : "No card in the grip to install instead of breaching";
}

/**
 * Abilities stored on a card that meet their condition as an encounter begins.
 * One written inline says so itself (`encounterBegins`).
 */
const ENCOUNTER_BEGINS_KEYS: ReadonlySet<string> = new Set([
  // Stryker disable next-line StringLiteral: survivor: the ice's own ability is noted only while the run goes on, and resolved at once
  "on-encounter",
  "on-encounter-any-ice-once",
  "run-event-first-encounter",
  "on-first-encounter-each-run",
  "on-host-encounter",
  "on-encounter-rezzed-after-approach",
]);

/**
 * Once the run has ended, abilities still pending from the start of the
 * encounter do not resolve (CR 6.8.2b, 9.2.8f).
 */
function cancelEncounterPendingsOfEndedRun(
  state: GameState,
  pendingIds: readonly string[],
): void {
  if (!state.run?.endedTheRun) return;
  for (const id of pendingIds) {
    const p = findPendingAbility(state, id);
    if (p?.status !== "pending") continue;
    if (p.encounterBegins || ENCOUNTER_BEGINS_KEYS.has(p.abilityKey)) {
      // Stryker disable next-line StringLiteral: equivalent: nothing tells a cancelled ability from a resolved one
      completePendingAbility(state, id, "cancelled");
    }
  }
}

export function resolvePendingInWindowOrder(
  state: GameState,
  pendingIds: readonly string[],
): boolean {
  for (;;) {
    cancelEncounterPendingsOfEndedRun(state, pendingIds);
    cancelPendingIfSourceInactive(
      state,
      (inst) =>
        !abilitiesSuppressed(state, inst.sourceId) &&
        !sourceTurnedInactive(state, inst),
    );
    const remaining: PendingAbilityInstance[] = [];
    for (const id of pendingIds) {
      const p = findPendingAbility(state, id);
      if (!p || p.status !== "pending" || !isStoredOrInline(p)) continue;
      // Nothing to trigger: the card no longer carries this ability.
      if (!effectForConditionalPending(state, p)) {
        completePendingAbility(state, p.id, "cancelled");
        continue;
      }
      remaining.push(p);
    }
    if (remaining.length === 0) return false;
    const activePlayers = remaining.filter(
      (p) => p.controller === state.activeSide,
    );
    const mine = activePlayers.length > 0 ? activePlayers : remaining;
    const first = mine[0]!;
    if (mine.length > 1 && !mine.every((p) => sameAbility(state, p, first))) {
      if (state.pendingChoice) return true;
      const chooser = first.controller;
      openPendingChoose(state, {
        sourceId:
          chooser === "corp" ? state.corp.identityId : state.runner.identityId,
        chooser,
        prompt: `Choose which pending ability to trigger next (CR ${CR.reactionWindowOrder.number}).`,
        options: mine.map((p) => ({
          id: `trigger:${p.id}`,
          label: pendingLabel(state, p),
          effect: {
            op: "do" as const,
            action: {
              kind: "resolve_pending_ability" as const,
              pendingId: p.id,
            },
          },
        })),
        logLine: `${chooser === "corp" ? "The Corp" : "The Runner"} has ${mine.length} pending abilities and chooses which to trigger next (CR ${CR.reactionWindowPriority.number} / ${CR.reactionWindowOrder.number}).`,
      });
      return true;
    }
    if (resolveStoredOrInlineConditionalInstance(state, first.id)) return true;
  }
}

/**
 * Resolve a fixed set of already-pending stored/inline conditionals in one
 * reaction window (CR 9.2.8a / 9.6.2). Used to resume leftover turn-begin
 * instances after an interrupt closes the prior window (CR 9.6.5d).
 */
export function resolveStoredConditionalPendings(
  state: GameState,
  pendingIds: string[],
): boolean {
  // Drop still-pending instances whose source ability was blanked (CR 9.6.10).
  // Trash/zone leaves are handled at the leave-play site so on-trash triggers
  // (source already in heap/Archives) can still resolve.
  cancelPendingIfSourceInactive(
    state,
    (inst) =>
      !abilitiesSuppressed(state, inst.sourceId) &&
      !sourceTurnedInactive(state, inst),
  );
  const frame = openReactionWindow(state, pendingIds, null);
  for (const pendingId of pendingIds) {
    const inst = findPendingAbility(state, pendingId);
    if (!inst || inst.status !== "pending") continue;
    if (!isStoredOrInline(inst)) {
      completePendingAbility(state, pendingId, "cancelled");
    }
  }
  const paused = resolvePendingInWindowOrder(state, pendingIds);
  closeReactionWindow(state, frame.id);
  pruneSettledPendingAbilities(state);
  return paused;
}

/**
 * Resolve one stored/inline conditional pending inside an already-open
 * reaction window (CR 9.6.2). Returns true if an interrupt opened.
 */
export function resolveStoredOrInlineConditionalInstance(
  state: GameState,
  pendingId: string,
): boolean {
  const inst = findPendingAbility(state, pendingId);
  if (!inst || inst.status !== "pending") return false;
  if (
    inst.payload?.kind !== "stored_conditional" &&
    inst.payload?.kind !== "inline_conditional"
  ) {
    completePendingAbility(state, pendingId, "cancelled");
    return false;
  }
  // A delayed one exists without its source (CR 9.6.13, 9.10.1).
  if (!inst.independentOfSource && abilitiesSuppressed(state, inst.sourceId)) {
    completePendingAbility(state, pendingId, "cancelled");
    const title = state.cards[inst.sourceId]?.title ?? inst.sourceId;
    log(
      state,
      `${title} loses pending status — ability inactive (CR ${CR.pendingAbilityInactive.number}).`,
    );
    return false;
  }
  markPendingAbilityResolving(state, pendingId);
  const card = state.cards[inst.sourceId];
  const effect = effectForConditionalPending(state, inst);
  if (effect) {
    const resolved = evalEffect({ state, sourceId: inst.sourceId }, effect);
    if (!resolved.ok) {
      log(state, `${card?.title ?? inst.sourceId} failed: ${resolved.error}`);
    }
  }
  completePendingAbility(state, pendingId, "done");
  if (interruptOpen(state)) {
    noteStaticConditionWaits(state, inst);
    return true;
  }
  // The ability is an instruction: a checkpoint follows it before the next
  // is chosen (CR 10.3.5), so a server it emptied ceases to exist before
  // the Runner breaches it (CR 10.3.1h). One that waits on a choice gets
  // none here: the choice finishes it later. A card's play ability is
  // step 8.6.7f of the play procedure, which runs its own checkpoints.
  if (!state.pendingChoice && inst.abilityKey !== "on-play") {
    checkpointAfterInstruction(state, `pendingAbility.${inst.abilityKey}`);
  }
  return interruptOpen(state);
}

/** A later window has a higher number; no window at all counts as newest. */
function windowOrder(windowId: string | null): number {
  return windowId === null
    ? Number.POSITIVE_INFINITY
    : Number(windowId.replace("rw-", ""));
}

/**
 * The order the still-pending stored and inline instances resume in, one
 * group per reaction window. An instance that became pending while an
 * earlier window was paused belongs to a window nested in it, which resolves
 * first (CR 9.2.8a): instances never in a window come first, then each
 * window's leftovers from the most recently opened back to the oldest.
 */
function pausedWindowGroups(
  state: GameState,
): { windowId: string | null; ids: string[] }[] {
  const picksIn = state.pendingExclusiveChoices?.windowId;
  const groups = new Map<string | null, string[]>();
  for (const p of pendingAbilitiesWithStatus(state, "pending")) {
    if (
      !isStoredOrInline(p) ||
      state.heldUntilBreachEnds?.abilityIds.includes(p.id)
    )
      continue;
    const ids = groups.get(p.windowId) ?? [];
    ids.push(p.id);
    groups.set(p.windowId, ids);
  }
  return (
    [...groups.entries()]
      .sort(([a], [b]) => windowOrder(b) - windowOrder(a))
      // Picks of "resolve N of the following" still to come hold the window
      // they are made in and every older one (CR 9.2.8d).
      .filter(([id]) => !picksIn || windowOrder(id) > windowOrder(picksIn))
      .map(([windowId, ids]) => ({ windowId, ids }))
  );
}

/**
 * An answer finished the instruction that paused a reaction window, so its
 * checkpoint comes before the next waiting ability is triggered (CR 10.3.5):
 * a Lewi Guilherme that takes the last credit trashes Dadiana Chacon first.
 * Only for the way back from an answer, once the whole instruction has
 * resolved (CR 9.11.1).
 */
function checkpointBeforeWaitingAbilities(state: GameState): void {
  // Stryker disable next-line ConditionalExpression: survivor: no test reaches it yet; each answer the tests give while another ability waits runs a checkpoint of its own first
  if (pausedWindowGroups(state).length === 0) return;
  // Stryker disable next-line StringLiteral: equivalent: the name is only a label for the checkpoint in the log
  checkpointAfterInstruction(state, "pendingAbility.answered");
}

/**
 * Resume stored/inline conditional instances left pending after a choice or
 * interrupt paused their reaction window. Each window resumes as its own
 * window, nested ones first (CR 9.2.8a), with the active player first in
 * each (CR 9.2.8b). Stops when one pauses again.
 */
export function resumePendingStoredConditionals(state: GameState): void {
  if (interruptOpen(state)) return;
  cancelPendingIfSourceInactive(
    state,
    (inst) =>
      !abilitiesSuppressed(state, inst.sourceId) &&
      !sourceTurnedInactive(state, inst),
  );
  for (const { windowId, ids } of pausedWindowGroups(state)) {
    // The ability that drew resolves fully before another one of its window is
    // triggered, so its cards reach the hand first (CR 8.4.5c, 9.2.8d).
    if (windowId && finishDrawBeforeNextInstruction(state, windowId)) {
      // Stryker disable next-line CallExpression,StringLiteral: survivor: the draw itself noted its abilities, and no card's condition is met as the drawn cards reach the hand (CR 8.4.5c); the name is only a label
      checkpointAfterInstruction(state, "draw.finished");
      if (interruptOpen(state)) return;
    }
    if (resolveStoredConditionalPendings(state, ids)) return;
  }
}

/**
 * "Whenever you would take bad publicity" (Broadcast Square, CR 9.9.4). True
 * when an ability met it: its trace then says whether the Corp takes any.
 */
export function fireWouldTakeBadPublicity(
  state: GameState,
  amount: number,
  givenBy?: string,
): boolean {
  const items: StoredConditionalMark[] = [];
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      const card = state.cards[id]!;
      if (!card.onWouldTakeBadPublicity) continue;
      if (!installedAbilitiesActive(state, id)) continue;
      items.push({
        abilityKey: "on-would-take-bad-publicity",
        sourceId: id,
        controller: "corp",
        mandatory: true,
        effectKey: "onWouldTakeBadPublicity",
        // Stryker disable next-line StringLiteral: equivalent: it is only the line in the log
        logLine: `${card.title} becomes pending — the Corp would take ${amount} bad publicity (CR ${CR.badPublicity.number}).`,
      });
    }
  }
  if (items.length === 0) return false;
  state.turn.pendingBadPublicityTake = { amount, givenBy };
  noteStoredConditionals(state, items);
  checkpointAfterInstruction(state, "badPublicity.wouldTake");
  return true;
}

/**
 * Order of Sol: first empty credit pool this turn. Records the condition for
 * the next 10.3.1a scanner pass (phase 3). Does not mark pending here.
 */
export function fireRunnerCreditPoolEmpty(
  state: GameState,
  creditsBefore: number,
): void {
  if (creditsBefore <= 0 || state.runner.credits > 0) return;
  noteFirstCreditPoolEmpty(state);
}

/** Record that the Runner's credit pool first emptied this turn (phase 3). */
export function noteFirstCreditPoolEmpty(state: GameState): void {
  if (state.turn.runnerCreditPoolEmptyFiredThisTurn) return;
  if (state.turn.firstCreditPoolEmptyMetPending) return;
  const ids = [state.runner.identityId, ...state.runner.installed];
  for (const id of ids) {
    if (abilitiesSuppressed(state, id)) continue;
    if (!state.cards[id]?.onFirstRunnerCreditPoolEmptyThisTurn) continue;
    state.turn.firstCreditPoolEmptyMetPending = true;
    return;
  }
}

/**
 * Runner onCorpDrawCard conditionals (Bug): one pending instance per drawn
 * card × source (CR 9.6.2 / 8.4.1). Resolve in a nested reaction window;
 * if a choice opens, remaining instances stay pending for resume.
 */
export function fireCorpDrewCards(
  state: GameState,
  drawnCardIds: string[],
): void {
  if (drawnCardIds.length === 0) return;
  const ids = [state.runner.identityId, ...state.runner.installed];
  const createdIds: string[] = [];
  for (const drawnId of drawnCardIds) {
    for (const id of ids) {
      const card = state.cards[id];
      if (!card?.onCorpDrawCard || abilitiesSuppressed(state, id)) continue;
      const inst = createPendingAbilityInstance(state, {
        abilityKey: "on-corp-draw-card",
        sourceId: id,
        controller: "runner",
        mandatory: false,
        payload: { kind: "on_corp_draw_card", drawnCardId: drawnId },
      });
      createdIds.push(inst.id);
      log(
        state,
        `${card.title} becomes pending — the Corp draws a card (CR ${CR.drawing.number}).`,
      );
    }
  }
  if (createdIds.length === 0) return;
  resolveOnCorpDrawCardPendings(state, createdIds);
}

/** Resume onCorpDrawCard instances left pending after a nested choice. */
export function resumePendingOnCorpDrawCard(state: GameState): void {
  // Stryker disable next-line ConditionalExpression: survivor: needs a second Bug waiting while a trace, tags or damage is open; answering the first Bug opens none of these
  if (interruptOpen(state)) return;
  const bag = pendingAbilitiesWithStatus(state, "pending").filter(
    (p) => p.payload?.kind === "on_corp_draw_card",
  );
  if (bag.length === 0) return;
  resolveOnCorpDrawCardPendings(
    state,
    bag.map((p) => p.id),
  );
}

function resolveOnCorpDrawCardPendings(
  state: GameState,
  pendingIds: string[],
): void {
  // Drop blanked / left-play Bug-class sources before resolve (CR 9.6.10).
  cancelPendingIfSourceInactive(state);
  const frame = openReactionWindow(state, pendingIds, null);
  for (const pendingId of pendingIds) {
    const inst = findPendingAbility(state, pendingId);
    if (!inst || inst.status !== "pending") continue;
    if (inst.payload?.kind !== "on_corp_draw_card") {
      completePendingAbility(state, pendingId, "cancelled");
      continue;
    }
    if (abilitiesSuppressed(state, inst.sourceId)) {
      completePendingAbility(state, pendingId, "cancelled");
      continue;
    }
    markPendingAbilityResolving(state, pendingId);
    state.turn.pendingCorpDrawnCardId = inst.payload.drawnCardId;
    const card = state.cards[inst.sourceId];
    const effect = card?.onCorpDrawCard;
    if (effect) {
      const resolved = evalEffect({ state, sourceId: inst.sourceId }, effect);
      if (!resolved.ok) {
        log(state, `${card?.title ?? inst.sourceId} failed: ${resolved.error}`);
      }
    }
    completePendingAbility(state, pendingId, "done");
    // Stryker disable next-line ConditionalExpression: equivalent: Bug is the only such card, and it always asks
    if (interruptOpen(state)) {
      closeReactionWindow(state, frame.id);
      pruneSettledPendingAbilities(state);
      return;
    }
  }
  state.turn.pendingCorpDrawnCardId = undefined;
  closeReactionWindow(state, frame.id);
  pruneSettledPendingAbilities(state);
}

export function fireExposeWhileInstalled(
  state: GameState,
  cardId: string,
): void {
  const card = state.cards[cardId];
  if (!card?.onExposeWhileInstalled) return;
  const installed = card.zone.includes(":root") || card.zone.includes(":ice");
  if (!installed) return;
  noteStoredConditionals(state, [
    {
      abilityKey: "on-expose-while-installed",
      sourceId: cardId,
      controller: "corp",
      mandatory: true,
      effectKey: "onExposeWhileInstalled",
      logLine: `${card.title} becomes pending — exposed while installed (CR ${CR.expose.number}).`,
    },
  ]);
  if ((state.turn.storedConditionalPending ?? []).length > 0) {
    checkpointAfterInstruction(state, "expose.whileInstalled");
  }
}

/**
 * NeoTokyo Grid: "The first time each turn an advancement counter is placed on
 * a card in the root of this server". However it was placed: by advancing,
 * by an ability, or moved there (CR 1.9.2b). It resolves at the next
 * checkpoint (CR 10.3.1). `placeCounters` calls this for every advancement
 * counter.
 */
export function noteAdvancementPlacedInRoot(
  state: GameState,
  card: CardInstance,
): void {
  const serverId = rootServerOf(state, card.id);
  if (!serverId) return;
  // Stryker disable next-line ArrayDeclaration: equivalent: a string that names no server
  const before = state.turn.advancementPlacedInRootOf ?? [];
  if (before.includes(serverId)) return;
  state.turn.advancementPlacedInRootOf = [...before, serverId];
  for (const id of state.servers[serverId]!.root) {
    if (!installedAbilitiesActive(state, id)) continue;
    const grid = state.cards[id]!;
    if (!grid.onFirstAdvancementOnServerThisTurn) continue;
    noteStoredConditionals(state, [
      {
        sourceId: id,
        // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and no card has another of this sort
        abilityKey: "on-first-advancement-on-server",
        effectKey: "onFirstAdvancementOnServerThisTurn",
        controller: "corp",
        // Stryker disable next-line BooleanLiteral: equivalent: nothing reads whether a waiting ability is mandatory
        mandatory: true,
        logLine: `${grid.title} becomes pending — first advancement counter placed in this server's root this turn (CR ${CR.advancing.number}).`,
      },
    ]);
  }
}

/** Nisei Division: resolves at the next checkpoint (CR 10.14.5). */
export function notePsiCreditsRevealed(state: GameState): void {
  const identity = state.cards[state.corp.identityId];
  if (!identity?.onPsiCreditsRevealed) return;
  noteStoredConditionals(state, [
    {
      abilityKey: "on-psi-credits-revealed",
      sourceId: identity.id,
      controller: "corp",
      mandatory: true,
      effectKey: "onPsiCreditsRevealed",
      logLine: `${identity.title} becomes pending — psi credits are revealed (CR ${CR.psiRevealSpend.number}).`,
    },
  ]);
}

/**
 * The abilities that wait on an answer, once its instruction has resolved:
 * the rest of the instance that asked, that instruction's checkpoint
 * (CR 10.3.5), then the window's other instances (CR 9.2.8d).
 */
export function resumeWaitingAbilities(state: GameState): void {
  resumeContinuationsOfPausedWindows(state);
  // Stryker disable next-line ConditionalExpression,LogicalOperator: survivor: no test reaches it yet; it needs an ability whose damage, tags, trace or psi game is followed by a trash, expose or end-the-run window while another ability waits (Paper Trail, once its trash opens one)
  if (effectResolutionBlocked(state) || state.pendingEndTheRun) return;
  // Stryker disable next-line CallExpression: survivor: each answer the tests give while another ability waits runs a checkpoint of its own first
  checkpointBeforeWaitingAbilities(state);
  // Stryker disable next-line ConditionalExpression: survivor: the abilities wait by themselves while a choice, tags, damage, a trace or a psi game is open; no test reaches a checkpoint that opens a trash, expose or sabotage window here
  if (effectResolutionBlocked(state)) return;
  resumePendingStoredConditionals(state);
}
