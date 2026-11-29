/** Run-scoped access candidate filtering (Adrian Seis / Flagship). */

import type { GameState } from "../types/game.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import { CR } from "../../timing/labels.js";

export function applyRunAccessRestrictions(state: GameState): void {
  const run = state.run;
  if (!run) return;
  let cands = run.accessCandidates;
  if (run.accessOnlyCardIds && run.accessOnlyCardIds.length > 0) {
    const allow = new Set(run.accessOnlyCardIds);
    cands = cands.filter((id) => allow.has(id));
  }
  if (run.forbiddenAccessCardIds && run.forbiddenAccessCardIds.length > 0) {
    const forbid = new Set(run.forbiddenAccessCardIds);
    cands = cands.filter((id) => !forbid.has(id));
  }
  if (state.turn.cannotAccessCardIdsThisTurn.length > 0) {
    const forbid = new Set(state.turn.cannotAccessCardIdsThisTurn);
    cands = cands.filter((id) => !forbid.has(id));
  }
  // Eater broke a subroutine this run: no card can be accessed.
  if (run.cannotAccessCardsThisRun) {
    cands = [];
    run.randomAccessLimit = 0;
  }
  run.accessCandidates = cands;
  applyMaxAccessOtherThanSelf(state);
  if (
    run.randomAccessLimit !== null &&
    run.attackedServerId !== "rd" &&
    (run.prunedAccessCandidateIds?.length ?? 0) === 0
  ) {
    run.randomAccessLimit = Math.min(
      run.randomAccessLimit,
      run.accessCandidates.length,
    );
  }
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
  const caps: Array<{ id: string; maxOther: number }> = [];
  for (const id of server.root) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.rezzed || card.maxAccessOtherThanSelf === undefined) continue;
    caps.push({ id, maxOther: card.maxAccessOtherThanSelf });
  }
  // A persisting cap from a Flagship the Runner trashed while accessing it
  // lasts for the rest of this run (CR 9.12.5a, 9.12.5c).
  for (const [id, maxOther] of Object.entries(run.persistentAccessCaps ?? {})) {
    if (!caps.some((c) => c.id === id)) caps.push({ id, maxOther });
  }
  for (const { id, maxOther } of caps) {
    const card = state.cards[id]!;
    const accessedOther = run.accessedCardIds.filter(
      (cid) => cid !== id,
    ).length;
    if (accessedOther >= maxOther) {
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
    const pool = [
      ...(run.prunedAccessCandidateIds ?? []),
      ...(run.attackedServerId === "hq" ? state.corp.hand : []),
    ];
    for (const id of pool) {
      if (run.accessedCardIds.includes(id) || run.accessCandidates.includes(id))
        continue;
      // Only a card in or in the root of the breached server becomes a
      // candidate again (CR 7.4.2a); one that left it ceased (CR 7.4.5).
      const stillHere =
        server.root.includes(id) ||
        (run.attackedServerId === "hq" && state.corp.hand.includes(id)) ||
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
