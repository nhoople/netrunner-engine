/**
 * Costs and conditions that only the apply path computes in full: legality
 * asks apply instead of keeping its own copy.
 *
 * A rez cost has more than a dozen modifiers (CR 1.16.2a: Asteroid Belt's
 * advancement discount, Hernando Cortez, Watchdog, recurring credits, a
 * forfeit discount), and a steal can carry effect costs (SDS Drone
 * Deployment). A copy of that arithmetic in the candidate builder drifts
 * from apply, and a move apply takes but the list leaves out can never be
 * made at the table. So the candidate builder settles the move's shape
 * (the window, the target, rezzed or not) and this tries the move itself.
 */
import { applyActionCore } from "../actions/apply.js";
import { withoutAsking } from "../state/keywordsAndCredits/creditChoice.js";
import type { Action } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { Effect } from "../effects/ir/effect.js";

/**
 * True when apply takes `action` in `state`. Apply works on a copy, so
 * `state` is not changed (CR 1.16.1, 1.16.2a, 1.16.10b).
 */
export function applyTakes(state: GameState, action: Action): boolean {
  return withoutAsking(() => applyActionCore(state, action).ok);
}

/**
 * Effect kinds that pay part of their ability's printed cost, because the
 * ability's cost record cannot hold it. Rosetta 2.0's "remove an installed
 * program from the game" is one. With nothing to pay, apply refuses the use,
 * so legality tries these on a copy (CR 1.16.1).
 */
const COST_IN_EFFECT_KINDS: ReadonlySet<string> = new Set([
  "search_rosetta_rfg_program_install_non_virus",
]);

/** True when `effect` begins by paying part of its ability's cost. */
export function effectPaysPartOfCost(effect: Effect | undefined): boolean {
  if (!effect) return false;
  if (effect.op === "do") return COST_IN_EFFECT_KINDS.has(effect.action.kind);
  if (effect.op === "seq") return effectPaysPartOfCost(effect.effects[0]);
  return false;
}
