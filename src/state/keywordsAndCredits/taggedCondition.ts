/**
 * Rachel Beckman and Zona Sul Shipping's static condition: "If you are
 * tagged, trash this resource" (CR 9.6.7).
 */
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { markStaticCondition } from "../triggers/staticConditions.js";
import type { GameState } from "../types/game.js";
import { runnerIsTagged } from "./tags.js";

/**
 * The Runner is tagged by a tag counter, or by a card that considers them to
 * have one (CR 10.5.2, 1.9.4). While they are, each of these cards' abilities
 * becomes pending at a checkpoint, unless an instance of it is pending
 * already (CR 9.6.7a-c).
 */
export function markTrashWhenTagged(state: GameState): void {
  if (!runnerIsTagged(state)) return;
  for (const id of state.runner.installed) {
    const card = state.cards[id]!;
    if (!card.trashSelfWhenRunnerTagged || abilitiesSuppressed(state, id)) {
      continue;
    }
    markStaticCondition(state, {
      sourceId: id,
      // Stryker disable next-line StringLiteral: equivalent: the key is only compared with itself
      abilityKey: "static:trash-when-tagged",
      effect: { op: "do", action: { kind: "trash_self" } },
      // Stryker disable next-line StringLiteral: equivalent: it is only written in the log
      because: "the Runner is tagged",
    });
  }
}
