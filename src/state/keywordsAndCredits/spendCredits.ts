/**
 * Spending credits (CR 1.10.3c): the only place where
 * credits are paid. "Can they pay?" (`creditsAvailable`) and paying
 * (`spendCredits`) read the same sources, so a payment never takes more than
 * a player has.
 */
import type { GameState } from "../types/game.js";
import type { CardInstance } from "../types/card.js";
import type { Side } from "../types/shared.js";
import { fireRunnerCreditPoolEmpty } from "../triggers/storedTriggers.js";
import { installedAbilitiesActive } from "../continuous/abilities.js";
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
  hasSubtype,
  type CreditSource,
  type CreditUse,
} from "./creditSources.js";
import {
  noteOutsidePoolSpend,
  noteStealthSpend,
} from "./creditSpendTriggers.js";
import { noteInstalledCardCreditSpend } from "./runnerCredits.js";

/** What a payment asks beyond its amount. */
export interface PaymentTerms {
  /** Credits that must come from stealth cards: all of them, or at least this many. */
  stealth?: "all" | number;
  /** The Corp card whose ability has the Runner pay (GameNET). */
  causedBy?: string;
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

/** `side` can pay `amount` in full for `use` (CR 1.16.1). A cost of 0 can always be paid (CR 1.16.1d). */
export function canSpendCredits(
  state: GameState,
  side: Side,
  amount: number,
  use: CreditUse,
  terms: PaymentTerms = {},
): boolean {
  if (amount <= 0) return true;
  const sources = sourcesFor(state, side, use, terms);
  if (total(sources) < amount) return false;
  const stealth = typeof terms.stealth === "number" ? terms.stealth : 0;
  return total(sources.filter((source) => source.stealth)) >= stealth;
}

/**
 * What the credits are for, in the words of the question. Everyone sees the
 * question, so a facedown Corp card goes by its place (CR 10.2.2a, 10.2.3b).
 */
function wordsFor(state: GameState, use: CreditUse): string {
  const name = "cardId" in use ? nameOpenToAll(state, use.cardId) : "a card";
  switch (use.for) {
    case "remove_tag":
      return "removing a tag";
    case "other":
      return "a cost";
    case "use":
      return `using ${name}`;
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
  about: { what: () => string; stealth: number },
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
    const taken =
      source.kind === "pool"
        ? max
        : creditsFromSource({
            payer,
            amount: left,
            what: about.what,
            from: source.title,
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
      if (state.run) {
        state.run.eventCredits = (state.run.eventCredits ?? 0) - taken;
      } else {
        source.card!.hostedCredits = (source.card!.hostedCredits ?? 0) - taken;
      }
      return;
    case "card": {
      const card = source.card!;
      const recurring = Math.min(taken, source.recurring);
      if (recurring > 0) {
        card.recurringCredits = (card.recurringCredits ?? 0) - recurring;
      }
      if (taken > recurring) {
        card.hostedCredits = (card.hostedCredits ?? 0) - (taken - recurring);
      }
    }
  }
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
const TRASHED_WHEN_EMPTY: ReadonlySet<string> = new Set(["penumbral-toolkit"]);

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
  for (const { source, taken } of spent) {
    const card = source.card;
    if (source.kind !== "card" || taken <= 0 || !card) continue;
    if ((card.hostedCredits ?? 0) > 0) continue;
    if (
      !card.trashWhenHostedCreditsEmpty &&
      !TRASHED_WHEN_EMPTY.has(card.defId ?? "")
    ) {
      continue;
    }
    if (!installedAbilitiesActive(state, card.id)) continue;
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
      what: () => wordsFor(state, use),
      stealth: typeof terms.stealth === "number" ? terms.stealth : 0,
    },
  );
  const poolBefore = state[side].credits;
  for (const { source, taken } of spent) {
    if (taken <= 0) continue;
    takeFrom(state, side, source, taken);
    if (source.kind === "pool") continue;
    log(
      state,
      `Spend ${taken}¢ from ${source.title} (CR ${(source.kind === "fund" ? CR.badPublicityFund : CR.spendHostedCredits).number}).`,
    );
  }
  if (side === "runner") {
    if (state.runner.credits < poolBefore) {
      fireRunnerCreditPoolEmpty(state, poolBefore);
    }
    noteSpent(state, spent);
    noteCorpAbilityCausedRunnerCreditLossOrSpend(state, amount, terms.causedBy);
  }
  return true;
}

/**
 * `side` pays with `amount` recurring credits from `card` itself, for an
 * ability whose cost names them (CR 1.10.5a).
 */
export function spendRecurringFrom(
  state: GameState,
  side: Side,
  card: CardInstance,
  amount: number,
): void {
  const source: CreditSource = {
    kind: "card",
    card,
    title: card.title,
    amount,
    recurring: amount,
    stealth: hasSubtype(card, "stealth"),
  };
  takeFrom(state, side, source, amount);
  if (side === "runner") noteSpent(state, [{ source, taken: amount }]);
}
