/**
 * Encounter primitives that live in the effect evaluator.
 * Approaching ice and resolving the run stay in apply.ts.
 */
import { log } from "../../state/setupAndEnd/createGame.js";
import { CR } from "../../timing/labels.js";
import {
  fireOnBypassTriggers,
  type EffectCtx,
  type EvalResult,
} from "../eval.js";
import { fireOnEncounterEnd } from "../../state/triggers/cardLifecycleHooks.js";
import type { Primitive } from "../ir/primitive.js";
import { markRemainingSubroutinesNotBrokenByRunner } from "../../state/turnAndActions/break.js";

export function applyEncounterPrimitive(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state } = ctx;

  switch (action.kind) {
    case "bypass_ice": {
      // An effect that names the ice does nothing once that encounter has
      // ended (Security Nexus's trace, CR 6.5.8a).
      if (
        action.iceId !== undefined &&
        state.run?.encounter?.iceId !== action.iceId
      ) {
        log(state, `Nothing to bypass — that encounter has ended.`);
        return { ok: true };
      }
      if (!state.run?.encounter) {
        return {
          ok: false,
          error: "Bypass requires an encounter.",
          cites: [CR.encounterBreakPaw],
        };
      }
      const iceId = state.run.encounter.iceId;
      const ice = state.cards[iceId];
      if (
        action.requireSubtype &&
        !(ice.subtypes ?? []).includes(action.requireSubtype)
      ) {
        return {
          ok: false,
          error: `Bypass requires encountering ${action.requireSubtype}.`,
          cites: [CR.encounterBreakPaw],
        };
      }
      // Ending the encounter drops abilities still pending from its start.
      if (state.run.encounter.onEncounterPending) {
        state.run.encounter.onEncounterPending = false;
        log(
          state,
          `Reaction window closes — ${ice.title} loses its pending status (CR ${CR.reactionWindowCloses.number}).`,
        );
      }
      // No subroutine resolves; those not yet broken were bypassed, not
      // broken by the Runner (CR 6.5.8c).
      markRemainingSubroutinesNotBrokenByRunner(
        state.run.encounter,
        (ice.subroutines ?? []).length,
      );
      state.run.bypassedIceIds = [...(state.run.bypassedIceIds ?? []), iceId];
      log(
        state,
        `Bypass ${ice.title} (encounter ends without resolving subs, CR 6.5.8a).`,
      );
      fireOnBypassTriggers(state, iceId);
      if (ice.rezzed) fireOnEncounterEnd(state, iceId);
      return { ok: true };
    }
    default:
      return null;
  }
}
