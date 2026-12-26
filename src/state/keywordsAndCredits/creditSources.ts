/** Which credits may pay for a thing: the credit pool, the bad publicity fund, and credits on cards (CR 1.10.3c, 1.10.4b, 1.10.5a, 10.6.2). */
import type { GameState } from "../types/game.js";
import type { CardInstance } from "../types/card.js";
import type { Side } from "../types/shared.js";
import type { RecurringSpendPurpose } from "../types/abilities.js";
import { installedAbilitiesActive } from "../continuous/abilities.js";
import { runInProgress } from "../run/run.js";
import {
  isAttackingCentral,
  isAttackingHq,
  runnerCreditPoolLocked,
} from "./runnerCredits.js";

/** What a player is paying for. An ability may let credits pay only for some of these (CR 1.10.4b). */
export type CreditUse =
  /** Using a card: its paid ability, or a cost its ability asks for. */
  | { for: "use"; cardId: string }
  /** The basic action to remove a tag. */
  | { for: "remove_tag" }
  /** Anything else: only credits that pay for anything do. */
  | { for: "other" };

/** A payment no card names, so only credits that pay for anything do. */
export const ANY_OTHER_USE: CreditUse = { for: "other" };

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

/** The card a payment is for using, if it is for using one. */
const cardUsed = (state: GameState, use: CreditUse) =>
  // Stryker disable next-line ConditionalExpression: equivalent: the other uses name no card
  use.for === "use" ? state.cards[use.cardId] : undefined;

/** `purpose`, printed on `card`, covers `use` (CR 1.10.4b). */
function purposeCovers(
  state: GameState,
  card: CardInstance,
  purpose: RecurringSpendPurpose,
  use: CreditUse,
): boolean {
  const target = cardUsed(state, use);
  switch (purpose) {
    case "use_program":
      if (target?.type !== "program") return false;
      if (card.defId === "omni-drive") return target.hostId === card.id;
      return (
        // Stryker disable next-line StringLiteral: equivalent: no card on the list has an empty id
        !ICEBREAKERS_ONLY.has(card.defId ?? "") ||
        hasSubtype(target, "icebreaker")
      );
    case "use_decoder":
    case "use_fracter":
    case "use_killer":
      return hasSubtype(target, purpose.slice("use_".length));
    case "use_hardware":
      return target?.type === "hardware";
    case "run_central":
      return runInProgress(state) && isAttackingCentral(state);
    case "run_hq":
      return runInProgress(state) && isAttackingHq(state);
    case "basic_remove_tag":
      return use.for === "remove_tag";
    // Stryker disable next-line ConditionalExpression: equivalent: with no case taken the answer is undefined, which covers nothing either
    default:
      // The other purposes (installs, plays, trashes, rezzes, traces) come
      // here with the payments that use them.
      return false;
  }
}

/** The recurring credits on `card` may pay for `use` (CR 1.10.5a). */
function recurringCovers(
  state: GameState,
  card: CardInstance,
  use: CreditUse,
): boolean {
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
  const target = cardUsed(state, use);
  if (card.spendHostedCreditsForAnything) return true;
  if (card.spendHostedCreditsDuringRuns && runInProgress(state)) {
    // Fencer Fueno: "Whenever you make a successful run, you can spend hosted
    // credits for the remainder of that run."
    return card.defId !== "fencer-fueno" || state.run!.successful === true;
  }
  if (
    card.spendHostedCreditsToUseProgramsDuringRuns &&
    runInProgress(state) &&
    target?.type === "program"
  ) {
    return true;
  }
  if (card.spendHostedCreditsToUseHostedProgram && target?.hostId === card.id) {
    return true;
  }
  return false;
}

/** Active installed cards of `side` whose abilities may let it spend credits on them. */
function cardsWithCredits(state: GameState, side: Side): CardInstance[] {
  const installed =
    side === "runner"
      ? state.runner.installed
      : // Stryker disable next-line ArrowFunction,ArrayDeclaration: survivor: the Corp's cards that pay come with the payments that use them (15b, part 2)
        Object.values(state.servers).flatMap((server) => [
          ...server.root,
          ...server.ice,
        ]);
  return installed
    .filter((id) => installedAbilitiesActive(state, id))
    .map((id) => state.cards[id]!);
}

/** The event whose credits the Runner may spend now, with how many it has left. */
function eventSource(state: GameState): CreditSource | null {
  const sourceId = state.run?.runSourceId;
  const card = sourceId ? state.cards[sourceId] : undefined;
  const amount = state.run?.eventCredits ?? 0;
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
  const pool = state[side].credits;
  if (pool > 0 && !(side === "runner" && runnerCreditPoolLocked(state))) {
    sources.push({
      kind: "pool",
      title: "the credit pool",
      amount: pool,
      recurring: 0,
      stealth: false,
    });
  }
  return sources;
}
