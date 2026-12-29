/**
 * Rachel Beckman and Zona Sul Shipping's static condition: "If you are
 * tagged, trash this resource" (CR 9.6.7).
 */
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import { createPendingAbilityInstance } from "../triggers/pendingAbilities.js";
import type { GameState } from "../types/game.js";
import { CR } from "../../timing/labels.js";
import { runnerIsTagged } from "./tags.js";

// Stryker disable next-line StringLiteral: equivalent: the key is only compared with itself
const TAGGED_KEY = "trash_self_when_tagged";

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
    const open = state.pendingAbilities.some(
      (p) =>
        p.sourceId === id &&
        p.abilityKey === TAGGED_KEY &&
        (p.status === "pending" ||
          p.status === "imminent" ||
          p.status === "resolving"),
    );
    if (open) continue;
    createPendingAbilityInstance(state, {
      abilityKey: TAGGED_KEY,
      sourceId: id,
      controller: "runner",
      mandatory: true,
      payload: {
        kind: "inline_conditional",
        effect: { op: "do", action: { kind: "trash_self" } },
      },
    });
    log(
      state,
      `${card.title} becomes pending — the Runner is tagged (CR ${CR.staticConditionPending.number}).`,
    );
  }
}
