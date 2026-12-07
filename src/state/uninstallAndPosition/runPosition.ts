/**
 * The Runner's position during a run (CR 6.2).
 *
 * `run.position` is an index into the attacked server's ice, but the rules
 * treat the position as an element of the sequence, not an index (CR 6.2.6).
 * Everything that removes ice from a server reports it here, so the index
 * keeps naming the same element, and an emptied position the Runner is in
 * continues to exist until they move (CR 6.2.4).
 */

import { recordEvent } from "../events.js";
import type { GameState } from "../types/game.js";
import type { RunState } from "../types/run.js";
import type { ServerId } from "../types/servers.js";
import { moveCard } from "../zones.js";

/**
 * The server the Runner's position is in. A breach during an encounter
 * (Shiro, Kitsune) keeps the breached server in `attackedServerId`, but the
 * Runner is still in a position of the server the run is on (CR 7.3.1).
 */
export function positionServerId(run: RunState): ServerId {
  return run.attackedServerIdBeforeNestedBreach ?? run.attackedServerId;
}

/**
 * The ice in the Runner's position. Null when the Runner has no position or
 * the ice that was there has been uninstalled (CR 6.2.4).
 */
export function iceAtRunnerPosition(state: GameState): string | null {
  const run = state.run;
  if (!run || run.position === null || run.positionVacated) return null;
  return state.servers[positionServerId(run)]?.ice[run.position] ?? null;
}

/**
 * Move the Runner to the position at `index` of the attacked server, or to
 * no position (CR 6.2.8). Does nothing when no run is in progress.
 */
export function setRunnerPosition(
  state: GameState,
  index: number | null,
): void {
  if (!state.run) return;
  placeRunner(state, state.run.attackedServerId, index);
}

/**
 * The Runner is now at `index` of `serverId`, the attacked server
 * (CR 6.2.8). Recorded as a move when the server or position changed, or
 * the Runner left a position that ceased to hold ice (CR 6.2.4).
 */
function placeRunner(
  state: GameState,
  serverId: ServerId,
  index: number | null,
): void {
  const run = state.run;
  if (!run) return;
  const moved =
    run.attackedServerId !== serverId ||
    run.position !== index ||
    Boolean(run.positionVacated);
  run.attackedServerId = serverId;
  run.position = index;
  run.positionVacated = false;
  if (!moved) return;
  recordEvent(state, {
    kind: "move_runner",
    server: serverId,
    position: index,
    ice: index === null ? null : (state.servers[serverId]?.ice[index] ?? null),
  });
}

/**
 * The Runner can be moved to a position only while a run is in progress and
 * before its Success Phase (CR 6.2.5d, 6.2.8c): not in the Success Phase
 * (its breach included, CR 6.9.5b), the Run Ends Phase, or a breach with no
 * run in progress. Approaching the server (CR 6.9.4g) is still the Movement
 * Phase, and a breach an ability causes during an encounter (Shiro, CR
 * 7.3.1) is still the Encounter Ice Phase, so a move is allowed in both.
 */
export function runnerCanMoveToPosition(state: GameState): boolean {
  const run = state.run;
  if (!run) return false;
  if (run.successful === true || run.isPostRunBreach) {
    return false;
  }
  return run.phase !== "success" && run.phase !== "run_ends";
}

/**
 * An ability changes the attacked server directly, without giving the
 * Runner a position there (CR 6.1.2b, 6.1.2d): Sneakdoor Beta's success
 * redirect, Omar Keung, or approaching a server instead (CR 6.2.5c). The
 * Runner's position, if any, is left as it is.
 */
export function setAttackedServer(state: GameState, serverId: ServerId): void {
  const run = state.run;
  if (!run || run.attackedServerId === serverId) return;
  run.attackedServerId = serverId;
  recordEvent(state, { kind: "set_attacked_server", server: serverId });
}

/**
 * Breach `serverId` during the run: an ability can have the Runner breach a
 * server other than the attacked one (CR 7.3.1). The engine keeps the server
 * being breached in `attackedServerId`, so this sets it, but the attacked
 * server the Runner is attempting to reach (CR 6.1.2) has not changed, so it
 * records no event.
 */
export function setBreachedServer(state: GameState, serverId: ServerId): void {
  if (state.run) state.run.attackedServerId = serverId;
}

/**
 * Move the Runner to "the outermost position" of `serverId` (CR 6.2.8b).
 * That server becomes the attacked server; the Runner's position becomes the
 * outermost ice's, or no position when the server has no ice. Does nothing
 * and returns false when the Runner cannot move to a position (CR 6.2.8c).
 * The caller moves the run to the step the ability names.
 */
export function moveRunnerToOutermost(
  state: GameState,
  serverId: ServerId,
): boolean {
  const run = state.run;
  const server = state.servers[serverId];
  if (!run || !server || !runnerCanMoveToPosition(state)) return false;
  placeRunner(state, serverId, server.ice.length > 0 ? 0 : null);
  // The current timing step becomes the Approach Ice Phase for that ice, or
  // the Movement Phase when the server has no ice (CR 6.2.8b). A move
  // during an encounter ends it there; the run reaches that step through
  // the Movement Phase, which does not pass the ice that was encountered.
  if (run.phase === "encounter_ice" || run.phase === "movement") {
    if (run.encounter && run.phase === "encounter_ice") {
      run.encounter.endedByMove = true;
    }
    run.approachAfterMove = server.ice.length > 0;
  }
  return true;
}

/**
 * Move the Runner to the position of installed ice `iceId` (CR 6.2.8a). The
 * server it protects becomes the attacked server. Does nothing and returns
 * false when the ice protects no server or the Runner cannot move to a
 * position (CR 6.2.1a, 6.2.8c).
 */
export function moveRunnerToIce(state: GameState, iceId: string): boolean {
  const run = state.run;
  if (!run || !runnerCanMoveToPosition(state)) return false;
  for (const server of Object.values(state.servers)) {
    const at = server.ice.indexOf(iceId);
    if (at < 0) continue;
    placeRunner(state, server.id, at);
    return true;
  }
  return false;
}

/**
 * Positions at `indices` of `serverId` ceased to exist (CR 6.2.4, 10.3.1i).
 * The Runner keeps their own position, so each one outward of it lowers
 * the index (CR 6.2.6).
 */
export function notePositionsCeased(
  state: GameState,
  serverId: ServerId,
  indices: readonly number[],
): void {
  const run = state.run;
  if (!run || positionServerId(run) !== serverId || run.position === null) {
    return;
  }
  const position = run.position;
  run.position -= indices.filter((index) => index < position).length;
}

/**
 * Put the Runner in the position of `iceId`, wherever it now is, keeping
 * the encounter with it: the encountered ice moved to another position or
 * was swapped with installed ice in another position (CR 6.2.7d).
 */
export function followEncounteredIce(state: GameState, iceId: string): void {
  const run = state.run;
  if (!run) return;
  // A breach in the middle of the encounter (Shiro) holds the encounter
  // until it is done; the run then goes on from the ice's new position.
  if (run.nestedBreachFromEncounter && run.resumeEncounterIceId === iceId) {
    const server = Object.values(state.servers).find((srv) =>
      srv.ice.includes(iceId),
    );
    if (server) run.attackedServerIdBeforeNestedBreach = server.id;
    return;
  }
  if (run.encounter?.iceId !== iceId) return;
  // An encounter during the breach (Ganked!) gives the Runner no position
  // (CR 6.2.5d).
  if (!runnerCanMoveToPosition(state)) return;
  for (const server of Object.values(state.servers)) {
    const at = server.ice.indexOf(iceId);
    if (at < 0) continue;
    placeRunner(state, server.id, at);
    return;
  }
  // Swapped onto a host (Tāo Salonga onto Awakening Center), the ice is in
  // no run position. The Runner stays in theirs, and the encounter ends as
  // for ice that left its position, so the run goes on to the Movement
  // Phase (CR 6.2.7c; CR 6.2.7d is silent here, decided 2026-12-07).
  run.encounter.iceUninstalled = true;
}

/**
 * Keep the Runner where they are through a swap (`swapCards`,
 * `state/swap/swap.ts`). Call before the swap moves any card, with the
 * card being swapped out of play, and call the function it returns once
 * both cards are in place.
 *
 * Ice that leaves its position by being swapped with another piece of ice
 * does not end that position (CR 6.2.4): the ice swapped in occupies it.
 * The Runner stays in their position (CR 6.2.7b, 6.2.7e), and an approach
 * goes on with the new ice (CR 6.2.7b), so what `noteIceUninstalled` wrote
 * while the swapped-out ice was uninstalled is undone here. An encounter of
 * the swapped-out ice still ends (CR 6.2.7c): that mark is on the encounter
 * and stays. A run that ended meanwhile is left alone.
 */
export function holdRunnerPositionThroughSwap(
  state: GameState,
  swappedOutId: string,
): () => void {
  const run = state.run;
  if (!run) return () => {};
  const position = run.position;
  const positionVacated = run.positionVacated;
  const approachedIceUninstalled = run.approachedIceUninstalled;
  // A forced encounter approaches one particular ice, not a position: when
  // that ice is swapped out of play the forced approach ends (CR 6.2.7a).
  const forcedOut = run.forceEncounterIceId === swappedOutId;
  return () => {
    if (state.run !== run) return;
    run.position = position;
    run.positionVacated = positionVacated;
    if (!forcedOut) run.approachedIceUninstalled = approachedIceUninstalled;
  };
}

/**
 * Move the Runner 1 position inward (CR 6.9.4d). From an emptied position
 * the next position inward is the one that now has its index.
 */
export function moveRunnerInward(state: GameState): void {
  const run = state.run;
  if (!run || run.position === null) return;
  const count = state.servers[run.attackedServerId]?.ice.length ?? 0;
  const next = run.positionVacated ? run.position : run.position + 1;
  setRunnerPosition(state, next < count ? next : null);
}

/**
 * Call before installed ice `cardId` is uninstalled.
 *
 * Ice outward of the Runner leaving does not move them (CR 6.2.6). When the
 * ice in their own position leaves, the position stays until they move
 * (CR 6.2.4), and an approach or encounter of that ice ends once any open
 * paid ability window is completed (CR 6.2.7a, 6.2.7c, 8.5.10).
 */
export function noteIceUninstalled(state: GameState, cardId: string): void {
  const run = state.run;
  if (!run) return;
  const installed =
    Boolean(state.cards[cardId]?.hostId) ||
    Object.values(state.servers).some((server) => server.ice.includes(cardId));
  if (!installed) return;
  if (run.encounter?.iceId === cardId) run.encounter.iceUninstalled = true;
  if (run.phase === "approach_ice" && run.forceEncounterIceId === cardId) {
    run.approachedIceUninstalled = true;
  }
  if (run.position === null) return;
  const at = state.servers[positionServerId(run)]?.ice.indexOf(cardId) ?? -1;
  if (at < 0 || at > run.position) return;
  if (at < run.position) {
    run.position -= 1;
    return;
  }
  if (run.positionVacated) return;
  run.positionVacated = true;
  if (run.phase === "approach_ice" && !run.forceEncounterIceId) {
    run.approachedIceUninstalled = true;
  }
}

/**
 * Put ice in a new position at `index` of `serverId`'s ice, for an install
 * whose text names a position other than outermost ("directly inward from
 * this ice", CR 8.5.2d). Ice placed outward of the Runner moves their
 * position one index inward in the list, and the Runner keeps their
 * position (CR 6.2.6a). When the Runner's position no longer holds ice
 * (CR 6.2.4), ice placed at its index is inward of it, so it is the next
 * position the Runner moves to (CR 6.9.4d).
 */
export function addIceAt(
  state: GameState,
  serverId: ServerId,
  cardId: string,
  index: number,
): void {
  if (!moveCard(state, cardId, `server:${serverId}:ice`, { index })) return;
  const run = state.run;
  if (
    !run ||
    positionServerId(run) !== serverId ||
    typeof run.position !== "number"
  ) {
    return;
  }
  const at = state.servers[serverId]!.ice.indexOf(cardId);
  if (at < run.position || (at === run.position && !run.positionVacated)) {
    run.position += 1;
  }
}

/**
 * Put ice in a new outermost position protecting `serverId`, where an
 * install or move goes unless its text says otherwise (CR 6.2.2a). The
 * Runner keeps their position (CR 6.2.6a).
 */
export function addOutermostIce(
  state: GameState,
  serverId: ServerId,
  cardId: string,
): void {
  // The outermost position is index 0 (CR 4.6.9b, 6.2.2a).
  if (!moveCard(state, cardId, `server:${serverId}:ice`, { index: 0 })) return;
  const run = state.run;
  if (
    run &&
    positionServerId(run) === serverId &&
    typeof run.position === "number"
  ) {
    run.position += 1;
  }
}
