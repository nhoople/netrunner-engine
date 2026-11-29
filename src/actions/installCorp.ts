/**
 * The Corp install process (CR 8.5.16): destination, trashing like cards
 * (CR 8.5.6a, 8.5.6b), install cost, then the card becomes installed.
 * The basic action installs from HQ. An ability may install from HQ or
 * Archives and may ignore the install cost.
 */
import { log } from "../state/setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import { runnerWinsOnEmptyRnd } from "../state/setupAndEnd/emptyRnd.js";
import { evalEffect } from "../effects/eval.js";
import {
  corpInstallCost,
  payInstallCost,
} from "../state/keywordsAndCredits/costs.js";
import { creditsAvailableForInstall } from "../state/keywordsAndCredits/runnerCredits.js";
import { fireOnInstall } from "../state/triggers/cardLifecycleHooks.js";
import { noteStoredConditional } from "../state/triggers/storedConditionalHooks.js";
import { noteInstalledThisTurn } from "../state/install/programHardwareInstall.js";
import { cardBecameNewObject } from "../state/turnAndActions/turn.js";
import { firePowerCounterOnAnyCorpInstall } from "../state/counters/powerCounters.js";
import {
  noteFirstCorpCardInstallEachTurn,
  noteFirstCorpRootInstallEachTurn,
  noteFirstInstallInServerRootThisTurn,
  noteFirstRemoteInstallThisTurn,
} from "../state/hostingAndTrash/trashHooks.js";
import type {
  ApplyResult,
  InstallDestination,
} from "../state/types/actions.js";
import type { CardInstance } from "../state/types/card.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import type { Server, ServerId } from "../state/types/servers.js";
import { fx } from "../effects/ir/fx.js";
import { CR } from "../timing/labels.js";
import { installBlockReason } from "../state/cardFlags/staticFlags.js";
import { onCorpCardInstalledInRemote } from "../state/cardFlags/cardDeclarations.js";
import { openPendingChoose } from "../state/triggers/pendingChoice.js";
import { fireOnInstallFromNonHq } from "../state/triggers/miscConditionalHooks.js";
import { trashCard } from "../state/hostingAndTrash/trash.js";
import { hostCard } from "../state/hostingAndTrash/host.js";
import { addOutermostIce } from "../state/uninstallAndPosition/runPosition.js";
import { fireTdatd419OnFirstCorpInstall } from "../effects/visibility/visibilityKinds.js";

/** How an install differs from the basic action. */
export interface CorpInstallOptions {
  /**
   * Cards in the destination the Corp trashes first (CR 8.5.6a, 8.5.6b).
   * An asset or agenda that must go is trashed whether or not it is named.
   */
  trashFirstIds?: readonly string[];
  /** An ability ignores the install cost (CR 8.5.11). */
  ignoreInstallCost?: boolean;
  /** An ability installs the card, so it may come from Archives. */
  byAbility?: boolean;
}

/**
 * Cards already in the destination that the Corp may trash before
 * installing `cardId` there, and those it must (CR 8.5.6a, 8.5.6b).
 */
export function likeCardsAtDestination(
  state: GameState,
  cardId: string,
  serverId: ServerId,
): { may: string[]; must: string[] } {
  const card = state.cards[cardId];
  const server = state.servers[serverId];
  if (!card || !server) return { may: [], must: [] };
  if (card.type === "ice") {
    return { may: server.ice.filter((id) => id !== cardId), must: [] };
  }
  const others = server.root.filter((id) => id !== cardId);
  const must =
    card.type === "asset" || card.type === "agenda"
      ? others.filter((id) => {
          const type = state.cards[id]?.type;
          return type === "asset" || type === "agenda";
        })
      : [];
  return { may: others, must };
}

function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
}

function ok(state: GameState): ApplyResult {
  return { ok: true, state };
}

function remoteServerCount(state: GameState): number {
  return Object.values(state.servers).filter((s) => s.kind === "remote").length;
}

function canCreateAnotherRemote(state: GameState): boolean {
  const idCard = state.cards[state.corp.identityId];
  const max = idCard?.maxRemoteServers;
  if (max === undefined) return true;
  return remoteServerCount(state) < max;
}

/** Amazon Industrial Zone-class: rezzed unblanked immediate-rez discount. */
export function amazonIndustrialZoneDiscount(
  state: GameState,
  serverId: ServerId,
): number | null {
  const server = state.servers[serverId];
  if (!server) return null;
  for (const rid of server.root) {
    if (abilitiesSuppressed(state, rid)) continue;
    const up = state.cards[rid];
    const discount =
      up?.mayImmediatelyRezIceOnInstallProtectingThisServerDiscount;
    if (up?.rezzed && typeof discount === "number") return discount;
  }
  return null;
}

/** Hijacked Router-class: Corp credit loss when creating a server. */
export function corpLosesCreditsOnCreateServerTotal(state: GameState): number {
  let total = 0;
  for (const rid of state.runner.installed) {
    if (abilitiesSuppressed(state, rid)) continue;
    const n = state.cards[rid]?.corpLosesCreditsOnCreateServer;
    if (typeof n === "number" && n > 0) total += n;
  }
  return total;
}

/** Turtlebacks-class: Corp credit gain when creating a server. */
export function corpGainsCreditsOnCreateServerTotal(state: GameState): number {
  let total = 0;
  for (const serverObj of Object.values(state.servers)) {
    for (const rid of [...serverObj.root, ...serverObj.ice]) {
      if (abilitiesSuppressed(state, rid)) continue;
      const card = state.cards[rid];
      if (!card?.rezzed) continue;
      const n = card.gainCreditsOnCreateServer;
      if (typeof n === "number" && n > 0) total += n;
    }
  }
  return total;
}

function createRemote(state: GameState): Server {
  const id = `remote-${state.nextRemoteNumber++}` as ServerId;
  const server: Server = { id, kind: "remote", ice: [], root: [] };
  state.servers[id] = server;
  state.turn.remotesCreatedThisTurn += 1;
  const idCard = state.cards[state.corp.identityId];
  if (
    idCard?.drawOnFirstRemoteCreated &&
    state.turn.remotesCreatedThisTurn === 1
  ) {
    const n = idCard.drawOnFirstRemoteCreated;
    let drawn = 0;
    for (let i = 0; i < n; i++) {
      const top = state.corp.deck.shift();
      if (!top) break;
      drawn += 1;
      state.corp.hand.push(top);
      state.cards[top].zone = "corp:hq";
    }
    log(state, `${idCard.title} — draw ${n} (first remote this turn).`);
    if (drawn < n) runnerWinsOnEmptyRnd(state);
  }
  // Hijacked Router-class: Corp loses credits when creating a server.
  for (const rid of state.runner.installed) {
    if (abilitiesSuppressed(state, rid)) continue;
    const card = state.cards[rid];
    const n = card?.corpLosesCreditsOnCreateServer;
    if (typeof n !== "number" || n <= 0) continue;
    const lost = Math.min(n, state.corp.credits);
    state.corp.credits -= lost;
    log(
      state,
      `${card!.title} — Corp loses ${lost}¢ creating a server → ${state.corp.credits}¢.`,
    );
  }
  // Turtlebacks-class: Corp gains credits when creating a server.
  for (const serverObj of Object.values(state.servers)) {
    for (const rid of [...serverObj.root, ...serverObj.ice]) {
      if (abilitiesSuppressed(state, rid)) continue;
      const card = state.cards[rid];
      if (!card?.rezzed) continue;
      const n = card.gainCreditsOnCreateServer;
      if (typeof n !== "number" || n <= 0) continue;
      state.corp.credits += n;
      log(
        state,
        `${card.title} — gain ${n}¢ creating a server → ${state.corp.credits}¢.`,
      );
    }
  }
  return server;
}

/**
 * Why the Corp may not install `card` at `destination`: a "cannot install"
 * restriction (Apex-class, regions, Unscheduled Maintenance), a limit on
 * remote servers, or a card that may only be installed in particular
 * servers (Research Station, Zato City Grid; CR 1.2.1). Null when the destination is allowed. The legal-action list's
 * install candidates and `installCorp` both read this.
 */
export function corpInstallDestinationRefusal(
  state: GameState,
  card: CardInstance,
  destination: InstallDestination,
): { error: string; cites: RuleCite[] } | null {
  const destServer =
    destination.kind === "remote_root" || destination.kind === "protect"
      ? destination.serverId
      : undefined;
  const blocked = installBlockReason(state, card, destServer);
  if (blocked) return { error: blocked, cites: [CR.corpBasicInstall] };
  if (destination.kind === "new_remote" && !canCreateAnotherRemote(state)) {
    return {
      error: "Cannot create another remote server.",
      cites: [CR.corpBasicInstall],
    };
  }
  // An unknown server is installCorp's own refusal, with its own reason.
  const destKind = destServer ? state.servers[destServer]?.kind : undefined;
  if (card.remoteOnly && destKind !== undefined && destKind !== "remote") {
    return {
      error: "Card may only be installed in a remote server.",
      cites: [CR.corpBasicInstall],
    };
  }
  if (card.installServers?.length) {
    const only = {
      error: `${card.title} may only be installed on ${card.installServers.join("/")}.`,
      cites: [CR.corpInstallDest],
    };
    if (destination.kind === "new_remote") return only;
    if (destination.kind === "remote_root") {
      const sid = String(destination.serverId);
      if (!new Set<string>(card.installServers).has(sid)) return only;
    }
  }
  return null;
}

export function installCorp(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: CorpInstallOptions = {},
): ApplyResult {
  state.turn.corpInstallInProgress = true;
  try {
    return installCorpInner(state, cardId, destination, options);
  } finally {
    state.turn.corpInstallInProgress = false;
    state.turn.installDestinationServerId = undefined;
  }
}

function installCorpInner(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: CorpInstallOptions,
): ApplyResult {
  const card = state.cards[cardId];
  if (!card || card.side !== "corp") {
    return fail("Card not in Corp hand.", [CR.corpBasicInstall]);
  }
  const handIdx = state.corp.hand.indexOf(cardId);
  const fromArchives =
    handIdx < 0 &&
    Boolean(options.byAbility) &&
    state.corp.discardPile.includes(cardId);
  const fromRd =
    handIdx < 0 &&
    Boolean(options.byAbility) &&
    state.corp.deck.includes(cardId);
  // A card an ability found and set aside (CR 4.8.4), such as Tech Startup's
  // asset after R&D was shuffled.
  const fromSetAside =
    handIdx < 0 &&
    Boolean(options.byAbility) &&
    (state.corp.corpSetAside ?? []).includes(cardId);
  if (handIdx < 0 && !fromArchives && !fromRd && !fromSetAside) {
    return fail("Card not in HQ.", [CR.corpBasicInstall]);
  }
  const leaveSourceZone = (): void => {
    if (fromArchives) {
      state.corp.discardPile = state.corp.discardPile.filter(
        (id) => id !== cardId,
      );
    } else if (fromRd) {
      state.corp.deck = state.corp.deck.filter((id) => id !== cardId);
    } else if (fromSetAside) {
      state.corp.corpSetAside = (state.corp.corpSetAside ?? []).filter(
        (id) => id !== cardId,
      );
    } else {
      state.corp.hand = state.corp.hand.filter((id) => id !== cardId);
    }
  };
  if (
    card.type !== "asset" &&
    card.type !== "agenda" &&
    card.type !== "ice" &&
    card.type !== "upgrade"
  ) {
    return fail("Corp install supports asset/agenda/ice/upgrade only.", [
      CR.installing,
    ]);
  }
  const refused = corpInstallDestinationRefusal(state, card, destination);
  if (refused) return fail(refused.error, refused.cites);

  if (destination.kind === "host_upgrade") {
    if (card.type !== "ice" || !(card.subtypes ?? []).includes("bioroid")) {
      return fail("Only bioroid ice may be hosted this way.", [
        CR.corpBasicInstall,
      ]);
    }
    const host = state.cards[destination.hostId];
    if (
      !host ||
      host.type !== "upgrade" ||
      !host.rezzed ||
      !host.hostsBioroidIceIgnoreInstallCost ||
      abilitiesSuppressed(state, destination.hostId)
    ) {
      return fail("Invalid host for hosted bioroid ice.", [
        CR.corpBasicInstall,
      ]);
    }
    const hostInServer = Object.values(state.servers).some((srv) =>
      srv.root.includes(destination.hostId),
    );
    if (!hostInServer) {
      return fail("Host upgrade is not installed.", [CR.corpBasicInstall]);
    }
    leaveSourceZone();
    hostCard(state, card.id, destination.hostId, { installed: true });
    card.zone = `hosted:${destination.hostId}`;
    card.rezzed = false;
    card.faceup = false;
    card.advancementCounters = card.advancementCounters ?? 0;
    log(
      state,
      `Corp installs ${card.title} hosted on ${host.title}, ignoring install cost.`,
    );
    noteInstalledThisTurn(state, cardId);
    state.turn.corpInstalledFromHqThisTurn = true;
    firePowerCounterOnAnyCorpInstall(state, cardId);
    noteFirstCorpCardInstallEachTurn(state);
    fireTdatd419OnFirstCorpInstall(state, cardId);
    return ok(state);
  }

  let server: Server;
  // The new remote exists once the card moves into it (CR 8.5.16e).
  let createdRemote = false;
  if (destination.kind === "new_remote") {
    if (card.type === "ice") {
      server = createRemote(state);
      state.turn.installDestinationServerId = server.id;
      log(
        state,
        `Created ${server.id} by installing ice (CR ${CR.creatingRemotes.number} / ${CR.remoteExistence.number}).`,
      );
      createdRemote = true;
    } else if (
      card.type === "asset" ||
      card.type === "agenda" ||
      card.type === "upgrade"
    ) {
      server = createRemote(state);
      state.turn.installDestinationServerId = server.id;
      log(
        state,
        `Created ${server.id} for ${card.type} (CR ${CR.agendaAssetRemote.number}).`,
      );
      createdRemote = true;
    } else {
      return fail("Upgrade needs an existing server.", [CR.corpInstallDest]);
    }
  } else if (destination.kind === "remote_root") {
    // Ice is not installed in the root of a server (CR 3.4.2); it goes to
    // the outermost position protecting the destination (CR 8.5.2d).
    if (card.type === "ice") {
      return fail("Ice is installed protecting a server, not in its root.", [
        CR.iceNotInRoot,
        CR.iceProtectsServer,
      ]);
    }
    server = state.servers[destination.serverId];
    if (!server) {
      return fail("Unknown server.", [CR.corpInstallDest]);
    }
    // Upgrades (and installServers-gated cards) may target central roots;
    // assets/agendas still need remotes unless installServers allows the central.
    if (
      server.kind !== "remote" &&
      card.type !== "upgrade" &&
      !(card.installServers ?? []).includes(
        destination.serverId as "hq" | "rd" | "archives",
      )
    ) {
      return fail("Destination must be a remote server.", [
        CR.agendaAssetRemote,
      ]);
    }
  } else if (destination.kind === "protect") {
    server = state.servers[destination.serverId];
    if (!server) {
      return fail("Unknown server.", [CR.corpInstallDest]);
    }
    if (card.type !== "ice") {
      return fail("Only ice protects a server.", [CR.corpBasicInstall]);
    }
  } else {
    return fail("Corp cannot install to runner .", [CR.corpBasicInstall]);
  }

  // CR 8.5.16c: trash like cards. An asset or agenda already in the root
  // must go when another is installed there (CR 8.5.6a); other cards in the
  // root, and ice protecting the server (CR 8.5.6b), go if the Corp says so.
  const like = likeCardsAtDestination(state, cardId, server.id);
  const named = [...new Set(options.trashFirstIds ?? [])];
  const stray = named.find((id) => !like.may.includes(id));
  if (stray) {
    return fail(
      `${state.cards[stray]?.title ?? stray} is not a card the Corp may trash for this install.`,
      [CR.installTrashLikeCards],
    );
  }
  const trashFirst = [...new Set([...like.must, ...named])];
  if (trashFirst.length > 0) {
    // The destination does not cease to exist meanwhile (CR 8.5.9).
    state.turn.installDestinationServerId = server.id;
    for (const id of trashFirst) {
      const gone = state.cards[id];
      if (!gone) continue;
      const seen = Boolean(gone.rezzed) || Boolean(gone.faceup);
      trashCard(state, id, { by: "corp" });
      log(
        state,
        seen
          ? `Corp trashes ${gone.title} from ${server.id} before installing (CR ${CR.installTrashLikeCards.number}).`
          : `Corp trashes a facedown card from ${server.id} before installing (CR ${CR.installTrashLikeCards.number}, ${CR.archivesFacing.number}).`,
      );
    }
    // Ice outward of the Runner was trashed: the trash procedure keeps the
    // Runner in their position (CR 6.2.6).
  }

  const iceAlready = card.type === "ice" ? server.ice.length : 0;
  let installCost = corpInstallCost(card, iceAlready);
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const diwan = state.cards[id];
    const extra = diwan?.additionalCreditCostToInstallInChosenServer ?? 0;
    if (extra > 0 && diwan?.chosenServerId === server.id) installCost += extra;
  }
  // Network Exchange: only an installed, active copy raises the cost
  // (CR 1.8.3a, 1.8.4a), not one in the stack, grip or heap.
  if (card.type === "ice" && server.ice.length > 0) {
    for (const id of state.runner.installed) {
      if (abilitiesSuppressed(state, id)) continue;
      installCost += state.cards[id]?.iceNotInnermostInstallCostIncrease ?? 0;
    }
  }
  if (
    card.type === "ice" &&
    !state.turn.ignoredFirstIceInstallCostThisTurn &&
    Object.values(state.cards).some(
      (other) =>
        other &&
        !abilitiesSuppressed(state, other.id) &&
        other.ignoreInstallCostFirstIceEachTurn &&
        other.zone === "corp:score",
    )
  ) {
    installCost = 0;
    state.turn.ignoredFirstIceInstallCostThisTurn = true;
    log(state, `First ice this turn is installed ignoring its install cost.`);
  }
  if (options.ignoreInstallCost) installCost = 0;
  if (
    server.kind === "remote" &&
    (card.type === "asset" || card.type === "agenda") &&
    server.root.some((id) => {
      const other = state.cards[id];
      return other?.type === "asset" || other?.type === "agenda";
    })
  ) {
    return fail("A remote root can hold only one asset or agenda.", [
      CR.serverRoot,
    ]);
  }
  // The destination remote does not cease to exist during the install's
  // checkpoint (CR 8.5.9).
  if (server.kind === "remote") {
    state.turn.installDestinationServerId = server.id;
  }
  if (creditsAvailableForInstall(state, "corp") < installCost) {
    return fail("Insufficient credits for install cost.", [
      { number: "8.5.11", id: "sec_install_cost" },
    ]);
  }
  payInstallCost(state, "corp", installCost);
  leaveSourceZone();

  if (card.type === "ice") {
    // New ice is outermost, so the Runner's ice moves one position inward
    // in the list (CR 6.2.6a).
    addOutermostIce(state, server.id, cardId);
    card.zone = `server:${server.id}:ice`;
    card.rezzed = false;
    card.faceup = false;
    card.advancementCounters = card.advancementCounters ?? 0;
    if (
      state.run?.attackedServerId === server.id &&
      typeof state.run.position === "number"
    ) {
      log(
        state,
        `The new ice is outward of the Runner, who keeps their position (CR ${CR.iceChangeOutward.number}).`,
      );
    }
    // Server Diagnostics: trash when the Corp installs any ice.
    for (const other of Object.values(state.cards)) {
      if (!other.trashSelfOnCorpIceInstall) continue;
      if (other.side !== "corp" || !other.rezzed) continue;
      if (other.id === cardId) continue;
      log(
        state,
        `${other.title} — trashed (Corp installed ice: ${card.title}).`,
      );
      const r = evalEffect({ state, sourceId: other.id }, fx.trashSelf());
      if (!r.ok) {
        log(
          state,
          `trashSelfOnCorpIceInstall failed on ${other.title}: ${r.error}`,
        );
      }
    }
  } else {
    // Region limit: trash existing region in this server's root.
    if ((card.subtypes ?? []).includes("region")) {
      trashExistingRegions(state, server, cardId);
    }
    server.root.push(cardId);
    card.zone = `server:${server.id}:root`;
    if (server.kind === "remote") onCorpCardInstalledInRemote(state);
    card.rezzed = false;
    const corpId = state.cards[state.corp.identityId];
    const bangunFaceup =
      card.type === "agenda" && Boolean(corpId?.mayInstallAgendasFaceup);
    if (
      card.installFaceup ||
      (card.subtypes ?? []).includes("public") ||
      bangunFaceup
    ) {
      card.faceup = true;
      if (bangunFaceup) card.faceupInstalledInactive = true;
    } else {
      card.faceup = false;
    }
    if (card.type === "agenda" || card.type === "asset") {
      card.advancementCounters = card.advancementCounters ?? 0;
    }
  }

  const paid = options.ignoreInstallCost
    ? ", ignoring the install cost"
    : installCost > 0
      ? ` for ${installCost}¢`
      : "";
  log(
    state,
    options.byAbility
      ? `Corp installs a card from ${fromArchives ? "Archives" : fromRd ? "R&D" : fromSetAside ? "a set-aside zone" : "HQ"} on ${server.id}${paid} (CR ${CR.installing.number}).`
      : `Corp installs ${card.title} on ${server.id} (CR ${CR.corpBasicInstall.number}, ${CR.installing.number}).`,
  );
  if (createdRemote) noteRunnerOnCorpRemoteServerCreated(state);
  if ((fromArchives || fromRd || fromSetAside) && card.onInstallFromNonHq) {
    fireOnInstallFromNonHq(state, cardId);
  }
  fireOnInstall(state, cardId);
  noteInstalledThisTurn(state, cardId);
  cardBecameNewObject(state, cardId);
  if (!fromArchives && !fromRd && !fromSetAside) {
    state.turn.corpInstalledFromHqThisTurn = true;
  }
  firePowerCounterOnAnyCorpInstall(state, cardId);
  noteFirstCorpCardInstallEachTurn(state);
  fireTdatd419OnFirstCorpInstall(state, cardId);
  if (server.kind === "remote") {
    noteFirstRemoteInstallThisTurn(state, server.id);
  }
  if (card.type !== "ice") {
    noteFirstCorpRootInstallEachTurn(state);
    noteFirstInstallInServerRootThisTurn(state, server.id, cardId);
  }
  // Amazon Industrial Zone: may immediately rez ice protecting this server (−N).
  if (card.type === "ice" && !state.pendingChoice) {
    for (const rid of server.root) {
      if (abilitiesSuppressed(state, rid)) continue;
      const up = state.cards[rid];
      const discount =
        up?.mayImmediatelyRezIceOnInstallProtectingThisServerDiscount;
      if (!up?.rezzed || typeof discount !== "number") continue;
      const pay = Math.max(0, (card.rezCost ?? 0) - discount);
      openPendingChoose(state, {
        sourceId: rid,
        chooser: "corp",
        options: [
          {
            id: `aiz-rez:${cardId}`,
            label: `Rez ${card.title} for ${pay}¢ (−${discount})`,
            effect: {
              op: "do",
              action: {
                kind: "rez_ice_with_discount",
                cardId,
                discount,
              },
            },
          },
          {
            id: "decline",
            label: "Decline",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "corp", amount: 0 },
            },
          },
        ],
        logLine: `${up.title} — may immediately rez ${card.title} (−${discount}¢).`,
      });
      break;
    }
  }
  return ok(state);
}

/**
 * Astrolabe-class "whenever the Corp creates a remote server" abilities meet
 * their condition at step 8.5.16e, after the install cost is paid. They
 * become pending at the checkpoint after the install (CR 10.3.1a), since the
 * install's only checkpoint is the one after its cost (CR 9.11.2a.ex1).
 */
function noteRunnerOnCorpRemoteServerCreated(state: GameState): void {
  for (const id of state.runner.installed) {
    const c = state.cards[id];
    if (!c?.onCorpRemoteServerCreated) continue;
    noteStoredConditional(state, {
      cardId: id,
      abilityKey: "on-corp-remote-server-created",
      effectKey: "onCorpRemoteServerCreated",
      controller: "runner",
      mandatory: true,
      logLine: `${c.title} becomes pending — Corp created a remote server.`,
    });
  }
}

function trashExistingRegions(
  state: GameState,
  server: Server,
  keepId: string,
): void {
  const toTrash = server.root.filter((id) => {
    if (id === keepId) return false;
    const existing = state.cards[id];
    if (!existing) return false;
    return (
      (existing.subtypes ?? []).includes("region") ||
      Boolean(existing.limitOnePerServer)
    );
  });
  for (const id of toTrash) {
    const card = state.cards[id];
    // A trash during the install keeps its installed face (CR 8.5.7).
    trashCard(state, id, {
      by: "corp",
      faceup: Boolean(card.rezzed) || Boolean(card.faceup),
    });
    log(
      state,
      `Trash ${card.title} — region limit (CR ${CR.trashing.number}).`,
    );
  }
}
