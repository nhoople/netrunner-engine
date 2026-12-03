/**
 * Shared pending-choice helper (standardization S4).
 * Prefer this over inventing new `state.pendingChoice =` shapes in the graph.
 */
import type { Effect } from "../../effects/ir/effect.js";
import type { GameState } from "../types/game.js";
import type { Side } from "../types/shared.js";
import { log } from "../setupAndEnd/createGame.js";

export type PendingChoiceOption = {
  id: string;
  label: string;
  effect: Effect;
};

/**
 * Open a Runner/Corp choose window. No-ops if a choice is already pending.
 * Returns true when the window was opened.
 */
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
  state.pendingChoice = {
    sourceId: args.sourceId,
    chooser: args.chooser,
    options: args.options.map((o) => ({
      id: o.id,
      label: o.label,
      effect: o.effect,
    })),
    ...(args.loopCount ? { loopCount: true } : {}),
    ...(args.prompt ? { prompt: args.prompt } : {}),
    ...(args.hiddenFromOpponent ? { hiddenFromOpponent: true } : {}),
    ...(args.optionCountHidden ? { optionCountHidden: true } : {}),
    ...(args.shownToOpponent ? { shownToOpponent: true } : {}),
    ...(args.look ? { look: true } : {}),
  };
  if (args.logLine) log(state, args.logLine);
  return true;
}
