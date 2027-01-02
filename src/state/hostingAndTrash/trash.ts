/**
 * Trashing (CR 1.19). The one procedure that moves a card to its owner's
 * discard pile because it was trashed.
 *
 * `trashCard(state, id, { by, cause })` handles both sides:
 *
 * - A Runner card goes to the heap faceup (CR 4.4.7a). An installed program,
 *   piece of hardware or resource first opens the Runner's trash-interrupt
 *   window (CR 9.9.4c, Sacrificial Construct), unless the trash is a cost
 *   (CR 1.16.1a: optional interrupts cannot cancel paying a cost). Skorpios
 *   may remove it from the game instead.
 * - A Corp card goes to Archives, faceup only if the Runner could see it when
 *   it was trashed (CR 4.4.6b). "Cannot be trashed" abilities and Marilyn
 *   Campaign / Director Haas replacements run first.
 * - Every trash ends the card's own host relationship (CR 1.13.12), ends the
 *   pending instances whose source left play (CR 9.6.10), and fires the
 *   trash triggers ("when trashed", first trash each turn, "whenever the
 *   Runner trashes").
 * - Cards hosted on the trashed card are not moved here. They keep their
 *   link, and the checkpoint trashes them at CR 10.3.1g (CR 1.13.13).
 * - `cause: "checkpoint"` is a trash no player carries out (CR 10.3.1d–g):
 *   no prevention (CR 1.13.13: it cannot be prevented), no "a player
 *   trashes" condition, but the card's own "when trashed" ability is noted
 *   for the next checkpoint, active in the discard pile until it resolves
 *   (CR 9.1.8g, 10.3.1a).
 *
 * `by` is the player who carries out the trash: the controller of the
 * ability, unless its text names the other player (CR 1.14.5). Conditions
 * that care who trashed a card read it, not whose turn it is (CR 1.14.5a).
 *
 * A discard is not a trash (CR 1.19.3): `discardCard` moves a card to the
 * discard pile with no trash triggers and no prevention.
 */
import { returnCountersToBank } from "../counters/counters.js";
import { resourceShieldedByAnother } from "../keywordsAndCredits/basicTrashResource.js";
import { markNotRezzed } from "../rez/active.js";
import { log } from "../setupAndEnd/createGame.js";
import { recordEvent } from "../events.js";
import { CR } from "../../timing/labels.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type { CardType } from "../types/shared.js";
import type { RuleCite } from "../types/restrictions.js";
import { removeCardFromCurrentZone } from "../turnAndActions/scoring.js";
import { endEffectsOnPreviousObject } from "../turnAndActions/turn.js";
import { cancelPendingIfSourceInactive } from "../triggers/pendingAbilities.js";
import { maybeOpenTrashPrevent } from "./trashPrevent.js";
import { rememberAccessLeft } from "../access/accessEnded.js";
import {
  hasNoCharacteristics,
  withCharacteristics,
} from "../visibility/facedown.js";
import { onInstalledProgramTrashed } from "../cardFlags/staticFlags.js";
import {
  fireOnUninstall,
  noteRunnerCardTrashedToHeap,
  noteRunnerInstalledCardTrashing,
  setAsideForSkorpios,
  beginGripOrStackTrashBatch,
  endGripOrStackTrashBatch,
} from "./trashHooks.js";
import {
  corpTrashRefused,
  maybeFireThreatOnTrash,
  noteCorpCardTrashedToArchives,
} from "../../effects/hostingAndTrash/corpTrash.js";
import { noteStoredConditional } from "../triggers/storedConditionalHooks.js";
import { noteInlineConditional } from "../triggers/inlineConditionalHooks.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
import type { Effect } from "../../effects/ir/effect.js";
import { noteStoredConditionals } from "../triggers/storedConditionalHooks.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";
import { shuffleInPlace } from "../rng.js";
import { recomputeRunnerMaxHandSize } from "../continuous/handSize.js";
import { unhostCard } from "./host.js";
import { runnerSeesAccessedCard } from "../visibility/seatVisibility.js";
import { moveCard, zoneIdForDiscardPile } from "../zones.js";

export type TrashBy = "corp" | "runner";

/** Why the card is trashed. Only `checkpoint` changes the procedure. */
export type TrashCause =
  "ability" | "cost" | "access" | "damage" | "rule" | "checkpoint";

/** "Trash all ...": which of the Runner's cards an instruction trashes. */
export interface RunnerCardSet {
  /** Installed cards that fit any of these. */
  installed: {
    type: CardType;
    /** With at least one of these subtypes. */
    withAnySubtype?: string[];
    /** Without this subtype. */
    withoutSubtype?: string;
  }[];
  /** Every card in the grip as well. */
  grip?: boolean;
}

export interface TrashOptions {
  /**
   * The player who carries out the trash (CR 1.14.5): the controller of the
   * ability (`controllerOf`), unless its text names the other player
   * (CR 1.14.5a). Every caller says it. `null`: no player carries it out, so
   * no "the Runner trashes" condition is met, as for a checkpoint trash
   * whose rule names no one (CR 10.3.1d, 3.9.3c).
   */
  by: TrashBy | null;
  cause?: TrashCause;
  /**
   * A Corp card's face in Archives when the procedure sets it, not the
   * Runner's view: the install-time trash keeps the installed face (CR 8.5.7),
   * and sabotage trashes facedown (CR 10.12.2a). Omitted: CR 4.4.6b.
   */
  faceup?: boolean;
  /**
   * One card of a set trashed simultaneously, whose caller marks the
   * "whenever the Runner trashes" triggers for the whole set: one instance
   * per card for Hostile Infrastructure, one for Warroid Tracker
   * (CR 9.12.2a, 9.1.8g). The card's own trash triggers still fire here.
   */
  simultaneousSet?: boolean;
  /**
   * `false` when the text says the trash "cannot be prevented": no trash
   * interrupt window opens.
   */
  preventable?: boolean;
  /** For `cause: "checkpoint"`: the checkpoint step, for the log. */
  cite?: RuleCite;
  /** For `cause: "checkpoint"`: appended to the log line (" for uniqueness"). */
  why?: string;
}

/**
 * The controller of the ability whose source is `sourceId`, who carries out
 * its trashes unless its text names the other player (CR 1.14.5).
 */
export function controllerOf(
  state: GameState,
  sourceId: string,
): TrashBy | null {
  return state.cards[sourceId]?.side ?? null;
}

/**
 * Who carries out a trash that the ability of `sourceId` makes of `cardId`
 * (CR 1.14.5): the ability's controller, unless its text names the other
 * player (CR 1.14.5a). A Corp card whose text says "the Runner trashes" one
 * of the Runner's cards (Burke Bugs, It's a Trap!, Lab Dog, Kala Ghoda Real
 * TV, Mlinzi) names the Runner, so "the first time you trash" abilities
 * count it (Reaver). The text is read from the source's subroutines and
 * ability labels until the card data names the player on the kind.
 */
export function whoTrashes(
  state: GameState,
  sourceId: string,
  cardId: string,
): TrashBy | null {
  const controller = controllerOf(state, sourceId);
  if (controller !== "corp" || state.cards[cardId]?.side !== "runner") {
    return controller;
  }
  return namesRunnerAsTrasher(state.cards[sourceId]) ? "runner" : "corp";
}

// "The Runner trashes" (Burke Bugs) and "The Runner must trash"
// (Bloodletter) name the Runner as the player who trashes.
const RUNNER_TRASHES = /\bthe runner (?:trashes|must trash)\b/i;

function namesRunnerAsTrasher(source: CardInstance | undefined): boolean {
  if (!source) return false;
  return (
    (source.subroutines ?? []).some((sub) =>
      RUNNER_TRASHES.test(sub.text ?? ""),
    ) ||
    (source.abilities ?? []).some((ab) => RUNNER_TRASHES.test(ab.label ?? ""))
  );
}

/** Trash `cardId` (CR 1.19.1). See the module comment. */
export function trashCard(
  state: GameState,
  cardId: string,
  options: TrashOptions,
): void {
  const card = state.cards[cardId];
  if (!card) return;
  if (options.cause === "checkpoint") {
    trashByCheckpoint(
      state,
      card,
      options.cite ?? CR.checkpointHostedOnUninstalled,
      options.why ?? "",
      options.by ?? null,
    );
    return;
  }
  if (card.side === "runner") {
    trashRunnerCard(
      state,
      card,
      options.cause === "cost" || options.preventable === false,
      options.by ?? null,
      options.cause ?? null,
    );
  } else {
    trashCorpCard(
      state,
      card,
      options.by ?? null,
      options.faceup,
      options.simultaneousSet ?? false,
      options.cause ?? null,
    );
  }
}

/**
 * Jarogniew Mercs: "The Corp cannot trash this resource while there is
 * another resource installed" (CR 1.2.2).
 */
function corpCannotTrash(
  state: GameState,
  cardId: string,
  by: TrashBy | null,
): boolean {
  return (
    by === "corp" &&
    state.runner.installed.includes(cardId) &&
    resourceShieldedByAnother(state, cardId)
  );
}

/** The same, and the log says so when the card is left out. */
function cardStaysInPlay(
  state: GameState,
  cardId: string,
  by: TrashBy | null,
): boolean {
  if (!corpCannotTrash(state, cardId, by)) return false;
  log(
    state,
    `${state.cards[cardId]!.title} cannot be trashed by the Corp while another resource is installed (CR ${CR.cannotPrecedence.number}).`,
  );
  return true;
}

/**
 * Trash `ids` as one set: cards trashed together by one instruction are
 * trashed simultaneously (CR 9.12.2a), so Skorpios Defense Systems sees the
 * Runner cards among them as one set and Buffer Drive one batch (CR 9.1.8b,
 * 10.4.3). Each card still goes through `trashCard` with `options`; one that
 * cannot be trashed is known before any of the others leaves. While an
 * interrupt can prevent the trash of one of them, none leaves: the window is
 * on the whole instruction (CR 9.9.4), and `goOnTrashingTogether`
 * trashes them once it closes. Returns the ids that left their zone.
 */
export function trashCardsTogether(
  state: GameState,
  ids: readonly string[],
  options: TrashOptions,
  all?: RunnerCardSet,
): string[] {
  const trashed: string[] = [];
  const trashable = ids.filter(
    (id) => !cardStaysInPlay(state, id, options.by ?? null),
  );
  if (openTrashPreventForSet(state, trashable, options, all)) return trashed;
  beginGripOrStackTrashBatch(state);
  for (const id of trashable) {
    const card = state.cards[id];
    if (!card) continue;
    const before = card.zone;
    trashCard(state, id, options);
    if (card.zone !== before) trashed.push(id);
  }
  endGripOrStackTrashBatch(state);
  return trashed;
}

/** The Runner's cards `set` describes now. */
function cardsInSet(state: GameState, set: RunnerCardSet): string[] {
  const installed = state.runner.installed.filter((id) => {
    // A facedown card has no card type or subtypes (CR 8.1.4a).
    const card = withCharacteristics(state, id);
    // Stryker disable next-line ArrayDeclaration: equivalent: the card or list is always there; the fallback only satisfies the type
    const subtypes = (card?.subtypes ?? []).map((s) => s.toLowerCase());
    return set.installed.some(
      ({ type, withAnySubtype, withoutSubtype }) =>
        card?.type === type &&
        (!withAnySubtype ||
          withAnySubtype.some((s) => subtypes.includes(s.toLowerCase()))) &&
        (!withoutSubtype || !subtypes.includes(withoutSubtype)),
    );
  });
  return set.grip ? [...installed, ...state.runner.hand] : installed;
}

/**
 * Trash all of the Runner's cards `set` describes, as one set
 * (CR 9.12.2a). A card that comes to fit while the interrupt window is open
 * is trashed too (CR 9.9.2).
 */
export function trashAllTogether(
  state: GameState,
  set: RunnerCardSet,
  options: TrashOptions,
): string[] {
  return trashCardsTogether(state, cardsInSet(state, set), options, set);
}

/**
 * The installed cards that the open instruction is about to trash together,
 * for the view: chosen targets are announced (CR 1.15.2a), and which installed
 * cards "all" means is open to everyone (CR 10.2.3a). Cards in the grip are
 * left out (CR 10.2.2a).
 */
export function installedCardsTrashedTogether(state: GameState): string[] {
  const set = state.trashingTogether;
  if (!set) return [];
  return [...set.going, ...set.undecided, ...newCardsOfSet(state, set)]
    .filter(
      ({ id, zone }) =>
        // Stryker disable next-line OptionalChaining: equivalent: the card is always there; the fallback only satisfies the type
        zone === "runner:installed" && state.cards[id]?.zone === zone,
    )
    .map(({ id }) => id);
}

/** Cards that have come to fit an "all" set since its window opened (CR 9.9.2). */
function newCardsOfSet(
  state: GameState,
  set: NonNullable<GameState["trashingTogether"]>,
): { id: string; zone: string }[] {
  // Stryker disable next-line ArrayDeclaration: equivalent: an entry that names no card is left out when the set is trashed
  if (!set.all) return [];
  const known = new Set([
    ...set.kept,
    ...[...set.undecided, ...set.going].map(({ id }) => id),
  ]);
  return cardsInSet(state, set.all)
    .filter((id) => !known.has(id) && !corpCannotTrash(state, id, set.by))
    .map((id) => ({ id, zone: state.cards[id]!.zone }));
}

/** Open the interrupt window on a set, if an ability can prevent part of it. */
function openTrashPreventForSet(
  state: GameState,
  ids: readonly string[],
  options: TrashOptions,
  all: RunnerCardSet | undefined,
): boolean {
  // Stryker disable next-line BooleanLiteral,ConditionalExpression,LogicalOperator: survivor: no card trashes a second set while the window on one is open
  if (state.pendingTrashPrevent || state.trashingTogether) return false;
  state.trashingTogether = {
    undecided: ids.flatMap((id) => {
      // Stryker disable next-line OptionalChaining: equivalent: the card or list is always there; the fallback only satisfies the type
      const zone = state.cards[id]?.zone;
      // Stryker disable next-line ArrayDeclaration,ConditionalExpression: equivalent: every card of the set has a zone; the empty list only satisfies the type
      return zone === undefined ? [] : [{ id, zone }];
    }),
    // Stryker disable next-line ArrayDeclaration: equivalent: an entry that names no card is left out when the set is trashed
    going: [],
    // Stryker disable next-line ArrayDeclaration: equivalent: an entry that names no card keeps nothing out of the set
    kept: [],
    ...(all ? { all } : {}),
    by: options.by ?? null,
    ...(options.cause ? { cause: options.cause } : {}),
  };
  if (openTrashPreventForNextOfSet(state, state.trashingTogether)) return true;
  delete state.trashingTogether;
  return false;
}

/** Ask about the next card of the set whose trash an ability can prevent. */
function openTrashPreventForNextOfSet(
  state: GameState,
  set: NonNullable<GameState["trashingTogether"]>,
): boolean {
  for (let next = set.undecided.shift(); next; next = set.undecided.shift()) {
    // Fall Guy may have paid its own trash as a cost in this window.
    // Stryker disable next-line ConditionalExpression,OptionalChaining: equivalent: a card that is no longer installed opens no window, and `goOnTrashingTogether` leaves it out of the trash
    if (state.cards[next.id]?.zone !== next.zone) continue;
    if (maybeOpenTrashPrevent(state, next.id, set.by, set.cause ?? null)) {
      set.kept.push(next.id);
      return true;
    }
    set.going.push(next);
  }
  return false;
}

/**
 * The Runner has decided on one card of a set trashed together: go on to the
 * next one an ability can save, then trash the rest as one set (CR 9.12.2a).
 */
export function goOnTrashingTogether(state: GameState): void {
  const set = state.trashingTogether;
  if (!set || state.pendingTrashPrevent) return;
  set.undecided.push(...newCardsOfSet(state, set));
  if (openTrashPreventForNextOfSet(state, set)) return;
  delete state.trashingTogether;
  const ids = set.going
    .filter(({ id, zone }) => state.cards[id]!.zone === zone)
    .map(({ id }) => id);
  state.suppressTrashPrevent = true;
  try {
    trashCardsTogether(state, ids, { by: set.by, cause: set.cause });
  } finally {
    state.suppressTrashPrevent = false;
  }
}

/**
 * The trash goes ahead: nothing prevented or refused it, so it occurs
 * (CR 1.19.1, 8.2.2a, 9.9.5b). Where the card goes is recorded by the move
 * that follows.
 */
function recordTrash(
  state: GameState,
  cardId: string,
  by: TrashBy | null,
  cause: TrashCause | null,
): void {
  recordEvent(state, { kind: "trash_card", card: cardId, by, cause });
}

/**
 * Discard `cardId` (CR 1.19.3, 4.4.1): it goes to its owner's discard pile,
 * with no trash prevention and no trash triggers. A Corp card is faceup in
 * Archives only if the Runner could see it (CR 4.4.6b).
 */
export function discardCard(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  if (!card) return;
  const faceup =
    card.side === "runner" ? true : visibleToRunnerBeforeMove(state, card);
  recordEvent(state, { kind: "discard_card", card: cardId });
  // Leave the zone while still hosted, so ice hosted on a card ends
  // its approach or encounter (CR 6.2.7a, 6.2.7c); then the host link.
  removeCardFromCurrentZone(state, cardId);
  unhostCard(state, cardId);
  endEffectsOnPreviousObject(state, cardId);
  placeInDiscardPile(state, card, faceup);
}

/**
 * Put a card that has already left its zone into its owner's discard pile,
 * with the face the caller decided (CR 4.4.6b, 4.4.7b).
 * Used by every placement in this module (trash, discard, checkpoint).
 */
function placeInDiscardPile(
  state: GameState,
  card: CardInstance,
  faceup: boolean,
): void {
  moveCard(state, card.id, zoneIdForDiscardPile(card.side));
  card.faceup = faceup;
  markNotRezzed(card);
}

/**
 * The Runner sees a card they are accessing or accessed this breach, a
 * rezzed card, and a faceup card outside HQ and R&D. A card in HQ or R&D is
 * hidden even if it was revealed earlier (CR 1.21.3, 4.4.6b, 7.1.2, 7.3.1a).
 */
export function visibleToRunnerBeforeMove(
  state: GameState,
  card: CardInstance,
): boolean {
  if (runnerSeesAccessedCard(state, card.id)) return true;
  // A card still revealed by the resolving ability, or one the Runner is
  // looking at, is visible to them (CR 1.21.6, 1.21.2).
  if (card.revealing || card.lookedBy === "runner") return true;
  if (card.zone === "corp:hq" || card.zone === "corp:rd") return false;
  return Boolean(card.rezzed) || Boolean(card.faceup);
}

function trashRunnerCard(
  state: GameState,
  card: CardInstance,
  noInterrupt: boolean,
  by: TrashBy | null,
  cause: TrashCause | null,
): void {
  const cardId = card.id;
  const fromZone = card.zone;
  const wasInstalled =
    fromZone === "runner:installed" || state.runner.installed.includes(cardId);
  if (cardStaysInPlay(state, cardId, by)) return;
  if (!noInterrupt && maybeOpenTrashPrevent(state, cardId, by, cause)) {
    return;
  }
  // A card trashed while installed facedown is trashed as a card with no
  // characteristics: it reaches the heap faceup (CR 8.1.4c), but that does
  // not make it "a program" for what its trash meets (CR 8.1.4a; NISEI
  // Uprising Release Notes, Simulchip).
  const hadNoCharacteristics =
    wasInstalled && hasNoCharacteristics(state, cardId);
  recordTrash(state, cardId, by, cause);
  if (wasInstalled) noteRunnerInstalledCardTrashing(state, card, by);
  // Leave the zone while still hosted, so ice hosted on a card ends
  // its approach or encounter (CR 6.2.7a, 6.2.7c); then the host link.
  removeCardFromCurrentZone(state, cardId);
  unhostCard(state, cardId);
  endEffectsOnPreviousObject(state, cardId);
  // CR 9.6.10: still-pending instances for this source die when it leaves
  // play (including turn-begin leftovers on the bag; CR 9.6.5d). Scoped to
  // cardId so other cards' pendings (and later on-trash triggers for this
  // card) are untouched.
  cancelPendingIfSourceInactive(state, (inst) => inst.sourceId !== cardId);
  if (wasInstalled && !hadNoCharacteristics && card.type === "program") {
    trashCardsThatTrashWhenAProgramIs(state);
  }
  // Nanuq-class: uninstall → RFG instead of heap.
  if (wasInstalled && card.rfgOnUninstall) {
    removeFromGame(state, card);
    log(
      state,
      `${card.title} removed from the game on uninstall (CR ${CR.trashing.number}).`,
    );
    fireOnUninstall(state, card);
    return;
  }
  if (wasInstalled && card.onUninstall) fireOnUninstall(state, card);
  if (
    setAsideForSkorpios(
      state,
      card,
      fromZone,
      wasInstalled,
      by,
      hadNoCharacteristics,
    )
  ) {
    return;
  }
  arriveInHeap(state, card, fromZone, wasInstalled, by, hadNoCharacteristics);
}

function arriveInHeap(
  state: GameState,
  card: CardInstance,
  fromZone: string,
  wasInstalled: boolean,
  by: TrashBy | null,
  hadNoCharacteristics: boolean,
): void {
  placeInDiscardPile(state, card, true);
  noteRunnerCardTrashedToHeap(
    state,
    card,
    fromZone,
    wasInstalled,
    by,
    hadNoCharacteristics,
  );
}

function removeFromGame(state: GameState, card: CardInstance): void {
  recordEvent(state, { kind: "remove_card_from_game", card: card.id });
  moveCard(state, card.id, "removed-from-game");
  card.faceup = true;
}

/**
 * Skorpios's choice for the set-aside cards: the one it names is removed from
 * the game, the rest reach the heap together, still as cards trashed by the
 * damage that trashed them (CR 9.1.8b, 10.4.3). A removed card never reaches
 * the heap, so its heap ability is not active (I've Had Worse, 9.1.8b.ex1).
 */
export function resolveSkorpiosTrash(state: GameState, optionId: string): void {
  const pending = state.turn.pendingSkorpiosTrash;
  if (!pending) return;
  state.turn.pendingSkorpiosTrash = undefined;
  const removeId = optionId.startsWith("skorpios-rfg:")
    ? optionId.slice("skorpios-rfg:".length)
    : null;
  const idCard = state.cards[state.corp.identityId];
  const damageType = state.turn.gripTrashDamageType;
  const lethal = state.turn.lethalDamageSkippingTrashTriggers;
  state.turn.gripTrashDamageType = pending.damageType;
  state.turn.lethalDamageSkippingTrashTriggers = pending.lethal;
  beginGripOrStackTrashBatch(state);
  for (const entry of pending.cards) {
    const card = state.cards[entry.cardId];
    if (!card) continue;
    if (card.id === removeId) {
      state.turn.skorpiosRfgUsedThisTurn = true;
      removeFromGame(state, card);
      log(
        state,
        `${idCard?.title ?? "Skorpios"} removes ${card.title} from the game instead of adding it to the heap.`,
      );
      log(
        state,
        `${card.title} is not active (CR ${CR.abilityActiveInZone.number}).`,
      );
      continue;
    }
    arriveInHeap(
      state,
      card,
      entry.fromZone,
      entry.wasInstalled,
      entry.by,
      entry.hadNoCharacteristics,
    );
  }
  endGripOrStackTrashBatch(state);
  state.turn.gripTrashDamageType = damageType;
  state.turn.lethalDamageSkippingTrashTriggers = lethal;
}

/**
 * Cards that trash themselves when an installed program is trashed
 * (`trashSelfWhenInstalledProgramTrashed`). Their own ability trashes them,
 * so the Runner does (CR 1.14.5).
 */
function trashCardsThatTrashWhenAProgramIs(state: GameState): void {
  const before = new Set(state.runner.installed);
  onInstalledProgramTrashed(state, (id) => {
    if (!before.has(id)) return;
    trashCard(state, id, { by: "runner" });
  });
}

function trashCorpCard(
  state: GameState,
  card: CardInstance,
  trashedBy: TrashBy | null,
  faceupOverride: boolean | undefined,
  simultaneousSet: boolean,
  cause: TrashCause | null,
): void {
  const cardId = card.id;
  const wasRezzed = Boolean(card.rezzed);
  const printedRez = card.rezCost ?? null;
  const zoneBefore = card.zone;
  const faceup = faceupOverride ?? visibleToRunnerBeforeMove(state, card);
  const refused = corpTrashRefused(state, cardId, trashedBy);
  if (refused) {
    log(state, refused);
    return;
  }
  recordTrash(state, cardId, trashedBy, cause);
  maybeFireThreatOnTrash(state, cardId, trashedBy);
  // Hellion Beta Test: "the Runner trashed a card while accessing it"
  // (CR 7.1.5: a card the Runner is accessing may be trashed).
  if (state.run?.accessingCardId === cardId) {
    if (trashedBy === "runner") {
      state.turn.runnerTrashedAccessedCardThisTurn = true;
    } else {
      // The Runner accessed it and did not trash it (Ganked!, CR 7.2.4).
      rememberAccessLeft(state, cardId);
    }
  }
  const origin = {
    trashedBy,
    zoneBefore,
    wasRezzed,
    printedRez,
    simultaneousSet,
  };
  // Marilyn Campaign: "When this asset would be trashed, you may shuffle it
  // into R&D instead". The trash pauses while the Corp chooses (CR 9.6.9c).
  // With another choice open the Corp cannot be asked now, so the card
  // goes where the trash sends it, the default the optional replacement
  // would change (CR 9.6.9c).
  if (
    card.mayShuffleIntoRdWhenTrashed &&
    card.rezzed &&
    !abilitiesSuppressed(state, cardId) &&
    !state.pendingChoice &&
    !state.turn.pendingMarilynTrash
  ) {
    removeCardFromCurrentZone(state, cardId);
    unhostCard(state, cardId);
    endEffectsOnPreviousObject(state, cardId);
    // CR 9.6.10: still-pending instances for this source die when it leaves play.
    cancelPendingIfSourceInactive(state, (inst) => inst.sourceId !== cardId);
    moveCard(state, cardId, "corp:set-aside");
    state.turn.pendingMarilynTrash = { cardId, ...origin, faceup };
    openPendingChoose(state, {
      sourceId: cardId,
      chooser: "corp",
      options: [
        {
          id: `marilyn-rd:${cardId}`,
          label: `Shuffle ${card.title} into R&D`,
          effect: NO_EFFECT,
        },
        {
          id: `marilyn-archives:${cardId}`,
          label: `Add ${card.title} to Archives`,
          effect: NO_EFFECT,
        },
      ],
      logLine: `${card.title} would be trashed: the Corp may shuffle it into R&D instead (CR ${CR.optionalPartOfConditional.number}).`,
    });
    return;
  }
  // Director Haas: while trashed and being accessed by the Runner, add to
  // the Runner's score area as an agenda instead of moving to Archives.
  if (card.onTrashWhileAccessed && state.run?.accessingCardId === cardId) {
    noteStoredConditionals(
      state,
      [
        {
          abilityKey: "on-trash-while-accessed",
          sourceId: cardId,
          controller: "corp",
          mandatory: true,
          effectKey: "onTrashWhileAccessed",
          logLine: `${card.title} becomes pending — trashed while accessed.`,
        },
      ],
      { independentOfSource: true },
    );
    if ((state.turn.storedConditionalPending ?? []).length > 0) {
      checkpointAfterInstruction(state, "corp.trash.whileAccessed");
    }
    // Still a trash, so the trash triggers fire (CR 1.19.1).
    noteCorpCardTrashedToArchives(state, cardId, {
      ...origin,
      inArchives: false,
    });
    return;
  }
  // Leave the zone while still hosted, so ice hosted on a card ends
  // its approach or encounter (CR 6.2.7a, 6.2.7c); then the host link.
  removeCardFromCurrentZone(state, cardId);
  unhostCard(state, cardId);
  endEffectsOnPreviousObject(state, cardId);
  // CR 9.6.10: still-pending instances for this source die when it leaves
  // play. Scoped to cardId so later on-trash triggers for this card remain.
  cancelPendingIfSourceInactive(state, (inst) => inst.sourceId !== cardId);
  placeInDiscardPile(state, card, faceup);
  noteCorpCardTrashedToArchives(state, cardId, origin);
}

const NO_EFFECT: Effect = {
  op: "do",
  action: { kind: "gain_credits", side: "corp", amount: 0 },
};

/**
 * The Corp chose where Marilyn Campaign goes. Either way it was trashed, so
 * its trash triggers are met now (printed: "It is still considered
 * trashed"; CR 1.19.1).
 */
export function resolveMarilynTrash(state: GameState, optionId: string): void {
  const pending = state.turn.pendingMarilynTrash;
  if (!pending) return;
  state.turn.pendingMarilynTrash = undefined;
  const card = state.cards[pending.cardId];
  if (!card) return;
  const { faceup, ...origin } = pending;
  returnCountersToBank(state, card);
  if (optionId.startsWith("marilyn-rd:")) {
    moveCard(state, card.id, "corp:rd");
    card.faceup = false;
    markNotRezzed(card);
    shuffleInPlace(state, state.corp.deck);
    log(state, `${card.title} — shuffle into R&D instead of trash.`);
    noteCorpCardTrashedToArchives(state, card.id, {
      ...origin,
      inArchives: false,
    });
    return;
  }
  placeInDiscardPile(state, card, faceup);
  noteCorpCardTrashedToArchives(state, card.id, origin);
}

/**
 * A checkpoint trashes a card (CR 10.3.1d, 10.3.1e, 10.3.1f, 10.3.1g). No
 * player trashes it, so abilities about a player trashing a card are not
 * met, unless the rule names one: the Runner trashes programs over the
 * memory limit (CR 3.9.3c, 1.14.5a). It cannot be prevented (CR 1.13.13). The card's own "when this
 * card is trashed" ability is noted here and marked pending at 10.3.1a of
 * the next checkpoint (CR 10.3.1a, 9.1.8g).
 */
function trashByCheckpoint(
  state: GameState,
  card: CardInstance,
  cite: RuleCite,
  why: string,
  by: TrashBy | null,
): void {
  const id = card.id;
  recordTrash(state, id, by, "checkpoint");
  // CR 4.4.6b: a Corp card the Runner could see goes to Archives faceup.
  // A Runner card is faceup in the heap (CR 4.4.7b, 8.1.4c).
  const faceup =
    card.side === "runner" ||
    Boolean(card.rezzed) ||
    Boolean(card.faceup) ||
    runnerSeesAccessedCard(state, id);
  const wasInstalled = state.runner.installed.includes(id);
  // A facedown installed card is inactive (CR 1.8.4a): its own "when this
  // is trashed" is not met as it leaves play (CR 9.1.8g).
  const wasFacedown = wasInstalled && hasNoCharacteristics(state, id);
  // A facedown program is not "an installed program" (CR 8.1.4a).
  const wasInstalledProgram =
    wasInstalled && withCharacteristics(state, id)?.type === "program";
  const wasInstalledCorp =
    card.side === "corp" && /^server:[^:]+:(root|ice)$/.test(card.zone);
  // Leave the zone while still hosted, so ice hosted on a card ends
  // its approach or encounter (CR 6.2.7a, 6.2.7c); then the host link.
  removeCardFromCurrentZone(state, id);
  unhostCard(state, id);
  endEffectsOnPreviousObject(state, id);
  // CR 9.6.10: pending instances from this source end when it leaves play.
  cancelPendingIfSourceInactive(state, (inst) => inst.sourceId !== id);
  placeInDiscardPile(state, card, faceup);
  state.activeOrder = (state.activeOrder ?? []).filter((x) => x !== id);
  log(state, `${card.title} trashed${why} (CR ${cite.number}).`);
  if (wasInstalled) {
    recomputeRunnerMaxHandSize(state);
  }
  // The checkpoint trashes it, not a player (CR 10.3.1), so a Corp "when the Runner
  // trashes this" trigger is not met (CR 1.14.5a); a Runner card's "when
  // this is trashed" is.
  if (card.onTrash && card.side === "runner" && !wasFacedown) {
    noteStoredConditional(state, {
      cardId: id,
      abilityKey: "on-trash",
      effectKey: "onTrash",
      controller: card.side,
      mandatory: true,
      logLine: `${card.title} becomes pending — trashed.`,
      independentOfSource: true,
    });
    state.turn.checkpointTrashNoted = true;
  }
  noteOtherCardsTrashTriggers(
    state,
    card,
    wasInstalledProgram,
    wasInstalledCorp,
  );
}

/**
 * A card a checkpoint trashes still meets other cards' trash triggers that
 * do not name who trashes it: Q-Coherence Chip ("When an installed program
 * is trashed, trash this hardware") and Gravedigger ("Whenever an installed
 * Corp card is trashed, place 1 virus counter"). They become pending at the
 * next checkpoint (CR 10.3.1a) and resolve in its reaction window.
 */
function noteOtherCardsTrashTriggers(
  state: GameState,
  trashed: CardInstance,
  installedProgram: boolean,
  installedCorp: boolean,
): void {
  if (!installedProgram && !installedCorp) return;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card) continue;
    if (installedProgram && card.trashSelfWhenInstalledProgramTrashed) {
      noteInlineConditional(state, {
        cardId: id,
        abilityKey: "on-installed-program-trashed",
        controller: "runner",
        mandatory: true,
        effect: { op: "do", action: { kind: "trash_self" } },
        logLine: `${card.title} becomes pending — ${trashed.title} was trashed.`,
      });
      state.turn.checkpointTrashNoted = true;
    }
    if (installedCorp && card.placeVirusCounterWhenInstalledCorpCardTrashed) {
      noteInlineConditional(state, {
        cardId: id,
        abilityKey: `on-installed-corp-card-trashed:${trashed.id}`,
        controller: "runner",
        mandatory: true,
        effect: { op: "do", action: { kind: "add_virus_counter", amount: 1 } },
        logLine: `${card.title} becomes pending — an installed Corp card was trashed.`,
      });
      state.turn.checkpointTrashNoted = true;
    }
  }
}
