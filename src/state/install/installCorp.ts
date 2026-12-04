/**
 * The Corp install procedure (CR 8.5.16), the one place a Corp card becomes
 * installed. The basic action (`actions/installCorp.ts`) and every ability
 * that installs a Corp card call `installCorpCard`; the steps follow
 * CR 8.5.16:
 *
 * - b. The destination: an existing server (an agenda or asset in a remote
 *   root, an upgrade in any root, ice protecting a server; CR 8.5.2a–d), a
 *   new remote server (CR 8.5.2a), or a host that lets the card be installed
 *   onto it (CR 8.5.1a: Awakening Center, Full Immersion RecStudio).
 * - c. Like cards: an agenda or asset already in a remote root must go, and
 *   the Corp may trash any other card in the root or any ice already
 *   protecting the server (CR 8.5.6a, 8.5.6b). Each keeps the face it had
 *   while installed (CR 8.5.7).
 * - d. The install cost (CR 8.5.11a, 1.16.6b), paid or ignored (CR 8.5.11)
 *   or lowered, then the cost-paid checkpoint (CR 8.5.11c, 10.3.4), which
 *   `payInstallCost` runs even for a cost of 0.
 * - e. A new remote server is created only now (`createRemoteServer`,
 *   CR 8.5.16e), and the card moves to its location with `moveCard`
 *   (CR 4.1.2), facedown and unrezzed unless its text says otherwise
 *   (CR 8.5.2). The destination does not cease to exist meanwhile (CR 8.5.9).
 * - f. "When installed" abilities and the other install hooks; an
 *   `install_card` event is recorded. Then, for "install and rez" or
 *   "install and place advancement counters", the rez (CR 8.5.15, 8.5.13d)
 *   or the counters.
 *
 * Runner installs are area 6's (`actions/installRunner.ts`).
 */
import { log } from "../setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { recordEvent } from "../events.js";
import { evalEffect } from "../../effects/eval.js";
import { drawN } from "../../actions/phase.js";
import {
  corpInstallCost,
  payInstallCost,
} from "../keywordsAndCredits/costs.js";
import { creditsAvailableForInstall } from "../keywordsAndCredits/runnerCredits.js";
import { fireOnInstall, fireOnRez } from "../triggers/cardLifecycleHooks.js";
import { noteStoredConditional } from "../triggers/storedConditionalHooks.js";
import { noteInstalledThisTurn } from "./programHardwareInstall.js";
import { cardBecameNewObject } from "../turnAndActions/turn.js";
import { firePowerCounterOnAnyCorpInstall } from "../counters/powerCounters.js";
import {
  noteFirstCorpCardInstallEachTurn,
  noteFirstCorpRootInstallEachTurn,
  noteFirstInstallInServerRootThisTurn,
  noteFirstRemoteInstallThisTurn,
} from "../hostingAndTrash/trashHooks.js";
import type { ApplyResult, InstallDestination } from "../types/actions.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type { RuleCite } from "../types/restrictions.js";
import type { Server, ServerId } from "../types/servers.js";
import type { ZoneId } from "../types/shared.js";
import { fx } from "../../effects/ir/fx.js";
import type { Effect } from "../../effects/ir/effect.js";
import { CR } from "../../timing/labels.js";
import { installBlockReason } from "../cardFlags/staticFlags.js";
import { onCorpCardInstalledInRemote } from "../cardFlags/cardDeclarations.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
import { fireOnInstallFromNonHq } from "../triggers/miscConditionalHooks.js";
import { trashCard } from "../hostingAndTrash/trash.js";
import {
  installOnHost,
  withCorpCardsInstalledOnThem,
} from "../hostingAndTrash/host.js";
import {
  addIceAt,
  addOutermostIce,
} from "../uninstallAndPosition/runPosition.js";
import { isInstalled } from "../uninstallAndPosition/uninstall.js";
import { removeCardFromCurrentZone } from "../turnAndActions/scoring.js";
import { revealCards } from "../visibility/reveal.js";
import { moveCard } from "../zones.js";
import { fireTdatd419OnFirstCorpInstall } from "../../effects/visibility/visibilityKinds.js";

/** Where the card is installed from. */
type CorpInstallSource = "hq" | "archives" | "rd" | "set-aside";

const SOURCE_ZONES: Readonly<Record<CorpInstallSource, ZoneId>> = {
  hq: "corp:hq",
  archives: "corp:archives",
  rd: "corp:rd",
  // A card an ability found and set aside (CR 4.8.4), such as Tech
  // Startup's asset after R&D was shuffled.
  "set-aside": "corp:set-aside",
};

const SOURCE_NAMES: Readonly<Record<CorpInstallSource, string>> = {
  hq: "HQ",
  archives: "Archives",
  rd: "R&D",
  "set-aside": "a set-aside zone",
};

/**
 * How the install cost is met (CR 8.5.11): paid, ignored ("ignoring all
 * costs", "at no install cost"), or lowered by a number of credits.
 */
type CorpInstallCostMode = "pay" | "ignore" | { discount: number };

/** How an install differs from the basic action. */
export interface CorpInstallOptions {
  /**
   * The zone the card is installed from. Omitted: HQ for the basic action;
   * for an ability (`byAbility`), HQ, Archives, R&D or a set-aside zone,
   * wherever the card is.
   */
  source?: CorpInstallSource;
  /** An ability installs the card, not the basic action (CR 5.2.6d). */
  byAbility?: boolean;
  /** The card whose ability installs it, for reveals and choices. */
  sourceCardId?: string;
  /** Paid by default. */
  costMode?: CorpInstallCostMode;
  /**
   * The host's own ability installs the card onto it (Worlds Plaza), the
   * only way such a host takes a card (CR 1.13.6b).
   */
  byHostAbility?: boolean;
  /**
   * Cards in the destination the Corp trashes first (CR 8.5.6a, 8.5.6b).
   * An asset or agenda that must go is trashed whether or not it is named.
   */
  trashFirstIds?: readonly string[];
  /**
   * Ice installed directly inward from this installed ice, not outermost
   * (Brân 1.0; CR 8.5.2d "unless otherwise indicated").
   */
  inwardOf?: string;
  /** Installed faceup (Casting Call), not facedown (CR 8.5.2, 1.2.1). */
  faceup?: boolean;
  /** Advancement counters placed on it once installed. */
  advancements?: number;
  /** "Install and rez": rezzed, ignoring all costs, once installed (CR 8.5.15). */
  rezAfter?: boolean;
}

function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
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

function remoteServerCount(state: GameState): number {
  return Object.values(state.servers).filter((s) => s.kind === "remote").length;
}

function canCreateAnotherRemote(state: GameState): boolean {
  const idCard = state.cards[state.corp.identityId];
  const max = idCard?.maxRemoteServers;
  if (max === undefined) return true;
  return remoteServerCount(state) < max;
}

/**
 * Create a new remote server, with no cards yet (CR 4.6.8b, 8.5.16e), and
 * return it. Its id is `remote-<n>`, numbered in creation order and never
 * reused. This is the one writer of a new server: the install procedure
 * calls it at step 8.5.16e, and test setup (`putCard`) calls it to have a
 * remote to put a card in. It runs no "when the Corp creates a server"
 * ability: the install procedure does (`installCorpCard`).
 */
export function createRemoteServer(state: GameState): Server {
  let n = Math.max(1, state.nextRemoteNumber ?? 1);
  // A number already taken (a state built by hand) is skipped.
  while (state.servers[`remote-${n}` as ServerId]) n += 1;
  const id = `remote-${n}` as ServerId;
  state.nextRemoteNumber = n + 1;
  const server: Server = { id, kind: "remote", ice: [], root: [] };
  state.servers[id] = server;
  return server;
}

/**
 * Move an installed card from its server's root to `serverId`'s root, as an
 * ability directs (CR 4.6.6b: Bernice Mai's and Port Anson Grid's moves).
 * It stays installed, rezzed or not, and the same object, since it stays in
 * the play area (CR 1.12.4). Returns false, moving nothing, when it is not
 * in a root or the server does not exist.
 */
export function moveCardToRoot(
  state: GameState,
  cardId: string,
  serverId: ServerId,
): boolean {
  const card = state.cards[cardId];
  if (!card || !/^server:[^:]+:root$/.test(card.zone)) return false;
  if (!state.servers[serverId]) return false;
  return moveCard(state, cardId, `server:${serverId}:root`);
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
    // A card installed onto a root card counts too (CR 8.5.1a).
    for (const rid of withCorpCardsInstalledOnThem(state, [
      ...serverObj.root,
      ...serverObj.ice,
    ])) {
      if (abilitiesSuppressed(state, rid)) continue;
      const card = state.cards[rid];
      if (!card?.rezzed) continue;
      const n = card.gainCreditsOnCreateServer;
      if (typeof n === "number" && n > 0) total += n;
    }
  }
  return total;
}

/**
 * The abilities met when the Corp creates a remote server by installing a
 * card (CR 8.5.16e): Near-Earth Hub's draw, Hijacked Router's credit loss,
 * Turtlebacks' gain, and Astrolabe-class Runner abilities, which become
 * pending at the checkpoint after the install (CR 10.3.1a; the install's
 * only checkpoint is the one after its cost, CR 9.11.2a.ex1).
 */
function corpCreatedRemote(state: GameState): void {
  state.turn.remotesCreatedThisTurn += 1;
  const idCard = state.cards[state.corp.identityId];
  if (
    idCard?.drawOnFirstRemoteCreated &&
    !abilitiesSuppressed(state, idCard.id) &&
    state.turn.remotesCreatedThisTurn === 1
  ) {
    const n = idCard.drawOnFirstRemoteCreated;
    log(state, `${idCard.title} — draw ${n} (first remote this turn).`);
    drawN(state, "corp", n);
  }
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
  for (const serverObj of Object.values(state.servers)) {
    // A card installed onto a root card counts too (CR 8.5.1a).
    for (const rid of withCorpCardsInstalledOnThem(state, [
      ...serverObj.root,
      ...serverObj.ice,
    ])) {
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

/**
 * Why the Corp may not install `card` at `destination`: a "cannot install"
 * restriction (Apex-class, regions, Unscheduled Maintenance), a limit on
 * remote servers, or a card that may only be installed in particular
 * servers (Research Station, Zato City Grid; CR 8.5.12, 1.2.1). Null when
 * the destination is allowed. The legal-action list's install candidates
 * and `installCorpCard` both read this.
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
  // An unknown server is installCorpCard's own refusal, with its own reason.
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
    if (
      destination.kind === "host_card" ||
      destination.kind === "host_upgrade"
    ) {
      return only;
    }
  }
  return null;
}

/**
 * Why `card` cannot be installed onto `hostId` (CR 8.5.1a), or null. A host
 * lets a Corp card be installed onto it only by its own ability, which is
 * active only while it is rezzed: Awakening Center takes bioroid ice at no
 * install cost (`hostsBioroidIceIgnoreInstallCost`), Full Immersion
 * RecStudio up to 2 assets or agendas (`hostAssetsOrAgendas`,
 * `maxHostedCards`; CR 1.13.6a). A host whose own ability installs cards
 * onto it (Worlds Plaza, `byHostAbility`) takes them only that way
 * (CR 1.13.6b). The host must be installed.
 */
export function corpHostRefusal(
  state: GameState,
  card: CardInstance,
  hostId: string,
  byHostAbility = false,
): string | null {
  const host = state.cards[hostId];
  if (!host || host.side !== "corp" || !isInstalled(state, hostId)) {
    return "The host is not an installed Corp card.";
  }
  if (!host.rezzed || abilitiesSuppressed(state, hostId)) {
    return `${host.title} has no active ability that lets a card be installed onto it.`;
  }
  const isBioroidIce =
    card.type === "ice" && (card.subtypes ?? []).includes("bioroid");
  const takesIt = byHostAbility
    ? !host.hostAssetsOnly || card.type === "asset"
    : (host.hostsBioroidIceIgnoreInstallCost && isBioroidIce) ||
      (host.hostAssetsOrAgendas &&
        (card.type === "asset" || card.type === "agenda"));
  if (!takesIt) {
    return `${card.title} cannot be installed onto ${host.title}.`;
  }
  const max = host.maxHostedCards;
  if (max !== undefined && (host.hostedCardIds ?? []).length >= max) {
    return `${host.title} already hosts ${max} cards.`;
  }
  return null;
}

/** The zone `cardId` is installed from, or null when it is not in one it may be. */
function sourceOf(
  card: CardInstance,
  options: CorpInstallOptions,
): CorpInstallSource | null {
  const allowed: CorpInstallSource[] = options.source
    ? [options.source]
    : options.byAbility
      ? ["hq", "archives", "rd", "set-aside"]
      : ["hq"];
  return allowed.find((s) => card.zone === SOURCE_ZONES[s]) ?? null;
}

/** The install cost of `card` at `server` once `trashed` ice are gone (CR 8.5.11a, 8.5.6b). */
function installCostAt(
  state: GameState,
  card: CardInstance,
  server: Server | null,
  trashed: readonly string[],
): { cost: number; firstIceFree: boolean } {
  const iceBefore = server
    ? server.ice.filter((id) => !trashed.includes(id)).length
    : 0;
  let cost = corpInstallCost(card, card.type === "ice" ? iceBefore : 0);
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const diwan = state.cards[id];
    const extra = diwan?.additionalCreditCostToInstallInChosenServer ?? 0;
    if (extra > 0 && server && diwan?.chosenServerId === server.id) {
      cost += extra;
    }
  }
  // Network Exchange: only an installed, active copy raises the cost
  // (CR 1.8.3a, 1.8.4a), not one in the stack, grip or heap.
  if (card.type === "ice" && iceBefore > 0) {
    for (const id of state.runner.installed) {
      if (abilitiesSuppressed(state, id)) continue;
      cost += state.cards[id]?.iceNotInnermostInstallCostIncrease ?? 0;
    }
  }
  const firstIceFree =
    card.type === "ice" &&
    !state.turn.ignoredFirstIceInstallCostThisTurn &&
    Object.values(state.cards).some(
      (other) =>
        other &&
        !abilitiesSuppressed(state, other.id) &&
        other.ignoreInstallCostFirstIceEachTurn &&
        other.zone === "corp:score",
    );
  if (firstIceFree) cost = 0;
  return { cost, firstIceFree };
}

/** Whether the card enters faceup (CR 8.5.2, 1.2.1). */
function installsFaceup(
  state: GameState,
  card: CardInstance,
  options: CorpInstallOptions,
): { faceup: boolean; inactive: boolean } {
  if (card.type === "ice") {
    return { faceup: Boolean(options.faceup), inactive: false };
  }
  const corpId = state.cards[state.corp.identityId];
  const bangun =
    card.type === "agenda" && Boolean(corpId?.mayInstallAgendasFaceup);
  const faceup =
    Boolean(options.faceup) ||
    Boolean(card.installFaceup) ||
    (card.subtypes ?? []).includes("public") ||
    bangun;
  return { faceup, inactive: bangun };
}

/**
 * Install the Corp card `cardId` at `destination` (CR 8.5.16). Returns the
 * refusal, changing nothing, when the card cannot be installed there:
 * nothing is trashed or paid for an install that cannot happen (CR 1.16.1,
 * 8.5.14).
 */
export function installCorpCard(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: CorpInstallOptions = {},
): ApplyResult {
  state.turn.corpInstallInProgress = true;
  try {
    return installSteps(state, cardId, destination, options);
  } finally {
    state.turn.corpInstallInProgress = false;
    state.turn.installDestinationServerId = undefined;
  }
}

function installSteps(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: CorpInstallOptions,
): ApplyResult {
  const card = state.cards[cardId];
  if (!card || card.side !== "corp") {
    return fail("Card not in Corp hand.", [CR.corpBasicInstall]);
  }
  const source = sourceOf(card, options);
  if (!source) {
    return fail(
      options.source
        ? `Card not in ${SOURCE_NAMES[options.source]}.`
        : "Card not in HQ.",
      [CR.corpBasicInstall],
    );
  }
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

  // Step 8.5.16b: the destination. A new remote is created only at
  // 8.5.16e, once the cost is paid.
  let server: Server | null = null;
  let hostId: string | null = null;
  if (destination.kind === "new_remote") {
    server = null;
  } else if (
    destination.kind === "host_upgrade" ||
    destination.kind === "host_card"
  ) {
    const why = corpHostRefusal(
      state,
      card,
      destination.hostId,
      options.byHostAbility,
    );
    if (why) return fail(why, [CR.corpBasicInstall]);
    hostId = destination.hostId;
  } else if (destination.kind === "remote_root") {
    // Ice is not installed in the root of a server (CR 3.4.2); it goes to
    // the outermost position protecting the destination (CR 8.5.2d).
    if (card.type === "ice") {
      return fail("Ice is installed protecting a server, not in its root.", [
        CR.iceNotInRoot,
        CR.iceProtectsServer,
      ]);
    }
    server = state.servers[destination.serverId] ?? null;
    if (!server) return fail("Unknown server.", [CR.corpInstallDest]);
    // Upgrades (and installServers-gated cards) may target central roots;
    // assets and agendas need a remote unless installServers allows the
    // central (CR 8.5.2b, 8.5.2c).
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
    server = state.servers[destination.serverId] ?? null;
    if (!server) return fail("Unknown server.", [CR.corpInstallDest]);
    if (card.type !== "ice") {
      return fail("Only ice protects a server.", [CR.corpBasicInstall]);
    }
  } else {
    return fail("Corp cannot install to runner .", [CR.corpBasicInstall]);
  }
  const inwardOf = options.inwardOf;
  if (inwardOf !== undefined && (!server || !server.ice.includes(inwardOf))) {
    return fail("The ice to install inward of does not protect that server.", [
      CR.iceProtectsServer,
    ]);
  }

  // Step 8.5.16c, checked before anything happens: an asset or agenda
  // already in the root must go (CR 8.5.6a); other cards in the root, and
  // ice protecting the server (CR 8.5.6b), go if the Corp says so.
  const like = server
    ? likeCardsAtDestination(state, cardId, server.id)
    : { may: [], must: [] };
  const named = [...new Set(options.trashFirstIds ?? [])];
  const stray = named.find((id) => !like.may.includes(id));
  if (stray) {
    return fail(
      `${state.cards[stray]?.title ?? stray} is not a card the Corp may trash for this install.`,
      [CR.installTrashLikeCards],
    );
  }
  const trashFirst = [...new Set([...like.must, ...named])];

  // Step 8.5.16d's cost, known before the trash: ice trashed first is not
  // counted (CR 8.5.6b).
  const costMode = options.costMode ?? "pay";
  const hostIgnoresCost = Boolean(
    hostId && state.cards[hostId]?.hostsBioroidIceIgnoreInstallCost,
  );
  const costAt = (trashed: readonly string[]) => {
    const { cost, firstIceFree } = installCostAt(state, card, server, trashed);
    if (costMode === "ignore" || hostIgnoresCost) {
      return { cost: 0, firstIceFree: false };
    }
    if (typeof costMode === "object") {
      return { cost: Math.max(0, cost - costMode.discount), firstIceFree };
    }
    return { cost, firstIceFree };
  };
  if (creditsAvailableForInstall(state, "corp") < costAt(trashFirst).cost) {
    return fail("Insufficient credits for install cost.", [
      { number: "8.5.11", id: "sec_install_cost" },
    ]);
  }

  // Step 8.5.16c. The destination does not cease to exist meanwhile
  // (CR 8.5.9). Each trashed card keeps its installed face (CR 8.5.7).
  if (server) state.turn.installDestinationServerId = server.id;
  const iceOutward =
    inwardOf !== undefined && server
      ? server.ice.slice(0, server.ice.indexOf(inwardOf) + 1)
      : [];
  for (const id of trashFirst) {
    const gone = state.cards[id];
    if (!gone) continue;
    const seen = Boolean(gone.rezzed) || Boolean(gone.faceup);
    trashCard(state, id, { by: "corp", faceup: seen });
    log(
      state,
      seen
        ? `Corp trashes ${gone.title} from ${server!.id} before installing (CR ${CR.installTrashLikeCards.number}).`
        : `Corp trashes a facedown card from ${server!.id} before installing (CR ${CR.installTrashLikeCards.number}, ${CR.archivesFacing.number}).`,
    );
  }
  if (
    server &&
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

  // Step 8.5.16d: pay, then the cost-paid checkpoint (CR 8.5.11c).
  const { cost, firstIceFree } = costAt(trashFirst);
  if (creditsAvailableForInstall(state, "corp") < cost) {
    return fail("Insufficient credits for install cost.", [
      { number: "8.5.11", id: "sec_install_cost" },
    ]);
  }
  if (firstIceFree) {
    state.turn.ignoredFirstIceInstallCostThisTurn = true;
    log(state, `First ice this turn is installed ignoring its install cost.`);
  }
  payInstallCost(state, "corp", cost, card, server?.id);

  // Step 8.5.16a's move out of its zone; it is not yet installed.
  removeCardFromCurrentZone(state, cardId);
  // Step 8.5.16e: create the new remote, then move the card there.
  let createdRemote = false;
  if (destination.kind === "new_remote") {
    server = createRemoteServer(state);
    state.turn.installDestinationServerId = server.id;
    createdRemote = true;
    log(
      state,
      card.type === "ice"
        ? `Created ${server.id} by installing ice (CR ${CR.creatingRemotes.number} / ${CR.remoteExistence.number}).`
        : `Created ${server.id} for ${card.type} (CR ${CR.agendaAssetRemote.number}).`,
    );
  }
  const face = installsFaceup(state, card, options);
  card.rezzed = false;
  if (hostId) {
    installOnHost(state, cardId, hostId, { faceup: face.faceup });
  } else if (card.type === "ice") {
    if (inwardOf !== undefined) {
      // Directly inward of `inwardOf`: after the ice that was outward of
      // it, and it, that are still there.
      const at = server!.ice.filter((id) => iceOutward.includes(id)).length;
      addIceAt(state, server!.id, cardId, at);
    } else {
      // New ice is outermost, so the Runner's ice moves one position
      // inward in the list (CR 6.2.6a).
      addOutermostIce(state, server!.id, cardId);
    }
    card.faceup = face.faceup;
  } else {
    if ((card.subtypes ?? []).includes("region")) {
      trashExistingRegions(state, server!, cardId);
    }
    moveCard(state, cardId, `server:${server!.id}:root`);
    card.faceup = face.faceup;
    if (face.inactive) card.faceupInstalledInactive = true;
  }
  if (card.type !== "upgrade") {
    card.advancementCounters = card.advancementCounters ?? 0;
  }
  if (createdRemote) corpCreatedRemote(state);
  if (server && card.type === "ice" && hostId === null && !inwardOf) {
    if (
      state.run?.attackedServerId === server.id &&
      typeof state.run.position === "number"
    ) {
      log(
        state,
        `The new ice is outward of the Runner, who keeps their position (CR ${CR.iceChangeOutward.number}).`,
      );
    }
  }
  if (server && hostId === null && card.type !== "ice") {
    if (server.kind === "remote") onCorpCardInstalledInRemote(state);
  }

  const host = hostId ? state.cards[hostId] : undefined;
  const paid =
    costMode === "ignore" || hostIgnoresCost
      ? ", ignoring the install cost"
      : cost > 0
        ? ` for ${cost}¢`
        : "";
  const inwardTitle = options.inwardOf
    ? state.cards[options.inwardOf]?.title
    : undefined;
  const inward = inwardTitle ? ` inward of ${inwardTitle}` : "";
  log(
    state,
    host
      ? `Corp installs ${card.faceup ? card.title : "a card"} hosted on ${host.title}${paid} (CR ${CR.installing.number}).`
      : options.byAbility
        ? `Corp installs a card from ${SOURCE_NAMES[source]} on ${server!.id}${inward}${paid} (CR ${CR.installing.number}).`
        : `Corp installs ${card.title} on ${server!.id} (CR ${CR.corpBasicInstall.number}, ${CR.installing.number}).`,
  );
  recordEvent(state, {
    kind: "install_card",
    card: cardId,
    server: hostId ? null : server!.id,
    host: hostId,
    newServer: createdRemote,
    cost,
  });

  // Step 8.5.16f.
  if (card.type === "ice") {
    // Server Diagnostics: trash when the Corp installs any ice, onto a host
    // too (its text has no "protecting a server", CR 1.2.1).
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
  }
  if (source !== "hq" && card.onInstallFromNonHq) {
    fireOnInstallFromNonHq(state, cardId);
  }
  fireOnInstall(state, cardId);
  noteInstalledThisTurn(state, cardId);
  cardBecameNewObject(state, cardId);
  if (source === "hq") state.turn.corpInstalledFromHqThisTurn = true;
  firePowerCounterOnAnyCorpInstall(state, cardId);
  noteFirstCorpCardInstallEachTurn(state);
  fireTdatd419OnFirstCorpInstall(state, cardId);
  if (server && hostId === null && server.kind === "remote") {
    noteFirstRemoteInstallThisTurn(state, server.id);
  }
  if (server && hostId === null && card.type !== "ice") {
    noteFirstCorpRootInstallEachTurn(state);
    noteFirstInstallInServerRootThisTurn(state, server.id, cardId);
  }
  if (server && hostId === null && card.type === "ice") {
    offerAmazonIndustrialZoneRez(state, server, card);
  }

  // After the install: counters, then the rez of "install and rez".
  if ((options.advancements ?? 0) > 0) {
    card.advancementCounters =
      (card.advancementCounters ?? 0) + options.advancements!;
  }
  if (options.rezAfter) {
    rezAfterInstall(state, options.sourceCardId ?? cardId, cardId);
  }
  return { ok: true, state };
}

/** Amazon Industrial Zone: may immediately rez ice protecting this server (−N). */
function offerAmazonIndustrialZoneRez(
  state: GameState,
  server: Server,
  card: CardInstance,
): void {
  if (state.pendingChoice) return;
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
          id: `aiz-rez:${card.id}`,
          label: `Rez ${card.title} for ${pay}¢ (−${discount})`,
          effect: {
            op: "do",
            action: {
              kind: "rez_ice_with_discount",
              cardId: card.id,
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
    return;
  }
}

/** A root holds one region (CR 3.6.5): an installed region already there is trashed. */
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
    const card = state.cards[id]!;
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

/** Rez an installed card, ignoring all costs (CR 8.5.15). */
export function rezInstalledIgnoringCosts(
  state: GameState,
  cardId: string,
): void {
  const card = state.cards[cardId];
  if (!card || card.type === "agenda" || !isInstalled(state, cardId)) return;
  card.rezzed = true;
  card.faceup = true;
  if ((card.hostedCreditsOnInstall ?? 0) > 0) {
    card.hostedCredits = card.hostedCreditsOnInstall;
  }
  if ((card.recurringCreditsMax ?? 0) > 0) {
    card.recurringCredits = card.recurringCreditsMax;
  }
  if ((card.badPublicityCountersOnRez ?? 0) > 0) {
    card.badPublicityCounters = card.badPublicityCountersOnRez;
  }
  log(
    state,
    `Rez ${card.title}, ignoring costs (CR ${CR.installAndRez.number}).`,
  );
  fireOnRez(state, cardId);
}

/**
 * The rez half of "install and rez" (CR 8.5.15). An agenda cannot be
 * rezzed, and the Corp need not pay an additional cost to rez
 * (CR 1.16.4c); in both cases the installed card is revealed instead
 * (CR 8.5.13d).
 */
function rezAfterInstall(
  state: GameState,
  sourceId: string,
  cardId: string,
): void {
  const card = state.cards[cardId];
  if (!card || !isInstalled(state, cardId)) return;
  if (card.type === "agenda") {
    revealCards(state, [cardId], sourceId, CR.revealForInstallAndRez);
    return;
  }
  const hasAdditionalCost =
    Boolean(card.rezAdditionalCostForfeitAgenda) ||
    Boolean(card.rezAdditionalCostDerezSubtype) ||
    Boolean(card.rezAdditionalCost);
  if (!hasAdditionalCost) {
    rezInstalledIgnoringCosts(state, cardId);
    return;
  }
  const agendas = card.rezAdditionalCostForfeitAgenda
    ? state.corp.scoreArea.filter((id) => !state.cards[id]?.cannotForfeit)
    : [];
  const reveal: Effect = {
    op: "do",
    action: { kind: "reveal_installed_to_verify", cardId, forRez: true },
  };
  if (agendas.length === 0 || state.pendingChoice) {
    // The additional cost is not paid, so the card is not rezzed.
    revealCards(state, [cardId], sourceId, CR.revealForInstallAndRez);
    return;
  }
  openPendingChoose(state, {
    sourceId,
    chooser: "corp",
    options: [
      ...agendas.map((agendaId) => ({
        id: `install-rez-forfeit:${agendaId}`,
        label: `Forfeit ${state.cards[agendaId]!.title} to rez ${card.title}`,
        effect: {
          op: "seq" as const,
          effects: [
            {
              op: "do" as const,
              action: {
                kind: "forfeit_scored_agenda" as const,
                cardId: agendaId,
              },
            },
            {
              op: "do" as const,
              action: {
                kind: "rez_installed_card_ignoring_costs" as const,
                cardId,
              },
            },
          ],
        },
      })),
      {
        id: "install-rez-decline",
        label: `Do not pay the additional cost to rez ${card.title}`,
        effect: reveal,
      },
    ],
    logLine: `${card.title} has an additional cost to rez; the Corp may decline it (CR ${CR.mustNotForceAdditionalCost.number}).`,
  });
}
