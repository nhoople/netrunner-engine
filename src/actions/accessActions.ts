/**
 * Area 8's action handler: the access and breach actions (CR 7.1–7.5;
 * appendix 11.5, 11.6) that `applyResolved` in actions/apply.ts hands over.
 * Choosing a candidate is the breach's (8b); the access itself, its
 * mid-access trashes and the steal are the access procedure's
 * (`state/access/accessCard.ts` and the one access-trash point,
 * `state/access/accessTrash.ts`), which each action calls.
 */
import type { GameState } from "../state/types/game.js";
import type { Action, ApplyResult } from "../state/types/actions.js";
import { actionAllowedHere, enterStep, autoWalk } from "../timing/machine.js";
import { CR } from "../timing/labels.js";
import { openPendingChoose } from "../state/triggers/pendingChoice.js";
import { remoteRootAccessTax } from "../state/cardFlags/staticFlags.js";
import {
  heliamphoraHostInsteadAvailable,
  findHeliamphora,
  hostCorpCardFaceupOn,
} from "./access.js";
import { accessLimitEndsBreach } from "../state/access/access.js";
import {
  HQ_RANDOM_CANDIDATE,
  drawHqCandidate,
  eligibleForRandomAccess,
  isStillCandidate,
  noteCandidateAdded,
} from "../state/access/candidateZones.js";
import {
  accessCard,
  accessRefusal,
  completeAccessAndContinue,
  finishAccess,
  stealAccessedAgenda,
  trashAccessedCardAction,
} from "../state/access/accessCard.js";
import {
  findCupellationHost,
  midAccessActions,
} from "../state/access/accessTrash.js";
import { log } from "../state/setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import { advanceRunUntilStop, finishRunReturnToAction } from "./run.js";
import { subtractRunnerCreditPool } from "../state/keywordsAndCredits/runnerCredits.js";
import { fail, ok } from "./apply.js";

type AccessAction = Extract<
  Action,
  {
    type:
      | "access_card"
      | "steal_agenda"
      | "trash_accessed"
      | "access_rfg_paying_trash_cost"
      | "access_trash_from_grip"
      | "access_trash_with_virus"
      | "access_trash_free"
      | "access_trash_paying_printed_cost_from_stealth"
      | "access_trash_self_non_agenda_draw"
      | "access_host_non_agenda_faceup"
      | "access_host_agenda_on_film_critic"
      | "finish_access"
      | "finish_breach";
  }
>;

/** The access and breach actions, each through the access procedure. */
export function applyAccessAction(
  next: GameState,
  action: AccessAction,
): ApplyResult {
  switch (action.type) {
    case "access_card": {
      const gate = actionAllowedHere(next, action.type);
      if (!gate.ok) return fail("No breach access window.", gate.cites);
      if (!next.run) return fail("No breach in progress.", [CR.breach]);
      if (action.cardId !== HQ_RANDOM_CANDIDATE) {
        // "Cannot access" (CR 7.4.2) refuses before anything replaces the
        // access.
        const refusal = accessRefusal(next, action.cardId);
        if (refusal) return fail(refusal.reason, refusal.cites);
      }
      if (action.cardId === HQ_RANDOM_CANDIDATE) {
        // The Runner chose to access a random card from HQ: draw it now,
        // from the cards in HQ at this moment, and treat it as the card the
        // Runner chose (CR 7.3.4a). The log does not name it.
        const at = next.run.accessCandidates.indexOf(HQ_RANDOM_CANDIDATE);
        const offered = at >= 0 && isStillCandidate(next, HQ_RANDOM_CANDIDATE);
        // Dedicated Neural Net: the Corp chooses the card instead of a random
        // draw, and the Runner is treated as having chosen it (CR 7.3.4b).
        const corpPicks = next.run.corpChoosesHqAccess === true;
        const chosen = next.run.corpChosenHqCardId;
        next.run.corpChosenHqCardId = undefined;
        const pool = eligibleForRandomAccess(next, next.corp.hand);
        // A pick of a card that has since left HQ is no pick: the Corp
        // chooses again (CR 7.3.4b).
        const chosenStill = chosen !== undefined && pool.includes(chosen);
        if (offered && corpPicks && !chosenStill) {
          if (pool.length > 1) {
            openPendingChoose(next, {
              sourceId: next.corp.identityId,
              chooser: "corp",
              options: pool.map((id) => ({
                id: `corp-hq-access:${id}`,
                label: `The Runner accesses ${next.cards[id]!.title}`,
                effect: {
                  op: "do" as const,
                  action: {
                    kind: "corp_choose_hq_access" as const,
                    cardId: id,
                  },
                },
              })),
              logLine: `The Corp chooses which card the Runner accesses from HQ (CR ${CR.corpChoosesHqAccess.number}).`,
              // Which and how many cards HQ offers is the Corp's to see
              // (CR 10.2.2a).
              optionCountHidden: true,
            });
            return ok(next);
          }
        }
        // Kitsune: "the first card they access must be the chosen card".
        const first = next.run.firstHqAccessCardId;
        next.run.firstHqAccessCardId = undefined;
        const firstStill =
          first !== undefined &&
          eligibleForRandomAccess(next, next.corp.hand).includes(first);
        const drawn = !offered
          ? null
          : firstStill
            ? first
            : corpPicks
              ? chosenStill
                ? chosen
                : // The only card the Corp could choose.
                  (pool[0] ?? null)
              : drawHqCandidate(next);
        if (!drawn) {
          return fail("No random card from HQ to access.", [
            CR.hqRandomCandidate,
          ]);
        }
        next.run.accessCandidates.splice(at, 1, drawn);
        noteCandidateAdded(next, drawn);
        log(
          next,
          corpPicks
            ? chosenStill
              ? `The Runner accesses the card the Corp chose from HQ (CR ${CR.corpChoosesHqAccess.number}).`
              : `The Runner accesses the only card the Corp could choose from HQ (CR ${CR.corpChoosesHqAccess.number}).`
            : `The Runner accesses a random card from HQ (CR ${CR.hqRandomCandidate.number}).`,
        );
        const accessed = applyAccessAction(next, {
          type: "access_card",
          cardId: drawn,
        });
        return accessed.ok ? { ...accessed, accessedCardId: drawn } : accessed;
      }
      if (
        next.run.accessCandidates.includes(action.cardId) &&
        !isStillCandidate(next, action.cardId)
      ) {
        return fail("Card left the breached server; it is not a candidate.", [
          CR.candidatesLeavingServer,
          CR.newObject,
        ]);
      }
      const idx = next.run.accessCandidates.indexOf(action.cardId);
      if (idx < 0) {
        return fail("Card is not an access candidate.", [CR.remoteCandidates]);
      }
      const preview = next.cards[action.cardId];
      if (
        next.run.attackedServerId === "archives" &&
        next.run.immolationScriptAccessReplace &&
        preview?.type === "ice" &&
        next.run.pendingImmolationAccessCardId !== action.cardId
      ) {
        const copy = Object.values(next.servers).some((server) =>
          server.ice.some((id) => {
            const ice = next.cards[id];
            return Boolean(
              ice?.rezzed &&
              ice.title === preview.title &&
              id !== action.cardId,
            );
          }),
        );
        if (copy) {
          next.run.pendingImmolationAccessCardId = action.cardId;
          openPendingChoose(next, {
            sourceId: next.runner.identityId,
            chooser: "runner",
            options: [
              {
                id: `immolation-replace:${action.cardId}`,
                label: `Trash a rezzed copy of ${preview.title} instead`,
                effect: {
                  op: "do",
                  action: { kind: "gain_credits", side: "runner", amount: 0 },
                },
              },
              {
                id: `immolation-access:${action.cardId}`,
                label: "Access it",
                effect: {
                  op: "do",
                  action: { kind: "gain_credits", side: "runner", amount: 0 },
                },
              },
            ],
            logLine: `Immolation Script — may trash a rezzed copy of ${preview.title} instead of accessing it (CR ${CR.candidatesAlreadyAccessed.number}).`,
          });
          return ok(next);
        }
      }
      if (
        next.run.attackedServerId === "archives" &&
        preview?.zone === "corp:archives" &&
        next.run.archivesInterfaceSkippedCardId !== action.cardId &&
        !next.turn.archivesInterfaceUsedThisBreach
      ) {
        const faceId = next.runner.installed.find(
          (id) => next.cards[id]?.archivesAccessMayRfgInstead,
        );
        if (faceId) {
          openPendingChoose(next, {
            sourceId: faceId,
            chooser: "runner",
            options: [
              {
                id: `archives-rfg:${action.cardId}`,
                label: `Remove ${preview.title} from the game`,
                effect: {
                  op: "do",
                  action: { kind: "gain_credits", side: "runner", amount: 0 },
                },
              },
              {
                id: `archives-access:${action.cardId}`,
                label: "Access it",
                effect: {
                  op: "do",
                  action: { kind: "gain_credits", side: "runner", amount: 0 },
                },
              },
            ],
            logLine: `${next.cards[faceId]!.title} — may remove ${preview.title} from the game instead of accessing it.`,
          });
          return ok(next);
        }
      }
      const tax = preview ? remoteRootAccessTax(next, preview) : 0;
      if (tax > 0 && next.run.accessTaxPaidFor !== action.cardId) {
        const options = [
          ...(next.runner.credits >= tax
            ? [
                {
                  id: `access-tax-pay:${action.cardId}`,
                  label: `Pay ${tax}¢`,
                  effect: {
                    op: "do" as const,
                    action: {
                      kind: "gain_credits" as const,
                      side: "runner" as const,
                      amount: 0,
                    },
                  },
                },
              ]
            : []),
          {
            id: `access-tax-decline:${action.cardId}`,
            label: "Decline to pay",
            effect: {
              op: "do" as const,
              action: {
                kind: "gain_credits" as const,
                side: "runner" as const,
                amount: 0,
              },
            },
          },
        ];
        openPendingChoose(next, {
          sourceId: next.corp.identityId,
          chooser: "runner",
          options,
          logLine: `${next.cards[next.corp.identityId]?.title ?? "Corp"} — pay ${tax}¢ to access ${preview?.title ?? action.cardId}, or it ceases to be a candidate (CR ${CR.candidatesAlreadyAccessed.number}).`,
        });
        return ok(next);
      }
      // Heliamphora: [interrupt] before Archives access resolves.
      if (
        next.run.attackedServerId === "archives" &&
        heliamphoraHostInsteadAvailable(next) &&
        !next.run.pendingHeliamphoraAccessCardId
      ) {
        const heliId = findHeliamphora(next)!;
        const title = next.cards[action.cardId]?.title ?? action.cardId;
        next.run.pendingHeliamphoraAccessCardId = action.cardId;
        openPendingChoose(next, {
          sourceId: heliId,
          chooser: "runner",
          options: [
            {
              id: `heliamphora-host:${action.cardId}`,
              label: `Host ${title} faceup on Heliamphora instead`,
              effect: {
                op: "do",
                action: { kind: "gain_credits", side: "runner", amount: 0 },
              },
            },
            {
              id: `heliamphora-access:${action.cardId}`,
              label: "Access normally",
              effect: {
                op: "do",
                action: { kind: "gain_credits", side: "runner", amount: 0 },
              },
            },
          ],
          logLine: `${next.cards[heliId]!.title} — may host ${title} instead of accessing.`,
        });
        return ok(next);
      }
      next.run.pendingHeliamphoraAccessCardId = undefined;
      next.run.accessCandidates.splice(idx, 1);
      return accessCard(next, action.cardId);
    }

    case "steal_agenda":
      return stealAccessedAgenda(next, action.cardId);

    case "trash_accessed":
    case "access_rfg_paying_trash_cost":
    case "access_trash_from_grip":
    case "access_trash_with_virus":
    case "access_trash_free":
    case "access_trash_paying_printed_cost_from_stealth":
    case "access_trash_self_non_agenda_draw":
      return trashAccessedCardAction(next, action);

    case "access_host_non_agenda_faceup": {
      if (!next.run || next.run.accessingCardId !== action.cardId) {
        return fail("Not accessing that card.", [CR.trashing]);
      }
      const accessed = next.cards[action.cardId];
      if (!accessed || accessed.type === "agenda" || accessed.side !== "corp") {
        return fail("Can only host a non-agenda Corp card.", [CR.trashing]);
      }
      const hostId = findCupellationHost(next);
      if (!hostId) {
        return fail("Cupellation host not available.", [CR.trashing]);
      }
      // A "must trash, if able" leaves no room for an ability that does not
      // trash the card (CR 7.1.5c, 7.1.5d).
      if (
        !midAccessActions(next).some(
          (a) => a.type === "access_host_non_agenda_faceup",
        )
      ) {
        return fail("The Runner must trash this card, if able.", [
          CR.mustTrashInstalledIfAble,
        ]);
      }
      const host = next.cards[hostId]!;
      const cost = host.accessHostNonAgendaFaceup!.creditCost;
      subtractRunnerCreditPool(next, cost);
      hostCorpCardFaceupOn(next, hostId, action.cardId);
      next.run.accessingCardId = null;
      log(
        next,
        `${host.title} — pay ${cost}¢ to host accessed ${accessed.title}.`,
      );
      return completeAccessAndContinue(next);
    }

    case "access_host_agenda_on_film_critic": {
      if (!next.run || next.run.accessingCardId !== action.cardId) {
        return fail("Not accessing that card.", [CR.trashing]);
      }
      const accessed = next.cards[action.cardId];
      if (!accessed || accessed.type !== "agenda") {
        return fail("Can only host an agenda.", [CR.trashing]);
      }
      const host = next.cards[action.hostId];
      if (
        !host?.mayHostAccessedAgenda ||
        !next.runner.installed.includes(action.hostId) ||
        abilitiesSuppressed(next, action.hostId)
      ) {
        return fail("Film Critic host not available.", [CR.trashing]);
      }
      const cap = host.hostAgendaCapacity ?? 1;
      const hostedAgendas = (host.hostedCardIds ?? []).filter(
        (hid) => next.cards[hid]?.type === "agenda",
      ).length;
      if (hostedAgendas >= cap) {
        return fail("Film Critic already hosts an agenda.", [CR.trashing]);
      }
      hostCorpCardFaceupOn(next, action.hostId, action.cardId);
      next.run.accessingCardId = null;
      log(next, `${host.title} — host accessed agenda ${accessed.title}.`);
      return completeAccessAndContinue(next);
    }

    case "finish_access":
      return finishAccess(next);

    case "finish_breach": {
      const gate = actionAllowedHere(next, action.type);
      if (!gate.ok) return fail("No breach access window.", gate.cites);
      if (!next.run) return fail("No breach in progress.", [CR.breach]);
      if (next.run.accessingCardId) {
        return fail("Finish current access first.", [CR.breach]);
      }
      if (
        next.run.accessCandidates.some((id) => isStillCandidate(next, id)) &&
        !accessLimitEndsBreach(next)
      ) {
        return fail("Candidates remain.", [CR.remoteCandidates]);
      }
      enterStep(next, "breach.complete");
      autoWalk(next);
      const cont = advanceRunUntilStop(next);
      if (!cont.ok) return cont;
      finishRunReturnToAction(cont.state);
      return cont;
    }
  }
}
