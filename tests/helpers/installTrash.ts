import type { Action } from "../../src/state/types/actions.js";
import type { GameState } from "../../src/state/types/game.js";

/**
 * Answer an open "trash before installing" pick of the Corp's basic install
 * by trashing only the cards that must go, as the plain install did before
 * it asked. The pick opens for a hidden card going to a root that holds a
 * card, so its steps do not show the card's type (CR 8.5.6a, 10.2.2a).
 * A Runner's pick of programs to trash first is left for the test to answer
 * (CR 8.5.6c).
 */
export function trashOnlyWhatMustGo(
  state: GameState,
  apply: (state: GameState, action: Action) => GameState,
): GameState {
  let s = state;
  while (
    s.pendingCost?.into === "trashFirstIds" &&
    s.pendingCost.payer === "corp"
  ) {
    const pending = s.pendingCost;
    const next = (pending.mustPick ?? []).find(
      (id) => !pending.picked.includes(id),
    );
    s = apply(s, {
      type: "choose_option",
      optionId: next ? `cost-card:${next}` : "cost-card-done",
    });
  }
  return s;
}
