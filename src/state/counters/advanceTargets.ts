import type { Effect } from "../../effects/ir/effect.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import {
  openPendingChoose,
  type PendingChoiceOption,
} from "../triggers/pendingChoice.js";
import { mayAdvanceInstalledCard } from "./advanceable.js";

/**
 * The one test of "an installed card the Corp can advance" (CR 1.18.3) for a
 * choice of where advancement counters go. Whether a facedown card passes
 * follows its hidden face (CR 10.2.2a), so the tracker records when one was
 * tested: the choice then opens whatever the list holds, and the Runner is
 * not shown how many cards are on offer (CR 10.2.2b).
 */
export interface AdvanceTargetTest {
  /** Whether the Corp can advance `card`; records a facedown card tested. */
  canTake(card: CardInstance | undefined): card is CardInstance;
  /** A facedown card went through the test. */
  readonly countHidden: boolean;
}

export function advanceTargetTest(): AdvanceTargetTest {
  let countHidden = false;
  return {
    canTake(card): card is CardInstance {
      if (!card) return false;
      // Stryker disable next-line LogicalOperator: rezzing turns a card faceup and derezzing turns it facedown, so the two flags agree on an installed card
      if (!card.rezzed && !card.faceup) countHidden = true;
      return mayAdvanceInstalledCard(card);
    },
    get countHidden() {
      return countHidden;
    },
  };
}

/** Every installed Corp card: each server's root, then its ice. */
export function installedCorpCardIds(state: GameState): string[] {
  const ids: string[] = [];
  for (const server of Object.values(state.servers)) {
    ids.push(...server.root, ...server.ice);
  }
  return ids;
}

/**
 * The installed cards the Corp can advance among `from` (by default every
 * installed Corp card), and whether that list follows hidden information.
 */
export function installedCardsCorpCanAdvance(
  state: GameState,
  from: readonly string[] = installedCorpCardIds(state),
): { ids: string[]; countHidden: boolean } {
  const test = advanceTargetTest();
  const ids = from.filter((id) => test.canTake(state.cards[id]));
  return { ids, countHidden: test.countHidden };
}

/**
 * Open the Corp's choice of where advancement counters go (CR 1.15.2).
 * `targets` are the options that name a card; `before` and `after` (a
 * decline, "Done") go around them. With no target and no facedown card
 * tested, the list follows open information only, so nothing opens and
 * this returns false: the caller logs that no card can take them and goes
 * on. Otherwise the choice opens, with a "No card can take them" option
 * when nothing else is on offer (CR 1.2.4), and the Runner is not shown the
 * option count when it follows a facedown card (CR 10.2.2a, 10.2.2b). It
 * then returns true, even if another choice was already pending and this
 * one could not open: the caller's "no card" line would be wrong then.
 */
export function openAdvanceTargetChoice(
  state: GameState,
  opts: {
    sourceId: string;
    countHidden: boolean;
    targets: PendingChoiceOption[];
    before?: PendingChoiceOption[];
    after?: PendingChoiceOption[];
    /** What "No card can take them" does; by default nothing. */
    none?: Effect;
    logLine?: string;
    prompt?: string;
  },
): boolean {
  if (opts.targets.length === 0 && !opts.countHidden) return false;
  const options = [
    ...(opts.before ?? []),
    ...opts.targets,
    ...(opts.after ?? []),
  ];
  if (options.length === 0) {
    options.push({
      id: "adv-none",
      label: "No card can take them",
      effect: opts.none ?? {
        op: "do",
        action: { kind: "gain_credits", side: "corp", amount: 0 },
      },
    });
  }
  openPendingChoose(state, {
    sourceId: opts.sourceId,
    chooser: "corp",
    options,
    ...(opts.countHidden ? { optionCountHidden: true } : {}),
    ...(opts.logLine !== undefined ? { logLine: opts.logLine } : {}),
    ...(opts.prompt !== undefined ? { prompt: opts.prompt } : {}),
  });
  return true;
}
