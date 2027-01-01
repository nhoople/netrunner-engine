/**
 * Test driver: pass for a seat that has nothing to do.
 *
 * The engine gives the second player priority in every paid ability window
 * (CR 9.2.7a), including the run's windows (CR 6.9.1e, 6.9.4b, 6.9.4e), and
 * in the step for abilities used when the Runner approaches the server
 * (CR 6.9.4g; a reaction window, CR 9.2.8b), even when a player's only
 * option is to pass. It no longer passes for them: whether a player could act
 * may depend on hidden information (CR 10.2.2a), so passing for a player is
 * left to the host, as its own policy, judged on open information.
 *
 * Tests and playouts written before that change drive the game as if those
 * windows closed by themselves. `passIdle` plays the pass a passive driver
 * would make, in exactly the places the engine used to skip:
 * - the second player in a priority window with no window act of their own;
 * - an initiation, pass-ice, after-move, or approach-server window where
 *   neither player has a window act.
 * - after a successful run on R&D, HQ or Archives, the hidden question a
 *   grip card stands in for when no Shard there can install instead of
 *   breaching (CR 10.2.2b): it takes the stand-in first if the Runner is
 *   ordering pending abilities (CR 9.2.8d), then answers "Breach", its only
 *   option. That leaves the run as it was before the question existed.
 * - the mid-access step of a card the Corp or a spectator may not see, where
 *   the engine now always stops so its timing tells no seat about the card
 *   (CR 10.2.2b): it passes when passing is the Runner's only option.
 * It reads the engine's own candidates, which include hidden cards, so it is
 * a test driver and not something a seat may see.
 */
import { actorFor } from "../legality/query.js";
import { applyAction } from "../actions/apply.js";
import { collectCandidateActions } from "../legality/candidates.js";
import { currentPriorityWindow, isWindowAct } from "../legality/priority.js";
import { gripInsteadOfBreachCards } from "../state/access/gripInsteadOfBreach.js";
import type { Action, StepResult } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";

const QUIET_RUN_WINDOWS = new Set([
  "run.initiatePaw",
  "run.passIcePaw",
  "run.afterMovePaw",
  "run.approachServerPaw",
]);

function idle(state: GameState): boolean {
  if (state.done || state.pendingChoice) return false;
  const frame = currentPriorityWindow(state);
  if (!frame || frame.stepKey !== state.timingKey) return false;
  const second = frame.consecutivePasses === 1;
  const quiet =
    frame.consecutivePasses === 0 && QUIET_RUN_WINDOWS.has(state.timingKey);
  if (!second && !quiet) return false;
  const acts = collectCandidateActions(state).filter(isWindowAct);
  if (second)
    return !acts.some(
      (action) => actorFor(action, state) === frame.priorityHolder,
    );
  return acts.length === 0;
}

/** The one-option "Breach" question's answer, or taking its stand-in first. */
function breachOnlyAnswer(state: GameState): Action | undefined {
  const choice = state.pendingChoice;
  if (!choice) return undefined;
  const shards = gripInsteadOfBreachCards(state, state.run?.attackedServerId);
  if (
    choice.optionCountHidden &&
    choice.options.length === 1 &&
    choice.options[0]!.id === "breach" &&
    !shards.includes(choice.sourceId)
  )
    return { type: "choose_option", optionId: "breach" };
  const standIn = state.pendingAbilities.find(
    (p) =>
      p.abilityKey === "install-instead-of-breach" &&
      !shards.includes(p.sourceId),
  );
  if (!standIn) return undefined;
  const option = choice.options.find((o) => o.id === `trigger:${standIn.id}`);
  return option ? { type: "choose_option", optionId: option.id } : undefined;
}

/**
 * Answer the one-option "Breach" question, taking its stand-in first, for a
 * driver that steps on its own and does not pass through `passIdle`.
 * `onStep`, when given, gets each step's result, as `passIdle`'s `onPass`.
 */
export function answerBreachOnly(
  state: GameState,
  onStep?: (result: StepResult) => void,
): GameState {
  for (let i = 0; i < 4; i += 1) {
    const action = breachOnlyAnswer(state);
    if (!action) break;
    const result = applyAction(state, action);
    if (!result.ok) break;
    onStep?.(result);
    state = result.state;
  }
  return state;
}

/** Passing a mid-access stop the Runner has nothing else to do at. */
function idleAccessStop(state: GameState): Action | undefined {
  if (state.timingKey !== "access.midAccess" || state.pendingChoice) {
    return undefined;
  }
  const actions = collectCandidateActions(state);
  return actions.length === 1 && actions[0]!.type === "finish_access"
    ? actions[0]
    : undefined;
}

/**
 * Pass for idle seats until a seat has something to decide. `onPass`, when
 * given, gets each pass's result, so a test can keep the events it returned.
 */
export function passIdle(
  state: GameState,
  onPass?: (result: StepResult) => void,
): GameState {
  for (let i = 0; i < 64; i += 1) {
    const action: Action | undefined = idle(state)
      ? { type: "pass_window" }
      : (breachOnlyAnswer(state) ?? idleAccessStop(state));
    if (!action) break;
    const result = applyAction(state, action);
    if (!result.ok) return state;
    onPass?.(result);
    state = result.state;
  }
  return state;
}
