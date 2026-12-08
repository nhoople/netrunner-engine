/**
 * Shared pending-choice helper (standardization S4).
 * Prefer this over inventing new `state.pendingChoice =` shapes in the graph.
 */
import type { Effect } from "../../effects/ir/effect.js";
import type { GameState } from "../types/game.js";
import type { Side } from "../types/shared.js";
import { log } from "../setupAndEnd/createGame.js";
import { gripRevealed } from "../cardFlags/cardDeclarations.js";

export type PendingChoiceOption = {
  id: string;
  label: string;
  effect: Effect;
  /**
   * The label as a seat that cannot see the card it names reads it: where
   * the card is, which is open (CR 4.6.2, 10.2.3a). Set only where the
   * choice offers cards by open information alone, so a seat may see which
   * cards are on offer. Such a seat is shown this label, not "Hidden".
   */
  openLabel?: string;
};

/**
 * Open a Runner/Corp choose window. No-ops if a choice is already pending.
 * Returns true when the window was opened.
 */
/**
 * An effect tree that installs a card still in the stack, or in the grip
 * while the grip is not revealed (CR 10.2.3b): `install_runner_card` or an
 * `install_…` kind that wraps it (Savoir-faire, DaVinci, Hayley). Once the
 * card waits in the play area it is open, and the choice of its
 * destination is not hidden.
 */
function installsFromGripOrStack(state: GameState, value: unknown): boolean {
  const gripHidden = !gripRevealed(state);
  const walk = (node: unknown): boolean => {
    if (Array.isArray(node)) return node.some(walk);
    if (!node || typeof node !== "object") return false;
    const record = node as Record<string, unknown>;
    if (
      typeof record.kind === "string" &&
      record.kind.startsWith("install_") &&
      typeof record.cardId === "string" &&
      // A card being revealed is shown to both players (CR 1.21.3,
      // 10.2.3b): Eureka!, Prognostic Q-Loop, Rabbit Hole.
      !state.cards[record.cardId]?.revealing &&
      ((gripHidden && state.runner.hand.includes(record.cardId)) ||
        state.runner.deck.includes(record.cardId))
    ) {
      return true;
    }
    return Object.values(record).some(walk);
  };
  return walk(value);
}

export function openPendingChoose(
  state: GameState,
  args: {
    sourceId: string;
    chooser: Side;
    options: PendingChoiceOption[];
    /** Corp names how many times a mandatory loop resolves (CR 10.1.6a). */
    loopCount?: boolean;
    /** What the chooser is deciding, when the options alone do not say. */
    prompt?: string;
    /** The options name hidden cards; the other player may not see them. */
    hiddenFromOpponent?: boolean;
    /** The other player may not learn how many options there are. */
    optionCountHidden?: boolean;
    /** The other player is looking at the cards the options name. */
    shownToOpponent?: boolean;
    /** The chooser is looking at the cards the options name (CR 1.21.2, 8.7.1a). */
    look?: boolean;
    logLine?: string;
  },
): boolean {
  if (state.pendingChoice) return false;
  if (args.options.length === 0) return false;
  // A choice among cards in the grip or the stack to install: how many
  // there are is hidden from the other player (CR 10.2.2a, 8.7.2e).
  const optionCountHidden =
    args.optionCountHidden ||
    args.options.some((o) => installsFromGripOrStack(state, o.effect));
  state.pendingChoice = {
    sourceId: args.sourceId,
    chooser: args.chooser,
    options: args.options.map((o) => ({
      id: o.id,
      label: o.label,
      effect: o.effect,
      ...(o.openLabel !== undefined ? { openLabel: o.openLabel } : {}),
    })),
    ...(args.loopCount ? { loopCount: true } : {}),
    ...(args.prompt ? { prompt: args.prompt } : {}),
    ...(args.hiddenFromOpponent ? { hiddenFromOpponent: true } : {}),
    ...(optionCountHidden ? { optionCountHidden: true } : {}),
    ...(args.shownToOpponent ? { shownToOpponent: true } : {}),
    ...(args.look ? { look: true } : {}),
  };
  if (args.logLine) log(state, args.logLine);
  return true;
}
