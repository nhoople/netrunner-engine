/** Run-scoped access candidate filtering (Adrian Seis / Flagship). */

import type { GameState } from "../types/game.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import { CR } from "../../timing/labels.js";
import { HQ_RANDOM_CANDIDATE, runAccessCapForbids } from "./candidateZones.js";
import { runnerCannotAccessCards } from "./accessCard.js";

export function applyRunAccessRestrictions(state: GameState): void {
  const run = state.run;
  if (!run) return;
  let cands = run.accessCandidates;
  // HQ's random card is drawn from the cards these limits allow
  // (`eligibleForRandomAccess`), so the choice itself stays.
  if (run.accessOnlyCardIds && run.accessOnlyCardIds.length > 0) {
    const allow = new Set(run.accessOnlyCardIds);
    cands = cands.filter((id) => id === HQ_RANDOM_CANDIDATE || allow.has(id));
  }
  if (run.forbiddenAccessCardIds && run.forbiddenAccessCardIds.length > 0) {
    const forbid = new Set(run.forbiddenAccessCardIds);
    cands = cands.filter((id) => !forbid.has(id));
  }
  if (state.turn.cannotAccessCardIdsThisTurn.length > 0) {
    const forbid = new Set(state.turn.cannotAccessCardIdsThisTurn);
    cands = cands.filter((id) => !forbid.has(id));
  }
  // Hudson 1.0: once its cap is reached, cards other than those already
  // accessed this run cease to be candidates (CR 7.4.2, 7.4.2b).
  cands = cands.filter(
    (id) => id === HQ_RANDOM_CANDIDATE || !runAccessCapForbids(state, id),
  );
  // Eater broke a subroutine, or Holmegaard's trace succeeded: no card can
  // be accessed this run (CR 7.4.2).
  if (runnerCannotAccessCards(state)) {
    cands = [];
    run.randomAccessLimit = 0;
  }
  run.accessCandidates = cands;
  applyMaxAccessOtherThanSelf(state);
  if (
    run.randomAccessLimit !== null &&
    run.attackedServerId !== "rd" &&
    !run.randomAccessLimitZoneOnly &&
    (run.prunedAccessCandidateIds?.length ?? 0) === 0
  ) {
    run.randomAccessLimit = Math.min(
      run.randomAccessLimit,
      run.accessCandidates.length,
    );
  }
}

/**
 * The Flagship caps on this breach: each rezzed upgrade in the breached
 * server's root that limits accesses to other cards, and each cap that
 * persists from one the Runner trashed while accessing it
 * (CR 9.12.5a, 9.12.5c).
 */
function otherAccessCaps(
  state: GameState,
): Array<{ id: string; maxOther: number }> {
  const run = state.run;
  const server = run ? state.servers[run.attackedServerId] : undefined;
  if (!run || !server) return [];
  const caps: Array<{ id: string; maxOther: number }> = [];
  for (const id of server.root) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.rezzed || card.maxAccessOtherThanSelf === undefined) continue;
    caps.push({ id, maxOther: card.maxAccessOtherThanSelf });
  }
  for (const [id, maxOther] of Object.entries(run.persistentAccessCaps ?? {})) {
    if (!caps.some((c) => c.id === id)) caps.push({ id, maxOther });
  }
  return caps;
}

/** The Runner has accessed as many other cards as a Flagship cap allows. */
function capReached(state: GameState, id: string, maxOther: number): boolean {
  const accessed = state.run?.accessedCardIds ?? [];
  return accessed.filter((cid) => cid !== id).length >= maxOther;
}

/**
 * Whether a Flagship cap now leaves only that upgrade to access, so no other
 * card can become a candidate (`refreshHqHandCandidate` reads it).
 */
export function otherAccessCapReached(state: GameState): boolean {
  return otherAccessCaps(state).some(({ id, maxOther }) =>
    capReached(state, id, maxOther),
  );
}

/**
 * Flagship: while rezzed, Runner may access at most N cards other than this
 * upgrade. Caps randomAccessLimit and prunes non-self candidates once the
 * other-access budget is spent.
 */
export function applyMaxAccessOtherThanSelf(state: GameState): void {
  const run = state.run;
  if (!run) return;
  const server = state.servers[run.attackedServerId];
  if (!server) return;
  let capped = false;
  for (const { id, maxOther } of otherAccessCaps(state)) {
    const card = state.cards[id]!;
    if (capReached(state, id, maxOther)) {
      capped = true;
      const removed = run.accessCandidates.filter((cid) => cid !== id);
      run.prunedAccessCandidateIds = [
        ...new Set([...(run.prunedAccessCandidateIds ?? []), ...removed]),
      ];
      const before = run.accessCandidates.length;
      run.accessCandidates = run.accessCandidates.filter((cid) => cid === id);
      if (before !== run.accessCandidates.length) {
        log(
          state,
          `${card.title} — access cap reached; only this upgrade remains accessible.`,
        );
      }
    }
  }
  if (!capped && (run.prunedAccessCandidateIds?.length ?? 0) > 0) {
    const restored: string[] = [];
    // During a breach of HQ the cards in the Corp's hand are candidates
    // through one random choice, never by name (CR 7.3.4a):
    // `refreshHqHandCandidate` offers it again at the breach's next step. Only
    // a breach whose candidates an effect preset lists hand cards by id.
    const handByName =
      run.attackedServerId === "hq" && !run.randomAccessLimitZoneOnly;
    const pool = [
      ...(run.prunedAccessCandidateIds ?? []),
      ...(handByName ? state.corp.hand : []),
    ];
    for (const id of pool) {
      if (run.accessedCardIds.includes(id) || run.accessCandidates.includes(id))
        continue;
      // Only a card in or in the root of the breached server becomes a
      // candidate again (CR 7.4.2a); one that left it ceased (CR 7.4.5).
      const stillHere =
        server.root.includes(id) ||
        (handByName && state.corp.hand.includes(id)) ||
        (run.attackedServerId === "archives" &&
          state.corp.discardPile.includes(id)) ||
        (run.attackedServerId === "rd" && state.corp.deck.includes(id));
      if (!stillHere) continue;
      run.accessCandidates.push(id);
      restored.push(id);
    }
    run.prunedAccessCandidateIds = [];
    if (restored.length > 0) {
      log(
        state,
        `Access restriction ended — ${restored.length} card(s) are candidates again (CR ${CR.prohibitionRemoved.number}).`,
      );
    }
  }
}
