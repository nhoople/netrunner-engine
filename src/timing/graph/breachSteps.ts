/** Breaching a server (CR 11.5) and accessing a card within it (CR 11.6); part of STEPS in timing/graph.ts. */
import { carryEarlierNames } from "../../state/visibility/runCardNames.js";
import {
  beginBreachAccess,
  countAddedZoneCards,
  refreshHqHandCandidate,
  refreshRdDeckCandidate,
  accessLimitEndsBreach,
  hasTrashCost,
} from "../../state/access/access.js";
import { pruneDepartedCandidates } from "../../state/access/candidateZones.js";
import { breach, endAccessVisibility } from "./stepHelpers.js";
import { accessHiddenFromASeat } from "../../state/visibility/seatVisibility.js";
import { onAccessFinishedWithoutStealOrTrash } from "../../state/cardFlags/cardDeclarations.js";
import { noteFinishAccessRdOncePerTurn } from "../../state/access/accessAbilityHooks.js";
import { resolveCardAccessed } from "../../state/access/accessCard.js";
import { endAccessOutsideBreach } from "../../state/access/accessOutsideBreach.js";
import {
  beginQueuedBreach,
  clearBreachAccesses,
  restoreRunBonusAccess,
} from "../../state/access/access.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";
import { noteInlineConditional } from "../../state/triggers/inlineConditionalHooks.js";
import {
  setBreachedServer,
  setRunnerPosition,
} from "../../state/uninstallAndPosition/runPosition.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { CR } from "../labels.js";
import { trashCard } from "../../state/hostingAndTrash/trash.js";
import { breachCreditGain } from "../../state/cardFlags/staticFlags.js";
import type { TimingStepDef } from "../graph.js";
import { completeBreach, setRunPhase } from "../../state/run/run.js";

export const BREACH_STEP_DEFS: Record<string, TimingStepDef> = {
  // --- Breach (appendix 11.5) ---
  "breach.begin": breach(
    "breach.begin",
    "sec_appendix_timing_structure_of_breaching_a_server_1",
    "11.5_1",
    "The breach begins.",
    "auto",
    "breach.choose",
    {
      onResolve: (s) => {
        beginBreachAccess(s);
      },
    },
  ),
  "breach.choose": breach(
    "breach.choose",
    "sec_appendix_timing_structure_of_breaching_a_server_4",
    "11.5_4",
    "Are there candidate cards remaining to access?",
    "branch",
    (s) => {
      refreshRdDeckCandidate(s);
      // A root candidate returned to HQ ceases first, with its log line
      // (CR 7.4.5); then HQ's random card is offered from the hand as it is.
      pruneDepartedCandidates(s);
      refreshHqHandCandidate(s);
      countAddedZoneCards(s);
      const cands = s.run!.accessCandidates;
      if (cands.length === 0 || accessLimitEndsBreach(s)) {
        log(
          s,
          cands.length === 0
            ? "No access candidates — empty server breach completes."
            : "Access remaining is 0 — breach completes.",
        );
        return "breach.complete";
      }
      return "breach.awaitAccess";
    },
  ),
  "breach.awaitAccess": breach(
    "breach.awaitAccess",
    "sec_appendix_timing_structure_of_breaching_a_server_4_a",
    "11.5_4_a",
    "If yes, the Runner chooses a candidate.",
    "access",
    "breach.access",
    { allows: ["access_card", "finish_breach"] },
  ),
  // Nested access-a-card structure (appendix 11.6 / §7.2) — walked while
  // resolving one chosen candidate from breach.awaitAccess.
  "access.cardAccessed": breach(
    "access.cardAccessed",
    "sec_appendix_timing_structure_of_accessing_a_card_1",
    "11.6_1",
    "The card is accessed.",
    "auto",
    "access.midAccess",
    {
      onResolve: (s) => {
        resolveCardAccessed(s);
      },
    },
  ),
  "access.midAccess": breach(
    "access.midAccess",
    "sec_appendix_timing_structure_of_accessing_a_card_2",
    "11.6_2",
    "The Runner may trash the card or use another mid-access ability.",
    "access",
    "access.stealAgenda",
    {
      allows: [
        "trash_accessed",
        "access_rfg_paying_trash_cost",
        "finish_access",
        "access_trash_from_grip",
        "access_trash_with_virus",
        "access_trash_free",
        "access_trash_paying_printed_cost_from_stealth",
        "access_trash_self_non_agenda_draw",
        "access_host_non_agenda_faceup",
        // An agenda the Corp or a spectator may not see has the steal step's
        // choices at this stop (stealAtMidAccess, CR 10.2.2b).
        "steal_agenda",
        "access_host_agenda_on_film_critic",
      ],
    },
  ),
  "access.stealAgenda": breach(
    "access.stealAgenda",
    "sec_appendix_timing_structure_of_accessing_a_card_3",
    "11.6_3",
    "If the card is an agenda, the Runner steals it.",
    "access",
    "access.complete",
    {
      allows: [
        "steal_agenda",
        "finish_access",
        "access_host_agenda_on_film_critic",
      ],
    },
  ),
  "access.complete": breach(
    "access.complete",
    "sec_appendix_timing_structure_of_accessing_a_card_4",
    "11.6_4",
    "Access is complete.",
    "auto",
    // An access outside a breach goes back to where the game was; one in
    // a breach goes on to the breach's next candidate (11.5_5).
    // In braces, so that a change to this function puts one line, not the
    // whole table, in CI's mutation scope (scripts/mutation-scope.ts).
    (s) => {
      return endAccessOutsideBreach(s);
    },
    {
      onResolve: (s) => {
        endAccessVisibility(s, s.run?.accessingCardId);
        if (s.run?.accessingCardId) {
          onAccessFinishedWithoutStealOrTrash(s, s.run.accessingCardId);
        }
        noteFinishAccessRdOncePerTurn(s);
        if (
          (s.turn.accessAbilityPending ?? []).length > 0 ||
          (s.turn.inlineConditionalPending ?? []).length > 0
        ) {
          checkpointAfterInstruction(s, "access.complete");
        }
        const accessedId = s.run?.accessingCardId;
        if (accessedId) {
          const accessed = s.cards[accessedId];
          const inArchives =
            accessed?.zone === "corp:archives" ||
            s.corp.discardPile.includes(accessedId);
          // A card the Corp or a spectator may not see asks the Runner
          // whether its trash cost was met or not, so the question tells
          // that seat nothing (CR 10.2.2b). Its payload names only the
          // card: the handler reads the trash cost as it resolves.
          const hidden =
            accessed != null && accessHiddenFromASeat(s, accessedId);
          if (
            accessed &&
            (hasTrashCost(s, accessedId) || hidden) &&
            !inArchives
          ) {
            for (const rid of [...s.runner.installed]) {
              const info = s.cards[rid];
              if (!info?.aeneasInformantRevealGainOnAccessWithoutTrash)
                continue;
              noteInlineConditional(s, {
                cardId: rid,
                abilityKey: "aeneas-may-reveal-gain-on-access-without-trash",
                controller: "runner",
                mandatory: true,
                effect: {
                  op: "do",
                  action: {
                    kind: "may_reveal_aeneas_gain_one",
                    cardId: accessedId,
                  },
                },
                logLine: `${info.title} becomes pending — access without trash.`,
              });
            }
            if ((s.turn.inlineConditionalPending ?? []).length > 0) {
              checkpointAfterInstruction(s, "access.complete");
            }
          }
        }
        if (s.run) {
          s.run.accessingCardId = null;
          // Neutralize All Threats' "must trash" was for this access, and so
          // were the trashes Edward Kim, Credit Crash and By Any Means wait
          // to make at mid-access: an access that ended first makes none
          // (CR 7.1.7).
          s.run.neutralizeAllThreatsCardId = undefined;
          s.run.firstOperationFreeCardId = undefined;
          s.run.trashFirstNonAgendaCardId = undefined;
          s.run.byAnyMeansCardId = undefined;
        }
        log(s, `Access complete (CR 7.2.4 / appendix 11.6_4).`);
      },
    },
  ),
  "breach.access": breach(
    "breach.access",
    "sec_appendix_timing_structure_of_breaching_a_server_5",
    "11.5_5",
    "The Runner accesses the chosen card.",
    "auto",
    "breach.choose",
  ),
  "breach.complete": breach(
    "breach.complete",
    "sec_appendix_timing_structure_of_breaching_a_server_7",
    "11.5_7",
    "Breaching the server is complete.",
    "auto",
    (s) => {
      // Divide and Conquer-class: queue further breaches after this one.
      if (beginQueuedBreach(s)) return "breach.begin";
      // Hades Shard, Raymond Flint: a breach during the run outside an
      // encounter; the run goes on from the step it was at (CR 7.3.1).
      const resumeKey = s.run?.resumeTimingKeyAfterBreach;
      if (s.run && resumeKey) {
        const run = s.run;
        run.resumeTimingKeyAfterBreach = undefined;
        clearBreachAccesses(run);
        run.cannotAccessRoot = false;
        restoreRunBonusAccess(run);
        if (run.attackedServerIdBeforeNestedBreach) {
          setBreachedServer(s, run.attackedServerIdBeforeNestedBreach);
          run.attackedServerIdBeforeNestedBreach = undefined;
        }
        log(s, `The run goes on after the breach (CR ${CR.breach.number}).`);
        return resumeKey;
      }
      // Shiro-class: resume suspended ice encounter after nested breach.
      if (s.run?.nestedBreachFromEncounter && s.run.resumeEncounterIceId) {
        const run = s.run;
        const parentId = run.resumeEncounterIceId as string;
        const parent = s.cards[parentId];
        const suspended = run.suspendedEncounter;
        run.nestedBreachFromEncounter = false;
        // The run's own breach is a new one: a card accessed in the nested
        // breach may be accessed again (CR 7.3.1; Psych Mike ruling 1).
        clearBreachAccesses(run);
        run.cannotAccessRoot = false;
        restoreRunBonusAccess(run);
        if (run.attackedServerIdBeforeNestedBreach) {
          setBreachedServer(s, run.attackedServerIdBeforeNestedBreach);
          run.attackedServerIdBeforeNestedBreach = undefined;
        }
        run.resumeEncounterIceId = undefined;
        run.suspendedEncounter = undefined;
        const stillRezzed =
          parent?.type === "ice" &&
          parent.rezzed &&
          Object.values(s.servers).some((srv) => srv.ice.includes(parentId));
        if (stillRezzed && parent) {
          const host = Object.values(s.servers).find((srv) =>
            srv.ice.includes(parentId),
          );
          if (host && host.id === run.attackedServerId) {
            setRunnerPosition(s, host.ice.indexOf(parentId));
          }
          if (suspended?.iceId === parentId) {
            run.encounter = suspended;
            carryEarlierNames(run, "suspendedEncounter", "encounter");
          } else {
            const subs = parent.subroutines ?? [];
            run.encounter = {
              iceId: parentId,
              broken: subs.map(() => false),
            };
          }
          run.skipOnEncounterOnce = true;
          setRunPhase(s, "encounter_ice");
          log(s, `Resume encounter with ${parent.title} after nested breach.`);
          return "run.encounterPaw";
        }
        log(
          s,
          `Cannot resume encounter — ${parent?.title ?? parentId} no longer rezzed.`,
        );
        // The Encounter Ice Phase is over; the Movement Phase begins with
        // passing the position (CR 6.9.4a).
        return "run.movement";
      }
      // Clear post-run breach shell here (after onResolve) so next() still
      // sees isPostRunBreach — otherwise we'd incorrectly re-enter run.ends.
      if (s.run?.isPostRunBreach) {
        s.run = null;
        return "runner.actionPaw";
      }
      return "run.closePriorityWindows";
    },
    {
      onResolve: (s) => {
        // The breach is complete (appendix 11.5_7); a queued breach begins
        // as a new one at breach.begin.
        completeBreach(s);
        const kitsuneId = s.run?.kitsuneIceToTrashAtBreachEnd;
        if (s.run && kitsuneId) {
          s.run.kitsuneIceToTrashAtBreachEnd = undefined;
          const ice = s.cards[kitsuneId];
          if (
            ice &&
            ice.zone.startsWith("server:") &&
            ice.zone.endsWith(":ice")
          ) {
            log(
              s,
              `${ice.title} is trashed — its own name means this ice (CR ${CR.selfReference.number}).`,
            );
            trashCard(s, kitsuneId, { by: "corp" });
          }
        }
        log(s, `Breach complete (appendix 11.5_7).`);
        // "Finish breaching" abilities meet only a breach. An access that
        // replaces the breach (Pinhole Threading) walks no breach steps
        // (`accessCardOutsideBreach`, CR 6.7.4b); Counter Surveillance's
        // accesses walk them without breaching (CR 7.1.10).
        const breached =
          s.run?.breached === true && !s.run.accessesInsteadOfBreach;
        if (breached) breachCreditGain(s);
        // Aumakua: finish breach with no steal/trash → place virus.
        if (s.run && breached && !s.run.breachStoleOrTrashed) {
          for (const rid of s.runner.installed) {
            const card = s.cards[rid];
            if (!card?.placeVirusCounterOnFinishBreachIfNoStealOrTrash)
              continue;
            card.virusCounters = (card.virusCounters ?? 0) + 1;
            log(
              s,
              `${card.title} — place 1 virus (finish breach, no steal/trash) → ${card.virusCounters}.`,
            );
          }
        }
      },
    },
  ),
};
