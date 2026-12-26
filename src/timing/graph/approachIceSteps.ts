/** The run's approach ice phase (CR 11.4 step 2, CR 6.9.2); part of STEPS in timing/graph.ts. */
import { noteApproachIce } from "../../state/cardFlags/cardDeclarations.js";
import { noteRunHooks } from "../../state/run/runHooks.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";
import { wasAbilityUsedThisRun } from "../../state/turnAndActions/turn.js";
import { noteInlineConditional } from "../../state/triggers/inlineConditionalHooks.js";
import { abilitiesSuppressed } from "../../state/continuous/abilities.js";
import type { GameState } from "../../state/types/game.js";
import { run, SNITCH_EXPOSE } from "./stepHelpers.js";
import { CR } from "../labels.js";
import { isInstalled } from "../../state/uninstallAndPosition/uninstall.js";
import type { TimingStepDef } from "../graph.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { approachIce, setRunPhase } from "../../state/run/run.js";

export const APPROACH_ICE_STEP_DEFS: Record<string, TimingStepDef> = {
  "run.approachIce": run(
    "run.approachIce",
    "sec_appendix_timing_structure_of_a_run_2_a",
    "11.4_2_a",
    "The Runner approaches ice.",
    "auto",
    "run.approachPaw",
    {
      onResolve: (s) => {
        const runState = s.run!;
        const iceId =
          runState.forceEncounterIceId ??
          s.servers[runState.attackedServerId].ice[runState.position!];
        const ice = s.cards[iceId];
        approachIce(s, iceId);
        runState.approachedIceUninstalled = false;
        log(
          s,
          `Approach ice ${ice.title} at position ${runState.position} (appendix 11.4_2_a / CR 6.4.1).`,
        );
        noteApproachIce(s, iceId);
        // Note even when a later Snitch choice may open; the checkpoint marks,
        // and the reaction window waits on any open choice (CR 10.3.2).
        noteRunHooks(s, "approach_ice", { iceId });
        // Snitch: "Once per run, you may expose an unrezzed piece of ice when
        // you approach it. You may then jack out." A conditional ability met
        // as the approach begins (CR 9.6.4): pending beside the Corp's
        // approach abilities (Midori), in the reaction window the checkpoint
        // opens (CR 10.3.1a, 9.6.9), not a choice that one of them hides.
        if (ice && !ice.rezzed) noteSnitch(s, iceId);
        checkpointAfterInstruction(s, "run.approachIce");
      },
    },
  ),
  "run.approachPaw": run(
    "run.approachPaw",
    "sec_appendix_timing_structure_of_a_run_2_b",
    "11.4_2_b",
    "Paid ability window: (P) (R) and ice can be rezzed.",
    "pass",
    "run.iceRezzed",
    { allows: ["rez_ice", "rez_asset", "use_paid_ability", "pass_window"] },
  ),
  "run.iceRezzed": run(
    "run.iceRezzed",
    "sec_appendix_timing_structure_of_a_run_2_c",
    "11.4_2_c",
    "Is the approached ice rezzed?",
    "branch",
    (s) => {
      const runState = s.run!;
      // The approached ice was uninstalled: the window that was open has
      // been completed, the approach ends, and the Runner passes the
      // position it had occupied (CR 8.5.10, 6.2.7a).
      if (runState.approachedIceUninstalled) {
        runState.approachedIceUninstalled = false;
        log(
          s,
          `The approached ice was uninstalled — the approach ends and the Runner passes its position (CR ${CR.uninstallIceDuringRun.number}, ${CR.approachedIceLeaves.number}).`,
        );
        if (runState.forceEncounterIceId) {
          runState.forceEncounterIceId = undefined;
          return "run.movement";
        }
        setRunPhase(s, "movement");
        return "run.passIcePaw";
      }
      const iceId =
        runState.forceEncounterIceId ??
        s.servers[runState.attackedServerId].ice[runState.position!];
      // Rezzed ice is encountered; so is ice encountered while it is not
      // installed (Archangel accessed in HQ or R&D), whose subroutines are
      // active then though it is not rezzed (CR 9.1.8h, 8.1.1).
      if (s.cards[iceId].rezzed || !isInstalled(s, iceId)) {
        return "run.encounter";
      }
      log(s, `Ice unrezzed — skip encounter (appendix 11.4_2_c_ii).`);
      return "run.movement";
    },
  ),
};

/**
 * Note Snitch's "when you approach" ability for the approached unrezzed ice.
 * Each copy's "once per run" is used only when its optional part is carried
 * out (CR 9.6.9d, 9.1.6b); declining keeps it.
 */
function noteSnitch(s: GameState, iceId: string): void {
  for (const id of s.runner.installed) {
    const snitch = s.cards[id];
    if (!snitch?.mayExposeApproachedUnrezzedIceOncePerRunThenMayJackOut) {
      continue;
    }
    if (abilitiesSuppressed(s, id)) continue;
    if (wasAbilityUsedThisRun(s, id, SNITCH_EXPOSE)) continue;
    noteInlineConditional(s, {
      cardId: id,
      abilityKey: SNITCH_EXPOSE,
      controller: "runner",
      mandatory: true,
      effect: {
        op: "choose",
        chooser: "runner",
        options: [
          {
            id: "snitch-expose",
            // The ice is not exposed yet: its title stays hidden from the
            // Runner until it is (CR 10.2.2a, 1.21.4).
            label: `Expose the approached ice, then may jack out`,
            effect: {
              op: "seq",
              effects: [
                {
                  op: "do",
                  action: {
                    kind: "mark_ability_used",
                    abilityId: SNITCH_EXPOSE,
                    oncePer: "run",
                  },
                },
                {
                  op: "do",
                  action: { kind: "expose", pick: "choose", cardId: iceId },
                },
                { op: "do", action: { kind: "may_jack_out" } },
              ],
            },
          },
          {
            id: "decline",
            label: "Decline",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "runner", amount: 0 },
            },
          },
        ],
      },
      logLine: `${snitch.title} becomes pending — the Runner approaches unrezzed ice (may expose it, then may jack out).`,
    });
    break;
  }
}
