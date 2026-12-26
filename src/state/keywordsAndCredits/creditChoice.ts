/**
 * Asking a player which credits they pay with (CR 1.10.3c).
 *
 * A payment can come up anywhere: in a cost, in the middle of a subroutine,
 * in a trace. So the question does not pause the payment. The action is
 * dropped, the player is asked with the game as it was before the action, and
 * the action is taken again with the answer (`applyAction`). Nothing has
 * been paid or has changed while a player decides, and an answer always
 * meets the same payment: the game's random numbers are part of its state.
 */
import type { Side } from "../types/shared.js";

/** How many credits come from one source outside the pool. */
export interface CreditQuestion {
  payer: Side;
  /** Credits still to be paid or lost, this source's included. */
  amount: number;
  /** The credits are lost, not paid (CR 1.10.3b). */
  lose: boolean;
  /** What they are for, as "using Corroder". Only worked out when it is asked. */
  what: () => string;
  /** The source, as "Paricia". */
  from: string;
  /** The card to show the question on. */
  sourceId: string;
  /** The fewest and the most credits that can come from this source. */
  min: number;
  max: number;
}

/** Thrown by a payment to ask `question`; only `answeringWith` catches it. */
class CreditQuestionAsked extends Error {
  constructor(readonly question: CreditQuestion) {
    super("A payment waits for a choice of credits.");
  }
}

/** The answers for the action being taken, or null while nobody is asked. */
let answers: { picks: readonly number[]; used: number } | null = null;

/**
 * Run `take` with the player's answers so far, in the order they were asked.
 * Returns the next question when a payment needs an answer it does not have.
 */
export function answeringWith<T>(
  picks: readonly number[],
  take: () => T,
): { result: T } | { question: CreditQuestion } {
  const outer = answers;
  answers = { picks, used: 0 };
  try {
    return { result: take() };
  } catch (thrown) {
    if (thrown instanceof CreditQuestionAsked) {
      return { question: thrown.question };
    }
    throw thrown;
  } finally {
    answers = outer;
  }
}

/** Run `take` with nobody asked: a check of whether an action can be taken. */
export function withoutAsking<T>(take: () => T): T {
  const outer = answers;
  answers = null;
  try {
    return take();
  } finally {
    answers = outer;
  }
}

/**
 * How many credits the player takes from one source. With no real choice, or
 * nobody to ask, it is as many as the source can give.
 */
export function creditsFromSource(question: CreditQuestion): number {
  const { min, max } = question;
  if (!answers || min >= max) return max;
  const pick = answers.picks[answers.used];
  if (pick === undefined) throw new CreditQuestionAsked(question);
  answers.used += 1;
  return Math.min(max, Math.max(min, pick));
}
