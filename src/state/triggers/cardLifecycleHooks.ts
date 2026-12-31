/**
 * Card lifecycle conditionals (install / rez / play / access / forfeit /
 * break-subroutine) marked onto the pending bag (CR 9.6.2).
 */
import { noteOutOfFactionRezOrPlay } from "./outOfFactionHooks.js";
import { whenScoredEffect } from "../turnAndActions/whenScored.js";
import { playEffectFromCard } from "../../effects/abilityRecord.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import type { GameState } from "../types/game.js";
import {
  fireCardConditional,
  resumePendingStoredConditionals,
  type StoredConditionalMark,
} from "./storedTriggers.js";
import {
  noteStoredConditional,
  noteStoredConditionals,
} from "./storedConditionalHooks.js";
import {
  checkpointAfterInstruction,
  occurCheckpoint,
} from "../../legality/checkpoints.js";
import { log } from "../setupAndEnd/createGame.js";
import { CR } from "../../timing/labels.js";

function noteAndCheckpointStored(
  state: GameState,
  items: StoredConditionalMark[],
  openedBy: string,
): boolean {
  noteStoredConditionals(state, items);
  if ((state.turn.storedConditionalPending ?? []).length === 0) return false;
  checkpointAfterInstruction(state, openedBy);
  return Boolean(
    state.pendingChoice ||
    state.pendingTags ||
    state.pendingDamage ||
    state.psi ||
    state.trace ||
    state.done,
  );
}

/** Fire a card's onInstall when present. */
export function fireOnInstall(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card?.onInstall) return false;
  return fireCardConditional(
    state,
    cardId,
    "onInstall",
    "on-install",
    `${card.title} becomes pending — installed.`,
  );
}

/** Fire a card's onRez when present. */
export function fireOnRez(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card?.onRez) return false;
  return fireCardConditional(
    state,
    cardId,
    "onRez",
    "on-rez",
    `${card.title} becomes pending — rezzed.`,
  );
}

/**
 * Note a card's play ability for the CR 8.6.7e play checkpoint (CR 9.3.7d /
 * 10.3.1a). Caller must open that checkpoint next; on-play marks there and
 * resolves at 8.6.7f (see resolveNotedPlayAbilities / play.ts).
 * The play record is the source. Resume reads effectKey "onPlay" through
 * playEffectFromCard.
 */
export function fireOnPlay(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card) return false;
  const effect = playEffectFromCard(card);
  if (!effect) return false;
  // Play abilities may resolve after the card is trashed (8.6.7g) or from
  // effect-path shortcuts that archive first — keep the mark (CR 9.6.13c).
  noteStoredConditional(state, {
    cardId,
    abilityKey: "on-play",
    effectKey: "onPlay",
    controller: card.side === "corp" ? "corp" : "runner",
    mandatory: true,
    logLine: `${card.title} becomes pending — played.`,
    independentOfSource: true,
  });
  return true;
}

/**
 * CR 8.6.7d: conditions related to playing an operation are met. Counts
 * every operation played, whether by the basic action or by an ability
 * (Nebula Talent Management), and notes a double (Synchrocyclotron's "the
 * first double operation you play each turn"). An event played by an ability
 * is not counted. This is not the Corp's action count: only the basic action
 * is "Play 1 operation from HQ" (CR 5.2.5b, 5.2.6e).
 */
export function noteCorpOperationPlayed(
  state: GameState,
  cardId: string,
): void {
  const card = state.cards[cardId]!;
  if (card.type !== "operation") return;
  state.turn.corpOperationsPlayedThisTurn =
    (state.turn.corpOperationsPlayedThisTurn ?? 0) + 1;
  if (card.subtypes?.includes("double")) {
    state.turn.doubleOperationPlayedThisTurn = true;
  }
  noteOutOfFactionRezOrPlay(state, cardId);
}

/**
 * Nested / effect-path plays (e.g. Accelerated Diagnostics): note onPlay,
 * open the 8.6.7e play checkpoint, then resolve at 8.6.7f.
 */
export function noteCheckpointAndResolvePlay(
  state: GameState,
  cardId: string,
  openedBy: string,
): boolean {
  // A card with a play cost of X played by an effect: never reuse the X
  // an earlier play left this turn, since X is chosen for each play
  // (CR 8.6.2a). Known gap: the effect play kinds do not offer the X choice
  // the CR gives the player when the cost is paid (CR 1.16.2c, 1.16.4b), so
  // X is 0 here until they do.
  if (state.cards[cardId]?.playCostX) {
    state.turn.lastPlayCostX = 0;
    log(
      state,
      `X is 0: an effect play does not yet offer the choice of X (CR ${CR.playCostX.number}).`,
    );
  }
  noteCorpOperationPlayed(state, cardId);
  const noted = fireOnPlay(state, cardId);
  occurCheckpoint(
    state,
    "play",
    "Play checkpoint",
    [CR.playCheckpoint, CR.playPause],
    openedBy,
  );
  const card = state.cards[cardId];
  if (card) {
    log(
      state,
      `Resolve play abilities of ${card.title} (CR ${CR.playAbilities.number}).`,
    );
  }
  resumePendingStoredConditionals(state);
  return noted;
}

/** Fire a card's onAccess when present (caller applies skip guards). */
export function fireOnAccess(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card?.onAccess) return false;
  return fireCardConditional(
    state,
    cardId,
    "onAccess",
    "on-access",
    `${card.title} becomes pending — accessed.`,
  );
}

/** Fire a card's onForfeit when present. */
export function fireOnForfeit(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card?.onForfeit) return false;
  return fireCardConditional(
    state,
    cardId,
    "onForfeit",
    "on-forfeit",
    `${card.title} becomes pending — forfeited.`,
  );
}

/** e3 Feedback Implants / Snowball: installed Runner onBreakSubroutine. */
export function fireOnBreakSubroutineTriggers(state: GameState): boolean {
  const items: StoredConditionalMark[] = [];
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onBreakSubroutine) continue;
    items.push({
      abilityKey: "on-break-subroutine",
      sourceId: id,
      controller: "runner",
      mandatory: true,
      effectKey: "onBreakSubroutine",
      logLine: `${card.title} becomes pending — subroutine broken.`,
    });
  }
  return noteAndCheckpointStored(state, items, "lifecycle.breakSubroutine");
}

/** Fire a card's onSteal when present. */
export function fireOnSteal(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card?.onSteal) return false;
  return fireCardConditional(
    state,
    cardId,
    "onSteal",
    "on-steal",
    `${card.title} becomes pending — stolen.`,
  );
}

/** Fire a card's onFullyBreak when present. */
export function fireOnFullyBreak(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card?.onFullyBreak) return false;
  return fireCardConditional(
    state,
    cardId,
    "onFullyBreak",
    "on-fully-break",
    `${card.title} becomes pending — ice fully broken.`,
  );
}

/**
 * Whether this is the first full break this turn by a program that counts its
 * own ("the first time each turn this program fully breaks a piece of ice":
 * Orca, Abaasy). Marks it as having happened.
 */
export function firstFullBreakThisTurnBy(
  state: GameState,
  breakerId: string | null,
): boolean {
  if (
    // Stryker disable next-line ConditionalExpression,LogicalOperator: equivalent: noteRunnerFullyBreak asks again for the breaker and its own ability
    !breakerId ||
    // Stryker disable next-line OptionalChaining: equivalent: the breaker id is a card in state.cards
    !state.cards[breakerId]?.onFullyBreakOncePerTurn ||
    state.turn.onFullyBreakFiredIds.includes(breakerId)
  ) {
    return false;
  }
  state.turn.onFullyBreakFiredIds.push(breakerId);
  return true;
}

/**
 * A piece of ice was fully broken (CR 6.5.7a). An icebreaker's own trigger
 * reads "whenever this program fully breaks", so it fires only for the
 * breaker; a non-icebreaker's reads "whenever you fully break" (Takobi), so it
 * fires on every full break. A facedown card's abilities are off (CR 8.1.4a).
 * `breakerId` is null when no one card broke every subroutine (CR 6.5.7b).
 *
 * This only marks the triggers. The caller runs the rest of the break's
 * hooks, whose triggers meet their condition at the same moment, and then
 * {@link checkpointStoredConditionals}, so all of them wait together and an
 * optional one (Takobi) cannot cut the others off (CR 9.6.2).
 */
export function noteRunnerFullyBreak(
  state: GameState,
  breakerId: string | null,
  opts: {
    /**
     * Also mark the breaker's "the first time each turn this program fully
     * breaks" trigger (Bukhgalter): it meets its condition at the same moment,
     * so it waits beside the others (CR 9.6.2).
     */
    firstFullBreakThisTurn?: boolean;
    /**
     * Also mark the broken ice's own "whenever the Runner fully breaks this
     * ice" trigger (Lethe), which meets its condition at the same moment.
     */
    iceId?: string;
  } = {},
): void {
  const items: StoredConditionalMark[] = [];
  const ice = opts.iceId ? state.cards[opts.iceId] : undefined;
  if (
    opts.iceId &&
    // Stryker disable next-line OptionalChaining: ice is a card in state.cards whenever opts.iceId is set
    ice?.onFullyBreak &&
    !abilitiesSuppressed(state, opts.iceId)
  ) {
    items.push({
      abilityKey: "on-fully-break",
      sourceId: opts.iceId,
      controller: "corp",
      mandatory: true,
      effectKey: "onFullyBreak",
      // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
      logLine: `${ice.title} becomes pending — ice fully broken.`,
    });
  }
  const breaker = breakerId ? state.cards[breakerId] : undefined;
  if (
    breakerId &&
    opts.firstFullBreakThisTurn &&
    // Stryker disable next-line OptionalChaining: the breaker id is a card in state.cards
    breaker?.onFullyBreakOncePerTurn &&
    !abilitiesSuppressed(state, breakerId)
  ) {
    items.push({
      abilityKey: "on-fully-break-once-per-turn",
      sourceId: breakerId,
      controller: "runner",
      mandatory: true,
      effectKey: "onFullyBreakOncePerTurn",
      // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
      logLine: `${breaker.title} becomes pending — ice fully broken (once per turn).`,
    });
  }
  // Stryker disable next-line MethodExpression,ConditionalExpression: equivalent: a second mark for the breaker is the same mark, and noteStoredConditionals keeps one
  const others = state.runner.installed.filter((id) => id !== breakerId);
  for (const id of breakerId ? [breakerId, ...others] : others) {
    const card = state.cards[id];
    // Stryker disable next-line OptionalChaining: every id in runner.installed is a card in state.cards, and so is the breaker id
    if (!card?.onFullyBreak || abilitiesSuppressed(state, id)) continue;
    // Stryker disable next-line ArrayDeclaration: equivalent: a card with no subtypes is no icebreaker either way
    if (id !== breakerId && (card.subtypes ?? []).includes("icebreaker")) {
      continue;
    }
    items.push({
      abilityKey: "on-fully-break",
      sourceId: id,
      controller: "runner",
      mandatory: true,
      effectKey: "onFullyBreak",
      // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
      logLine: `${card.title} becomes pending — ice fully broken.`,
    });
  }
  // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: noting no marks changes nothing
  if (items.length > 0) noteStoredConditionals(state, items);
}

/**
 * Run the checkpoint for triggers already marked (CR 9.6.2), if any wait.
 * True when a choice or other prompt opened.
 */
// Stryker disable BlockStatement: equivalent at its two call sites while the Runner holds priority: without it, the checkpoint before priority in nestPriorityAfterAbility (CR 9.2.4e) or the effect evaluator's checkpoint after the instruction (CR 9.1.2) offers the same waiting triggers (state compared identical)
export function checkpointStoredConditionals(
  state: GameState,
  openedBy: string,
): boolean {
  return noteAndCheckpointStored(state, [], openedBy);
}
// Stryker restore BlockStatement

/** Fire a card's onEncounterEnd when present. */
export function fireOnEncounterEnd(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card?.onEncounterEnd) return false;
  return fireCardConditional(
    state,
    cardId,
    "onEncounterEnd",
    "on-encounter-end",
    `${card.title} becomes pending — encounter ends.`,
  );
}

/** Fire a card's onScore when present. */
export function fireOnScore(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card || !whenScoredEffect(card)) return false;
  return fireCardConditional(
    state,
    cardId,
    "onScore",
    "on-score",
    `${card.title} becomes pending — scored.`,
  );
}

/** Fire a card's onMovedToServerRoot when present. */
export function fireOnMovedToServerRoot(
  state: GameState,
  cardId: string,
): boolean {
  const card = state.cards[cardId];
  if (!card?.onMovedToServerRoot) return false;
  return fireCardConditional(
    state,
    cardId,
    "onMovedToServerRoot",
    "on-moved-to-server-root",
    `${card.title} becomes pending — moved to a server root.`,
  );
}

/** Mystic Maemi / Freedom Through Equality / Divested Trust after a steal. */
export function fireAfterAgendaStolenHooks(
  state: GameState,
  stolenId: string,
): boolean {
  const items: StoredConditionalMark[] = [];
  for (const id of [...state.runner.installed]) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onStealAgenda) continue;
    items.push({
      abilityKey: "on-steal-agenda",
      sourceId: id,
      controller: "runner",
      mandatory: true,
      effectKey: "onStealAgenda",
      logLine: `${card.title} becomes pending — agenda stolen.`,
    });
  }
  for (const card of Object.values(state.cards)) {
    if (abilitiesSuppressed(state, card.id)) continue;
    if (card.zone !== "runner:play-area" || !card.onStealAgenda) continue;
    items.push({
      abilityKey: "on-steal-agenda",
      sourceId: card.id,
      controller: "runner",
      mandatory: true,
      effectKey: "onStealAgenda",
      logLine: `${card.title} becomes pending — agenda stolen.`,
    });
  }
  const corpId = state.cards[state.corp.identityId];
  if (corpId?.onAgendaStolen) {
    items.push({
      abilityKey: "on-agenda-stolen",
      sourceId: corpId.id,
      controller: "corp",
      mandatory: true,
      effectKey: "onAgendaStolen",
      logLine: `${corpId.title} becomes pending — agenda stolen.`,
    });
  }
  for (const id of [...state.corp.scoreArea]) {
    if (abilitiesSuppressed(state, id)) continue;
    if (id === stolenId) continue;
    const card = state.cards[id];
    if (!card?.onOtherAgendaStolen) continue;
    items.push({
      abilityKey: "on-other-agenda-stolen",
      sourceId: id,
      controller: "corp",
      mandatory: true,
      effectKey: "onOtherAgendaStolen",
      logLine: `${card.title} becomes pending — other agenda stolen.`,
    });
  }
  return noteAndCheckpointStored(state, items, "lifecycle.afterAgendaStolen");
}
