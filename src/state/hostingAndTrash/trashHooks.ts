/**
 * Trash-triggered card abilities (Steelskin / Mavirus-class).
 */

import { withCharacteristics } from "../visibility/facedown.js";
import { dealDamage } from "../damageAndPrevention/damage.js";
import { log } from "../setupAndEnd/createGame.js";
import { resolveSkorpiosTrash, trashCard } from "./trash.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import { CR } from "../../timing/labels.js";
import { fireHardwareInstallOrTrash } from "../install/programHardwareInstall.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { type StoredConditionalMark } from "../triggers/storedTriggers.js";
import { noteStoredConditionals } from "../triggers/storedConditionalHooks.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
import { activeInPlayArea } from "../continuous/active.js";
import { noteInlineConditional } from "../triggers/inlineConditionalHooks.js";
import { fx } from "../../effects/ir/fx.js";
import { moveCard } from "../zones.js";
import type { Effect } from "../../effects/ir/effect.js";

function noteAndCheckpointStored(
  state: GameState,
  items: StoredConditionalMark[],
  openedBy: string,
  options?: { independentOfSource?: boolean },
): void {
  noteStoredConditionals(state, items, options);
  if ((state.turn.storedConditionalPending ?? []).length > 0) {
    checkpointAfterInstruction(state, openedBy);
  }
}

/** Mr. Stone: taking tags makes its meat damage imminent. */
export function fireMeatDamageWhenRunnerTakesTags(state: GameState): void {
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      const card = state.cards[id];
      const amount = card?.meatDamageWhenRunnerTakesTags;
      if (!card?.rezzed || typeof amount !== "number" || amount <= 0) continue;
      if (abilitiesSuppressed(state, id)) continue;
      dealDamage(state, "meat", amount, id);
    }
  }
}
/** Conditional abilities that trigger when an agenda enters the Runner score area (CR 1.17.7). */
export function fireOnAgendaAddedToRunnerScore(state: GameState): void {
  const items: StoredConditionalMark[] = [];
  const ids = [state.runner.identityId, ...state.runner.installed];
  for (const id of ids) {
    const card = state.cards[id];
    if (!card?.onAgendaAddedToRunnerScore) continue;
    if (abilitiesSuppressed(state, id)) continue;
    items.push({
      abilityKey: "on-agenda-added-to-runner-score",
      sourceId: id,
      controller: "runner",
      mandatory: true,
      effectKey: "onAgendaAddedToRunnerScore",
      logLine: `${card.title} becomes pending — an agenda was added to the Runner's score area (CR ${CR.stealingAgenda.number}).`,
    });
  }
  noteAndCheckpointStored(state, items, "agenda.addedToRunnerScore");
}

/**
 * Epiphany-class: first Runner steal/trash of a Corp card this turn. Records
 * the condition for the next 10.3.1a scanner pass (phase 3). Does not mark
 * pending here. Still notes the turn tracker for play gates.
 */
export function noteRunnerStoleOrTrashedCorpCard(state: GameState): void {
  state.turn.runnerStoleOrTrashedCorpCardThisTurn = true;
  if (state.turn.firstRunnerStoleOrTrashedUsedThisTurn) return;
  if (state.turn.firstRunnerStoleOrTrashedMetPending) return;
  const idCard = state.cards[state.runner.identityId];
  if (idCard?.onFirstRunnerStoleOrTrashedCorpCardThisTurn) {
    state.turn.firstRunnerStoleOrTrashedMetPending = true;
    return;
  }
  for (const id of [...state.runner.installed]) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onFirstRunnerStoleOrTrashedCorpCardThisTurn) continue;
    state.turn.firstRunnerStoleOrTrashedMetPending = true;
    return;
  }
}

/**
 * Sebastião "had no tags" is marked at 10.3.1a from the checkpoint tag diff
 * (CR 9.6.6a), not mid-instruction. Kept as a no-op so tag-application call
 * sites stay stable until those imports are cleaned up.
 */
export function fireOnTakeTagsWhenUntagged(
  _state: GameState,
  _tagsBefore: number,
  _amount: number,
): void {
  // Marked in markHadNoTagsFromCheckpointDiff (CR 9.6.6a / 10.3.1a).
}

function skorpiosIdentity(state: GameState): CardInstance | undefined {
  const idCard = state.cards[state.corp.identityId];
  if (!idCard?.skorpiosRfgOneTrashedRunnerCardOncePerTurn) return undefined;
  if (abilitiesSuppressed(state, idCard.id)) return undefined;
  if (state.turn.skorpiosRfgUsedThisTurn) return undefined;
  const pending = state.turn.pendingSkorpiosTrash;
  if (pending?.open) return undefined;
  if (state.pendingChoice && !pending) return undefined;
  return idCard;
}

/**
 * Skorpios Defense Systems: the Runner cards that would be trashed are set
 * aside instead of reaching the heap (CR 9.1.8b). Cards trashed together
 * join one set (CR 10.4.3), and the Corp's choice opens when the set is
 * complete: at once for a single trash, at the end of a damage batch.
 * Returns false when Skorpios does not apply and the card goes to the heap.
 */
export function setAsideForSkorpios(
  state: GameState,
  card: CardInstance,
  fromZone: string,
  wasInstalled: boolean,
  by: "corp" | "runner" | null,
  hadNoCharacteristics: boolean,
): boolean {
  if (!skorpiosIdentity(state)) return false;
  const pending = (state.turn.pendingSkorpiosTrash ??= {
    cards: [],
    open: false,
  });
  pending.cards.push({
    cardId: card.id,
    fromZone,
    wasInstalled,
    by,
    hadNoCharacteristics,
  });
  moveCard(state, card.id, "runner:set-aside");
  // Set aside faceup: Skorpios does not say facedown (CR 4.8.6).
  card.faceup = true;
  if ((state.turn.gripOrStackTrashBatchDepth ?? 0) === 0) {
    openSkorpiosChoice(state);
  }
  return true;
}

/**
 * The Corp looks at the set-aside cards and may remove 1 of them from the
 * game; the rest go to the heap (CR 9.1.8b).
 */
function openSkorpiosChoice(state: GameState): void {
  const pending = state.turn.pendingSkorpiosTrash;
  const idCard = state.cards[state.corp.identityId];
  if (!pending || pending.open || !idCard) return;
  // Another choice opened while the set was gathered: the Corp cannot be
  // asked, so the cards go to the heap as the trash sends them.
  if (state.pendingChoice) {
    pending.open = true;
    // Stryker disable next-line StringLiteral: any id but "skorpios-rfg:<card>" adds every card to the heap
    resolveSkorpiosTrash(state, "skorpios-heap");
    return;
  }
  pending.open = true;
  pending.damageType = state.turn.gripTrashDamageType;
  pending.lethal = state.turn.lethalDamageSkippingTrashTriggers;
  const noop: Effect = {
    op: "do",
    action: { kind: "gain_credits", side: "corp", amount: 0 },
  };
  const titles = pending.cards.map((c) => state.cards[c.cardId]?.title ?? "");
  openPendingChoose(state, {
    sourceId: idCard.id,
    chooser: "corp",
    options: [
      ...pending.cards.map((c) => ({
        id: `skorpios-rfg:${c.cardId}`,
        label: `Remove ${state.cards[c.cardId]?.title ?? c.cardId} from the game`,
        effect: noop,
      })),
      {
        id: "skorpios-heap",
        label:
          pending.cards.length === 1
            ? `Add ${titles[0]} to the heap`
            : "Remove none; add them all to the heap",
        effect: noop,
      },
    ],
    logLine: `${idCard.title} may remove 1 of ${titles.join(", ")} from the game instead of adding it to the heap (CR ${CR.applyingReplacementEffects.number}, ${CR.multipleDamageSimultaneous.number}).`,
  });
}

/**
 * Bookkeeping when an installed Runner card is about to be trashed (Death and
 * Taxes, per-encounter trash limits). Called by `trashCard` before the card
 * moves (`src/state/hostingAndTrash/trash.ts`).
 */
export function noteRunnerInstalledCardTrashing(
  state: GameState,
  card: CardInstance,
  by: "corp" | "runner" | null,
): void {
  // Boi-tatá: "you trashed any of your installed cards" is the Runner's
  // trash, so a recorded Corp trash does not count. A trash with no recorded
  // player still does (CR 1.14.5). Simulchip: "an installed program has
  // already been trashed" is either player's, programs only (CR 1.2.1). A
  // facedown program has no card type, so trashing it does not count
  // (CR 8.1.4a; NISEI Uprising Release Notes, Simulchip).
  if (by !== "corp") state.turn.runnerTrashedOwnInstalledThisTurn = true;
  if (by === "runner") noteRunnerTrashedOwnInstalledCard(state);
  if (withCharacteristics(state, card.id)?.type === "program")
    state.turn.installedProgramTrashedThisTurn = true;
  if (by === "runner") gainDeathAndTaxesOnRunnerTrash(state);
  const enc = state.run?.encounter;
  if (enc?.iceId) {
    const ice = state.cards[enc.iceId];
    if (ice?.maxInstalledRunnerTrashesPerEncounter) {
      enc.installedRunnerTrashesThisEncounter =
        (enc.installedRunnerTrashesThisEncounter ?? 0) + 1;
    }
  }
}

/**
 * Wasteland: "The first time each turn you trash 1 of your installed cards,
 * gain 1[credit]." Any way the Runner trashes their own installed card: a
 * [trash] cost, Heartbeat, Independent Thinking, Chop Bot 3000; only the
 * Runner's own trashes meet it (CR 1.14.5a).
 * Wasteland trashing itself still gains: the ability its own move meets
 * stays active (CR 9.1.8g).
 */
function noteRunnerTrashedOwnInstalledCard(state: GameState): void {
  state.turn.dadOwnInstalledTrashedThisTurn =
    (state.turn.dadOwnInstalledTrashedThisTurn ?? 0) + 1;
  if (state.turn.dadOwnInstalledTrashedThisTurn !== 1) return;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const c = state.cards[id];
    const n = c?.gainCreditsOnFirstOwnInstalledTrashEachTurn ?? 0;
    if (n <= 0) continue;
    state.runner.credits += n;
    log(
      state,
      `${c!.title} — gain ${n}¢ (first own installed card trashed this turn).`,
    );
  }
}

/**
 * Trash triggers for a Runner card that has just arrived in the heap
 * (CR 1.19.1). `trashCard` places the card, then calls this.
 */
export function noteRunnerCardTrashedToHeap(
  state: GameState,
  card: CardInstance,
  fromZone: string,
  wasInstalled: boolean,
  by: "corp" | "runner" | null,
  hadNoCharacteristics: boolean,
): void {
  const cardId = card.id;
  fireOnTrashFromGripOrStack(state, card, fromZone);
  // Tri-maf / Rolodex-class: onTrash when Runner card hits heap — note for 10.3.1a.
  // A facedown installed card is inactive (CR 1.8.4a), so its own "when
  // this is trashed" is not met as it leaves play (CR 9.1.8g).
  if (card.onTrash && !(wasInstalled && hadNoCharacteristics)) {
    noteAndCheckpointStored(
      state,
      [
        {
          abilityKey: "on-trash",
          sourceId: cardId,
          controller: "runner",
          mandatory: true,
          effectKey: "onTrash",
          logLine: `${card.title} becomes pending — trashed.`,
        },
      ],
      "runner.trash.onTrash",
      { independentOfSource: true },
    );
  }
  noteGripOrStackTrashForBufferDrive(state, cardId, fromZone);
  noteRunnerCardTrashed(state, card, wasInstalled, by, hadNoCharacteristics);
}

/**
 * The conditions a trashed Runner card meets wherever it goes: to the heap,
 * or facedown in place when an interrupt says it is still considered
 * trashed (Harbinger, CR 1.2.1, 1.19.1). Who trashed it decides which ones
 * (CR 1.14.5).
 */
export function noteRunnerCardTrashed(
  state: GameState,
  card: CardInstance,
  wasInstalled: boolean,
  by: "corp" | "runner" | null,
  hadNoCharacteristics = false,
): void {
  // A card trashed while installed facedown had no faction or card type
  // when it was trashed, so it meets none of the conditions below that read
  // them (CR 8.1.4a; NISEI Uprising Release Notes, Simulchip).
  // Only an installed card is facedown, so it was installed.
  if (hadNoCharacteristics) {
    // Stryker disable next-line CallExpression: equivalent: a facedown card adds no link (abilitiesSuppressed), so the link is the same after it leaves
    recomputeRunnerLink(state);
    if (by === "runner") noteFirstInstalledTrashForReaver(state);
    return;
  }
  // Storgotic Resonator: "you trash" is the Corp, so only a trash the Corp
  // carries out meets it: not the Runner's own, nor one no player carries
  // out, such as a played event reaching the heap (CR 1.14.5a, 8.6.7g).
  if (by === "corp") noteTrashMatchingRunnerIdentityFaction(state, card.id);
  noteFirstProgramOrHardwareTrashEachTurn(state, card.id);
  if (card.type === "event") {
    fireOnFirstEventTrashedThisTurn(state);
  }
  if (card.type === "hardware") {
    fireHardwareInstallOrTrash(state);
  }
  if (wasInstalled) {
    recomputeRunnerLink(state);
    // Reaver: "you trash" is the Runner's trash only (CR 1.14.5a).
    if (by === "runner") noteFirstInstalledTrashForReaver(state);
  }
}

/**
 * Reaver: the Runner trashed an installed card, Runner or Corp. Only the
 * first such trash each turn meets the condition, whether or not Reaver was
 * installed then (CR 9.3.2b). Records the condition for the next 10.3.1a
 * scanner pass (phase 3). Does not mark pending here.
 */
export function noteFirstInstalledTrashForReaver(state: GameState): void {
  const first = !state.turn.runnerTrashedInstalledCardThisTurn;
  state.turn.runnerTrashedInstalledCardThisTurn = true;
  if (!first || state.turn.mlReaverDrawUsedThisTurn) return;
  if (state.turn.firstInstalledTrashMetPending) return;
  for (const rid of state.runner.installed) {
    if (abilitiesSuppressed(state, rid)) continue;
    const reaver = state.cards[rid];
    if (!reaver?.drawOnFirstTrashInstalledEachTurn) continue;
    state.turn.firstInstalledTrashMetPending = true;
    return;
  }
}

/**
 * Aniccam-class: first event trashed each turn. Records the condition for the
 * next 10.3.1a scanner pass (phase 3). Does not mark pending here.
 */
export function fireOnFirstEventTrashedThisTurn(state: GameState): void {
  if (state.turn.firstEventTrashedUsedThisTurn) return;
  if (state.turn.firstEventTrashedMetPending) return;
  for (const id of [...state.runner.installed]) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onFirstEventTrashedThisTurn) continue;
    state.turn.firstEventTrashedMetPending = true;
    return;
  }
}

/** Recompute Runner link from identity + installed cards with printed link. */
export function recomputeRunnerLink(state: GameState): void {
  let n = 0;
  const identityId = state.runner.identityId;
  if (!abilitiesSuppressed(state, identityId)) {
    n += state.cards[identityId]?.link ?? 0;
  }
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    n += state.cards[id]?.link ?? 0;
  }
  state.runner.link = n;
}

/** Tranquility-class: first install into this server's root each turn. */
export function noteFirstInstallInServerRootThisTurn(
  state: GameState,
  serverId: import("../types/servers.js").ServerId,
  installedCardId: string,
): void {
  const server = state.servers[serverId];
  if (!server) return;
  void installedCardId;
  if (!state.turn.firstInstallInServerRootUsedIds) {
    state.turn.firstInstallInServerRootUsedIds = [];
  }
  const items: StoredConditionalMark[] = [];
  for (const id of server.root) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.rezzed || !card.onFirstInstallInThisServerRootThisTurn) continue;
    if (state.turn.firstInstallInServerRootUsedIds.includes(id)) continue;
    state.turn.firstInstallInServerRootUsedIds.push(id);
    items.push({
      abilityKey: "on-first-install-in-server-root",
      sourceId: id,
      controller: "corp",
      mandatory: true,
      effectKey: "onFirstInstallInThisServerRootThisTurn",
      logLine: `${card.title} becomes pending — first install in this server's root this turn.`,
    });
  }
  noteAndCheckpointStored(state, items, "install.firstInServerRoot");
}

function fireOnTrashFromGripOrStack(
  state: GameState,
  card: CardInstance,
  fromZone: string,
): void {
  if (!card.onTrashFromGripOrStack) return;
  if (fromZone !== "runner:grip" && fromZone !== "runner:stack") return;
  // I've Had Worse: "Whenever I've Had Worse is trashed by taking net or
  // meat damage" (CR 1.2.1). Other grip or stack trashes do not meet it.
  if (
    card.trashFromGripTriggerOnlyByNetOrMeatDamage &&
    state.turn.gripTrashDamageType !== "net" &&
    state.turn.gripTrashDamageType !== "meat"
  ) {
    return;
  }
  if (state.turn.lethalDamageSkippingTrashTriggers) {
    log(
      state,
      `${card.title} does not resolve — the Runner has suffered more damage than they have cards (CR ${CR.multipleDamageSimultaneous.number}).`,
    );
    return;
  }
  if ((state.turn.gripOrStackTrashBatchDepth ?? 0) > 0) {
    if (!state.turn.deferredGripTrashTriggers) {
      state.turn.deferredGripTrashTriggers = [];
    }
    state.turn.deferredGripTrashTriggers.push({ cardId: card.id, fromZone });
    return;
  }
  log(
    state,
    `${card.title} — trashed from ${fromZone === "runner:grip" ? "grip" : "stack"} (CR ${CR.trashing.number}).`,
  );
  noteAndCheckpointStored(
    state,
    [
      {
        abilityKey: "on-trash-from-grip-or-stack",
        sourceId: card.id,
        controller: "runner",
        mandatory: true,
        effectKey: "onTrashFromGripOrStack",
        logLine: `${card.title} becomes pending — trashed from grip/stack.`,
      },
    ],
    "runner.trash.fromGripOrStack",
    { independentOfSource: true },
  );
}

/**
 * A card's "when this card is uninstalled" ability. The card is already in
 * an inactive zone, but the ability its own move met stays active there
 * until its instance resolves (CR 9.1.8g), so the instance does not depend
 * on its source.
 */
export function fireOnUninstall(state: GameState, card: CardInstance): void {
  if (!card.onUninstall) return;
  noteAndCheckpointStored(
    state,
    [
      {
        abilityKey: "on-uninstall",
        sourceId: card.id,
        controller: "runner",
        mandatory: true,
        effectKey: "onUninstall",
        logLine: `${card.title} becomes pending — uninstalled.`,
      },
    ],
    "runner.uninstall",
    { independentOfSource: true },
  );
}

/** Begin a simultaneous grip/stack trash batch (damage multi-trash). */
export function beginGripOrStackTrashBatch(state: GameState): void {
  state.turn.gripOrStackTrashBatchDepth =
    (state.turn.gripOrStackTrashBatchDepth ?? 0) + 1;
}

/** End a simultaneous grip/stack trash batch and fire Buffer Drive if needed. */
export function endGripOrStackTrashBatch(state: GameState): void {
  const depth = state.turn.gripOrStackTrashBatchDepth ?? 0;
  if (depth <= 0) return;
  state.turn.gripOrStackTrashBatchDepth = depth - 1;
  if (state.turn.gripOrStackTrashBatchDepth === 0) {
    // The set is complete: Skorpios chooses before any of its cards reach
    // the heap (CR 9.1.8b, 10.4.3).
    openSkorpiosChoice(state);
    const deferred = state.turn.deferredGripTrashTriggers ?? [];
    state.turn.deferredGripTrashTriggers = undefined;
    for (const pending of deferred) {
      const card = state.cards[pending.cardId];
      if (!card?.onTrashFromGripOrStack) continue;
      if (!state.turn.lethalDamageSkippingTrashTriggers) {
        log(
          state,
          `${card.title} resolves after the other damage cards have left the grip (${state.runner.hand.length} still in the grip) (CR ${CR.sequentialDamageSelection.number}).`,
        );
      }
      fireOnTrashFromGripOrStack(state, card, pending.fromZone);
    }
    flushGripOrStackTrashBatch(state);
  }
}

function noteGripOrStackTrashForBufferDrive(
  state: GameState,
  cardId: string,
  fromZone: string,
): void {
  if (fromZone !== "runner:grip" && fromZone !== "runner:stack") return;
  if (!state.turn.pendingGripOrStackTrashBatchIds) {
    state.turn.pendingGripOrStackTrashBatchIds = [];
  }
  state.turn.pendingGripOrStackTrashBatchIds.push(cardId);
  if ((state.turn.gripOrStackTrashBatchDepth ?? 0) === 0) {
    flushGripOrStackTrashBatch(state);
  }
}

/**
 * Buffer Drive-class: first grip/stack trash batch this turn. Records the
 * condition for the next 10.3.1a scanner pass (phase 3). Keeps batch ids on
 * the turn for `may_add_one_of_card_ids_to_stack_bottom` until the effect
 * offers. Does not mark pending here.
 */
function flushGripOrStackTrashBatch(state: GameState): void {
  const batch = [...(state.turn.pendingGripOrStackTrashBatchIds ?? [])];
  state.turn.pendingGripOrStackTrashBatchIds = [];
  if (batch.length === 0) return;
  if (state.turn.bufferDriveGripStackTrashUsedThisTurn) return;
  if (state.turn.bufferDriveGripStackTrashMetPending) return;
  for (const id of [...state.runner.installed]) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onFirstGripOrStackTrashBatchEachTurn) continue;
    // Leave batch ids on turn for may_add_one_of_card_ids_to_stack_bottom.
    state.turn.pendingGripOrStackTrashBatchIds = batch;
    state.turn.bufferDriveGripStackTrashMetPending = true;
    return;
  }
}

/**
 * Solidarity Badge-class: first Runner trash of a Corp card each turn.
 *
 * Only a Runner trash meets these trigger conditions (CR 1.14.5a): the
 * Corp trashing its own card is not "the Runner trashes" or "you trash".
 * "Installed" is part of the trigger condition (CR 9.6.5c), so the first
 * installed Corp card the Runner trashes has its own first-time record
 * (Aggressive Trendsetting, NBN: Controlling the Message); a card accessed
 * in HQ or R&D meets only the any-card record (Solidarity Badge).
 */
export function noteFirstCorpCardTrashEachTurn(
  state: GameState,
  trashedBy: "corp" | "runner" = "runner",
  setTriggersMarkedByCaller = false,
  wasInstalled = false,
  /** The trashed card's own Hostile Infrastructure instance was noted. */
  hostileSelfNoted = false,
): void {
  if (trashedBy !== "runner") return;
  noteRunnerStoleOrTrashedCorpCard(state);
  state.turn.runnerTrashedCorpCardThisTurn = true;
  // First-trash conditionals mark at 10.3.1a (phase 3).
  noteFirstCorpCardTrashRecord(state, FIRST_CORP_CARD_TRASH_ANY);
  if (wasInstalled) {
    noteFirstCorpCardTrashRecord(state, FIRST_CORP_CARD_TRASH_INSTALLED);
  }
  if (!setTriggersMarkedByCaller) {
    noteHostileInfrastructure(state, hostileSelfNoted);
  }
}

/**
 * Hostile Infrastructure meets its trigger when the Runner trashes a Corp
 * card (CR 1.14.5a). Each active copy's instance becomes pending at the
 * checkpoint after the trash and resolves in its reaction window, where the
 * Corp orders it with the trash's other abilities (CR 10.3.1a, 9.6.2,
 * 9.2.8d); the trash procedure does not deal the damage itself. A set's
 * instances are marked by its caller (`trashCorpCardSet`, CR 9.12.2a).
 */
function noteHostileInfrastructure(state: GameState, selfNoted: boolean): void {
  let noted = selfNoted ? 1 : 0;
  for (const server of Object.values(state.servers)) {
    for (const id of [...server.root, ...server.ice]) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (!card?.rezzed) continue;
      const n = card.netDamageWheneverRunnerTrashesCorpCard;
      if (!n) continue;
      noteInlineConditional(state, {
        cardId: id,
        abilityKey: "hostile-infrastructure:net-on-trash",
        controller: "corp",
        mandatory: true,
        effect: { op: "do", action: { kind: "net_damage", amount: n } },
        logLine: `${card.title} becomes pending — the Runner trashed a Corp card.`,
      });
      noted += 1;
    }
  }
  if (noted > 0) checkpointAfterInstruction(state, "corp.trash.runnerTrashed");
}

/** One "first time each turn the Runner trashes a Corp card" record. */
export interface FirstCorpCardTrashRecord {
  hook:
    "onFirstCorpCardTrashEachTurn" | "onFirstInstalledCorpCardTrashEachTurn";
  used:
    | "firstCorpCardTrashUsedThisTurn"
    | "firstInstalledCorpCardTrashUsedThisTurn";
  pending:
    "firstCorpCardTrashMetPending" | "firstInstalledCorpCardTrashMetPending";
}

export const FIRST_CORP_CARD_TRASH_ANY: FirstCorpCardTrashRecord = {
  hook: "onFirstCorpCardTrashEachTurn",
  used: "firstCorpCardTrashUsedThisTurn",
  pending: "firstCorpCardTrashMetPending",
};

export const FIRST_CORP_CARD_TRASH_INSTALLED: FirstCorpCardTrashRecord = {
  hook: "onFirstInstalledCorpCardTrashEachTurn",
  used: "firstInstalledCorpCardTrashUsedThisTurn",
  pending: "firstInstalledCorpCardTrashMetPending",
};

/** Sources that may hold a first-Corp-card-trash hook, in marking order. */
export function firstCorpCardTrashSources(state: GameState): string[] {
  return [
    ...state.runner.installed,
    ...state.corp.scoreArea,
    state.corp.identityId,
  ];
}

function noteFirstCorpCardTrashRecord(
  state: GameState,
  record: FirstCorpCardTrashRecord,
): void {
  if (state.turn[record.used]) return;
  if (state.turn[record.pending]) return;
  for (const id of firstCorpCardTrashSources(state)) {
    if (abilitiesSuppressed(state, id)) continue;
    if (state.cards[id]?.[record.hook]) {
      state.turn[record.pending] = true;
      return;
    }
  }
}

/**
 * The Runner has trashed the card they were accessing, by any means; the
 * trash has resolved in full (`trashAccessedCard`, the one access-trash
 * point, CR 7.1.5). Records the trash cost for abilities that read it, then
 * the trigger conditions it meets (CR 9.3.2b):
 * - "Whenever you trash a card you are accessing" (Audrey v2,
 *   `onAccessTrash` on installed Runner cards), every time;
 * - "The first time each turn you trash a card you are accessing" (Mâché,
 *   `onFirstAccessTrashEachTurn`, marked by the 10.3.1a scanner; René
 *   "Loup" Arcemont's gain and draw), only for the turn's first such
 *   trash, whether or not the ability's card was there for it.
 * `trashed: false` (Salsette Slums removes the card from the game instead
 * of trashing it) records the cost and meets no trigger condition.
 */
export function noteAccessTrash(
  state: GameState,
  trashCost?: number,
  options: { trashed?: boolean } = {},
): void {
  if (trashCost !== undefined) {
    state.turn.lastAccessTrashCost = Math.max(0, trashCost);
  }
  if (options.trashed === false) return;
  const first = !state.turn.accessTrashedThisTurn;
  state.turn.accessTrashedThisTurn = true;
  if (
    first &&
    !state.turn.firstAccessTrashUsedThisTurn &&
    !state.turn.firstAccessTrashMetPending
  ) {
    for (const id of [...state.runner.installed]) {
      if (abilitiesSuppressed(state, id)) continue;
      if (state.cards[id]?.onFirstAccessTrashEachTurn) {
        state.turn.firstAccessTrashMetPending = true;
        break;
      }
    }
  }
  // René "Loup" Arcemont: "The first time each turn you trash a card you are
  // accessing, gain 1 credit and draw 1 card." A conditional ability: it
  // becomes pending here and resolves in the reaction window after the
  // trash, Carnivore's cost and all (CR 9.3.2b, 9.6.2; ruling 1).
  const idId = state.runner.identityId;
  const gain = state.cards[idId]?.onAccessTrashGain;
  if (
    gain &&
    (first || !gain.oncePerTurn) &&
    !abilitiesSuppressed(state, idId)
  ) {
    noteInlineConditional(state, {
      cardId: idId,
      abilityKey: "on-first-access-trash-gain-draw",
      controller: "runner",
      mandatory: true,
      effect: fx.seq(
        fx.gainCredits("runner", gain.credits),
        fx.draw("runner", gain.draw),
      ),
      logLine: `${state.cards[idId]!.title} becomes pending — the first trash of an accessed card this turn (CR ${CR.triggerCondition.number}).`,
    });
  }
  const items: StoredConditionalMark[] = [];
  for (const id of [...state.runner.installed]) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onAccessTrash) continue;
    items.push({
      abilityKey: "on-access-trash",
      sourceId: id,
      controller: "runner",
      mandatory: true,
      effectKey: "onAccessTrash",
      logLine: `${card.title} becomes pending — access trash.`,
    });
  }
  noteAndCheckpointStored(state, items, "access.trash");
  if ((state.turn.inlineConditionalPending ?? []).length > 0) {
    checkpointAfterInstruction(state, "access.trash");
  }
}

/**
 * District 99-class: first program or hardware trash each turn. Records the
 * condition for the next 10.3.1a scanner pass (phase 3). Does not mark
 * pending here.
 */
export function noteFirstProgramOrHardwareTrashEachTurn(
  state: GameState,
  cardId: string,
): void {
  const card = state.cards[cardId];
  if (!card || (card.type !== "program" && card.type !== "hardware")) return;
  if (state.turn.firstProgramOrHardwareTrashUsedThisTurn) return;
  if (state.turn.firstProgramOrHardwareTrashMetPending) return;
  for (const id of [...state.runner.installed]) {
    if (abilitiesSuppressed(state, id)) continue;
    if (state.cards[id]?.onFirstProgramOrHardwareTrashEachTurn) {
      state.turn.firstProgramOrHardwareTrashMetPending = true;
      return;
    }
  }
}

/**
 * Lago Paranoá-class: first Corp install into a server root each turn.
 */
/**
 * A Teia: first Corp install on a remote root or remote ice each turn.
 * Records the condition for the next 10.3.1a scanner pass (phase 3). Sets
 * Used immediately so markSwapInstall (CR 8.8.4b) does not also mark from
 * the same zone change. Does not create pending here.
 */
export function noteFirstRemoteInstallThisTurn(
  state: GameState,
  serverId: import("../types/servers.js").ServerId,
): void {
  const server = state.servers[serverId];
  if (!server || server.kind !== "remote") return;
  if (state.turn.firstRemoteInstallThisTurnUsed) return;
  if (state.turn.firstRemoteInstallMetPending) return;
  // The server of the first install, which A Teia's "another remote
  // server" excludes; a later install this turn does not replace it.
  state.turn.triggerRemoteInstallServerId = serverId;
  state.turn.firstRemoteInstallThisTurnUsed = true;
  const idCard = state.cards[state.corp.identityId];
  if (
    !idCard?.onFirstRemoteInstallThisTurn ||
    abilitiesSuppressed(state, idCard.id)
  ) {
    return;
  }
  state.turn.firstRemoteInstallMetPending = true;
}

/**
 * Lago-class: first Corp root install each turn. Records the condition for the
 * next 10.3.1a scanner pass (phase 3). Does not mark pending here.
 */
export function noteFirstCorpRootInstallEachTurn(state: GameState): void {
  if (state.turn.firstCorpRootInstallUsedThisTurn) return;
  if (state.turn.firstCorpRootInstallMetPending) return;
  for (const id of [...state.runner.installed]) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onFirstCorpRootInstallEachTurn) continue;
    state.turn.firstCorpRootInstallMetPending = true;
    return;
  }
}

/**
 * HB ETF / Asa-class: first Corp card install each turn. Records the condition
 * for the next 10.3.1a scanner pass (phase 3). Does not mark pending here.
 */
export function noteFirstCorpCardInstallEachTurn(state: GameState): void {
  if (state.turn.firstCorpCardInstallUsedThisTurn) return;
  if (state.turn.firstCorpCardInstallMetPending) return;
  const id = state.corp.identityId;
  const card = state.cards[id];
  if (!card?.onFirstCorpCardInstallEachTurn) return;
  if (abilitiesSuppressed(state, id)) return;
  state.turn.firstCorpCardInstallMetPending = true;
}

/**
 * After a Corp card reaches Archives via trash, fire `onTrash` if present.
 * Call only for actual trash (not Marilyn shuffle-into-R&D).
 */

/**
 * Storgotic Resonator: first trash each turn matching Runner ID faction.
 * Records the condition for the next 10.3.1a scanner pass (phase 3). Does not
 * mark pending here.
 */
export function noteTrashMatchingRunnerIdentityFaction(
  state: GameState,
  trashedCardId: string,
): void {
  if (state.turn.firstTrashMatchingRunnerIdentityFactionUsedThisTurn) return;
  if (state.turn.firstTrashMatchingRunnerIdentityFactionMetPending) return;
  const trashed = state.cards[trashedCardId];
  const idCard = state.cards[state.runner.identityId];
  const faction = idCard?.faction;
  if (!trashed || !faction || trashed.faction !== faction) return;
  for (const server of Object.values(state.servers)) {
    for (const id of [...server.root]) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (
        !card?.rezzed ||
        !card.onFirstTrashMatchingRunnerIdentityFactionEachTurn
      ) {
        continue;
      }
      state.turn.firstTrashMatchingRunnerIdentityFactionMetPending = true;
      return;
    }
  }
}

export function fireCorpOnTrash(
  state: GameState,
  cardId: string,
  /**
   * One card of a set trashed together: the caller runs the one checkpoint
   * after the whole set, so every instance is pending in the same reaction
   * window (CR 9.6.4b, 9.12.2a).
   */
  inSimultaneousSet = false,
): void {
  const card = state.cards[cardId];
  if (!card?.onTrash) return;
  const items: StoredConditionalMark[] = [
    {
      abilityKey: "on-trash",
      sourceId: cardId,
      controller: "corp",
      mandatory: true,
      effectKey: "onTrash",
      logLine: `${card.title} becomes pending — trashed.`,
    },
  ];
  if (inSimultaneousSet) {
    noteStoredConditionals(state, items, { independentOfSource: true });
    return;
  }
  noteAndCheckpointStored(state, items, "corp.trash.onTrash", {
    independentOfSource: true,
  });
}

/** Friday Chip / Death and Taxes: Runner trashed a Corp card. */
export function fireCotcOnCorpCardTrashed(
  state: GameState,
  trashedBy: "corp" | "runner" | null,
  wasInstalled: boolean,
): void {
  // Consume, Friday Chip: "Whenever you trash a Corp card" is the Runner's
  // trash only (CR 1.14.5a).
  if (trashedBy !== "runner") return;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.mayPlaceVirusCounterWhenCorpCardTrashed) continue;
    card.virusCounters = (card.virusCounters ?? 0) + 1;
    log(
      state,
      `${card.title} — place 1 virus (Corp card trashed) → ${card.virusCounters}.`,
    );
  }
  // Death and Taxes: "the Runner ... trashes an installed card" includes an
  // installed Corp card (CR 1.2.1).
  if (wasInstalled) gainDeathAndTaxesOnRunnerTrash(state);
}

/**
 * Death and Taxes: the Runner trashed an installed card, theirs or the
 * Corp's. A Corp trash does not meet it (CR 1.14.5a).
 */
function gainDeathAndTaxesOnRunnerTrash(state: GameState): void {
  for (const cur of Object.values(state.cards)) {
    if (abilitiesSuppressed(state, cur.id)) continue;
    if (
      cur.zone === "corp:play-area" &&
      activeInPlayArea(state, cur.id) &&
      cur.mayGainCreditWhenRunnerInstallsOrTrashesInstalled
    ) {
      state.corp.credits += 1;
      log(
        state,
        `${cur.title} — gain 1¢ (Runner trashed an installed card) → ${state.corp.credits}¢.`,
      );
    }
  }
}

/** Remove all virus counters from every card; trash `trashOnVirusPurge` cards. */
export function purgeVirusCounters(state: GameState, sourceId: string): void {
  let removed = 0;
  const toTrash: string[] = [];
  const onPurgeEffects: string[] = [];
  for (const card of Object.values(state.cards)) {
    const n = card.virusCounters ?? 0;
    if (n > 0) {
      const host = card.hostId ? state.cards[card.hostId] : undefined;
      const keep =
        host &&
        !abilitiesSuppressed(state, host.id) &&
        host.preventOneVirusPurgeOnHostedProgram
          ? 1
          : 0;
      removed += n - keep;
      card.virusCounters = keep;
    }
  }
  for (const card of Object.values(state.cards)) {
    if (abilitiesSuppressed(state, card.id)) continue;
    if (card.onVirusPurge) {
      const installed =
        (card.side === "runner" && state.runner.installed.includes(card.id)) ||
        (card.side === "corp" && card.zone.startsWith("server:")) ||
        state.corp.scoreArea.includes(card.id);
      if (installed) onPurgeEffects.push(card.id);
    }
    if (!card.trashOnVirusPurge) continue;
    if (card.side === "runner" && state.runner.installed.includes(card.id)) {
      toTrash.push(card.id);
    } else if (card.side === "corp" && card.zone.startsWith("server:")) {
      toTrash.push(card.id);
    }
  }
  log(
    state,
    `Purge virus counters — removed ${removed} (from ${state.cards[sourceId]?.title ?? sourceId}) (CR ${CR.trashing.number}).`,
  );
  state.turn.lastVirusCountersPurged = removed;
  for (const id of onPurgeEffects) {
    const card = state.cards[id];
    if (!card?.onVirusPurge) continue;
    // May already be gone if an earlier onVirusPurge trashed it.
    const stillInstalled =
      (card.side === "runner" && state.runner.installed.includes(id)) ||
      (card.side === "corp" && card.zone.startsWith("server:")) ||
      state.corp.scoreArea.includes(id);
    if (!stillInstalled) continue;
    if (card.onVirusPurgeOncePerTurn) {
      if (!state.turn.onVirusPurgeOncePerTurnFiredIds) {
        state.turn.onVirusPurgeOncePerTurnFiredIds = [];
      }
      if (state.turn.onVirusPurgeOncePerTurnFiredIds.includes(id)) continue;
      state.turn.onVirusPurgeOncePerTurnFiredIds.push(id);
    }
    // Note each still-installed source; inactive sources drop at mark /
    // resolve (CR 9.6.10) if an earlier purge ability trashed them.
    noteStoredConditionals(state, [
      {
        abilityKey: "on-virus-purge",
        sourceId: id,
        controller: card.side === "corp" ? "corp" : "runner",
        mandatory: true,
        effectKey: "onVirusPurge",
        logLine: `${card.title} becomes pending — virus counters purged.`,
      },
    ]);
  }
  if ((state.turn.storedConditionalPending ?? []).length > 0) {
    checkpointAfterInstruction(state, "virus.purge");
  }
  for (const id of toTrash) {
    const card = state.cards[id];
    if (!card) continue;
    // Skip if already trashed by onVirusPurge.
    if (card.side === "runner" && !state.runner.installed.includes(id))
      continue;
    if (card.side === "corp" && !card.zone.startsWith("server:")) continue;
    // The card's own ability trashes it, so its controller trashes it
    // (CR 1.14.5).
    trashCard(state, id, { by: card.side });
    log(state, `${card.title} trashed by virus purge.`);
  }
}

/** Count Corp cards entering Archives this turn (Regenesis). */
export function noteCorpCardAddedToArchives(state: GameState): void {
  state.turn.corpCardsAddedToArchivesThisTurn += 1;
}

/**
 * Valentina-class: whenever 1+ tags are removed, fire `onRemoveTags` on
 * installed Runner cards. Returns the first failure if any effect fails.
 */
export function fireOnRemoveTags(state: GameState):
  | { ok: true }
  | {
      ok: false;
      error: string;
      cites: import("../types/restrictions.js").RuleCite[];
    } {
  const items: StoredConditionalMark[] = [];
  for (const id of [...state.runner.installed]) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onRemoveTags) continue;
    items.push({
      abilityKey: "on-remove-tags",
      sourceId: id,
      controller: "runner",
      mandatory: true,
      effectKey: "onRemoveTags",
      logLine: `${card.title} becomes pending — tags removed.`,
    });
  }
  if (!state.turn.firstCorpOnRemoveTagsThisTurn) {
    const corpId = state.cards[state.corp.identityId];
    if (corpId?.onRemoveTags) {
      state.turn.firstCorpOnRemoveTagsThisTurn = true;
      items.push({
        abilityKey: "on-remove-tags",
        sourceId: corpId.id,
        controller: "corp",
        mandatory: true,
        effectKey: "onRemoveTags",
        logLine: `${corpId.title} becomes pending — tags removed.`,
      });
    }
  }
  noteStoredConditionals(state, items);
  const avoidOrRemove = fireOnFirstAvoidOrRemoveTagThisTurn(state);
  if (!avoidOrRemove.ok) return avoidOrRemove;
  if ((state.turn.storedConditionalPending ?? []).length > 0) {
    checkpointAfterInstruction(state, "tags.removed");
  }
  return { ok: true };
}

/**
 * Thunder Art Gallery: first avoid or remove tag each turn while installed.
 */
export function fireOnFirstAvoidOrRemoveTagThisTurn(state: GameState):
  | { ok: true }
  | {
      ok: false;
      error: string;
      cites: import("../types/restrictions.js").RuleCite[];
    } {
  if (!state.turn.onFirstAvoidOrRemoveTagFiredIds) {
    state.turn.onFirstAvoidOrRemoveTagFiredIds = [];
  }
  const items: StoredConditionalMark[] = [];
  for (const id of [...state.runner.installed]) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onFirstAvoidOrRemoveTagThisTurn) continue;
    if (state.turn.onFirstAvoidOrRemoveTagFiredIds.includes(id)) continue;
    state.turn.onFirstAvoidOrRemoveTagFiredIds.push(id);
    items.push({
      abilityKey: "on-first-avoid-or-remove-tag",
      sourceId: id,
      controller: "runner",
      mandatory: true,
      effectKey: "onFirstAvoidOrRemoveTagThisTurn",
      logLine: `${card.title} becomes pending — first avoid/remove tag this turn.`,
    });
  }
  noteAndCheckpointStored(state, items, "tags.firstAvoidOrRemove");
  return { ok: true };
}
