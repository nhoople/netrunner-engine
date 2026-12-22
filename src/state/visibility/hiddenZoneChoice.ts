/**
 * The one rule for a choice over a hidden zone (CR 10.2.2a, 10.2.2b).
 *
 * HQ, the grip, R&D, the stack, facedown cards in Archives and facedown
 * installed cards are hidden information (CR 10.2.2a). When an ability lets
 * a player choose among such cards by something on their faces (an agenda in
 * HQ, a program in the grip, a bioroid among unrezzed ice), the other player
 * and a spectator may not learn which of them qualify from how the choice
 * runs (CR 10.2.2b). So the choice:
 *
 * - opens whenever the zones it looks in hold a card they cannot see, even
 *   when no card qualifies, offering only "none" then;
 * - hides from them how many options it offers (`optionCountHidden`);
 * - never resolves itself because only one card qualifies, or because every
 *   qualifying card is a copy of the same card.
 *
 * When the zones hold nothing hidden from them, every card there is open
 * information (CR 10.2.3a) and a choice with nothing to offer does not open.
 *
 * Effects that look into a hidden zone call `openHiddenZoneChoice`, or
 * `chooseCards` (which uses the same test), rather than `openPendingChoose`
 * on a filtered list: `tests/state/visibility/hidden-zone-choice-guard.test.ts`
 * fails on a new one that does not.
 */
import type { ChoiceOption } from "../../effects/ir/effect.js";
import type { GameState } from "../types/game.js";
import type { Side } from "../types/shared.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
import { hiddenCards } from "./seatVisibility.js";

/**
 * True when one of `cardIds` shows its face to the chooser but not to the
 * chooser's opponent or a spectator, where it is now (CR 10.2.2a). A card in
 * R&D or the stack is one the chooser looks at to pick from (CR 1.21.2,
 * 8.7.1a). Any other card the chooser cannot see does not count: whether it
 * qualifies cannot hang on its face, so how the choice runs tells no one
 * what it is.
 */
export function facesHiddenFromOthers(
  state: GameState,
  chooser: Side,
  cardIds: readonly string[],
): boolean {
  const hiddenFromChooser = hiddenCards(state, chooser).face;
  const known = cardIds.filter(
    (id) =>
      !hiddenFromChooser.has(id) ||
      state.corp.deck.includes(id) ||
      state.runner.deck.includes(id),
  );
  // A spectator sees no face that a player does not (`hiddenCards`: a
  // spectator never looks, controls nothing and accesses nothing), so a face
  // hidden from the chooser's opponent is hidden from a spectator too, and
  // the spectator's view answers for both.
  // Stryker disable next-line StringLiteral: a viewer that is no player sees what a spectator sees
  const hiddenFromSpectator = hiddenCards(state, "spectator").face;
  return known.some((id) => hiddenFromSpectator.has(id));
}

export interface HiddenZoneChoice {
  sourceId: string;
  chooser: Side;
  /**
   * Every card whose face decides which options there are: the cards in the
   * zones the ability looks in (all of HQ, all of the grip, the facedown
   * cards in Archives, the unrezzed ice a swap may reach).
   */
  pool: readonly string[];
  /** One option per card, or pair of cards, that qualifies. */
  options: readonly ChoiceOption[];
  /** The ability says "may": a way to decline is offered beside the options. */
  optional?: boolean;
  /** Label of the decline, or of the one option offered when none qualifies. */
  noneLabel?: string;
  prompt?: string;
  logLine?: string;
}

/**
 * Open the choice by the rule above. Returns false, opening nothing, when no
 * option qualifies and `pool` holds no card hidden from the chooser's
 * opponent or a spectator: the caller logs that nothing was found, which is
 * open information. Also false when another choice is already open.
 */
export function openHiddenZoneChoice(
  state: GameState,
  spec: HiddenZoneChoice,
): boolean {
  const countHidden = facesHiddenFromOthers(state, spec.chooser, spec.pool);
  if (spec.options.length === 0 && !countHidden) return false;
  const options: ChoiceOption[] = [...spec.options];
  if (spec.optional || options.length === 0) {
    options.push({
      id: "hidden-zone:none",
      label: spec.noneLabel ?? (options.length === 0 ? "None" : "Decline"),
      effect: {
        op: "do",
        action: { kind: "gain_credits", side: spec.chooser, amount: 0 },
      },
    });
  }
  return openPendingChoose(state, {
    sourceId: spec.sourceId,
    chooser: spec.chooser,
    options,
    ...(countHidden ? { optionCountHidden: true } : {}),
    prompt: spec.prompt,
    logLine: spec.logLine,
  });
}
