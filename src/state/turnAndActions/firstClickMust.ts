/**
 * Always Be Running: the first click must start a run, unless the Runner
 * declines an additional cost on that run (CR 9.12.3e).
 */
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { abilityCost } from "../keywordsAndCredits/costs.js";
import type { Action } from "../types/actions.js";
import type { GameState } from "../types/game.js";
import type { Side } from "../types/shared.js";

export function firstClickMustIsActive(state: GameState): boolean {
  if ((state.turn.runnerClicksSpentThisTurn ?? 0) > 0) return false;
  if (state.turn.firstClickMustSatisfied) return false;
  return state.runner.installed.some(
    (id) =>
      !abilitiesSuppressed(state, id) &&
      state.cards[id]?.firstClickMustBeRunOrRunEvent,
  );
}

/**
 * Always Be Running keeps `payer` from spending a [click] on this cost now:
 * no [click] was spent this turn, and one spent in a run or outside the
 * action window takes no basic action (CR 1.16.1c). An action's own [click]s
 * are `firstClickMustBlocks`'s to judge.
 */
export function firstClickMustTakeAction(
  state: GameState,
  payer: Side,
): boolean {
  return (
    payer === "runner" &&
    (Boolean(state.run) || state.timingKey !== "runner.takeAction") &&
    firstClickMustIsActive(state)
  );
}

function actionMeetsFirstClickMust(state: GameState, action: Action): boolean {
  if (action.type === "basic_run") return true;
  if (action.type === "play_event") {
    const card = state.cards[action.cardId];
    return (
      Boolean(card?.runEvent) ||
      (card?.subtypes ?? []).some((name) => name.toLowerCase() === "run")
    );
  }
  // Only the basic action to run a server or to play a run event: a click
  // ability that starts a run (Sneakdoor Beta) is neither (CR 1.2.1).
  return false;
}

const RESTRICTED_CLICKS = new Set<Action["type"]>([
  "basic_gain_credit",
  "basic_draw",
  "basic_install",
  "basic_remove_tag",
  "play_event",
]);

/** Whether an ability's cost spends a [click]; losing one is not spending. */
function abilitySpendsClick(
  state: GameState,
  cardId: string,
  abilityId: string,
): boolean {
  const card = state.cards[cardId];
  // Stryker disable next-line OptionalChaining: equivalent: every card keeps a list of its paid abilities, empty or not
  const ability = card?.paidAbilities?.find((ab) => ab.id === abilityId);
  return (
    ability !== undefined && (abilityCost(ability, state, card).clicks ?? 0) > 0
  );
}

function spendsClick(state: GameState, action: Action): boolean {
  switch (action.type) {
    case "use_paid_ability":
      return abilitySpendsClick(state, action.cardId, action.abilityId);
    case "use_identity_ability":
      return abilitySpendsClick(
        state,
        state.runner.identityId,
        action.abilityId,
      );
    default:
      return RESTRICTED_CLICKS.has(action.type);
  }
}

export function firstClickMustBlocks(
  state: GameState,
  action: Action,
): boolean {
  if (state.activeSide !== "runner") return false;
  if (!firstClickMustIsActive(state)) return false;
  if (!spendsClick(state, action)) return false;
  return !actionMeetsFirstClickMust(state, action);
}
