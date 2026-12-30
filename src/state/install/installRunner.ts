/**
 * The Runner install procedure (CR 8.5.16), the one place a Runner card
 * becomes installed, as `installCorpCard` (`installCorp.ts`) is for the
 * Corp. The basic action (`actions/installRunner.ts`) calls
 * `installRunnerCard`; the steps follow CR 8.5.16:
 *
 * - a. The card goes to the play area, faceup (CR 8.5.4, 8.5.16a;
 *   `playArea.ts`). It is not yet installed or active.
 * - b. The destination: the rig, or a host (CR 8.5.16b). A card that can
 *   only be installed onto a piece of ice ("Install only on a (rezzed)
 *   piece of ice") needs one (CR 1.13.6c); a card goes onto another Runner
 *   card only when the host's text lists what it can host (CR 1.13.6a), and
 *   never onto a host that hosts by its own ability (CR 1.13.6b).
 * - c. "Cannot install" (`installBlockReason`, CR 1.2.2) and the card's
 *   "install only if" text are checked first. Then the programs the Runner
 *   trashes first: any number, and enough that the new program fits in
 *   their memory limit (CR 8.5.6c, 3.9.3b). A program installed onto a host
 *   whose text says hosted programs use no memory does not need room.
 * - d. The install cost (CR 8.5.11a), lowered or ignored as an ability says
 *   (CR 8.5.11), X chosen now (CR 8.5.11b), paid with the credits that can
 *   pay for installs, then the cost-paid checkpoint (CR 8.5.11c), which
 *   `payInstallCost` runs even for a cost of 0. Programs trashed at step c
 *   no longer pay (Cezve ruling 2).
 * - e. The card moves to the rig with `moveCard` as a new object, faceup
 *   and never rezzed (CR 8.5.4, 8.5.16e), onto its host if it has one,
 *   with its recurring credits (CR 1.10.5b). An `install_card` event is
 *   recorded.
 * - f. "When installed" abilities and the other install hooks.
 *
 * Nothing is trashed or paid for an install that cannot happen (CR 1.16.1,
 * 8.5.14): every check runs before the card moves, the ones after step c on
 * a copy with the programs trashed. Effect installs from the grip and the
 * heap come here through `effects/install/runnerEffectInstall.ts` (slice
 * 6b); the stack and search installs are routed by slice 6c.
 *
 * A card installed facedown (Apex, Reboot, Hunting Grounds) has no
 * characteristics: no install cost, no memory cost, no "install only"
 * text, and no abilities, so nothing happens as it is installed
 * (CR 8.1.4a). It goes in the rig.
 */
import { loadCounters } from "../keywordsAndCredits/loadAndEmpty.js";
import { runnerLink } from "../keywordsAndCredits/link.js";
import { placeRecurringCredits } from "../keywordsAndCredits/recurringCredits.js";
import {
  canSpendCredits,
  creditsAvailable,
} from "../keywordsAndCredits/spendCredits.js";
import { markNotRezzed } from "../rez/active.js";
import { cloneState, log } from "../setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { facedownInstalledRunnerCard } from "../continuous/active.js";
import { recordEvent } from "../events.js";
import { noteInlineConditional } from "../triggers/inlineConditionalHooks.js";
import { addBreakerStrengthBoostThisTurn } from "../continuous/lingeringEffects.js";
import { payInstallCost } from "../keywordsAndCredits/costs.js";
import { fireOnInstall } from "../triggers/cardLifecycleHooks.js";
import { noteVirusProgramInstalled } from "./virusInstall.js";
import {
  installBlockReason,
  installBlockedForEveryCard,
} from "../cardFlags/staticFlags.js";
import {
  daemonInstallDiscount,
  hostLimitReason,
  onProgramOrHardwareInstalled,
} from "../cardFlags/cardDeclarations.js";
import {
  noteInstalledThisTurn,
  noteProgramOrHardwareInstalled,
  noteFirstGripProgramInstall,
} from "./programHardwareInstall.js";
import {
  firstJobConnectionOrHardwareDiscount,
  noteJobConnectionOrHardwareInstalled,
} from "./firstInstallDiscount.js";
import { recomputeRunnerMaxHandSize } from "../continuous/handSize.js";
import {
  cardBecameNewObject,
  effectiveMemoryCost,
  memoryLimit,
  memoryNeededToInstall,
  usedMemory,
} from "../turnAndActions/turn.js";
import type { ApplyResult, InstallDestination } from "../types/actions.js";
import type { CardInstance } from "../types/card.js";
import type { GameState, PausedRunnerInstall } from "../types/game.js";
import type { RuleCite } from "../types/restrictions.js";
import type { ZoneId } from "../types/shared.js";
import { CR } from "../../timing/labels.js";
import {
  fireOnInstallProgramFromHeap,
  fireOnInstallWithoutSpendingCredits,
} from "../triggers/miscConditionalHooks.js";
import { resolveRunnerInstallCostDelta } from "../continuous/continuousCosts.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
import { trashCard } from "../hostingAndTrash/trash.js";
import { hostCard } from "../hostingAndTrash/host.js";
import { isInstalled } from "../uninstallAndPosition/uninstall.js";
import { moveCard } from "../zones.js";
import {
  installSourceZone,
  isBeingInstalled,
  landedFromPlayArea,
  placeInPlayArea,
  returnFromPlayArea,
} from "./playArea.js";

/**
 * Where the card is installed from: the grip, the heap, the stack, a card
 * an ability set aside (Gachapon, Spark of Inspiration, Street Peddler's
 * hosted cards under CR 9.5.5), or a card hosted on the ability's source
 * (The Supplier, Personal Workshop; `hostedOn` names the host).
 */
export type RunnerInstallSource =
  "grip" | "heap" | "stack" | "set-aside" | "hosted";

const SOURCE_ZONES: Readonly<
  Record<Exclude<RunnerInstallSource, "hosted">, ZoneId>
> = {
  grip: "runner:grip",
  heap: "runner:heap",
  stack: "runner:stack",
  "set-aside": "runner:set-aside",
};

const SOURCE_NAMES: Readonly<Record<RunnerInstallSource, string>> = {
  grip: "the grip",
  heap: "the heap",
  stack: "the stack",
  "set-aside": "the set-aside cards",
  hosted: "the host the ability names",
};

/**
 * How the install cost is met (CR 8.5.11): paid; ignored ("ignoring the
 * install cost", or "ignoring all costs", CR 1.16.5c: a Runner install has
 * no additional cost to leave); or lowered by a number of credits.
 */
type RunnerInstallCostMode =
  "pay" | "ignore" | "ignore_all" | { discount: number };

/** How an install differs from the basic action. */
export interface RunnerInstallOptions {
  /**
   * The zone the card is installed from. Omitted: the grip, or a card a
   * host lets the Runner install as if it were in the grip (Bling).
   */
  source?: RunnerInstallSource;
  /** The host of a card installed from `source: "hosted"`. */
  hostedOn?: string;
  /** Paid by default. */
  costMode?: RunnerInstallCostMode;
  /**
   * Installed programs the Runner trashes first (CR 8.5.6c): any number,
   * and at least enough that the new program fits (CR 3.9.3b).
   */
  trashFirstIds?: readonly string[];
  /** X in the install cost, once chosen (CR 8.5.11b). */
  installCostX?: number;
  /** Installed facedown (CR 8.1.4): no cost, no memory, no abilities. */
  facedown?: boolean;
  /**
   * The ability's own text names the host (CR 1.2.1): Muse installs a
   * trojan "on a piece of ice" and any other program on itself; London
   * Library installs a program on itself. The host need not list what it
   * can host (CR 1.13.6a), and a program that does not install only on ice
   * may go on ice.
   */
  hostNamedByAbility?: boolean;
}

function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
}

/** Program, hardware and resource are the Runner cards that are installed (CR 8.5.1). */
function installableType(card: CardInstance): boolean {
  return (
    card.type === "program" ||
    card.type === "hardware" ||
    card.type === "resource"
  );
}

/**
 * The card whose text lets the Runner install its hosted cards as if they
 * were in the grip (Bling), or null.
 */
export function hostedPlayableAsGrip(
  state: GameState,
  cardId: string,
): string | null {
  const card = state.cards[cardId];
  if (!card?.hostId) return null;
  if (abilitiesSuppressed(state, card.hostId)) return null;
  const host = state.cards[card.hostId];
  if (!host?.hostedCardsPlayableAsGrip) return null;
  if (!(host.hostedCardIds ?? []).includes(cardId)) return null;
  return card.hostId;
}

/** The zone the card comes from, or null when it is not where it may come from. */
function sourceOf(
  state: GameState,
  card: CardInstance,
  options: RunnerInstallOptions,
): RunnerInstallSource | null {
  const zone = installSourceZone(state, card.id);
  const source = options.source ?? "grip";
  if (source === "hosted") {
    return options.hostedOn && zone === `hosted:${options.hostedOn}`
      ? source
      : null;
  }
  if (zone === SOURCE_ZONES[source]) return source;
  if (source !== "grip" || !zone?.startsWith("hosted:")) return null;
  // Bling: "install hosted cards as if they were in your grip" (CR 1.2.1).
  const hostId = zone.slice("hosted:".length);
  const host = state.cards[hostId];
  if (!host?.hostedCardsPlayableAsGrip || abilitiesSuppressed(state, hostId)) {
    return null;
  }
  const hosted = isBeingInstalled(state, card.id)
    ? state.cardBeingInstalled?.hostId === hostId
    : hostedPlayableAsGrip(state, card.id) === hostId;
  return hosted ? "grip" : null;
}

/** "Install only on a piece of ice" (CR 1.13.6c). */
function installsOnlyOnIce(card: CardInstance): boolean {
  return Boolean(card.installOnIce);
}

/** "Install only on a rezzed piece of ice" (CR 1.13.6c). */
function installsOnlyOnRezzedIce(card: CardInstance): boolean {
  return card.installOnIce === "rezzed";
}

/**
 * An installed icebreaker for "Install only on an icebreaker" (CR 1.13.6c).
 * A facedown card has no subtypes (CR 8.1.4a).
 */
function icebreakerHosts(state: GameState, card: CardInstance): string[] {
  const allowAi = icebreakerHostMayBeAi(card);
  return state.runner.installed.filter((id) => {
    if (id === card.id || facedownInstalledRunnerCard(state, id)) return false;
    const c = state.cards[id];
    if (!c?.breaker && !(c?.subtypes ?? []).includes("icebreaker")) {
      return false;
    }
    return allowAi || !(c.subtypes ?? []).includes("ai");
  });
}

/**
 * Whether an "Install only on an icebreaker" card may be hosted on an AI
 * icebreaker. Dedicated Processor says "a non-AI icebreaker": its card data
 * writes that only on its install ability's `allowAi` (CR 1.13.6c), so that
 * is read here until the card data declares it.
 */
function icebreakerHostMayBeAi(card: CardInstance): boolean {
  const walk = (node: unknown, depth: number): boolean => {
    if (!node || typeof node !== "object" || depth > 12) return true;
    if (Array.isArray(node)) return node.every((n) => walk(n, depth + 1));
    const record = node as Record<string, unknown>;
    if (
      record.kind === "gamedragon_may_host_on_icebreaker" &&
      record.allowAi === false
    ) {
      return false;
    }
    return Object.values(record).every((n) => walk(n, depth + 1));
  };
  return walk(card.abilities ?? [], 0);
}

/** The host of a host destination, or null for the rig. */
function hostIdOf(destination: InstallDestination): string | null {
  if (destination.kind === "host_ice") return destination.iceId;
  if (destination.kind === "host_card") return destination.hostId;
  return null;
}

/** `hostId` and the cards it is hosted on, inward to the rig. */
function hostChain(state: GameState, hostId: string | null): string[] {
  const chain: string[] = [];
  let id = hostId;
  for (let depth = 0; id && depth < 8; depth++) {
    chain.push(id);
    id = state.cards[id]?.hostId ?? null;
  }
  return chain;
}

function hostSlotsLeft(host: CardInstance): boolean {
  const max = host.maxHostedCards ?? 1;
  return (host.hostedCardIds ?? []).length < max;
}

/**
 * Why `host`, an installed Runner card, cannot take `card` as an install
 * destination, or null when it can (CR 1.13.6a). Its text says which cards
 * and how many it can host; a host whose text is blank hosts nothing. When
 * an ability names the host (Muse: "install it on this program"), the host
 * needs no hosting text of its own (CR 1.2.1), but the limits it prints
 * still apply (CR 1.13.6a).
 */
function runnerHostRefusal(
  state: GameState,
  host: CardInstance,
  card: CardInstance,
  namedByAbility = false,
): string | null {
  if (host.id === card.id) return `${card.title} cannot host itself.`;
  if (!namedByAbility && abilitiesSuppressed(state, host.id)) {
    return `${host.title} has no ability that lets it host cards.`;
  }
  const limited = hostLimitReason(state, host, card);
  if (limited) return limited;
  const subtypes = card.subtypes ?? [];
  if (host.hostNonAiIcebreaker) {
    // Dinosaurus, Baba Yaga: "can host a non-AI icebreaker".
    if (card.type !== "program" || !card.breaker) {
      return `${host.title} can only host icebreakers.`;
    }
    if (subtypes.includes("ai") || card.breaker.breaksSubtype === "*") {
      return `${host.title} cannot host an AI icebreaker.`;
    }
    if (!hostSlotsLeft(host)) return `${host.title} cannot host another card.`;
    return null;
  }
  if (host.hostsAnyProgramMemoryCostLte !== undefined) {
    // Flame-out, Scheherazade, Omni-drive: "can host N program(s)".
    if (card.type !== "program") return `${host.title} can only host programs.`;
    if ((card.memoryCost ?? 0) > host.hostsAnyProgramMemoryCostLte) {
      return `${host.title} can only host programs with memory cost ${host.hostsAnyProgramMemoryCostLte} or less.`;
    }
    if (!hostSlotsLeft(host)) return `${host.title} cannot host another card.`;
    return null;
  }
  if (host.daemonHost) {
    // Djinn, Leprechaun, Dhegdheer, Progenitor, Netchip: "can host up to
    // N programs" or "N MU of programs". A daemon may host a daemon: no
    // text forbids it (CR 1.2.1, 1.13.5).
    if (card.type !== "program") return `${host.title} can only host programs.`;
    if (
      host.daemonHostExcludeIcebreaker &&
      (card.breaker || subtypes.includes("icebreaker"))
    ) {
      return `${host.title} cannot host icebreakers.`;
    }
    if (
      typeof host.maxHostedCards === "number" &&
      (host.hostedCardIds ?? []).length >= host.maxHostedCards
    ) {
      return `${host.title} cannot host another card.`;
    }
    if (typeof host.daemonHostMaxMu === "number") {
      const used = (host.hostedCardIds ?? []).reduce(
        (sum, id) => sum + effectiveMemoryCost(state, id),
        0,
      );
      if (used + effectiveMemoryCost(state, card.id) > host.daemonHostMaxMu) {
        return `${host.title} cannot host that much memory.`;
      }
    }
    return null;
  }
  if (host.hostsUniqueCompanionOrConnectionResources) {
    // Hackerspace.
    if (
      card.type !== "resource" ||
      !card.unique ||
      (!subtypes.includes("companion") && !subtypes.includes("connection"))
    ) {
      return `${host.title} can only host unique companion or connection resources.`;
    }
    return null;
  }
  if (host.hostsConnectionResources) {
    // Off-Campus Apartment.
    if (card.type !== "resource" || !subtypes.includes("connection")) {
      return `${host.title} can only host connections.`;
    }
    return null;
  }
  return namedByAbility ? null : `${host.title} cannot host ${card.title}.`;
}

/**
 * Whether a program installed at `destination` uses memory: not onto a
 * host whose text says its hosted programs' memory costs do not count
 * against the memory limit (the same hosts `programMemoryCosts` skips).
 */
function usesMemoryAt(
  state: GameState,
  card: CardInstance,
  destination: InstallDestination,
): boolean {
  if (card.type !== "program") return false;
  if (destination.kind !== "host_card") return true;
  if (abilitiesSuppressed(state, destination.hostId)) return true;
  const host = state.cards[destination.hostId];
  return !(
    host?.daemonHost ||
    host?.hostedIcebreakerMemoryDoesNotCount ||
    host?.hostedProgramMemoryDoesNotCount
  );
}

/** The new program fits in the memory limit (CR 3.9.3b). */
function fitsInMemory(
  state: GameState,
  card: CardInstance,
  destination: InstallDestination,
): boolean {
  if (!usesMemoryAt(state, card, destination)) return true;
  return (
    usedMemory(state) + memoryNeededToInstall(state, card.id) <=
    memoryLimit(state)
  );
}

/**
 * The install cost of `card` before any ability lowers or ignores it: its
 * printed cost, with continuous cost changes and first-install discounts
 * (CR 8.5.11a, 1.16.2).
 */
export function runnerInstallCost(
  state: GameState,
  card: CardInstance,
  destination?: InstallDestination,
): number {
  let cost = Math.max(
    0,
    card.installCost + resolveRunnerInstallCostDelta(state, card.id),
  );
  const firstDisc = firstJobConnectionOrHardwareDiscount(state, card);
  if (firstDisc > 0) cost = Math.max(0, cost - firstDisc);
  if (state.turn.patchworkPendingDiscountThisAction > 0) {
    cost = Math.max(0, cost - state.turn.patchworkPendingDiscountThisAction);
  }
  if (
    destination?.kind === "host_card" &&
    card.type === "resource" &&
    card.unique
  ) {
    // Hackerspace: a unique companion or connection hosted on it costs less.
    const host = state.cards[destination.hostId];
    const disc =
      host?.hostsUniqueCompanionOrConnectionResources?.creditDiscount;
    if (
      typeof disc === "number" &&
      disc > 0 &&
      ((card.subtypes ?? []).includes("companion") ||
        (card.subtypes ?? []).includes("connection"))
    ) {
      cost = Math.max(0, cost - disc);
    }
  }
  if (installableType(card)) {
    // Docklands Crackdown: "the first card the Runner installs each turn",
    // a resource included (Housekeeping's record, CR 1.2.1).
    if (!state.turn.runnerInstalledCardThisTurn) {
      let bump = 0;
      for (const server of Object.values(state.servers)) {
        for (const id of server.root) {
          if (abilitiesSuppressed(state, id)) continue;
          const root = state.cards[id];
          if (!root?.rezzed) continue;
          const per =
            root.runnerFirstInstallCostIncreasePerPowerCounterOnThis ?? 0;
          if (per > 0) bump += per * (root.powerCounters ?? 0);
        }
      }
      if (bump > 0) cost += bump;
    }
  }
  return cost;
}

/** The install cost paid at step 8.5.16d (CR 8.5.11, 8.5.11b). */
function costToPay(
  state: GameState,
  card: CardInstance,
  destination: InstallDestination,
  options: RunnerInstallOptions,
): number {
  const mode = options.costMode ?? "pay";
  if (options.facedown) return 0;
  if (mode === "ignore" || mode === "ignore_all") return 0;
  let cost = card.installCostX
    ? (options.installCostX ?? 0)
    : runnerInstallCost(state, card, destination);
  if (destination.kind === "host_card") {
    // Dhegdheer: a program installed on it costs 1 less.
    cost = Math.max(
      0,
      cost - daemonInstallDiscount(state.cards[destination.hostId]),
    );
  }
  if (typeof mode === "object") cost = Math.max(0, cost - mode.discount);
  return cost;
}

/**
 * The install cost the Runner would pay for `cardId` at `destination` with
 * `options` (CR 8.5.11), for a choice's label. Changes nothing.
 */
export function runnerInstallCostToPay(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: RunnerInstallOptions = {},
): number {
  const card = state.cards[cardId];
  return card ? costToPay(state, card, destination, options) : 0;
}

/** What `planInstall` found: the install can go ahead. */
interface InstallPlan {
  card: CardInstance;
  hostId: string | null;
  trashFirst: string[];
}

/**
 * The installed programs the Runner may trash before installing `cardId`
 * at `destination` (CR 8.5.6c): every installed program but the host it
 * goes onto and the cards that host is on.
 */
export function runnerInstallTrashCandidates(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
): string[] {
  const chain = new Set(hostChain(state, hostIdOf(destination)));
  // A facedown card has no card type, so it is not a program (CR 8.1.4a).
  return state.runner.installed.filter(
    (id) =>
      id !== cardId &&
      !chain.has(id) &&
      state.cards[id]?.type === "program" &&
      state.cards[id]?.faceup !== false,
  );
}

/**
 * The program `cardId` needs room: installed at `destination` it would go
 * over the memory limit unless programs are trashed first (CR 3.9.3b).
 */
export function runnerInstallNeedsRoom(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
): boolean {
  const card = state.cards[cardId];
  return Boolean(card && !fitsInMemory(state, card, destination));
}

/** How many choices of programs `runnerInstallTrashSet` tries. */
const TRASH_SET_TRIES = 128;

/** Each way to pick `size` of `ids`, in order. */
function* combinations(
  ids: readonly string[],
  size: number,
  start = 0,
): Generator<string[]> {
  if (size === 0) {
    yield [];
    return;
  }
  for (let i = start; i <= ids.length - size; i++) {
    for (const tail of combinations(ids, size - 1, i + 1)) {
      yield [ids[i]!, ...tail];
    }
  }
}

/**
 * The programs the Runner can trash first, beyond `picked`, so that the
 * install of `cardId` at `destination` then goes ahead (CR 8.5.6c,
 * 8.5.16c–d), or null when no choice can. Smallest sets are tried first.
 * Trashing more is not always better: a cost may count installed programs
 * that are not trashed (Principia), and trashed programs' credits are gone
 * before the cost is paid. Past `TRASH_SET_TRIES` sets, only every
 * program is tried. Changes nothing.
 */
export function runnerInstallTrashSet(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  picked: readonly string[] = [],
  options: RunnerInstallOptions = {},
): string[] | null {
  const rest = runnerInstallTrashCandidates(state, cardId, destination).filter(
    (id) => !picked.includes(id),
  );
  const works = (extra: readonly string[]) =>
    !runnerInstallRefusal(state, cardId, destination, {
      ...options,
      trashFirstIds: [...picked, ...extra],
    });
  let tries = 0;
  for (let size = 0; size <= rest.length; size++) {
    for (const extra of combinations(rest, size)) {
      if (++tries > TRASH_SET_TRIES) {
        return works(rest) ? [...picked, ...rest] : null;
      }
      if (works(extra)) return [...picked, ...extra];
    }
  }
  return null;
}

/**
 * Steps 8.5.16b–c checked before anything happens (CR 8.5.14): the
 * card, where it comes from, "cannot install", the destination and its
 * host's limits, and the programs named to trash first. Changes nothing.
 */
function planInstall(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: RunnerInstallOptions,
): { ok: false; refusal: ApplyResult } | { ok: true; plan: InstallPlan } {
  const refuse = (error: string, cites: RuleCite[]) => ({
    ok: false as const,
    refusal: fail(error, cites),
  });
  const card = state.cards[cardId];
  if (!card || card.side !== "runner") {
    return refuse("Card not a Runner card.", [CR.runnerBasicInstall]);
  }
  // A facedown card has no card type (CR 8.1.4a): any Runner card can be
  // installed facedown when an ability says so (Apex).
  if (!options.facedown && !installableType(card)) {
    return refuse("Only programs, hardware and resources are installed.", [
      CR.installing,
    ]);
  }
  if (!sourceOf(state, card, options)) {
    return refuse(`Card not in ${SOURCE_NAMES[options.source ?? "grip"]}.`, [
      CR.runnerBasicInstall,
    ]);
  }
  // "Cannot install" wins over any instruction to install (CR 1.2.2). A
  // card installed facedown has no characteristics (CR 8.1.4a): only a
  // restriction on every card applies to it, so no refusal tells the Corp
  // what the hidden card is (CR 10.2.2a).
  const blocked = options.facedown
    ? installBlockedForEveryCard(state, card.side)
    : installBlockReason(state, card);
  if (blocked) return refuse(blocked, [CR.cannotPrecedence]);
  if (options.facedown) {
    // No text applies to a facedown card (CR 8.1.4a); it goes in the rig.
    if (destination.kind !== "installed") {
      return refuse("A card installed facedown goes in the rig.", [
        CR.installDestination,
      ]);
    }
    if ((options.trashFirstIds ?? []).length > 0) {
      return refuse(
        "Only installed programs are trashed before installing a program.",
        [CR.installTrashProgramsForMemory],
      );
    }
    return { ok: true, plan: { card, hostId: null, trashFirst: [] } };
  }
  // "Install only if ..." (CR 1.2.1).
  if (
    card.installRequiresSuccessfulCentralRunThisTurn &&
    !(
      state.turn.successfulHqRunThisTurn ||
      state.turn.successfulRdRunThisTurn ||
      state.turn.successfulArchivesRunThisTurn
    )
  ) {
    return refuse(
      `${card.title} can only be installed after a successful run on a central server this turn.`,
      [CR.cardTextWins],
    );
  }
  if (
    card.installRequiresSuccessfulHqRunThisTurn &&
    !state.turn.successfulHqRunThisTurn
  ) {
    return refuse(
      `${card.title} can only be installed after a successful run on HQ this turn.`,
      [CR.cardTextWins],
    );
  }

  // Step 8.5.16b: the destination.
  let hostId: string | null = null;
  switch (destination.kind) {
    case "installed":
      if (installsOnlyOnIce(card)) {
        return refuse(
          `${card.title} can only be installed on a piece of ice.`,
          [CR.hostOnlyOnAnother],
        );
      }
      if (card.installOnIcebreaker) {
        // The host is chosen as the card is installed (CR 1.13.6c,
        // 8.5.16b), not after it lands in the rig.
        return refuse(`${card.title} can only be installed on an icebreaker.`, [
          CR.hostOnlyOnAnother,
        ]);
      }
      break;
    case "host_ice": {
      const ice = state.cards[destination.iceId];
      if (!installsOnlyOnIce(card) && !options.hostNamedByAbility) {
        // Only a card whose text allows it is installed onto ice; a
        // trojan such as Ika hosts itself there by its own ability
        // (CR 1.13.6, Ika ruling 1).
        return refuse(`${card.title} is not installed onto ice.`, [
          CR.hostViaInstall,
        ]);
      }
      if (!ice || ice.type !== "ice" || !isInstalled(state, ice.id)) {
        return refuse("The host must be an installed piece of ice.", [
          CR.hostOnlyOnAnother,
        ]);
      }
      if (installsOnlyOnRezzedIce(card) && !ice.rezzed) {
        return refuse(
          `${card.title} can only be installed on a rezzed piece of ice.`,
          [CR.hostOnlyOnAnother],
        );
      }
      hostId = ice.id;
      break;
    }
    case "host_card": {
      const host = state.cards[destination.hostId];
      if (installsOnlyOnIce(card)) {
        return refuse(
          `${card.title} can only be installed on a piece of ice.`,
          [CR.hostOnlyOnAnother],
        );
      }
      if (
        !host ||
        host.side !== "runner" ||
        !state.runner.installed.includes(host.id)
      ) {
        return refuse("The host must be an installed Runner card.", [
          CR.hostViaInstall,
        ]);
      }
      if (card.installOnIcebreaker) {
        // "Install only on an icebreaker": the card's own text allows the
        // host (CR 1.13.6c).
        if (!icebreakerHosts(state, card).includes(host.id)) {
          return refuse(
            icebreakerHostMayBeAi(card)
              ? `${card.title} can only be installed on an icebreaker.`
              : `${card.title} can only be installed on a non-AI icebreaker.`,
            [CR.hostOnlyOnAnother],
          );
        }
        hostId = host.id;
        break;
      }
      const refused = runnerHostRefusal(
        state,
        host,
        card,
        options.hostNamedByAbility,
      );
      if (refused) return refuse(refused, [CR.hostViaInstall]);
      hostId = host.id;
      break;
    }
    default:
      return refuse(
        "Runner installs go to the rig or onto a host that allows it.",
        [CR.installDestination],
      );
  }

  // Step 8.5.16c: the programs trashed first (CR 8.5.6c).
  const trashFirst = [...new Set(options.trashFirstIds ?? [])];
  if (trashFirst.length > 0) {
    const allowed = new Set(
      runnerInstallTrashCandidates(state, cardId, destination),
    );
    if (card.type !== "program" || trashFirst.some((id) => !allowed.has(id))) {
      return refuse(
        "Only installed programs are trashed before installing a program.",
        [CR.installTrashProgramsForMemory],
      );
    }
  }
  return { ok: true, plan: { card, hostId, trashFirst } };
}

/**
 * The Runner trashes the programs named at step 8.5.16c (CR 8.5.6c). A
 * trash that opens an interrupt window (Harbinger, a prevention) stops
 * here: the programs not yet trashed are returned, and the install waits
 * for the window (CR 9.2.9). Null once every one is trashed.
 */
function trashFirstPrograms(
  state: GameState,
  ids: readonly string[],
): string[] | null {
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!;
    if (!state.runner.installed.includes(id)) continue;
    const title = state.cards[id]?.title ?? id;
    const windowWasOpen = Boolean(state.pendingTrashPrevent);
    log(
      state,
      `Trash ${title} before installing (CR ${CR.installTrashProgramsForMemory.number}).`,
    );
    trashCard(state, id, { by: "runner", cause: "rule" });
    if (!windowWasOpen && state.pendingTrashPrevent) return ids.slice(i + 1);
  }
  return null;
}

/**
 * The trashes at step 8.5.16c on a copy, as if each went ahead, for the
 * checks that read the game after them (CR 1.16.1): an interrupt that
 * stops one is answered later, in the real install.
 */
function trashedOnCopy(state: GameState, ids: readonly string[]): GameState {
  const trial = cloneState(state);
  trial.suppressTrashPrevent = true;
  trashFirstPrograms(trial, ids);
  trial.suppressTrashPrevent = false;
  return trial;
}

/**
 * The checks that read the game after step 8.5.16c: memory (CR 3.9.3b) and
 * the cost (CR 8.5.11), with the credits that can pay for this install.
 */
function refusalAfterTrash(
  state: GameState,
  card: CardInstance,
  destination: InstallDestination,
  options: RunnerInstallOptions,
): ApplyResult | null {
  const now = state.cards[card.id] ?? card;
  if (options.facedown) return null;
  if (!fitsInMemory(state, now, destination)) {
    return fail(
      `Not enough memory to install ${now.title}: trash programs first.`,
      [CR.programInstallMemory, CR.installTrashProgramsForMemory],
    );
  }
  const cost = costToPay(state, now, destination, options);
  if (
    !canSpendCredits(state, "runner", cost, { for: "install", cardId: now.id })
  ) {
    return fail("Insufficient credits for install cost.", [CR.installCost]);
  }
  return null;
}

/**
 * Why `cardId` cannot be installed at `destination` with `options`, or
 * null when it can. Changes nothing: the legal-action list offers an
 * install only where this returns null. An install cost of X is checked
 * at X = 0 (CR 8.5.11b).
 */
export function runnerInstallRefusal(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: RunnerInstallOptions = {},
): ApplyResult | null {
  const planned = planInstall(state, cardId, destination, options);
  if (!planned.ok) return planned.refusal;
  const { plan } = planned;
  if (plan.trashFirst.length === 0) {
    return refusalAfterTrash(state, plan.card, destination, options);
  }
  const trial = trashedOnCopy(state, plan.trashFirst);
  return refusalAfterTrash(trial, plan.card, destination, options);
}

/**
 * Install the Runner card `cardId` at `destination` (CR 8.5.16). Returns
 * the refusal, changing nothing, when the card cannot be installed there
 * (CR 1.16.1, 8.5.14). A card already waiting in the play area for this
 * install (a choice paused it) goes back where it came from.
 */
export function installRunnerCard(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: RunnerInstallOptions = {},
): ApplyResult {
  const result = installSteps(state, cardId, destination, options);
  if (!result.ok) returnFromPlayArea(state, cardId);
  return result;
}

function installSteps(
  state: GameState,
  cardId: string,
  destination: InstallDestination,
  options: RunnerInstallOptions,
): ApplyResult {
  const planned = planInstall(state, cardId, destination, options);
  if (!planned.ok) return planned.refusal;
  const { card, hostId, trashFirst } = planned.plan;

  // A trash can be prevented, or set off an ability, so the rest is first
  // checked on a copy with the programs trashed: nothing is trashed for an
  // install that cannot happen (CR 1.16.1).
  if (trashFirst.length > 0) {
    const trial = trashedOnCopy(state, trashFirst);
    const refusedLater = refusalAfterTrash(trial, card, destination, options);
    if (refusedLater) return refusedLater;
  } else {
    const refused = refusalAfterTrash(state, card, destination, options);
    if (refused) return refused;
  }

  // Step 8.5.16a: into the play area, faceup (CR 8.5.4), or facedown
  // when an ability installs it facedown (CR 8.1.4).
  if (!placeInPlayArea(state, cardId, !options.facedown)) {
    return fail(`${card.title} cannot leave where it is.`, [
      CR.installPlayArea,
    ]);
  }
  return fromTrashStep(state, card, hostId, destination, options, trashFirst);
}

/**
 * Step 8.5.16c onward. A trash whose interrupt window opens pauses the
 * install, with the card waiting in the play area, until the window
 * closes (CR 8.5.16c, 9.2.9): `resumeRunnerInstall` goes on from here.
 */
function fromTrashStep(
  state: GameState,
  card: CardInstance,
  hostId: string | null,
  destination: InstallDestination,
  options: RunnerInstallOptions,
  trashFirst: readonly string[],
): ApplyResult {
  const left = trashFirstPrograms(state, trashFirst);
  if (left) {
    const rest: RunnerInstallOptions = { ...options };
    delete rest.trashFirstIds;
    state.pausedRunnerInstall = {
      cardId: card.id,
      destination,
      hostId,
      options: rest,
      trashLeft: left,
      patchworkDiscount: state.turn.patchworkPendingDiscountThisAction,
    };
    log(
      state,
      `Installing ${card.title} waits for the trash's interrupts (CR ${CR.installTrashStep.number}).`,
    );
    return { ok: true, state };
  }
  // A prevented trash can leave the program without room (CR 3.9.3b).
  const refusedNow = refusalAfterTrash(state, card, destination, options);
  if (refusedNow) return refusedNow;

  // Step 8.5.16d. X is chosen as the cost is paid (CR 8.5.11b).
  if (
    card.installCostX &&
    !options.facedown &&
    options.installCostX === undefined &&
    (options.costMode ?? "pay") === "pay"
  ) {
    return chooseInstallCostX(state, card, destination, options);
  }
  return finishInstall(state, card, hostId, destination, options);
}

/**
 * Go on with the install paused at step 8.5.16c, once the interrupt window
 * of the program it trashed has closed (CR 8.5.16c, 9.2.9): the rest of
 * the programs are trashed, then the cost is paid and the card installed.
 * Null when no install is paused or the window is still open. A refused
 * install puts the card back (CR 8.5.14); the programs already trashed
 * stay trashed.
 */
export function resumeRunnerInstall(state: GameState): ApplyResult | null {
  const paused = state.pausedRunnerInstall;
  if (!paused || state.pendingTrashPrevent) return null;
  state.pausedRunnerInstall = null;
  const card = state.cards[paused.cardId];
  if (!card || !isBeingInstalled(state, card.id)) {
    return fail("The card being installed is gone.", [CR.installTrashStep]);
  }
  state.turn.patchworkPendingDiscountThisAction = paused.patchworkDiscount;
  try {
    const result = fromTrashStep(
      state,
      card,
      paused.hostId,
      paused.destination,
      paused.options,
      paused.trashLeft,
    );
    if (!result.ok) returnFromPlayArea(state, card.id);
    // Paused again: what follows the install waits with it.
    const again = state.pausedRunnerInstall as PausedRunnerInstall | null;
    if (result.ok && again) {
      state.pausedRunnerInstall = {
        ...again,
        ...(paused.basicAction ? { basicAction: true } : {}),
        ...(paused.then ? { then: paused.then } : {}),
        ...(paused.otherwise ? { otherwise: paused.otherwise } : {}),
        ...(paused.sourceId ? { sourceId: paused.sourceId } : {}),
        ...(paused.returnToStackAtTurnEnd
          ? { returnToStackAtTurnEnd: true }
          : {}),
      };
    }
    return result;
  } finally {
    state.turn.patchworkPendingDiscountThisAction = 0;
  }
}

/**
 * Pause step 8.5.16d for X (CR 8.5.11b): each X the Runner can pay. The
 * choice resumes the install with `installCostX`
 * (`actions/chooseOption.ts`); the card waits in the play area.
 */
function chooseInstallCostX(
  state: GameState,
  card: CardInstance,
  destination: InstallDestination,
  options: RunnerInstallOptions,
): ApplyResult {
  // Stryker disable ObjectLiteral,StringLiteral: equivalent: no card in the pinned data pays for installing Bug Out Bag, the one card with an install cost of X
  const maxX = creditsAvailable(state, "runner", {
    for: "install",
    cardId: card.id,
  });
  // Stryker restore ObjectLiteral,StringLiteral
  state.turn.installCostXDestination = destination;
  // The resumed install keeps where the card comes from (Autoscripter
  // counts only a grip install, CR 1.2.1). The programs to trash were
  // trashed at step 8.5.16c and are not trashed again.
  state.turn.installCostXFrom = {
    ...(options.source ? { source: options.source } : {}),
    ...(options.hostedOn ? { hostedOn: options.hostedOn } : {}),
    ...(options.hostNamedByAbility ? { hostNamedByAbility: true } : {}),
  };
  state.deferAfterBasicAction = true;
  openPendingChoose(state, {
    sourceId: card.id,
    chooser: "runner",
    options: Array.from({ length: maxX + 1 }, (_, x) => ({
      id: `install-x:${x}`,
      label: `X = ${x}`,
      effect: {
        op: "do" as const,
        action: {
          kind: "gain_credits" as const,
          side: "runner" as const,
          amount: 0,
        },
      },
    })),
    logLine: `${card.title} — choose X for its install cost (CR ${CR.installCostX.number}).`,
  });
  return { ok: true, state };
}

/** Steps 8.5.16d (paying) to 8.5.16f. */
function finishInstall(
  state: GameState,
  card: CardInstance,
  hostId: string | null,
  destination: InstallDestination,
  options: RunnerInstallOptions,
): ApplyResult {
  const cardId = card.id;
  const cost = costToPay(state, card, destination, options);
  if (options.facedown) return finishFacedown(state, card, options);
  if (card.installCostX) card.installCostXPaid = options.installCostX ?? 0;
  payInstallCost(state, "runner", cost, card);

  // Step 8.5.16e: the card moves from the play area to the rig, a new
  // object, faceup and never rezzed (CR 8.5.4, 1.12.1).
  moveCard(state, cardId, "runner:installed");
  landedFromPlayArea(state, cardId);
  card.faceup = true;
  markNotRezzed(card);
  if (hostId) hostCard(state, cardId, hostId, { installed: true });
  cardBecameNewObject(state, cardId);
  if (card.type === "program" || card.type === "hardware") {
    onProgramOrHardwareInstalled(state, cardId, sourceZoneOf(options));
  }
  // Recurring credits are placed as it is installed (CR 1.10.5b).
  placeRecurringCredits(state, cardId);
  loadCounters(state, card, "hostedCredits", card.hostedCreditsOnInstall ?? 0);
  loadCounters(state, card, "powerCounters", card.powerCountersOnInstall ?? 0);
  if (
    (card.handSizeBonus ?? 0) !== 0 ||
    (hostId &&
      state.cards[hostId]?.handSizeBonusIfHostingCompanionAndConnection)
  ) {
    recomputeRunnerMaxHandSize(state);
  }
  // A second console is trashed at the next checkpoint, by no player
  // (CR 3.8.5b, 10.3.1d: `checkUniqueness`).
  noteInstalledThisTurn(state, cardId);
  if (card.type === "program") state.turn.programsInstalledThisTurn += 1;
  if (card.type === "resource") {
    state.turn.runnerInstalledResourceThisTurn = true;
  }
  noteJobConnectionOrHardwareInstalled(state, card);

  const host = hostId ? state.cards[hostId] : undefined;
  const ignored =
    options.costMode === "ignore" || options.costMode === "ignore_all";
  const paid =
    cost > 0 ? ` for ${cost}¢` : ignored ? ", ignoring the install cost" : "";
  log(
    state,
    host
      ? `Runner installs ${card.title} hosted on ${host.title}${paid} (CR ${CR.installing.number}).`
      : `Runner installs ${card.title}${paid} (CR ${CR.installing.number}).`,
  );
  const lessForLink =
    (card.installCostReductionPerLink ?? 0) * runnerLink(state);
  // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: it only decides whether a log line is written
  if (lessForLink > 0) {
    log(
      state,
      `${card.title} costs ${lessForLink}¢ less to install (CR ${CR.sourceInstallCost.number}).`,
    );
  }
  recordEvent(state, {
    kind: "install_card",
    card: cardId,
    server: null,
    host: hostId,
    newServer: false,
    cost,
    from: sourceZoneOf(options),
  });

  // Step 8.5.16f.
  afterInstalled(state, card, host, cost, options);
  return { ok: true, state };
}

/** The zone named by the install's source. */
function sourceZoneOf(options: RunnerInstallOptions): ZoneId {
  const source = options.source ?? "grip";
  if (source === "hosted") return `hosted:${options.hostedOn ?? ""}`;
  return SOURCE_ZONES[source];
}

/**
 * Steps 8.5.16d–e for a card installed facedown: it has no install cost
 * and no abilities, so nothing happens as it is installed (CR 8.1.4a,
 * 8.1.4e). The cost step still closes with its checkpoint (CR 8.5.11c).
 * Which card it is stays hidden from the Corp (CR 10.2.2a).
 */
function finishFacedown(
  state: GameState,
  card: CardInstance,
  options: RunnerInstallOptions,
): ApplyResult {
  const cardId = card.id;
  payInstallCost(state, "runner", 0);
  moveCard(state, cardId, "runner:installed");
  landedFromPlayArea(state, cardId);
  card.faceup = false;
  markNotRezzed(card);
  cardBecameNewObject(state, cardId);
  noteInstalledThisTurn(state, cardId);
  log(state, `Runner installs a card facedown (CR ${CR.installing.number}).`);
  recordEvent(state, {
    kind: "install_card",
    card: cardId,
    server: null,
    host: null,
    newServer: false,
    cost: 0,
    from: sourceZoneOf(options),
  });
  return { ok: true, state };
}

/** Step 8.5.16f: "when installed" abilities and the install hooks. */
function afterInstalled(
  state: GameState,
  card: CardInstance,
  host: CardInstance | undefined,
  cost: number,
  options: RunnerInstallOptions,
): void {
  const cardId = card.id;
  if (host && host.hostsConnectionResources) {
    // Off-Campus Apartment: "Whenever you install a connection on
    // Off-Campus Apartment, draw 1 card." A conditional ability: it
    // becomes pending and draws through the draw procedure (CR 9.6.2,
    // 8.4.2).
    const drawN = host.drawOnHostConnectionInstall ?? 0;
    if (drawN > 0 && !abilitiesSuppressed(state, host.id)) {
      noteInlineConditional(state, {
        cardId: host.id,
        abilityKey: `draw-on-host-connection-install:${cardId}`,
        controller: "runner",
        mandatory: true,
        effect: {
          op: "do",
          action: { kind: "draw", side: "runner", amount: drawN },
        },
        logLine: `${host.title} becomes pending — connection installed on it (draw ${drawN}).`,
      });
    }
  }
  if (
    card.installSpendCreditsForPowerCounters &&
    !abilitiesSuppressed(state, cardId)
  ) {
    // Atman: "When you install this program, you may spend any number of
    // credits…": a conditional ability, pending at the next checkpoint
    // (CR 9.6.2), whose controller chooses how many, 0 included (CR 9.6.9c).
    // Cyberfeeder-class recurring credits can pay it (CR 1.10.3c).
    noteInlineConditional(state, {
      cardId,
      abilityKey: "install-spend-credits-for-power-counters",
      controller: "runner",
      mandatory: true,
      effect: {
        op: "do",
        action: {
          kind: "spend_credits_place_power_counters",
        },
      },
      logLine: `${card.title} becomes pending — installed (may spend credits for power counters).`,
    });
  }
  if (card.type === "program" && host) {
    // Scheherazade: "Whenever you install a program on Scheherazade, gain
    // 1[credit]." A conditional ability: it becomes pending at the next
    // checkpoint and gains through the credit procedure (CR 9.6.2).
    const bonus = host.gainCreditsWhenRunnerHostsProgramOnSelf ?? 0;
    if (bonus > 0 && !abilitiesSuppressed(state, host.id)) {
      noteInlineConditional(state, {
        cardId: host.id,
        abilityKey: `gain-credits-on-hosted-program-install:${cardId}`,
        controller: "runner",
        mandatory: true,
        effect: {
          op: "do",
          action: { kind: "gain_credits", side: "runner", amount: bonus },
        },
        logLine: `${host.title} becomes pending — ${card.title} installed on it (gain ${bonus}¢).`,
      });
    }
  }
  if (card.type === "program" && options.source === "heap") {
    // Exile: "Whenever you install a program from your heap, draw 1 card."
    const identity = state.cards[state.runner.identityId];
    if (identity?.onInstallProgramFromHeap) {
      fireOnInstallProgramFromHeap(state, identity.id);
    }
  }
  fireOnInstall(state, cardId);
  fireCookbookOnVirusInstall(state, cardId);
  noteVirusProgramInstalled(state, cardId);
  // Autoscripter: "a program from your grip during your turn".
  if (
    card.type === "program" &&
    (options.source ?? "grip") === "grip" &&
    state.activeSide === "runner"
  ) {
    state.turn.gripProgramsInstalledDuringRunnerTurn += 1;
    if (state.turn.gripProgramsInstalledDuringRunnerTurn === 1) {
      noteFirstGripProgramInstall(state);
    }
  }
  noteProgramOrHardwareInstalled(state, cardId);
  if (card.type === "program" && (card.subtypes ?? []).includes("icebreaker")) {
    // Cybertrooper Talut: each non-AI icebreaker; LLDS Processor: each
    // icebreaker (CR 1.2.1).
    const nonAi = !(card.subtypes ?? []).includes("ai");
    for (const rid of state.runner.installed) {
      if (rid === cardId) continue;
      if (abilitiesSuppressed(state, rid)) continue;
      const other = state.cards[rid];
      const spec = other?.icebreakerInstallStrengthBonusThisTurn;
      if (!spec || (spec.nonAiOnly && !nonAi)) continue;
      if (!spec.amount) continue;
      addBreakerStrengthBoostThisTurn(state, {
        createdBy: rid,
        breakerId: cardId,
        amount: spec.amount,
      });
      log(
        state,
        `${other.title} — ${card.title} +${spec.amount} strength this turn.`,
      );
    }
  }
  openChoicesOnInstall(state, card);
  if (cost === 0) {
    for (const rid of state.runner.installed) {
      if (!state.cards[rid]?.onInstallWithoutSpendingCredits) continue;
      fireOnInstallWithoutSpendingCredits(state, rid);
    }
  }
}

/**
 * Cookbook: "Whenever you install a virus program, you may place 1 virus
 * counter on it." A conditional ability: it becomes pending at the next
 * checkpoint, so the Runner orders it against other install triggers
 * (Tranquilizer, CR 9.2.8d), may decline it (CR 9.6.9), and a blank
 * Cookbook does nothing (CR 9.6.2).
 */
function fireCookbookOnVirusInstall(
  state: GameState,
  installedId: string,
): void {
  const installed = state.cards[installedId];
  if (installed.type !== "program") return;
  if (!(installed.subtypes ?? []).includes("virus")) return;
  for (const id of state.runner.installed) {
    if (id === installedId) continue;
    if (state.cards[id].defId !== "cookbook") continue;
    if (abilitiesSuppressed(state, id)) continue;
    noteInlineConditional(state, {
      cardId: id,
      abilityKey: `cookbook-virus-install:${installedId}`,
      controller: "runner",
      mandatory: true,
      effect: {
        op: "choose",
        chooser: "runner",
        options: [
          {
            id: "place",
            label: `Place 1 virus counter on ${installed.title}`,
            effect: {
              op: "do",
              action: {
                kind: "place_virus_on_program",
                cardId: installedId,
                amount: 1,
              },
            },
          },
          {
            id: "decline",
            label: "Decline",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "runner", amount: 0 },
            },
          },
        ],
      },
      logLine: `${state.cards[id].title} becomes pending — ${installed.title} (a virus program) was installed.`,
    });
  }
}

const NO_EFFECT = {
  op: "do" as const,
  action: { kind: "gain_credits" as const, side: "runner" as const, amount: 0 },
};

/**
 * The choices a card's text makes as it is installed: a server (Diwan), a
 * breaker subtype (Chameleon), a piece of ice (Femme Fatale, Boomerang).
 */
function openChoicesOnInstall(state: GameState, card: CardInstance): void {
  const cardId = card.id;
  if (
    card.chooseServerOnInstall &&
    !card.chosenServerId &&
    !state.pendingChoice
  ) {
    const servers = Object.values(state.servers).sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    openPendingChoose(state, {
      sourceId: cardId,
      chooser: "runner",
      options: servers.map((server) => ({
        id: `diwan:${server.id}`,
        label: `Choose ${server.id}`,
        effect: NO_EFFECT,
      })),
      logLine: `${card.title} — choose a server.`,
    });
  }
  if (
    card.chooseBreakerSubtypeOnInstall &&
    card.breaker &&
    !state.pendingChoice
  ) {
    const subtypes = ["barrier", "code gate", "sentry"] as const;
    openPendingChoose(state, {
      sourceId: cardId,
      chooser: "runner",
      options: subtypes.map((subtype) => ({
        id: `subtype:${subtype === "code gate" ? "code-gate" : subtype}`,
        label: `Choose ${subtype}`,
        effect: NO_EFFECT,
      })),
      logLine: `${card.title} — choose barrier, code gate, or sentry.`,
    });
  }
  if (
    (card.chooseIceOnInstallForBypass || card.chooseIceOnInstall) &&
    !card.chosenIceId &&
    !state.pendingChoice
  ) {
    const ice = installedIceChoices(state);
    if (ice.length === 0) {
      log(state, `${card.title} — no installed ice to choose.`);
    } else {
      openPendingChoose(state, {
        sourceId: cardId,
        chooser: "runner",
        options: ice.map((choice) => ({
          id: `chosen-ice:${choice.id}`,
          label: choice.label,
          effect: NO_EFFECT,
        })),
        logLine: `${card.title} — choose an installed piece of ice.`,
      });
    }
  }
}

function installedIceChoices(
  state: GameState,
): { id: string; label: string }[] {
  const choices: { id: string; label: string }[] = [];
  const servers = Object.values(state.servers).sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  for (const server of servers) {
    server.ice.forEach((id, index) => {
      const ice = state.cards[id];
      const place =
        server.ice.length === 1
          ? "the ice"
          : index === 0
            ? "the outermost ice"
            : index === server.ice.length - 1
              ? "the innermost ice"
              : `ice ${index + 1}`;
      const name = ice?.rezzed || ice?.faceup ? ice.title : "unrezzed ice";
      choices.push({ id, label: `${name}, ${place} on ${server.id}` });
    });
  }
  return choices;
}

/**
 * Every destination `card` might be installed at, before its limits are
 * checked: the rig, each installed piece of ice for a card that installs
 * only on ice, and each installed Runner card whose text lists what it can
 * host (CR 1.13.6a). The legal-action list keeps those
 * `runnerInstallRefusal` accepts.
 */
export function runnerInstallDestinations(
  state: GameState,
  card: CardInstance,
): InstallDestination[] {
  if (installsOnlyOnIce(card)) {
    const ice: InstallDestination[] = [];
    for (const server of Object.values(state.servers)) {
      for (const iceId of server.ice) ice.push({ kind: "host_ice", iceId });
    }
    return ice;
  }
  if (card.installOnIcebreaker) {
    // Only onto an icebreaker, chosen at 8.5.16b (CR 1.13.6c).
    return icebreakerHosts(state, card).map((hostId) => ({
      kind: "host_card" as const,
      hostId,
    }));
  }
  const out: InstallDestination[] = [{ kind: "installed" }];
  for (const id of state.runner.installed) {
    const host = state.cards[id];
    if (
      host?.hostNonAiIcebreaker ||
      host?.hostsAnyProgramMemoryCostLte !== undefined ||
      host?.daemonHost ||
      host?.hostsUniqueCompanionOrConnectionResources ||
      host?.hostsConnectionResources
    ) {
      out.push({ kind: "host_card", hostId: id });
    }
  }
  return out;
}
