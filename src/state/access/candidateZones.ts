/**
 * Candidates that leave the breached server (CR 7.4.5).
 *
 * Each candidate's zone is noted when the breach begins and whenever the
 * breach next reads its candidates. A candidate whose zone has changed since
 * then ceases to be a candidate, however it moved (trashed, installed,
 * returned to hand). A card that changes zone is a new object
 * (CR 1.12.1). The new object
 * becomes a candidate again only where a rule says so:
 * - entering Archives during a breach of Archives (CR 7.4.6d);
 * - entering R&D's deck during a breach of R&D, where
 *   `refreshRdDeckCandidate` has already chosen the deck's candidate
 *   (CR 7.4.6c, 7.4.7a);
 * - entering the root, when the Runner declares it a candidate at the
 *   checkpoint (CR 7.4.6a, 10.3.1j): `noteCandidateAdded`.
 *
 * This check reads where the card is, not how it got there, so it covers
 * moves that do not yet go through `moveCard`. `beginBreachAccess`, the
 * breach's "are there candidates" step and `access_card` use it; the
 * legal-move list reads `isStillCandidate`, so it offers only what
 * `access_card` accepts.
 */

import { CR } from "../../timing/labels.js";
import { pickRandomSubset } from "../rng.js";
import { log } from "../setupAndEnd/createGame.js";
import type { GameState } from "../types/game.js";
import type { ZoneId } from "../types/shared.js";

/** The zone the breach noted for `cardId`, if any. */
function notedZone(state: GameState, cardId: string): ZoneId | undefined {
  return state.run?.accessCandidateZones?.find((n) => n.cardId === cardId)
    ?.zone;
}

/** Note `cardId` as a candidate in `zone`, replacing an older note. */
function noteZone(state: GameState, cardId: string, zone: ZoneId): void {
  const run = state.run;
  if (!run) return;
  run.accessCandidateZones = [
    ...(run.accessCandidateZones ?? []).filter((n) => n.cardId !== cardId),
    { cardId, zone },
  ];
}

/** Whether a card that just entered `zone` is a candidate of this breach as a new object (CR 7.4.6c, 7.4.6d, 7.4.7a). */
function entersAsCandidate(state: GameState, zone: ZoneId): boolean {
  const run = state.run;
  if (!run) return false;
  if (run.attackedServerId === "archives") return zone === "corp:archives";
  if (run.attackedServerId === "rd") return zone === "corp:rd";
  return false;
}

/**
 * Whether `cardId` is still a candidate where it is now: it has not left the
 * zone it was a candidate in, or it entered one where it is a candidate
 * again (CR 7.4.5, 7.4.6). A candidate whose zone the breach has not noted
 * yet counts as still there. Reads only; `pruneDepartedCandidates` writes.
 */
export function isStillCandidate(state: GameState, cardId: string): boolean {
  const run = state.run;
  const card = state.cards[cardId];
  if (!run || !card) return false;
  const noted = notedZone(state, cardId);
  if (noted === undefined || noted === card.zone) return true;
  return entersAsCandidate(state, card.zone);
}

/**
 * `cardId` becomes a candidate as the object it is now (CR 1.12.1): for a
 * card the Runner declares a candidate at 10.3.1j. If its old object was a
 * candidate still listed, that entry now stands for the new object.
 */
export function noteCandidateAdded(state: GameState, cardId: string): void {
  const run = state.run;
  const card = state.cards[cardId];
  if (!run || !card) return;
  if (!run.accessCandidates.includes(cardId)) run.accessCandidates.push(cardId);
  noteZone(state, cardId, card.zone);
}

/**
 * The engine draws a breach of HQ's hand candidates at random when the
 * breach begins (`beginBreachAccess`). When one of them leaves HQ before it
 * is chosen, another card in HQ takes its place, drawn the same way, so the
 * Runner keeps the random access CR 7.3.4a gives among the cards still in
 * HQ. Cards already chosen or prohibited this breach are not drawn
 * (CR 7.4.2, 7.4.3).
 */
function redrawHqCandidates(state: GameState, count: number): void {
  const run = state.run;
  if (!run || count <= 0 || run.cannotAccessCardsThisRun) return;
  const taken = new Set([
    ...run.accessCandidates,
    ...run.accessedCardIds,
    ...(run.forbiddenAccessCardIds ?? []),
    ...state.turn.cannotAccessCardIdsThisTurn,
  ]);
  const only =
    run.accessOnlyCardIds && run.accessOnlyCardIds.length > 0
      ? new Set(run.accessOnlyCardIds)
      : null;
  const pool = state.corp.hand.filter(
    (id) => !taken.has(id) && (!only || only.has(id)),
  );
  const drawn = pickRandomSubset(state, pool, count);
  for (const id of drawn) {
    run.accessCandidates.push(id);
    noteZone(state, id, "corp:hq");
  }
}

/**
 * Drop each candidate that has left the breached server (CR 7.4.5), and
 * note the zone of each candidate the breach has not seen yet. Afterwards
 * the noted zones are exactly those of the current candidates, so a card
 * removed and later added again is noted afresh. The log line names no card,
 * since a card can leave HQ facedown. A drawn HQ card that leaves and its
 * replacement are not logged at all: under CR 7.3.4a every card in HQ is a
 * candidate, so which card the engine drew is not for either seat to learn.
 */
export function pruneDepartedCandidates(state: GameState): void {
  const run = state.run;
  if (!run) return;
  const noted: { cardId: string; zone: ZoneId }[] = [];
  const kept: string[] = [];
  let dropped = 0;
  let droppedFromHq = 0;
  for (const id of run.accessCandidates) {
    const card = state.cards[id];
    if (!card) continue;
    if (!isStillCandidate(state, id)) {
      if (run.hqCandidatesDrawnAtRandom && notedZone(state, id) === "corp:hq") {
        droppedFromHq += 1;
      } else {
        dropped += 1;
      }
      continue;
    }
    kept.push(id);
    noted.push({ cardId: id, zone: card.zone });
  }
  run.accessCandidates = kept;
  run.accessCandidateZones = noted;
  redrawHqCandidates(state, droppedFromHq);
  if (dropped === 0) return;
  log(
    state,
    `${dropped} candidate(s) left the breached server and ceased to be candidates (CR ${CR.candidatesLeavingServer.number}, ${CR.newObject.number}).`,
  );
}
