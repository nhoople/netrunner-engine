/**
 * The Corp install procedure (CR 8.5.16), the one place a Corp card becomes
 * installed. The basic action (`actions/installCorp.ts`) and every ability
 * that installs a Corp card call `installCorpCard`; the steps follow
 * CR 8.5.16:
 *
 * - a. The card goes to the play area with the face it will have once
 *   installed (`playArea.ts`), checked first so nothing moves for an
 *   install that cannot happen. A choice that pauses the install leaves it
 *   there, and each seat sees it there: facedown, only that a card is
 *   being installed (CR 10.2.2a).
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
 * Runner installs have their own procedure, `installRunnerCard`
 * (`installRunner.ts`).
 */
import { cloneState, log } from "../setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { recordEvent } from "../events.js";
import { evalEffect } from "../../effects/eval.js";
import { corpTrashRefused } from "../../effects/hostingAndTrash/corpTrash.js";
import { drawN } from "../../actions/phase.js";
import {
  corpInstallCost,
  payInstallCost,
} from "../keywordsAndCredits/costs.js";
import { creditsAvailableForInstall } from "../keywordsAndCredits/runnerCredits.js";
import { fireOnInstall } from "../triggers/cardLifecycleHooks.js";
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
import { canPayToRez, rezCard } from "../rez/rez.js";
import { revealCards } from "../visibility/reveal.js";
import { runnerSeesAccessedCard } from "../visibility/seatVisibility.js";
import { moveCard } from "../zones.js";
import {
  installSourceZone,
  landedFromPlayArea,
  placeInPlayArea,
  returnFromPlayArea,
} from "./playArea.js";
import { fireTdatd419OnFirstCorpInstall } from "../../effects/visibility/visibilityKinds.js";

/** Where the card is installed from. */
type CorpInstallSource =
  "hq" | "archives" | "rd" | "set-aside" | "runner-score";

const SOURCE_ZONES: Readonly<Record<CorpInstallSource, ZoneId>> = {
  hq: "corp:hq",
  archives: "corp:archives",
  rd: "corp:rd",
  // A card an ability found and set aside (CR 4.8.4), such as Tech
  // Startup's asset after R&D was shuffled.
  "set-aside": "corp:set-aside",
  // An agenda the Corp installs from the Runner's score area (IP
  // Enforcement).
  "runner-score": "runner:score",
};

const SOURCE_NAMES: Readonly<Record<CorpInstallSource, string>> = {
  hq: "HQ",
  archives: "Archives",
  rd: "R&D",
  "set-aside": "a set-aside zone",
  "runner-score": "the Runner's score area",
};

/**
 * How the install cost is met (CR 8.5.11): paid; the install cost ignored
 * ("ignoring the install cost", "at no install cost"), which leaves
 * additional costs such as Diwan's (CR 1.16.5a); every cost ignored
 * ("ignoring all costs", CR 1.16.5c); or lowered by a number of credits.
 */
export type CorpInstallCostMode =
  "pay" | "ignore" | "ignore_all" | { discount: number };

/** How an install differs from the basic action. */
export interface CorpInstallOptions {
  /**
   * The zone the card is installed from. Omitted: HQ for the basic action;
   * for an ability (`byAbility`), HQ, Archives, R&D, a set-aside zone or
   * the Runner's score area, wherever the card is.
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
  /**
   * Ice installed at this position protecting the server, counted from the
   * outermost (0) to the innermost (the number of ice there): "in any
   * position" (Timely Public Release), "in the innermost position" (Mti
   * Mwekundu), "in the same position as the ice that was trashed"
   * (Mutate); CR 8.5.2d "unless otherwise indicated". The position is
   * declared with the destination (CR 8.5.16b): ice trashed first does not
   * move it, so the new ice goes directly inward of the ice that was
   * outward of it and is still there.
   */
  icePosition?: number;
  /**
   * Installed faceup (CR 8.5.2, 1.2.1): Casting Call's instruction, or an
   * agenda the Corp chooses to install faceup under BANGUN ("You may
   * install agendas faceup").
   */
  faceup?: boolean;
  /** Advancement counters placed on it once installed. */
  advancements?: number;
  /**
   * "Install and rez": rezzed once installed (CR 8.5.15) by the rez step,
   * `rezCard`. true: ignoring the rez cost; "ignore_all": additional rez
   * costs too (CR 1.16.5c); "pay": paying the rez cost, `rezLess` less.
   * A card the Corp then cannot pay to rez is installed and revealed
   * (CR 8.5.13d, 8.7.2b.ex3), unless `rezIfAble`.
   */
  rezAfter?: boolean | "ignore_all" | "pay";
  /**
   * "Install and rez ... if able" (Ad Blitz): the install is refused when
   * the Corp could not then pay to rez the card (CR 8.5.13d.ex2).
   */
  rezIfAble?: boolean;
  /**
   * The part of "paying a total of N less" taken off the rez cost
   * (CR 1.16.2f); the rest is the install cost's `costMode` discount.
   */
  rezLess?: number;
  /**
   * Reanimation Protocol: 1 bad publicity once the card is rezzed paying,
   * unless it has this subtype. Set here only for the rez that follows an
   * additional-cost choice; `install_corp_card` checks the rest.
   */
  rezBadPublicityIfNotSubtype?: string;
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
    // Ice that cannot be trashed (a rezzed Architect) is not among them,
    // so it still counts toward the install cost (CR 8.5.6b, 1.2.1).
    return {
      may: server.ice.filter(
        (id) => id !== cardId && corpTrashRefused(state, id, "corp") === null,
      ),
      must: [],
    };
  }
  const others = server.root.filter((id) => id !== cardId);
  const must =
    card.type === "asset" || card.type === "agenda"
      ? others.filter((id) => {
          const type = state.cards[id]?.type;
          return type === "asset" || type === "agenda";
        })
      : isRegion(card)
        ? // A root holds one region (CR 3.6.5d): the one already there is
          // trashed with the other like cards (CR 8.5.6a, 8.5.16c).
          others.filter((id) => {
            const other = state.cards[id];
            return other !== undefined && isRegion(other);
          })
        : [];
  return { may: others, must };
}

/** A region, or a card with the same one-per-server limit (CR 3.6.5a). */
export function isRegion(card: CardInstance): boolean {
  return (
    (card.subtypes ?? []).includes("region") || Boolean(card.limitOnePerServer)
  );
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

/**
 * The zone `card` is installed from, or null when it is not in one it may
 * be. A card already waiting in the play area for this install (a choice
 * paused it, CR 8.5.16a) counts from where it came.
 */
function sourceOf(
  state: GameState,
  card: CardInstance,
  options: CorpInstallOptions,
): CorpInstallSource | null {
  const allowed: CorpInstallSource[] = options.source
    ? [options.source]
    : options.byAbility
      ? ["hq", "archives", "rd", "set-aside", "runner-score"]
      : ["hq"];
  const zone = installSourceZone(state, card.id);
  return allowed.find((s) => zone === SOURCE_ZONES[s]) ?? null;
}

/**
 * The additional cost to install a card in the root of or protecting
 * `serverId` (Diwan; CR 1.16.4). It is not part of the install cost, so
 * ignoring the install cost leaves it (CR 1.16.5a), and an effect that
 * installs a card does not force the Corp to pay it (CR 1.16.4c).
 */
export function additionalInstallCost(
  state: GameState,
  serverId: ServerId | null,
): number {
  if (!serverId) return 0;
  let extra = 0;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const diwan = state.cards[id];
    const n = diwan?.additionalCreditCostToInstallInChosenServer ?? 0;
    if (n > 0 && diwan?.chosenServerId === serverId) extra += n;
  }
  return extra;
}

/**
 * The install cost of `card` at `server` once `trashed` ice are gone
 * (CR 8.5.11a, 8.5.6b), and the additional cost there, apart.
 */
function installCostAt(
  state: GameState,
  card: CardInstance,
  server: Server | null,
  trashed: readonly string[],
): { cost: number; additional: number; firstIceFree: boolean } {
  const iceBefore = server
    ? server.ice.filter((id) => !trashed.includes(id)).length
    : 0;
  let cost = corpInstallCost(card, card.type === "ice" ? iceBefore : 0);
  const additional = additionalInstallCost(state, server?.id ?? null);
  // Network Exchange: only an installed, active copy raises the cost
  // (CR 1.8.3a, 1.8.4a), not one in the stack, grip or heap.
  if (card.type === "ice" && iceBefore > 0) {
    // The card flag first: whether a card's abilities are suppressed
    // resolves every blanking effect, too slow to ask of every card.
    for (const id of state.runner.installed) {
      const increase = state.cards[id]?.iceNotInnermostInstallCostIncrease;
      if (!increase || abilitiesSuppressed(state, id)) continue;
      cost += increase;
    }
  }
  const firstIceFree =
    card.type === "ice" &&
    !state.turn.ignoredFirstIceInstallCostThisTurn &&
    Object.values(state.cards).some(
      (other) =>
        other &&
        other.ignoreInstallCostFirstIceEachTurn &&
        other.zone === "corp:score" &&
        !abilitiesSuppressed(state, other.id),
    );
  if (firstIceFree) cost = 0;
  return { cost, additional, firstIceFree };
}

/** BANGUN: "You may install agendas faceup." */
export function corpMayInstallAgendasFaceup(state: GameState): boolean {
  const corpId = state.cards[state.corp.identityId];
  return (
    Boolean(corpId?.mayInstallAgendasFaceup) &&
    !abilitiesSuppressed(state, corpId!.id)
  );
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
  const printedFaceup =
    Boolean(card.installFaceup) || (card.subtypes ?? []).includes("public");
  const faceup = Boolean(options.faceup) || printedFaceup;
  // An agenda the Corp chose to install faceup under BANGUN: "This does
  // not make their abilities active" (CR 1.2.1).
  const inactive =
    card.type === "agenda" &&
    Boolean(options.faceup) &&
    !printedFaceup &&
    corpMayInstallAgendasFaceup(state);
  return { faceup, inactive };
}

/**
 * Whether `cardId` enters play faceup when installed with the declared face
 * `faceup` (BANGUN): it is placed faceup at step 8.5.16a, before its
 * destination is declared (CR 8.5.2, 8.5.16a, 1.2.1).
 */
export function corpInstallEntersFaceup(
  state: GameState,
  cardId: string,
  faceup: boolean,
): boolean {
  const card = state.cards[cardId];
  if (!card) return false;
  return installsFaceup(state, card, { faceup }).faceup;
}

/**
 * Install the Corp card `cardId` at `destination` (CR 8.5.16). Returns the
 * refusal, changing nothing, when the card cannot be installed there:
 * nothing is trashed or paid for an install that cannot happen (CR 1.16.1,
 * 8.5.14). A card already waiting in the play area for this install goes
 * back where it came from.
 */
export function installCorpCard(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: CorpInstallOptions = {},
): ApplyResult {
  state.turn.corpInstallInProgress = true;
  try {
    const result = installSteps(state, cardId, destination, options);
    // An install that does not happen puts the card back (CR 1.16.1, 8.5.14).
    if (!result.ok) returnFromPlayArea(state, cardId);
    return result;
  } finally {
    state.turn.corpInstallInProgress = false;
    state.turn.installDestinationServerId = undefined;
  }
}

/** What `planInstall` found: the install can go ahead as planned. */
interface InstallPlan {
  card: CardInstance;
  source: CorpInstallSource;
  runnerKnows: boolean;
  /** The destination server; null for a new remote (created at 8.5.16e) or a host. */
  server: Server | null;
  hostId: string | null;
  /**
   * For ice at a position the text names (`inwardOf`, `icePosition`): the
   * ice outward of that position when it was declared. Null: outermost.
   */
  outwardIce: string[] | null;
  /** Cards trashed at 8.5.16c: those that must go and those named. */
  trashFirst: string[];
  costMode: CorpInstallCostMode;
  hostIgnoresCost: boolean;
  costAt: (
    s: GameState,
    trashed: readonly string[],
  ) => { cost: number; firstIceFree: boolean };
  /** Whether the install can still happen once `trashFirst` are gone. */
  refusalAfterTrash: (s: GameState) => ApplyResult | null;
}

/**
 * "Install and rez ... if able": the Corp may install only a card it can
 * then pay to rez, from what the install cost leaves it (CR 8.5.13d.ex2,
 * 8.1.2d). Without "if able" it may install one it cannot rez, and
 * reveals it (CR 8.5.13d, 8.7.2b.ex3).
 */
function cannotPayRezAfter(
  s: GameState,
  card: CardInstance,
  options: CorpInstallOptions,
  installCost: number,
): ApplyResult | null {
  if (options.rezAfter !== "pay" || !options.rezIfAble) return null;
  if (card.type === "agenda") {
    return fail(`An agenda cannot be rezzed.`, [CR.installAndRez]);
  }
  // Credits that pay only install costs go first (CR 8.5.11).
  const installOnly = creditsAvailableForInstall(s, "corp") - s.corp.credits;
  const spentFirst = Math.max(0, installCost - installOnly);
  if (canPayToRez(s, card.id, { less: options.rezLess, spentFirst })) {
    return null;
  }
  return fail(`Insufficient credits to install and rez ${card.title}.`, [
    CR.installAndRez,
    CR.inherentRezCost,
  ]);
}

/**
 * Steps 8.5.16b–d checked before anything happens (CR 1.16.1, 8.5.14): the
 * source, the destination, the like cards and the cost. Changes nothing.
 */
function planInstall(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: CorpInstallOptions,
): { ok: false; refusal: ApplyResult } | { ok: true; plan: InstallPlan } {
  const refuse = (refusal: ApplyResult) => ({ ok: false as const, refusal });
  const card = state.cards[cardId];
  if (!card || card.side !== "corp") {
    return refuse(fail("Card not in Corp hand.", [CR.corpBasicInstall]));
  }
  const source = sourceOf(state, card, options);
  // A card the Runner accessed in HQ during this breach, still there (or
  // taken from there to the play area to be installed): they know which
  // card is installed (CR 7.3.1a).
  const runnerKnows =
    source === "hq" &&
    runnerSeesAccessedCard(state, cardId, installSourceZone(state, cardId));
  if (!source) {
    return refuse(
      fail(
        options.source
          ? `Card not in ${SOURCE_NAMES[options.source]}.`
          : "Card not in HQ.",
        [CR.corpBasicInstall],
      ),
    );
  }
  if (
    card.type !== "asset" &&
    card.type !== "agenda" &&
    card.type !== "ice" &&
    card.type !== "upgrade"
  ) {
    return refuse(
      fail("Corp install supports asset/agenda/ice/upgrade only.", [
        CR.installing,
      ]),
    );
  }
  const refused = corpInstallDestinationRefusal(state, card, destination);
  if (refused) return refuse(fail(refused.error, refused.cites));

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
    if (why) return refuse(fail(why, [CR.corpBasicInstall]));
    hostId = destination.hostId;
  } else if (destination.kind === "remote_root") {
    // Ice is not installed in the root of a server (CR 3.4.2); it goes to
    // the outermost position protecting the destination (CR 8.5.2d).
    if (card.type === "ice") {
      return refuse(
        fail("Ice is installed protecting a server, not in its root.", [
          CR.iceNotInRoot,
          CR.iceProtectsServer,
        ]),
      );
    }
    server = state.servers[destination.serverId] ?? null;
    if (!server) return refuse(fail("Unknown server.", [CR.corpInstallDest]));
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
      return refuse(
        fail("Destination must be a remote server.", [CR.agendaAssetRemote]),
      );
    }
  } else if (destination.kind === "protect") {
    server = state.servers[destination.serverId] ?? null;
    if (!server) return refuse(fail("Unknown server.", [CR.corpInstallDest]));
    if (card.type !== "ice") {
      return refuse(fail("Only ice protects a server.", [CR.corpBasicInstall]));
    }
  } else {
    return refuse(
      fail("Corp cannot install to runner .", [CR.corpBasicInstall]),
    );
  }
  const inwardOf = options.inwardOf;
  if (inwardOf !== undefined && (!server || !server.ice.includes(inwardOf))) {
    return refuse(
      fail("The ice to install inward of does not protect that server.", [
        CR.iceProtectsServer,
      ]),
    );
  }
  const at = options.icePosition;
  if (
    at !== undefined &&
    (!server ||
      card.type !== "ice" ||
      !Number.isInteger(at) ||
      at < 0 ||
      at > server.ice.length)
  ) {
    return refuse(
      fail("There is no such position protecting that server.", [
        CR.iceProtectsServer,
      ]),
    );
  }
  const outwardIce =
    server && inwardOf !== undefined
      ? server.ice.slice(0, server.ice.indexOf(inwardOf) + 1)
      : server && at !== undefined
        ? server.ice.slice(0, at)
        : null;

  // Step 8.5.16c, checked before anything happens: an asset or agenda
  // already in the root must go (CR 8.5.6a); other cards in the root, and
  // ice protecting the server (CR 8.5.6b), go if the Corp says so.
  const like = server
    ? likeCardsAtDestination(state, cardId, server.id)
    : { may: [], must: [] };
  const named = [...new Set(options.trashFirstIds ?? [])];
  const stray = named.find((id) => !like.may.includes(id));
  if (stray) {
    return refuse(
      fail(
        `${state.cards[stray]?.title ?? stray} is not a card the Corp may trash for this install.`,
        [CR.installTrashLikeCards],
      ),
    );
  }
  // In the order the Corp named them, then any it did not name that must
  // go. Archives is not ordered (CR 4.4.2), so putting the cards that must
  // go first would show which kind of card is installed (CR 10.2.2a).
  const trashFirst = [...new Set([...named, ...like.must])];

  // Step 8.5.16d's cost, known before the trash: ice trashed first is not
  // counted (CR 8.5.6b).
  const costMode = options.costMode ?? "pay";
  const hostIgnoresCost = Boolean(
    hostId && state.cards[hostId]?.hostsBioroidIceIgnoreInstallCost,
  );
  const costAt = (s: GameState, trashed: readonly string[]) => {
    const at = server ? (s.servers[server.id] ?? null) : null;
    const base = installCostAt(s, card, at, trashed);
    // Ignoring all costs removes the additional cost too (CR 1.16.5c);
    // ignoring the install cost leaves it (CR 1.16.5a).
    const additional = costMode === "ignore_all" ? 0 : base.additional;
    if (costMode === "ignore" || costMode === "ignore_all" || hostIgnoresCost) {
      return { cost: additional, firstIceFree: false };
    }
    if (typeof costMode === "object") {
      // "Paying N less" lowers the install cost; an additional cost is not
      // aggregated with it (CR 1.16.2b).
      return {
        cost: Math.max(0, base.cost - costMode.discount) + additional,
        firstIceFree: base.firstIceFree,
      };
    }
    return { cost: base.cost + additional, firstIceFree: base.firstIceFree };
  };
  // Whether the install can still happen once `trashFirst` are gone: the
  // root's one asset or agenda (CR 4.6.6e) and the cost (CR 8.5.11).
  const refusalAfterTrash = (s: GameState): ApplyResult | null => {
    const at = server ? s.servers[server.id] : undefined;
    if (
      at &&
      at.kind === "remote" &&
      (card.type === "asset" || card.type === "agenda") &&
      at.root.some((id) => {
        const other = s.cards[id];
        return other?.type === "asset" || other?.type === "agenda";
      })
    ) {
      return fail("A remote root can hold only one asset or agenda.", [
        CR.serverRoot,
      ]);
    }
    if (creditsAvailableForInstall(s, "corp") < costAt(s, trashFirst).cost) {
      return fail("Insufficient credits for install cost.", [
        { number: "8.5.11", id: "sec_install_cost" },
      ]);
    }
    return cannotPayRezAfter(s, card, options, costAt(s, trashFirst).cost);
  };
  if (
    creditsAvailableForInstall(state, "corp") < costAt(state, trashFirst).cost
  ) {
    return refuse(
      fail("Insufficient credits for install cost.", [
        { number: "8.5.11", id: "sec_install_cost" },
      ]),
    );
  }
  const rezRefused = cannotPayRezAfter(
    state,
    card,
    options,
    costAt(state, trashFirst).cost,
  );
  if (rezRefused) return refuse(rezRefused);

  return {
    ok: true,
    plan: {
      card,
      source,
      runnerKnows,
      server,
      hostId,
      outwardIce,
      trashFirst,
      costMode,
      hostIgnoresCost,
      costAt,
      refusalAfterTrash,
    },
  };
}

/** Each card trashed at 8.5.16c keeps its installed face (CR 8.5.7). */
function trashLikeCards(
  s: GameState,
  trashFirst: readonly string[],
  serverId: ServerId,
): void {
  for (const id of trashFirst) {
    const gone = s.cards[id];
    if (!gone) continue;
    const seen = Boolean(gone.rezzed) || Boolean(gone.faceup);
    trashCard(s, id, { by: "corp", faceup: seen });
    log(
      s,
      seen
        ? `Corp trashes ${gone.title} from ${serverId} before installing (CR ${CR.installTrashLikeCards.number}).`
        : `Corp trashes a facedown card from ${serverId} before installing (CR ${CR.installTrashLikeCards.number}, ${CR.archivesFacing.number}).`,
    );
  }
}

/**
 * Why the Corp cannot install `cardId` at `destination` with `options`, or
 * null when it can. Changes nothing. A copy of the game is made only when
 * cards would be trashed first, since a trash can be prevented or cost
 * credits (CR 1.16.1); every other check reads the game as it is.
 */
export function corpInstallRefusal(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: CorpInstallOptions = {},
): ApplyResult | null {
  const planned = planInstall(state, cardId, destination, options);
  if (!planned.ok) return planned.refusal;
  const { plan } = planned;
  if (plan.trashFirst.length === 0 || !plan.server) {
    return plan.refusalAfterTrash(state);
  }
  const trial = cloneState(state);
  trashLikeCards(trial, plan.trashFirst, plan.server.id);
  return plan.refusalAfterTrash(trial);
}

function installSteps(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: CorpInstallOptions,
): ApplyResult {
  const planned = planInstall(state, cardId, destination, options);
  if (!planned.ok) return planned.refusal;
  const {
    card,
    source,
    runnerKnows,
    hostId,
    outwardIce,
    trashFirst,
    costMode,
    hostIgnoresCost,
    costAt,
    refusalAfterTrash,
  } = planned.plan;
  let server = planned.plan.server;

  // A trash can be prevented, and a trash trigger can cost credits, so
  // the trash is first tried on a copy: an install that would fail after
  // it trashes nothing (CR 1.16.1).
  if (trashFirst.length > 0 && server) {
    const trial = cloneState(state);
    trashLikeCards(trial, trashFirst, server.id);
    const refusedLater = refusalAfterTrash(trial);
    if (refusedLater) return refusedLater;
  }

  // Step 8.5.16a: the card leaves its zone for the play area, with the
  // face it will have once installed (CR 8.5.16a). An agenda leaving the
  // score area does so before the cost, so what it hosted is trashed at
  // the cost-paid checkpoint (CR 1.13.13, its IP Enforcement example;
  // 10.3.1f).
  if (
    !placeInPlayArea(state, cardId, installsFaceup(state, card, options).faceup)
  ) {
    return fail(`${card.title} cannot leave where it is.`, [
      CR.installPlayArea,
    ]);
  }

  // Step 8.5.16c. The destination does not cease to exist meanwhile
  // (CR 8.5.9). Each trashed card keeps its installed face (CR 8.5.7).
  if (server) state.turn.installDestinationServerId = server.id;
  if (trashFirst.length > 0 && server) {
    trashLikeCards(state, trashFirst, server.id);
  }
  const refusedNow = refusalAfterTrash(state);
  if (refusedNow) return refusedNow;

  // Step 8.5.16d: pay, then the cost-paid checkpoint (CR 8.5.11c).
  const { cost, firstIceFree } = costAt(state, trashFirst);
  if (firstIceFree) {
    state.turn.ignoredFirstIceInstallCostThisTurn = true;
    log(state, `First ice this turn is installed ignoring its install cost.`);
  }
  payInstallCost(state, "corp", cost, card, server?.id);

  // Step 8.5.16e: create the new remote, then move the card there from
  // the play area.
  let createdRemote = false;
  if (destination.kind === "new_remote") {
    server = createRemoteServer(state);
    state.turn.installDestinationServerId = server.id;
    createdRemote = true;
    log(
      state,
      card.type === "ice"
        ? `Created ${server.id} by installing ice (CR ${CR.creatingRemotes.number} / ${CR.remoteExistence.number}).`
        : // Not the card's type: an agenda, asset or upgrade installed
          // facedown is hidden from the Runner, and so from any reader of
          // this line (CR 10.2.2a).
          `Created ${server.id} for a card in its root (CR ${CR.agendaAssetRemote.number}).`,
    );
  }
  const face = installsFaceup(state, card, options);
  card.rezzed = false;
  if (hostId) {
    installOnHost(state, cardId, hostId, { faceup: face.faceup });
  } else if (card.type === "ice") {
    if (outwardIce !== null) {
      // At the position the text names: directly inward of the ice that
      // was outward of it and is still there.
      const at = server!.ice.filter((id) => outwardIce.includes(id)).length;
      addIceAt(state, server!.id, cardId, at);
    } else {
      // New ice is outermost, so the Runner's ice moves one position
      // inward in the list (CR 6.2.6a).
      addOutermostIce(state, server!.id, cardId);
    }
    card.faceup = face.faceup;
  } else {
    moveCard(state, cardId, `server:${server!.id}:root`);
    card.faceup = face.faceup;
    if (face.inactive) card.faceupInstalledInactive = true;
  }
  landedFromPlayArea(state, cardId);
  if (card.type !== "upgrade") {
    card.advancementCounters = card.advancementCounters ?? 0;
  }
  if (createdRemote) corpCreatedRemote(state);
  if (server && card.type === "ice" && hostId === null && !outwardIce) {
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
  const ignored =
    costMode === "ignore" || costMode === "ignore_all" || hostIgnoresCost;
  const paid =
    cost > 0
      ? ` for ${cost}¢`
      : ignored
        ? costMode === "ignore_all"
          ? ", ignoring all costs"
          : ", ignoring the install cost"
        : "";
  const inwardTitle = options.inwardOf
    ? state.cards[options.inwardOf]?.title
    : undefined;
  const inward = inwardTitle
    ? ` inward of ${inwardTitle}`
    : card.type === "ice" && options.icePosition !== undefined
      ? options.icePosition === 0
        ? " in the outermost position"
        : ` in position ${options.icePosition + 1} from the outermost`
      : "";
  const known = runnerKnows
    ? ` The Runner knows this is ${card.title} (CR ${CR.visibilityAfterAccess.number}).`
    : "";
  log(
    state,
    host
      ? `Corp installs ${card.faceup ? card.title : "a card"} hosted on ${host.title}${paid} (CR ${CR.installing.number}).`
      : options.byAbility
        ? `Corp installs a card from ${SOURCE_NAMES[source]} on ${server!.id}${inward}${paid} (CR ${CR.installing.number}).${known}`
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
    rezAfterInstall(
      state,
      options.sourceCardId ?? cardId,
      cardId,
      options.rezAfter === true ? "ignore" : options.rezAfter,
      {
        less: options.rezLess ?? 0,
        ifAble: Boolean(options.rezIfAble),
        badPublicityIfNotSubtype: options.rezBadPublicityIfNotSubtype,
      },
    );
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

/**
 * Rez an installed card for "install and rez", ignoring its rez cost
 * (CR 8.5.15, 1.16.5), or paying it `less` less with `pay`.
 */
export function rezInstalledForInstallAndRez(
  state: GameState,
  cardId: string,
  { pay = false, less = 0 }: { pay?: boolean; less?: number } = {},
): ApplyResult {
  const card = state.cards[cardId];
  if (!card || card.type === "agenda" || !isInstalled(state, cardId)) {
    return fail("Only an installed ice, asset or upgrade is rezzed.", [
      CR.rezProcedure,
    ]);
  }
  return rezCard(
    state,
    cardId,
    pay ? { costMode: "pay", less } : { costMode: "ignore" },
  );
}

/**
 * The rez half of "install and rez" (CR 8.5.15). An agenda cannot be
 * rezzed, and the Corp need not pay an additional cost to rez
 * (CR 1.16.4c), except under "if able" (CR 8.5.13d.ex2); when it is
 * not rezzed, the installed card is revealed instead (CR 8.5.13d).
 */
function rezAfterInstall(
  state: GameState,
  sourceId: string,
  cardId: string,
  mode: "ignore" | "ignore_all" | "pay",
  {
    less,
    ifAble,
    badPublicityIfNotSubtype,
  }: { less: number; ifAble: boolean; badPublicityIfNotSubtype?: string },
): void {
  const card = state.cards[cardId];
  if (!card || !isInstalled(state, cardId)) return;
  const pay = mode === "pay";
  // An agenda cannot be rezzed, and a card the Corp can no longer pay to
  // rez is not rezzed (CR 1.16.4b): either is revealed (CR 8.5.13d).
  if (
    card.type === "agenda" ||
    (pay && !canPayToRez(state, cardId, { less }))
  ) {
    revealCards(state, [cardId], sourceId, CR.revealForInstallAndRez);
    return;
  }
  const rez = () => {
    const r = rezInstalledForInstallAndRez(state, cardId, { pay, less });
    if (!r.ok)
      revealCards(state, [cardId], sourceId, CR.revealForInstallAndRez);
  };
  const hasAdditionalCost =
    Boolean(card.rezAdditionalCostForfeitAgenda) ||
    Boolean(card.rezAdditionalCostDerezSubtype) ||
    Boolean(card.rezAdditionalCost);
  if (!hasAdditionalCost || mode === "ignore_all") {
    rez();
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
              action: pay
                ? {
                    kind: "rez_installed_paying" as const,
                    cardId,
                    less,
                    ...(badPublicityIfNotSubtype
                      ? { badPublicityIfNotSubtype }
                      : {}),
                  }
                : {
                    kind: "rez_installed_card_ignoring_costs" as const,
                    cardId,
                  },
            },
          ],
        },
      })),
      // "If able": the Corp cannot decline the additional cost
      // (CR 8.5.13d.ex2).
      ...(ifAble
        ? []
        : [
            {
              id: "install-rez-decline",
              label: `Do not pay the additional cost to rez ${card.title}`,
              effect: reveal,
            },
          ]),
    ],
    logLine: ifAble
      ? `${card.title} has an additional cost to rez, which the Corp must pay (CR 8.5.13d).`
      : `${card.title} has an additional cost to rez; the Corp may decline it (CR ${CR.mustNotForceAdditionalCost.number}).`,
  });
}
