/**
 * Current operations/events (CR 3.5.1b): linger in play-area until replaced or
 * agenda stolen/scored per card flags.
 */
import { fx } from "../../effects/ir/fx.js";
import { noteInlineConditional } from "../triggers/inlineConditionalHooks.js";
import { badPublicityConsidered } from "../keywordsAndCredits/badPublicity.js";
import { abilitiesSuppressed } from "./abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import type { CostSpec } from "../types/abilities.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import { CR } from "../../timing/labels.js";
import {
  enterLingeringPlayArea,
  leaveLingeringPlayAreaBag,
  lingeringPlayAreaIds,
} from "../zones.js";
import { trashCard } from "../hostingAndTrash/trash.js";
import { firstClickMustIsActive } from "../turnAndActions/firstClickMust.js";

export function isCurrentCard(card: CardInstance | undefined): boolean {
  return Boolean(card?.lingerAsCurrent || card?.subtypes?.includes("current"));
}

function inLingeringPlayArea(card: CardInstance | undefined): boolean {
  return card?.zone === "corp:play-area" || card?.zone === "runner:play-area";
}

export function activeCorpCurrentIds(state: GameState): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of lingeringPlayAreaIds(state, "corp")) {
    if (!isCurrentCard(state.cards[id])) continue;
    out.push(id);
    seen.add(id);
  }
  for (const card of Object.values(state.cards)) {
    if (seen.has(card.id)) continue;
    if (card.zone === "corp:play-area" && isCurrentCard(card))
      out.push(card.id);
  }
  return out;
}

export function activeRunnerCurrentIds(state: GameState): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of lingeringPlayAreaIds(state, "runner")) {
    if (!isCurrentCard(state.cards[id])) continue;
    out.push(id);
    seen.add(id);
  }
  for (const card of Object.values(state.cards)) {
    if (seen.has(card.id)) continue;
    if (card.zone === "runner:play-area" && isCurrentCard(card))
      out.push(card.id);
  }
  return out;
}

export function allIceStrengthBonusFromCurrents(state: GameState): number {
  let bonus = 0;
  for (const id of activeCorpCurrentIds(state)) {
    if (abilitiesSuppressed(state, id)) continue;
    bonus += state.cards[id]?.allIceStrengthBonus ?? 0;
  }
  return bonus;
}

/**
 * Targeted Marketing (CR 3.5.1b current): "Gain 10 credits whenever the
 * Runner plays or installs a copy of that card." Called when the Runner
 * plays an event or installs a card; each active Targeted Marketing whose
 * named card matches is pending at the next checkpoint. A current the Runner
 * plays trashes it at that checkpoint, before it resolves (CR 3.5.1b, 9.6.10).
 */
export function noteTargetedMarketing(
  state: GameState,
  cardId: string,
  how: "plays" | "installs",
): void {
  const played = state.cards[cardId];
  if (!played?.defId) return;
  for (const id of activeCorpCurrentIds(state)) {
    const current = state.cards[id];
    if (!current?.targetedMarketing) continue;
    if (!current.namedCardDefId || current.namedCardDefId !== played.defId) {
      continue;
    }
    noteInlineConditional(state, {
      cardId: id,
      // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and two copies never meet it at one checkpoint
      abilityKey: `named-card-played-or-installed:${cardId}`,
      controller: "corp",
      mandatory: true,
      // Stryker disable next-line StringLiteral: equivalent: with no side, the card's own side gains, and it is the Corp's
      effect: fx.gainCredits("corp", 10),
      // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
      logLine: `${current.title} becomes pending — the Runner ${how} ${played.title}.`,
    });
  }
}

/**
 * Enhanced Login Protocol: "As an additional cost to take the basic action
 * to run a server for the first time each turn, the Runner must spend
 * [click]." Only basic-action runs count: a run event made first does not
 * use it up (CR 1.2.1).
 */
export function enhancedLoginProtocolClick(state: GameState): boolean {
  if (state.turn.runnerTookBasicRunActionThisTurn) return false;
  return activeCorpCurrentIds(state).some(
    (id) => state.cards[id]?.title === "Enhanced Login Protocol",
  );
}

function sumRunnerFirstRunAdditionalCost(state: GameState): number {
  let n = 0;
  for (const id of activeCorpCurrentIds(state)) {
    const card = state.cards[id];
    if (card?.title === "Enhanced Login Protocol") continue;
    n += card?.runnerFirstRunEachTurnAdditionalCost ?? 0;
  }
  return n;
}

/** The additional costs of the basic action to run, any server (CR 1.16.10). */
export interface BasicRunAdditionalCost {
  /** Enhanced Login Protocol's [click]. */
  clicks: number;
  /** What the first run this turn costs. */
  credits: number;
}

export function basicRunAdditionalCost(
  state: GameState,
): BasicRunAdditionalCost {
  return {
    clicks: enhancedLoginProtocolClick(state) ? 1 : 0,
    credits: firstRunCredits(state),
  };
}

/**
 * True while a "first click must" ability asks for a run that has an
 * additional cost. The ability cannot force that cost, so the Runner is
 * asked whether they pay it, even when they cannot (CR 9.12.3e, 1.16.10a).
 */
export function basicRunCostIsAsked(state: GameState): boolean {
  const { clicks, credits } = basicRunAdditionalCost(state);
  return (
    clicks + credits > 0 &&
    firstClickMustIsActive(state) &&
    !state.turn.payingFirstRunAdditionalCost
  );
}

/**
 * What the basic action to run costs now, the cost to run a certain server
 * aside: its click and its additional costs (CR 5.2.7f, 1.16.10). While the
 * Runner is still to be asked about the additional costs, only the click.
 */
export function basicRunCost(state: GameState): CostSpec {
  if (basicRunCostIsAsked(state)) return { clicks: 1, credits: 0 };
  const { clicks, credits } = basicRunAdditionalCost(state);
  return { clicks: 1 + clicks, credits };
}

/** Credits the Runner pays for the first run this turn, 0 after it. */
function firstRunCredits(state: GameState): number {
  return state.turn.runnerMadeRunThisTurn
    ? 0
    : sumRunnerFirstRunAdditionalCost(state);
}

/** Active currents on both sides (a current is in either play area). */
export function allActiveCurrentIds(state: GameState): string[] {
  return [...activeCorpCurrentIds(state), ...activeRunnerCurrentIds(state)];
}

/**
 * Cerebral Static: "The Runner's identity loses its printed abilities."
 * Returns the active currents with that ability. A card that loses an
 * ability ignores it completely (CR 9.1.9, 9.1.9a). The blanking stops when
 * the current is trashed (CR 3.5.1b).
 */
export function currentsBlankingRunnerIdentity(
  state: GameState,
  currents: readonly string[] = allActiveCurrentIds(state),
): string[] {
  return currents.filter(
    (id) => state.cards[id]?.blankRunnerIdentityPrintedAbilities,
  );
}

/**
 * Employee Strike: "The Corp's identity loses its printed abilities."
 * Returns the active currents with that ability (CR 9.1.9, 9.1.9a). The
 * blanking stops when the current is trashed (CR 3.7.1b).
 */
export function currentsBlankingCorpIdentity(
  state: GameState,
  currents: readonly string[] = allActiveCurrentIds(state),
): string[] {
  return currents.filter(
    (id) => state.cards[id]?.blankCorpIdentityPrintedAbilities,
  );
}

export function runnerCannotPlayCurrentEvents(state: GameState): boolean {
  for (const card of Object.values(state.cards)) {
    if (abilitiesSuppressed(state, card.id)) continue;
    if (
      card.zone?.startsWith("server:") &&
      card.rezzed &&
      card.runnerCannotPlayCurrentEvents &&
      !abilitiesSuppressed(state, card.id)
    ) {
      return true;
    }
  }
  for (const server of Object.values(state.servers)) {
    for (const upId of server.root) {
      if (abilitiesSuppressed(state, upId)) continue;
      const up = state.cards[upId];
      if (up?.rezzed && up.runnerCannotPlayCurrentEvents) return true;
    }
  }
  return false;
}

/**
 * Unscheduled Maintenance: "The Corp cannot install more than 1 piece of ice
 * each turn." Returns the lowest cap among active currents, or null when no
 * current limits ice installs. A "cannot" wins over any ability that would
 * allow it (CR 1.2.2).
 */
export function corpMaxIceInstallsPerTurnFromCurrents(
  state: GameState,
): number | null {
  let min: number | null = null;
  for (const id of allActiveCurrentIds(state)) {
    if (abilitiesSuppressed(state, id)) continue;
    const cap = state.cards[id]?.corpMaxIceInstallsPerTurn;
    if (cap == null) continue;
    min = min == null ? cap : Math.min(min, cap);
  }
  return min;
}

/**
 * Itinerant Protesters: "The Corp gets −1 maximum hand size for each bad
 * publicity they have." Returns the change to the Corp's maximum hand size
 * from active currents (CR 5.5.3b: abilities can modify it directly).
 */
export function corpHandSizeFromCurrents(state: GameState): number {
  const bp = badPublicityConsidered(state);
  if (bp === 0) return 0;
  let delta = 0;
  for (const id of allActiveCurrentIds(state)) {
    if (abilitiesSuppressed(state, id)) continue;
    delta += (state.cards[id]?.corpHandSizeBonusPerBadPublicity ?? 0) * bp;
  }
  return delta;
}

/** Corp ice installed so far this turn, for Unscheduled Maintenance. */
export function corpIceInstalledThisTurn(state: GameState): number {
  return (state.turn.installedThisTurn ?? []).filter((id) => {
    const card = state.cards[id];
    return card?.side === "corp" && card.type === "ice";
  }).length;
}

function trashCurrent(state: GameState, id: string, reason: string): void {
  const card = state.cards[id];
  if (!card || !inLingeringPlayArea(card)) return;
  // The current's controller trashes it, as if completing its resolution
  // (CR 10.3.1b.ex2).
  if (card.side === "corp") leaveLingeringPlayAreaBag(state, id);
  trashCard(state, id, { by: card.side });
  log(state, `${card.title} trashed (${reason}; current ends).`);
}

/**
 * End every active current when a new current is played. A current stays
 * in play until another current operation or event is played, whichever
 * side plays it; then it is trashed during the next checkpoint (CR 3.5.1b,
 * CR 3.7.1b, 8.6.6c, 10.3.1b). It is not trashed here.
 */
function endActiveCurrentsOnPlay(state: GameState, playedId: string): void {
  // The played card is already in the play area while it resolves
  // (CR 8.6.7a); it is the new current, not "another" one to trash.
  const ids = allActiveCurrentIds(state).filter((id) => id !== playedId);
  markCurrentDurationPassed(state, ids);
}

/** The next checkpoint trashes these currents (CR 10.3.1b). */
function markCurrentDurationPassed(state: GameState, ids: string[]): void {
  if (ids.length === 0) return;
  state.turn.durationPassedCardIds = [
    ...new Set([...(state.turn.durationPassedCardIds ?? []), ...ids]),
  ];
}

/**
 * Targeted Marketing-class: stealing an agenda ends the ability that kept
 * the current in play. The next checkpoint trashes it (CR 10.3.1b.ex2).
 */
export function trashCorpCurrentsOnAgendaStolen(state: GameState): void {
  const ids = [
    ...activeCorpCurrentIds(state),
    ...activeRunnerCurrentIds(state),
  ].filter((id) => state.cards[id]?.currentTrashOnAgendaStolen);
  markCurrentDurationPassed(state, ids);
}

/** Trash currents whose duration has passed (CR 10.3.1b). */
export function trashDurationPassedCurrents(state: GameState): number {
  const ids = state.turn.durationPassedCardIds ?? [];
  state.turn.durationPassedCardIds = undefined;
  let removed = 0;
  for (const id of ids) {
    const card = state.cards[id];
    if (!card || !inLingeringPlayArea(card)) continue;
    trashCurrent(state, id, "duration passed");
    removed += 1;
  }
  return removed;
}

/** Scoring an agenda ends these currents; the next checkpoint trashes them (CR 10.3.1b). */
export function trashCurrentsOnAgendaScored(state: GameState): void {
  const ids = [
    ...activeCorpCurrentIds(state),
    ...activeRunnerCurrentIds(state),
  ].filter((id) => state.cards[id]?.currentTrashOnAgendaScored);
  markCurrentDurationPassed(state, ids);
}

export function placeCurrentAfterPlay(
  state: GameState,
  cardId: string,
  side: "corp" | "runner",
): void {
  const card = state.cards[cardId];
  if (!card) return;
  endActiveCurrentsOnPlay(state, cardId);
  enterLingeringPlayArea(state, cardId, side);
  log(
    state,
    `${card.title} remains in play as a current (CR ${CR.playNotTrashedUntil.number}).`,
  );
}
