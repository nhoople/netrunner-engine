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
 *   checkpoint (CR 7.4.6a, 10.3.1j): `noteCandidateAdded`;
 * - entering the Corp's hand during a breach of HQ, where it is one of the
 *   cards `HQ_RANDOM_CANDIDATE` draws from (CR 7.4.6b).
 *
 * This check reads where the card is, not how it got there, so it covers
 * moves that do not yet go through `moveCard`. `beginBreachAccess`, the
 * breach's "are there candidates" step and `access_card` use it; the
 * legal-move list reads `offeredCandidates`, so it offers only what
 * `access_card` accepts.
 */

import { CR } from "../../timing/labels.js";
import { pickRandomSubset } from "../rng.js";
import { log } from "../setupAndEnd/createGame.js";
import type { GameState } from "../types/game.js";
import type { ZoneId } from "../types/shared.js";

/**
 * The one candidate that stands for the cards in the Corp's hand during a
 * breach of HQ. Each card in HQ is a candidate (CR 7.4.1b), and the Runner
 * chooses "to access a random candidate from among the ones in the Corp's
 * hand" (CR 7.3.4a), so the breach offers that choice, not a card. The card
 * is drawn only when the Runner takes it (`drawHqCandidate`), from the cards
 * in HQ then; until that moment no seat can tell which card it will be.
 * `refreshHqHandCandidate` offers it once per hand access left, as
 * `refreshRdDeckCandidate` offers R&D's top card (CR 7.4.7a).
 */
export const HQ_RANDOM_CANDIDATE = "hq:random-card";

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
  if (cardId === HQ_RANDOM_CANDIDATE) {
    return (
      Boolean(run?.accessCandidates.includes(cardId)) &&
      eligibleForRandomAccess(state, state.corp.hand).length > 0
    );
  }
  const card = state.cards[cardId];
  if (!run || !card) return false;
  const noted = notedZone(state, cardId);
  if (noted === undefined || noted === card.zone) return true;
  return entersAsCandidate(state, card.zone);
}

/**
 * `cardId` becomes a candidate as the object it is now (CR 1.12.1): for a
 * card the Runner declares a candidate at 10.3.1j, whose old object has
 * already ceased to be one (`pruneDepartedCandidates`).
 */
export function noteCandidateAdded(state: GameState, cardId: string): void {
  const run = state.run;
  const card = state.cards[cardId];
  if (!run || !card) return;
  if (!run.accessCandidates.includes(cardId)) run.accessCandidates.push(cardId);
  noteZone(state, cardId, card.zone);
}

/**
 * `cardId` is no longer a candidate of this breach: the Runner chose it
 * (CR 7.4.3), or it was scored, stolen or turned into an agenda as it was
 * accessed. Returns whether it was one.
 */
export function dropCandidate(state: GameState, cardId: string): boolean {
  const run = state.run;
  if (!run) return false;
  const at = run.accessCandidates.indexOf(cardId);
  if (at < 0) return false;
  run.accessCandidates.splice(at, 1);
  return true;
}

/**
 * "You cannot access any cards in HQ during this breach" (Rip Deal): no
 * card from the Corp's hand is a candidate (CR 7.3.5, 7.4.4). Root cards
 * stay.
 */
export function dropHqHandCandidates(state: GameState): void {
  const run = state.run;
  if (!run) return;
  run.accessCandidates = run.accessCandidates.filter(
    (id) => id !== HQ_RANDOM_CANDIDATE && state.cards[id]?.zone !== "corp:hq",
  );
}

/**
 * The card drawn for HQ's random candidate is the card the Runner chose
 * (CR 7.3.4a): it takes that candidate's place.
 */
export function replaceHqRandomCandidate(
  state: GameState,
  drawn: string,
): void {
  const run = state.run;
  if (!run) return;
  const at = run.accessCandidates.indexOf(HQ_RANDOM_CANDIDATE);
  if (at >= 0) run.accessCandidates.splice(at, 1, drawn);
  noteCandidateAdded(state, drawn);
}

/**
 * Drop each candidate that has left the breached server (CR 7.4.5), and
 * note the zone of each candidate the breach has not seen yet. Afterwards
 * the noted zones are exactly those of the current candidates, so a card
 * removed and later added again is noted afresh. The log line names no card,
 * since a card can leave HQ facedown. `HQ_RANDOM_CANDIDATE` stands for the
 * cards in the Corp's hand, not for one card, so it has no zone to leave;
 * `refreshHqHandCandidate` offers it while one of them can be drawn.
 *
 * `entered` are cards that entered the breached root since the last
 * checkpoint. Each is a new object (CR 1.12.1), so its old object is dropped
 * even where it left this same root and came back, which its zone alone
 * cannot show.
 */
export function pruneDepartedCandidates(
  state: GameState,
  entered: readonly string[] = [],
): void {
  const run = state.run;
  if (!run) return;
  const noted: { cardId: string; zone: ZoneId }[] = [];
  const kept: string[] = [];
  let dropped = 0;
  for (const id of run.accessCandidates) {
    if (id === HQ_RANDOM_CANDIDATE) {
      kept.push(id);
      continue;
    }
    const card = state.cards[id];
    if (!card) continue;
    if (entered.includes(id) || !isStillCandidate(state, id)) {
      dropped += 1;
      continue;
    }
    kept.push(id);
    noted.push({ cardId: id, zone: card.zone });
  }
  run.accessCandidates = kept;
  run.accessCandidateZones = noted;
  if (dropped === 0) return;
  log(
    state,
    `${dropped} candidate(s) left the breached server and ceased to be candidates (CR ${CR.candidatesLeavingServer.number}, ${CR.newObject.number}).`,
  );
}

/**
 * Of `ids`, the cards the Runner may still choose in this breach: not an
 * object they have already chosen to access, not prohibited, and inside an
 * "access only" limit (CR 7.4.2, 7.4.3, 7.4.7a). R&D's deck candidate and
 * HQ's random card are both chosen from these.
 */
export function eligibleForRandomAccess(
  state: GameState,
  ids: readonly string[],
): string[] {
  const run = state.run;
  if (!run || run.cannotAccessCardsThisRun) return [];
  // The objects the Runner chose this breach: a card that has since become
  // a new object, rearranged in R&D or returned to HQ, is eligible again
  // (CR 1.12.1, 1.12.3, 7.4.7a).
  const notes = (run.accessedCardZones ?? []).filter((n) => !n.followed);
  const noted = new Set(notes.map((n) => n.cardId));
  const accessed = new Set([
    ...notes
      .filter(
        (n) =>
          // Accessed outside a breach: not accessed in this one (CR 7.3.1).
          !n.outsideBreach &&
          (n.objectNumber === undefined ||
            n.objectNumber === (state.cards[n.cardId]?.objectNumber ?? 0)),
      )
      .map((n) => n.cardId),
    // An access noted without its object (an access outside the procedure).
    ...run.accessedCardIds.filter((id) => !noted.has(id)),
  ]);
  const prohibited = new Set([
    ...(run.forbiddenAccessCardIds ?? []),
    ...state.turn.cannotAccessCardIdsThisTurn,
  ]);
  const only =
    run.accessOnlyCardIds && run.accessOnlyCardIds.length > 0
      ? new Set(run.accessOnlyCardIds)
      : null;
  return ids.filter(
    (id) =>
      !accessed.has(id) &&
      !prohibited.has(id) &&
      (!only || only.has(id)) &&
      !runAccessCapForbids(state, id),
  );
}

/**
 * Hudson 1.0's "the Runner cannot access more than N cards during this run":
 * once the Runner has accessed N different cards this run, every other card
 * is prohibited, and the cards already accessed are not (CR 7.4.2b, 1.2.2).
 * It never touches the random access limit (CR 7.4.2b). A card that has
 * moved is a new object, so another card (CR 1.12.1).
 */
export function runAccessCapForbids(state: GameState, cardId: string): boolean {
  const run = state.run;
  const cap = run?.accessCapThisRun;
  if (!run || cap === undefined) return false;
  const accessed = run.accessedObjectsThisRun ?? [];
  if (accessed.length < cap) return false;
  const objectNumber = state.cards[cardId]?.objectNumber ?? 0;
  return !accessed.some(
    (o) => o.cardId === cardId && o.objectNumber === objectNumber,
  );
}

/**
 * Draw the card the Runner accesses when they choose `HQ_RANDOM_CANDIDATE`:
 * one at random, from the eligible cards in the Corp's hand at that moment
 * (CR 7.3.4a, 7.4.6b), on the game's seeded random. Null when there is none.
 */
export function drawHqCandidate(state: GameState): string | null {
  const pool = eligibleForRandomAccess(state, state.corp.hand);
  return pickRandomSubset(state, pool, 1)[0] ?? null;
}
