/**
 * Muse's search: the programs it may find in the stack, the heap or the
 * grip. The install itself is `install_runner_card`.
 */
import type { GameState } from "../../state/types/game.js";

export function museZoneCards(
  state: GameState,
  zone: "stack" | "heap" | "grip",
): string[] {
  if (zone === "stack") return state.runner.deck;
  if (zone === "heap") return state.runner.discardPile;
  return state.runner.hand;
}

export function museEligiblePrograms(
  state: GameState,
  zone: "stack" | "heap" | "grip",
): string[] {
  return museZoneCards(state, zone).filter((id) => {
    const c = state.cards[id];
    if (!c || c.type !== "program") return false;
    return !(c.subtypes ?? []).includes("daemon");
  });
}
