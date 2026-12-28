/**
 * The rez actions: rezzing ice in the approach paid ability window and
 * assets and upgrades in a window marked (R) (CR 8.1.2a). The cost quote
 * and what happens once the card is rezzed are the shared rez step
 * (`state/rez/rez.ts`).
 */
import { moveForfeitedAgendaOutOfGame } from "../state/turnAndActions/scoring.js";
import { iceAtRunnerPosition } from "../state/uninstallAndPosition/runPosition.js";
import { log } from "../state/setupAndEnd/createGame.js";
import { getCardDef } from "../cards/load.js";
import { corpMayRez, currentWindow } from "../cards/stubs.js";
import { ensurePriorityWindow } from "../legality/priority.js";
import { evalEffect } from "../effects/eval.js";
import { fireOnForfeit } from "../state/triggers/cardLifecycleHooks.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import type { ApplyResult } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import { CR } from "../timing/labels.js";
import { withCorpCardsInstalledOnThem } from "../state/hostingAndTrash/host.js";
import { rezCard } from "../state/rez/rez.js";
import { forfeitableAgendas } from "../state/keywordsAndCredits/payability.js";

function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
}

export function approachedIceId(state: GameState): string | null {
  return iceAtRunnerPosition(state);
}

function forfeitSpecificAgenda(state: GameState, id: string): void {
  if (!forfeitableAgendas(state, "corp").includes(id)) return;
  const card = state.cards[id]!;
  state.corp.scoreArea = state.corp.scoreArea.filter((x) => x !== id);
  state.lastForfeitedAgendaPoints = card.agendaPoints ?? 0;
  state.lastForfeitedAdvancementRequirement =
    card.advancementRequirement ??
    (card.defId ? getCardDef(card.defId)?.advancementRequirement : undefined) ??
    0;
  fireOnForfeit(state, id);
  // Jemison Astronautics identity
  const jemisonId = state.corp.identityId;
  const jemison = state.cards[jemisonId];
  if (jemison?.jemisonOnForfeitPlaceAdvancementsEqualAgendaPointsPlus1) {
    const jr = evalEffect(
      { state, sourceId: jemisonId },
      {
        op: "do",
        action: {
          kind: "place_advancements_on_forfeit",
          agendaPoints: state.lastForfeitedAgendaPoints,
        },
      },
    );
    if (!jr.ok) {
      log(state, `Jemison forfeit trigger failed: ${jr.error}`);
    }
  }
  moveForfeitedAgendaOutOfGame(state, id);
  log(
    state,
    `Forfeit ${card.title}: it is removed from the game (CR ${CR.forfeit.number}).`,
  );
}

export { forfeitSpecificAgenda };

function iceServerId(state: GameState, iceId: string): string | null {
  for (const [sid, server] of Object.entries(state.servers)) {
    if (server.ice.includes(iceId)) return sid;
  }
  return null;
}

/**
 * Rime-class ice: "During runs against this server, you can rez this ice any
 * time you could rez non-ice cards" (CR 1.2.1, 8.1.2b). The rez window gate
 * and `rezIce` both read this.
 */
export function rezzesAsNonIce(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  return (
    Boolean(card?.rezAsNonIceDuringRunsOnServer) &&
    !abilitiesSuppressed(state, cardId) &&
    Boolean(state.run) &&
    iceServerId(state, cardId) === state.run!.attackedServerId
  );
}

export function rezIce(state: GameState, cardId: string): ApplyResult {
  const card = state.cards[cardId];
  if (!card || card.type !== "ice") {
    return fail("Not ice.", [CR.rezProcedure]);
  }
  // Only an unrezzed card can be rezzed, in any window (CR 8.1.2).
  if (card.rezzed) {
    return fail("Ice is already rezzed.", [CR.rezUnrezzed, CR.rezProcedure]);
  }
  const asNonIce = rezzesAsNonIce(state, cardId);
  if (asNonIce) {
    if (!corpMayRez(state.timingKey)) {
      return fail(
        "This ice may be rezzed as a non-ice card only in a window where the Corp may rez.",
        [CR.rezInPaw, CR.rezProcedure],
      );
    }
  } else if (state.timingKey !== "run.approachPaw") {
    return fail("Ice can only be rezzed during the approach PAW.", [
      CR.rezInPaw,
      CR.rezIceRestriction,
    ]);
  }
  ensurePriorityWindow(state);
  if (!asNonIce) {
    const approached = approachedIceId(state);
    if (approached !== cardId) {
      return fail("Only the approached ice may be rezzed here.", [
        CR.rezIceRestriction,
      ]);
    }
  }
  // The rez procedure: what forbids the rez, the rez cost with its
  // modifiers, the additional costs this action was taken with, the
  // alternate payments, the checkpoint and the steps after the rez
  // (CR 8.1.2, 8.1.2e, 1.16.1, 1.16.2e).
  return rezCard(state, cardId, { by: "action" });
}

export function rezAsset(state: GameState, cardId: string): ApplyResult {
  const paw = currentWindow(state.timingKey);
  // The target comes before the window (CR 8.1.2, 8.1.2a).
  const card = state.cards[cardId];
  if (!card || (card.type !== "asset" && card.type !== "upgrade")) {
    return fail("Not an asset/upgrade.", [CR.rezProcedure]);
  }
  if (card.rezzed) {
    return fail("Already rezzed.", [CR.rezUnrezzed, CR.rezProcedure]);
  }
  if (!corpMayRez(state.timingKey)) {
    return fail(
      "Rez an asset or upgrade only in a paid ability window marked (R).",
      [CR.rezInPaw, CR.rezProcedure],
    );
  }
  ensurePriorityWindow(state);
  // A card installed onto a root card is in that root (CR 8.5.1a, 1.13.12).
  const inRootOf = (srv: { root: readonly string[] }) =>
    withCorpCardsInstalledOnThem(state, srv.root).includes(cardId);
  if (!Object.values(state.servers).some(inRootOf)) {
    return fail("Card is not installed in a server root.", [CR.rezProcedure]);
  }
  if (paw === "approach_server_paw") {
    const sid = state.run?.attackedServerId;
    if (!sid || !inRootOf(state.servers[sid])) {
      return fail("Only upgrades on the attacked server may be rezzed here.", [
        CR.rezProcedure,
      ]);
    }
  }
  // The rez procedure, Hacktivist Meeting's additional cost included
  // (CR 8.1.2, 8.1.2e, 1.16.4c).
  return rezCard(state, cardId, { by: "action" });
}
