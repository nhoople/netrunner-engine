/**
 * Spending and losing credits (CR 1.10.3b, 1.10.3c): the only place where
 * credits are paid. "Can they pay?" (`creditsAvailable`) and paying
 * (`spendCredits`) read the same sources, so a payment never takes more than
 * a player has.
 */
import type { GameState } from "../types/game.js";
import type { CardInstance } from "../types/card.js";
import type { Side } from "../types/shared.js";
import { fireRunnerCreditPoolEmpty } from "../triggers/storedTriggers.js";
import {
  abilitiesSuppressed,
  installedAbilitiesActive,
} from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import { trashCard } from "../hostingAndTrash/trash.js";
import { listCardInRun } from "../visibility/runCardNames.js";
import { openCardName } from "../visibility/seatVisibility.js";
import { CR } from "../../timing/labels.js";
import { noteCorpAbilityCausedRunnerCreditLossOrSpend } from "./corpCausedCreditLoss.js";
import { creditsFromSource } from "./creditChoice.js";
import {
  countsAsPool,
  creditSources,
  type CreditSource,
  type CreditUse,
} from "./creditSources.js";
import {
  noteOutsidePoolSpend,
  noteStealthSpend,
} from "./creditSpendTriggers.js";
import {
  noteInstalledCardCreditSpend,
  runnerCreditPoolLocked,
} from "./runnerCredits.js";

/** What a payment asks beyond its amount. */
export interface PaymentTerms {
  /** Credits that must come from stealth cards: all of them, or at least this many. */
  stealth?: "all" | number;
  /** The Corp card whose ability has the Runner pay (GameNET). */
  causedBy?: string;
  /** What the question says the credits are for, where `use` alone says too little. */
  what?: string;
}

const total = (sources: readonly CreditSource[]) =>
  sources.reduce((sum, source) => sum + source.amount, 0);

function sourcesFor(
  state: GameState,
  side: Side,
  use: CreditUse,
  terms: PaymentTerms,
): CreditSource[] {
  const sources = creditSources(state, side, use);
  return terms.stealth === "all"
    ? sources.filter((source) => source.stealth)
    : sources;
}

/** How many credits `side` can spend on `use` now (CR 1.10.3c, 1.10.4b). */
export function creditsAvailable(
  state: GameState,
  side: Side,
  use: CreditUse,
  terms: PaymentTerms = {},
): number {
  return total(sourcesFor(state, side, use, terms));
}

/**
 * `side` can pay `amount` in full for `use` (CR 1.16.1). A cost of 0 can be paid
 * (CR 1.16.1d), unless some of it must be stealth credits (CR 1.16.1c).
 */
export function canSpendCredits(
  state: GameState,
  side: Side,
  amount: number,
  use: CreditUse,
  terms: PaymentTerms = {},
): boolean {
  const sources = sourcesFor(state, side, use, terms);
  if (total(sources) < amount) return false;
  const stealth = typeof terms.stealth === "number" ? terms.stealth : 0;
  return total(sources.filter((source) => source.stealth)) >= stealth;
}

/**
 * `side` can pay `amount` for `use` once `first` is paid (an install cost,
 * then the rez it leads to; CR 1.16.1). Credits that only `first` may use go
 * to it before any that both may.
 */
export function canSpendAfter(
  state: GameState,
  side: Side,
  first: { amount: number; use: CreditUse },
  amount: number,
  use: CreditUse,
): boolean {
  if (!canSpendCredits(state, side, first.amount, first.use)) return false;
  if (amount <= 0) return true;
  const later = creditSources(state, side, use);
  const onlyFirst = creditSources(state, side, first.use).reduce(
    (sum, source) => {
      const shared = later.find(
        (s) => s.kind === source.kind && s.card?.id === source.card?.id,
      );
      return sum + Math.max(0, source.amount - (shared?.amount ?? 0));
    },
    0,
  );
  return total(later) - Math.max(0, first.amount - onlyFirst) >= amount;
}

/**
 * What the credits are for, in the words of the question. Everyone sees the
 * question, so a facedown Corp card goes by its place (CR 10.2.2a, 10.2.3b).
 */
function wordsFor(state: GameState, use: CreditUse): string {
  const name = "cardId" in use ? nameOpenToAll(state, use.cardId) : "a card";
  switch (use.for) {
    case "trace":
      return "the trace";
    case "remove_tag":
      return "removing a tag";
    case "other":
      return "a cost";
    case "use":
      return `using ${name}`;
    case "install":
      return `installing ${name}`;
    case "play":
      return `playing ${name}`;
    case "trash":
      // The Corp may not look at a card accessed from R&D (CR 7.1.2).
      return "trashing the accessed card";
    case "rez":
      return `rezzing ${name}`;
    case "advance":
      return `advancing ${name}`;
  }
}

function nameOpenToAll(state: GameState, cardId: string): string {
  const card = state.cards[cardId]!;
  return card.side === "corp"
    ? openCardName(state, cardId, "spectator")
    : card.title;
}

/**
 * How many credits come from each source: the player says so for each source
 * outside the pool where more than one number works, and the pool pays the
 * rest (CR 1.10.3c).
 */
function divide(
  state: GameState,
  payer: Side,
  amount: number,
  sources: readonly CreditSource[],
  about: { what: () => string; lose: boolean; stealth: number },
): { source: CreditSource; taken: number }[] {
  let left = amount;
  let stealthLeft = about.stealth;
  return sources.map((source, i) => {
    const later = sources.slice(i + 1);
    const laterStealth = total(later.filter((s) => s.stealth));
    const min = Math.max(
      0,
      left - total(later),
      source.stealth ? stealthLeft - laterStealth : 0,
    );
    const max = Math.min(
      source.amount,
      source.stealth ? left : left - stealthLeft,
    );
    // The last source gives what is left: there is no choice in it.
    const taken = creditsFromSource({
      payer,
      amount: left,
      lose: about.lose,
      what: about.what,
      from: source.title,
      // Stryker disable next-line StringLiteral: equivalent: each player has an identity
      sourceId: source.card?.id ?? state[payer].identityId ?? "",
      min,
      max,
    });
    left -= taken;
    if (source.stealth) stealthLeft = Math.max(0, stealthLeft - taken);
    return { source, taken };
  });
}

/** Remove `taken` credits from `source`. */
function takeFrom(
  state: GameState,
  side: Side,
  source: CreditSource,
  taken: number,
): void {
  switch (source.kind) {
    case "pool":
      state[side].credits -= taken;
      return;
    case "fund":
      state.badPublicityFund -= taken;
      return;
    case "event":
      if (state.run) state.run.eventCredits = source.amount - taken;
      else source.card!.hostedCredits = source.amount - taken;
      return;
    case "card": {
      const card = source.card!;
      // No card holds credits of both kinds.
      if (source.recurring > 0) {
        card.recurringCredits = source.amount - taken;
        card.recurringCreditsSpent = (card.recurringCreditsSpent ?? 0) + taken;
      } else {
        card.hostedCredits = source.amount - taken;
      }
    }
  }
}

/** Place credits a run event asks for on it, before its run begins. */
export function placeCreditsOnEvent(
  state: GameState,
  eventId: string,
  amount: number,
): void {
  const event = state.cards[eventId]!;
  if (amount > 0) event.hostedCredits = (event.hostedCredits ?? 0) + amount;
}

/** The credits on a run event, which the run counts while it lasts. */
export function takeCreditsOffEvent(state: GameState, eventId: string): number {
  const event = state.cards[eventId]!;
  const hosted = event.hostedCredits ?? 0;
  if (hosted > 0) event.hostedCredits = 0;
  return hosted;
}

/** The Runner spent credits on `card`, so they used it (CR 1.10.4d, 9.1.6c). */
function noteCardUsedForCredits(state: GameState, card: CardInstance): void {
  noteInstalledCardCreditSpend(state, card);
  const breaking = state.turn.counterSpendSourceIds;
  if (breaking && !breaking.includes(card.id)) breaking.push(card.id);
  // Stryker disable next-line ConditionalExpression,LogicalOperator: equivalent: the list is read only during a run, by an ability that keeps only programs (Cold Read)
  if (state.run && card.type === "program") {
    listCardInRun(state.run, "programsUsedThisRun", card.id);
  }
  // Stryker disable next-line ArrayDeclaration: equivalent: the list is only asked for the id of a card in play
  (state.turn.hostedCreditsUsedCardIds ??= []).push(card.id);
}

/** Resources printed "when it is empty, trash it" that hold credits to spend. */
const TRASHED_WHEN_EMPTY: ReadonlySet<string> = new Set([
  "miss-bones",
  "penumbral-toolkit",
]);

/** Record what spending from each source did, once every credit is paid. */
function noteSpent(
  state: GameState,
  spent: readonly { source: CreditSource; taken: number }[],
): void {
  const paid = spent.filter(({ taken }) => taken > 0);
  // One payment meets each condition once, however many sources it used.
  if (paid.some(({ source }) => !countsAsPool(source))) {
    noteOutsidePoolSpend(state);
  }
  if (paid.some(({ source }) => source.stealth)) noteStealthSpend(state);
  for (const { source } of paid) {
    if (source.kind === "card") noteCardUsedForCredits(state, source.card!);
  }
  for (const { source } of paid) {
    if (source.kind !== "card") continue;
    const card = source.card!;
    // Stryker disable next-line ConditionalExpression: equivalent: only an active card is a source of credits
    if (!installedAbilitiesActive(state, card.id)) continue;
    if ((card.hostedCredits ?? 0) > 0) continue;
    if (
      !card.trashWhenHostedCreditsEmpty &&
      !TRASHED_WHEN_EMPTY.has(card.defId!)
    ) {
      continue;
    }
    // Its own ability trashes it (CR 1.14.5).
    trashCard(state, card.id, { by: "runner" });
    log(state, `${card.title} trashed — hosted credits empty.`);
  }
}

/**
 * `side` pays `amount` credits for `use`, from the sources they choose
 * (CR 1.10.3c). Returns false, with nothing taken, when they cannot pay all
 * of it at once (CR 1.16.1).
 */
export function spendCredits(
  state: GameState,
  side: Side,
  amount: number,
  use: CreditUse,
  terms: PaymentTerms = {},
): boolean {
  if (!canSpendCredits(state, side, amount, use, terms)) return false;
  if (amount <= 0) return true;
  const spent = divide(
    state,
    side,
    amount,
    sourcesFor(state, side, use, terms),
    {
      what: () => terms.what ?? wordsFor(state, use),
      lose: false,
      stealth: typeof terms.stealth === "number" ? terms.stealth : 0,
    },
  );
  const poolBefore = state[side].credits;
  for (const { source, taken } of spent) {
    // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: taking 0 changes nothing but the log
    if (taken <= 0) continue;
    takeFrom(state, side, source, taken);
    // Stryker disable next-line ConditionalExpression,EqualityOperator,StringLiteral: log line only; tests check state, not the log (log-reading baseline)
    if (source.kind === "pool") continue;
    // Stryker disable next-line CallExpression: log line only; tests check state, not the log (log-reading baseline)
    log(
      state,
      // Stryker disable next-line ConditionalExpression,EqualityOperator,StringLiteral: log line only; tests check state, not the log (log-reading baseline)
      `Spend ${taken}¢ from ${source.title} (CR ${(source.kind === "fund" ? CR.badPublicityFund : CR.spendHostedCredits).number}).`,
    );
  }
  if (side === "runner") {
    fireRunnerCreditPoolEmpty(state, poolBefore);
    noteSpent(state, spent);
    noteCorpAbilityCausedRunnerCreditLossOrSpend(state, amount, terms.causedBy);
  }
  return true;
}

/** The credits `side` can lose: the pool, and Stimhack's, which count as in it. */
function losableSources(state: GameState, side: Side): CreditSource[] {
  if (side === "runner" && runnerCreditPoolLocked(state)) return [];
  const sources: CreditSource[] = [];
  const amount = state.run?.eventCredits ?? 0;
  const event = state.run?.runSourceId
    ? state.cards[state.run.runSourceId]
    : undefined;
  if (side === "runner" && amount > 0 && event) {
    const source: CreditSource = {
      kind: "event",
      card: event,
      title: event.title,
      amount,
      recurring: 0,
      stealth: false,
    };
    if (countsAsPool(source)) sources.push(source);
  }
  sources.push({
    kind: "pool",
    title: "the credit pool",
    amount: Math.max(0, state[side].credits),
    recurring: 0,
    stealth: false,
  });
  return sources;
}

/**
 * The credits in `side`'s credit pool, counting Stimhack's: what "has N or
 * fewer credits" looks at (CR 1.10.2) and what they can lose.
 */
export function creditsInPool(state: GameState, side: Side): number {
  const sources = losableSources(state, side);
  return sources.length > 0 ? total(sources) : state[side].credits;
}

/** Ixodidae: the Corp lost at least 1 credit, which a payment is not. */
function gainWhenCorpLosesCredits(state: GameState): void {
  for (const id of state.runner.installed) {
    const card = state.cards[id];
    const gain = card?.gainCreditsWhenCorpLosesCredits ?? 0;
    // A facedown or blanked card's ability is not active (CR 8.1.4a).
    if (!card || gain <= 0 || abilitiesSuppressed(state, id)) continue;
    state.runner.credits += gain;
    log(
      state,
      `${card.title} — gain ${gain}¢ (Corp lost credits) → ${state.runner.credits}¢.`,
    );
  }
}

/**
 * `side` loses `amount` credits, or all they have when that is fewer: from
 * the credit pool only, never from cards (CR 1.10.3b). It is not a payment,
 * so an ability that stops the Runner from spending credits does not stop it.
 * Returns how many were lost.
 */
export function loseCredits(
  state: GameState,
  side: Side,
  amount: number,
  causedBy?: string,
): number {
  const sources = losableSources(state, side);
  const lost = Math.min(Math.max(0, amount), total(sources));
  if (lost <= 0) return 0;
  const parts = divide(state, side, lost, sources, {
    what: () => "a loss of credits",
    lose: true,
    stealth: 0,
  });
  const poolBefore = state[side].credits;
  for (const { source, taken } of parts) takeFrom(state, side, source, taken);
  if (side === "runner") {
    if (state.runner.credits < poolBefore) {
      fireRunnerCreditPoolEmpty(state, poolBefore);
    }
    noteCorpAbilityCausedRunnerCreditLossOrSpend(state, lost, causedBy);
  } else {
    gainWhenCorpLosesCredits(state);
  }
  return lost;
}

/**
 * Move up to `amount` credits from `side`'s credit pool onto `card`: neither
 * a payment nor a loss (CR 1.10.3b, 1.10.3c). Returns how many moved.
 */
export function moveCreditsFromPool(
  state: GameState,
  side: Side,
  amount: number,
  card: CardInstance,
): number {
  const before = state[side].credits;
  const moved = Math.min(Math.max(0, amount), before);
  if (moved <= 0) return 0;
  state[side].credits -= moved;
  card.hostedCredits = (card.hostedCredits ?? 0) + moved;
  if (side === "runner") fireRunnerCreditPoolEmpty(state, before);
  return moved;
}
