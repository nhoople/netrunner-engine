/**
 * Current operations/events (CR 3.5.1d): linger in play-area until replaced or
 * agenda stolen/scored per card flags.
 */
import { ANY_OTHER_USE } from "../keywordsAndCredits/creditSources.js";
import { canSpendCredits } from "../keywordsAndCredits/spendCredits.js";
import { abilitiesSuppressed } from "./abilities.js";
import { log } from "../setupAndEnd/createGame.js";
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
 * Targeted Marketing (CR 3.5.1d current): "Gain 10 credits whenever the
 * Runner plays or installs a copy of that card." Called when the Runner
 * plays an event or installs a card; each active Targeted Marketing whose
 * named card matches gains the Corp 10 credits.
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
    state.corp.credits += 10;
    log(
      state,
      `Targeted Marketing — Runner ${how} ${played.title}; Corp gains 10¢ → ${state.corp.credits}¢.`,
    );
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

export function sumRunnerFirstRunAdditionalCost(state: GameState): number {
  let n = 0;
  for (const id of activeCorpCurrentIds(state)) {
    const card = state.cards[id];
    if (card?.title === "Enhanced Login Protocol") continue;
    n += card?.runnerFirstRunEachTurnAdditionalCost ?? 0;
  }
  return n;
}

/**
 * Why the Runner cannot take the basic action to run now: the first run
 * this turn has an additional cost they cannot pay (CR 1.16.10, 6.3.2b), or
 * Enhanced Login Protocol's additional click is not there. Null when the
 * run can start. Under a "first click must" ability the credit cost is
 * offered as a choice the Runner may decline (CR 9.12.3e), so it refuses
 * nothing here. Shared by the action and the legal actions.
 */
export function firstBasicRunCostRefusal(state: GameState): string | null {
  const extra = state.turn.runnerMadeRunThisTurn
    ? 0
    : sumRunnerFirstRunAdditionalCost(state);
  const prompted =
    extra > 0 &&
    firstClickMustIsActive(state) &&
    !state.turn.payingFirstRunAdditionalCost;
  if (prompted) return null;
  if (!canSpendCredits(state, "runner", extra, ANY_OTHER_USE)) {
    return `The first run this turn has an additional cost of ${extra} credits (CR 1.16.10).`;
  }
  if (enhancedLoginProtocolClick(state) && state.runner.clicks < 2) {
    return "Enhanced Login Protocol — the first run each turn spends an additional click.";
  }
  return null;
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
  const bp = state.corp.badPublicity ?? 0;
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
