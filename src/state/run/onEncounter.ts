/** Deferred onEncounter (when-encountered interrupt window). */

import { creditUseOf } from "../keywordsAndCredits/creditSources.js";
import { canSpendCredits } from "../keywordsAndCredits/spendCredits.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { log } from "../setupAndEnd/createGame.js";
import type { GameState } from "../types/game.js";
import { CR } from "../../timing/labels.js";
import { wasAbilityUsed } from "../turnAndActions/turn.js";
import { noteStoredConditionals } from "../triggers/storedConditionalHooks.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";

/**
 * Whether the Runner has an ability that may still prevent a "when
 * encountered" ability (AirbladeX; Hunting Grounds, unless used this turn).
 */
export function runnerHasWhenEncounteredInterrupt(state: GameState): boolean {
  const ids = [state.runner.identityId, ...state.runner.installed];
  for (const id of ids) {
    if (!id) continue;
    const card = state.cards[id];
    if (!card || abilitiesSuppressed(state, id)) continue;
    for (const ab of card.paidAbilities ?? []) {
      if (
        ab.windows.includes("when_encountered_interrupt") &&
        !wasAbilityUsed(state, id, ab.id)
      )
        return true;
    }
  }
  return false;
}

/**
 * A chosen-ice bypass (Femme Fatale) or Rigged Results will offer to end
 * this encounter before its on-encounter ability resolves.
 */
/** Security Nexus can trace at the start of an encounter (CR 6.8.2b). */
export function securityNexusTraceOffered(state: GameState): boolean {
  for (const rid of state.runner.installed) {
    if (abilitiesSuppressed(state, rid)) continue;
    const card = state.cards[rid];
    if (
      !card?.paidAbilities?.some(
        (ability) => ability.id === "security-nexus-trace",
      )
    ) {
      continue;
    }
    if (wasAbilityUsed(state, rid, "security-nexus-trace")) continue;
    return true;
  }
  return false;
}

export function chosenIceBypassOffered(
  state: GameState,
  iceId: string,
): boolean {
  if ((state.run?.bypassedIceIds ?? []).includes(iceId)) return false;
  if (state.turn.ftmRiggedResultsBypassIceId === iceId) return true;
  const n = state.cards[iceId]?.subroutines?.length ?? 0;
  for (const rid of state.runner.installed) {
    if (abilitiesSuppressed(state, rid)) continue;
    if (state.cards[rid]!.chosenIceId !== iceId) continue;
    if (canSpendCredits(state, "runner", n, creditUseOf(state, rid)))
      return true;
  }
  return false;
}

/** Fire pending onEncounter on current ice if not prevented. */
export function resolvePendingOnEncounter(state: GameState): void {
  const run = state.run;
  const enc = run?.encounter;
  if (run?.endedTheRun) {
    if (enc) enc.onEncounterPending = false;
    log(
      state,
      `Encounter ended — a pending encounter ability does not resolve (CR ${CR.runEndsCloseReactionWindow.number}).`,
    );
    return;
  }
  if (!enc?.onEncounterPending || enc.onEncounterPrevented) {
    if (enc) enc.onEncounterPending = false;
    return;
  }
  const iceId = enc.iceId;
  const ice = state.cards[iceId];
  enc.onEncounterPending = false;
  if (
    !ice?.onEncounter ||
    abilitiesSuppressed(state, iceId) ||
    (run!.bypassedIceIds ?? []).includes(iceId)
  ) {
    return;
  }
  noteStoredConditionals(state, [
    {
      abilityKey: "on-encounter",
      sourceId: iceId,
      controller: "corp",
      mandatory: true,
      effectKey: "onEncounter",
      logLine: `${ice.title} becomes pending — encountered.`,
    },
  ]);
  if ((state.turn.storedConditionalPending ?? []).length > 0) {
    checkpointAfterInstruction(state, "encounter.onEncounter");
  }
}
