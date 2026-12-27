/** Which credits may pay for a thing: the credit pool, the bad publicity fund, and credits on cards (CR 1.10.3c, 1.10.4b, 1.10.5a, 10.6.2). */
import { lingeringPlayAreaIds } from "../zones.js";
import type { GameState } from "../types/game.js";
import type { CardInstance } from "../types/card.js";
import type { Side } from "../types/shared.js";
import type { RecurringSpendPurpose } from "../types/abilities.js";
import type { ServerId } from "../types/servers.js";
import {
  abilitiesSuppressed,
  installedAbilitiesActive,
} from "../continuous/abilities.js";
import { runInProgress } from "../run/run.js";
import {
  activeCreditLockEvent,
  isAttackingCentral,
  isAttackingHq,
  runnerCreditPoolLocked,
} from "./runnerCredits.js";

/** What a player is paying for. An ability may let credits pay only for some of these (CR 1.10.4b). */
export type CreditUse =
  /** Using a card: its paid ability, or a cost its ability asks for. */
  | { for: "use"; cardId: string }
  /** Installing a card, for the Corp's in or protecting `serverId`. */
  | { for: "install"; cardId: string; serverId?: ServerId }
  /** Playing an event or operation. */
  | { for: "play"; cardId: string }
  /** A card's trash cost. */
  | { for: "trash"; cardId: string }
  | { for: "trace" }
  /** The basic action to remove a tag. */
  | { for: "remove_tag" }
  | { for: "rez"; cardId: string }
  | { for: "advance"; cardId: string }
  /** Anything else: only credits that pay for anything do. */
  | { for: "other" };

/** A payment no card names, so only credits that pay for anything do. */
export const ANY_OTHER_USE: CreditUse = { for: "other" };

export const FOR_TRACE: CreditUse = { for: "trace" };

export function playingCard(cardId: string): CreditUse {
  return { for: "play", cardId };
}

export function installingCard(cardId: string): CreditUse {
  return { for: "install", cardId };
}

/** One location a payment may take credits from (CR 1.10.3c). */
export interface CreditSource {
  kind: "pool" | "fund" | "event" | "card";
  /** The card the credits are on, or the event that placed them on the run. */
  card?: CardInstance;
  /** How the player is shown the source. */
  title: string;
  amount: number;
  /** Of `amount`, credits on `card` that are recurring; they are taken first. */
  recurring: number;
  /** The credits are on a stealth card. */
  stealth: boolean;
}

/**
 * Cards whose printed text lets credits pay for less than their card data's
 * `use_program` says: "using icebreakers".
 */
const ICEBREAKERS_ONLY: ReadonlySet<string> = new Set([
  "cloak",
  "cyberfeeder",
  "spinal-modem",
  "the-toolbox",
]);

/** `card` has `subtype`, however its data capitalizes it. */
const hasSubtype = (card: CardInstance | undefined, subtype: string) =>
  // Stryker disable next-line ArrayDeclaration: equivalent: a card with no subtypes has none of those asked for
  (card?.subtypes ?? []).some((s) => s.toLowerCase() === subtype);

/** The server `cardId` is in the root of or protecting, or its host is (CR 8.5.1a). */
function serverHolding(state: GameState, cardId: string): ServerId | null {
  for (const server of Object.values(state.servers)) {
    if (server.root.includes(cardId) || server.ice.includes(cardId)) {
      return server.id;
    }
  }
  const hostId = state.cards[cardId]!.hostId;
  return hostId ? serverHolding(state, hostId) : null;
}

/** `purpose`, printed on `card`, covers `use` (CR 1.10.4b). */
function purposeCovers(
  state: GameState,
  card: CardInstance,
  purpose: RecurringSpendPurpose,
  use: CreditUse,
): boolean {
  const target = "cardId" in use ? state.cards[use.cardId] : undefined;
  const inThisServer = () =>
    serverHolding(state, target!.id) === serverHolding(state, card.id);
  switch (purpose) {
    case "use_program":
      if (use.for !== "use" || target!.type !== "program") return false;
      if (card.defId === "omni-drive") return target!.hostId === card.id;
      return (
        // Stryker disable next-line StringLiteral: equivalent: no card on the list has an empty id
        !ICEBREAKERS_ONLY.has(card.defId ?? "") ||
        hasSubtype(target, "icebreaker")
      );
    case "use_decoder":
    case "use_fracter":
    case "use_killer":
      return (
        use.for === "use" && hasSubtype(target, purpose.slice("use_".length))
      );
    case "use_hardware":
      return use.for === "use" && target!.type === "hardware";
    case "install_virus":
      // Only programs have the virus subtype.
      return use.for === "install" && hasSubtype(target, "virus");
    case "install_program":
      return use.for === "install" && target!.type === "program";
    case "install_hardware":
      return use.for === "install" && target!.type === "hardware";
    case "install_ice_this_server":
      return (
        use.for === "install" &&
        target!.type === "ice" &&
        use.serverId === serverHolding(state, card.id)
      );
    case "play_event": {
      if (use.for !== "play") return false;
      const only = card.recurringSpendForPlayEventSubtypes;
      // Stryker disable next-line MethodExpression: equivalent: the one card with a list (Public Terminal) names one subtype
      return !only?.length || only.some((s) => hasSubtype(target, s));
    }
    case "trash":
      return use.for === "trash";
    case "trash_asset":
      return use.for === "trash" && target!.type === "asset";
    case "trace":
      return use.for === "trace";
    case "basic_remove_tag":
      return use.for === "remove_tag";
    case "run_central":
      return runInProgress(state) && isAttackingCentral(state);
    case "run_hq":
      return runInProgress(state) && isAttackingHq(state);
    case "rez":
      return use.for === "rez";
    case "rez_ice":
      return use.for === "rez" && target!.type === "ice";
    case "rez_host_server":
      return (
        use.for === "rez" &&
        (target!.type === "ice" || target!.type === "asset") &&
        inThisServer()
      );
    case "rez_ice_protecting_this_server":
      return use.for === "rez" && target!.type === "ice" && inThisServer();
    case "advance_ice":
      return use.for === "advance" && target!.type === "ice";
    case "advance_cards_this_server":
      return use.for === "advance" && inThisServer();
    // Stryker disable next-line ConditionalExpression: equivalent: with no case taken the answer is undefined, which covers not
    default:
      // "run" (Net Celebrity) comes with the credits placed on that card.
      return false;
  }
}

/** The recurring credits on `card` may pay for `use` (CR 1.10.5a). */
function recurringCovers(
  state: GameState,
  card: CardInstance,
  use: CreditUse,
): boolean {
  // The Root: "Use these credits to advance, install, and rez cards."
  if (card.defId === "the-root") {
    return use.for === "advance" || use.for === "install" || use.for === "rez";
  }
  // Stryker disable next-line ArrayDeclaration: equivalent: no case takes a purpose that does not exist
  const purposes = card.recurringSpendFor ?? [];
  return purposes.some((purpose) => purposeCovers(state, card, purpose, use));
}

/** The hosted credits on `card` may pay for `use` (CR 1.10.4b, 1.10.4c). */
function hostedCovers(
  state: GameState,
  card: CardInstance,
  use: CreditUse,
): boolean {
  const target = "cardId" in use ? state.cards[use.cardId] : undefined;
  if (card.spendHostedCreditsForAnything) return true;
  if (card.spendHostedCreditsDuringRuns && runInProgress(state)) {
    // Fencer Fueno: "Whenever you make a successful run, you can spend hosted
    // credits for the remainder of that run."
    return card.defId !== "fencer-fueno" || state.run!.successful === true;
  }
  if (
    card.spendHostedCreditsToUseProgramsDuringRuns &&
    runInProgress(state) &&
    use.for === "use" &&
    target!.type === "program"
  ) {
    return true;
  }
  if (
    card.spendHostedCreditsToUseHostedProgram &&
    use.for === "use" &&
    target!.hostId === card.id
  ) {
    return true;
  }
  // Stryker disable next-line ArrayDeclaration: equivalent: no purpose has the replaced name
  const purposes = card.hostedCreditsSpendFor ?? [];
  if (use.for === "play") return purposes.includes("play_event");
  if (use.for === "trash") {
    // Stryker disable next-line ConditionalExpression: equivalent: no other card is the source of a run while it hosts credits
    if (!purposes.includes("trash")) return false;
    // Miss Bones: "Use these credits to trash installed cards."
    if (card.defId === "miss-bones") return target!.zone.startsWith("server:");
    // Bahia Bands: "for the remainder of this run", its own: not in a breach
    // after that run, nor in the next run.
    // A lingering effect lasts only for its stated duration (CR 9.10.1).
    return state.run?.runSourceId === card.id;
  }
  if (use.for !== "install" || !purposes.includes("install")) return false;
  const types: readonly string[] | undefined =
    card.hostedCreditsSpendForInstallTypes;
  if (types?.length && !types.includes(target!.type)) return false;
  // Open Market: "You can spend hosted credits to install connection and job
  // resources." Only resources with those subtypes are ever installed.
  const subtypes = card.hostedCreditsSpendForInstallSubtypes;
  if (subtypes?.length && !subtypes.some((s) => hasSubtype(target, s))) {
    return false;
  }
  // Stryker disable next-line ArrayDeclaration: equivalent: no card has a subtype of the replaced name
  return !(card.hostedCreditsSpendForInstallExcludeSubtypes ?? []).some((s) =>
    hasSubtype(target, s),
  );
}

/**
 * Active cards of `side` whose abilities may let it spend credits on them.
 * A played event is one of them (Bahia Bands).
 *
 * An event is active while it is in the play area (CR 1.8.3a).
 */
function cardsWithCredits(state: GameState, side: Side): CardInstance[] {
  if (side === "runner") {
    const played = lingeringPlayAreaIds(state, side);
    return [
      ...played.map((id) => state.cards[id]!),
      ...activeAmong(state, state.runner.installed),
    ];
  }
  // Because We Built It's credit is on the identity. The Runner's identity
  // joins when the engine places the credit on Ele "Smoke" Scovak.
  const identity = [state.corp.identityId].filter(
    (id) => !abilitiesSuppressed(state, id),
  );
  const servers = Object.values(state.servers);
  return [
    ...identity.map((id) => state.cards[id]!),
    ...activeAmong(
      state,
      servers.flatMap((server) => [...server.root, ...server.ice]),
    ),
  ];
}

function activeAmong(state: GameState, installed: string[]): CardInstance[] {
  return installed
    .filter((id) => installedAbilitiesActive(state, id))
    .map((id) => state.cards[id]!);
}

/** The event whose credits the Runner may spend now, with how many it has left. */
function eventSource(state: GameState): CreditSource | null {
  const sourceId = state.run?.runSourceId;
  const between = state.run ? null : activeCreditLockEvent(state);
  const card = between ?? (sourceId ? state.cards[sourceId] : undefined);
  const amount = between
    ? (between.hostedCredits ?? 0)
    : (state.run?.eventCredits ?? 0);
  if (!card || amount <= 0) return null;
  return {
    kind: "event",
    card,
    title: card.title,
    amount,
    recurring: 0,
    stealth: hasSubtype(card, "stealth"),
  };
}

/** Stimhack: its credits are "considered to be in your credit pool". */
export function countsAsPool(source: CreditSource): boolean {
  return source.kind === "pool" || source.card?.defId === "stimhack";
}

function poolSource(state: GameState, side: Side): CreditSource {
  return {
    kind: "pool",
    title: "the credit pool",
    amount: state[side].credits,
    recurring: 0,
    stealth: false,
  };
}

/** Where the credits in `side`'s credit pool are: the pool, and Stimhack. */
export function sourcesInPool(state: GameState, side: Side): CreditSource[] {
  const pool = poolSource(state, side);
  const event = side === "runner" ? eventSource(state) : null;
  return event && countsAsPool(event) ? [event, pool] : [pool];
}

/** The Runner may not spend credits at all now (RSVP, Attini). */
function runnerMayNotSpend(state: GameState): boolean {
  return Boolean(
    state.run?.runnerCannotSpendCreditsForRun ||
    state.run?.runnerCannotSpendCredits,
  );
}

/**
 * Every location `side` may take credits from to pay for `use` (CR 1.10.3c):
 * the ones that pay for the fewest things first, and the credit pool last.
 * Both "can they pay?" and paying read this list.
 */
export function creditSources(
  state: GameState,
  side: Side,
  use: CreditUse,
): CreditSource[] {
  if (side === "runner" && runnerMayNotSpend(state)) return [];
  const recurring: CreditSource[] = [];
  const narrow: CreditSource[] = [];
  const duringRuns: CreditSource[] = [];
  const anything: CreditSource[] = [];
  for (const card of cardsWithCredits(state, side)) {
    const placed = recurringCovers(state, card, use)
      ? (card.recurringCredits ?? 0)
      : 0;
    const hosted = hostedCovers(state, card, use)
      ? (card.hostedCredits ?? 0)
      : 0;
    if (placed + hosted <= 0) continue;
    const list =
      placed > 0
        ? recurring
        : card.spendHostedCreditsForAnything
          ? anything
          : card.spendHostedCreditsDuringRuns
            ? duringRuns
            : narrow;
    list.push({
      kind: "card",
      card,
      title: card.title,
      amount: placed + hosted,
      recurring: placed,
      stealth: hasSubtype(card, "stealth"),
    });
  }
  const sources = [...recurring, ...narrow];
  if (side === "runner") {
    const event = eventSource(state);
    if (event) sources.push(event);
  }
  sources.push(...duringRuns, ...anything);
  if (side === "runner" && runInProgress(state) && state.badPublicityFund > 0) {
    sources.push({
      kind: "fund",
      title: "bad publicity",
      amount: state.badPublicityFund,
      recurring: 0,
      stealth: false,
    });
  }
  const pool = poolSource(state, side);
  if (
    pool.amount > 0 &&
    !(side === "runner" && runnerCreditPoolLocked(state))
  ) {
    sources.push(pool);
  }
  return sources;
}

/**
 * What a payment asked for by `sourceId` is for. Paying for a card's own
 * ability uses that card (CR 9.1.6), so credits for using that card can pay.
 */
export function creditUseOf(state: GameState, sourceId: string): CreditUse {
  return state.cards[sourceId]
    ? { for: "use", cardId: sourceId }
    : ANY_OTHER_USE;
}
