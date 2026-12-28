import {
  ANY_OTHER_USE,
  playingCard,
} from "../state/keywordsAndCredits/creditSources.js";
import {
  canSpendAfter,
  canSpendCredits,
  creditsAvailable,
  creditsInPool,
} from "../state/keywordsAndCredits/spendCredits.js";
import {
  corpHostRefusal,
  corpInstallDestinationRefusal,
  corpMayInstallAgendasFaceup,
} from "../state/install/installCorp.js";
import { withCharacteristics } from "../state/visibility/facedown.js";
import {
  asksWhatToTrashFirst,
  installHiddenFromRunner,
  installTrashPick,
} from "../effects/install/corpInstallTrashFirst.js";
import type { Action } from "../state/types/actions.js";
import { withCorpCardsInstalledOnThem } from "../state/hostingAndTrash/host.js";
import type { GameState } from "../state/types/game.js";
import type { Server, ServerId } from "../state/types/servers.js";
import {
  actionMeetsFirstClickMust,
  firstClickMustIsActive,
} from "../state/turnAndActions/firstClickMust.js";
import {
  abilityCost,
  basicTrashResourceCreditCost,
  basicRemoveTagCreditCost,
  corpInstallCost,
  costBeginsWithClick,
  effectiveEventPlayCost,
  wirelessNetPavilionExtra,
} from "../state/keywordsAndCredits/costs.js";
import { canPayCost } from "../state/keywordsAndCredits/payability.js";
import {
  runnerInstallDestinations,
  runnerInstallNeedsRoom,
  runnerInstallRefusal,
  runnerInstallTrashCandidates,
  runnerInstallTrashSet,
  type RunnerInstallOptions,
} from "../state/install/installRunner.js";
import { patchworkDiscountSource } from "../actions/play.js";
import {
  eventClicksToPlay,
  additionalCreditsToPlay,
  playCostParts,
} from "../state/keywordsAndCredits/playCosts.js";
import { canPayAll } from "../state/keywordsAndCredits/payability.js";
import {
  agendaPointsFor,
  canScoreAgenda,
} from "../state/turnAndActions/scoring.js";
import { isRunTargetAllowed } from "../state/run/runLegality.js";
import { firstBasicRunCostRefusal } from "../state/continuous/currents.js";
import { additionalRunInitiateTax } from "../state/run/runInitiateTax.js";
import {
  isServerAllowedForSpec,
  serversMatchingSpec,
} from "../state/run/runStart.js";
import { trashInstalledLegalTargets } from "../effects/hostingAndTrash/trashTargetsAndHooks.js";
import { syncLongTermInvestment } from "../state/cardFlags/cardDeclarations.js";
import { wasAbilityUsed } from "../state/turnAndActions/turn.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import { runnerAbilityCarrierIds } from "../state/setupAndEnd/additionalIdentities.js";
import {
  effectiveRunnerTags,
  runnerIsTagged,
} from "../state/keywordsAndCredits/tags.js";
import { hasActiveLockdown } from "../state/continuous/lockdowns.js";
import { corpMayScore } from "../cards/stubs.js";
import {
  corpIceInstallBlockReason,
  installBlockReason,
} from "../state/cardFlags/staticFlags.js";
import { mayAdvanceInstalledCard } from "../state/counters/advanceable.js";
import { isForbidden } from "./checkpoints.js";
import type { TimingStepDef } from "../timing/graph.js";
import { hasAbilityFlag, hasPlayEffect } from "../effects/abilityRecord.js";
import { applyTakes } from "./trial.js";

/**
 * Turn-scoped "cannot score" from Luminal / Mitosis / Clot-class effects.
 * Must match apply.ts score_agenda guards so legality never offers a
 * silent-illegal score (CR 1.2.2 fail-closed for cannot).
 */
function scoreAgendaBlockedByCannot(state: GameState, cardId: string): boolean {
  if (state.turn.cannotScoreAgendas) return true;
  if (state.turn.cannotScoreOrRezCardIds.includes(cardId)) return true;
  if ((state.turn.cannotScoreCardIds ?? []).includes(cardId)) return true;
  if (state.cannotScoreOrRezUntilNextCorpTurnCardIds.includes(cardId)) {
    return true;
  }
  // PAD Factory: cannot score until the Corp's next turn begins.
  if (state.bfCannotScoreUntilNextCorpTurn?.includes(cardId)) return true;
  if (state.turn.installedThisTurn.includes(cardId)) {
    // Vulnerability Audit-class (CR 9.12.1d when blanked).
    if (
      state.cards[cardId]?.cannotScoreIfInstalledThisTurn &&
      !abilitiesSuppressed(state, cardId)
    ) {
      return true;
    }
    for (const id of state.runner.installed) {
      if (abilitiesSuppressed(state, id)) continue;
      if (state.cards[id]?.forbidScoreAgendaInstalledThisTurn) return true;
    }
  }
  return false;
}

/**
 * The card's "play only if" restrictions are met (CR 9.3.3b, 9.1.8c). The
 * legal-action list's play candidates and apply's play actions both read
 * this, so a play the list leaves out is one apply refuses.
 */
export function playRestrictionOk(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (typeof card.playRequiresCreditsLt === "number") {
    const credits =
      card.side === "corp" ? state.corp.credits : state.runner.credits;
    if (credits >= card.playRequiresCreditsLt) return false;
  }
  if (typeof card.playRequiresRunnerCreditsGte === "number") {
    if (creditsInPool(state, "runner") < card.playRequiresRunnerCreditsGte)
      return false;
  }
  if (typeof card.playRequiresRunnerCreditsLt === "number") {
    if (creditsInPool(state, "runner") >= card.playRequiresRunnerCreditsLt)
      return false;
  }
  if (card.playRequiresTagged && !runnerIsTagged(state)) return false;
  if (
    card.playRequiresInstalledResource &&
    !state.runner.installed.some(
      // A facedown card has no card type (CR 8.1.4a).
      (id) => withCharacteristics(state, id)?.type === "resource",
    )
  ) {
    return false;
  }
  if (
    card.playRequiresInstalledProgram &&
    !state.runner.installed.some(
      // A facedown card has no card type (CR 8.1.4a).
      (id) => withCharacteristics(state, id)?.type === "program",
    )
  ) {
    return false;
  }
  if (
    card.playRequiresInstalledProgramOrHardware &&
    !state.runner.installed.some((id) => {
      // A facedown card has no card type (CR 8.1.4a).
      const t = withCharacteristics(state, id)?.type;
      return t === "program" || t === "hardware";
    })
  ) {
    return false;
  }
  if (card.playRequiresInstalledSubtype) {
    // Populist Rally: a facedown card has no subtypes (CR 8.1.4a).
    const need = card.playRequiresInstalledSubtype.toLowerCase();
    const has = state.runner.installed.some((id) =>
      // Stryker disable next-line ArrayDeclaration: equivalent: a card with no subtypes has none the event asks for, and no printed subtype is the mutant's placeholder
      (withCharacteristics(state, id)?.subtypes ?? []).some(
        (sub) => sub.toLowerCase() === need,
      ),
    );
    if (!has) return false;
  }
  if (card.playRequiresUntagged && runnerIsTagged(state)) return false;
  if (
    typeof card.playRequiresMinTags === "number" &&
    effectiveRunnerTags(state) < card.playRequiresMinTags
  ) {
    return false;
  }
  if (
    card.playRequiresSuccessfulRunLastTurn &&
    !state.turn.successfulRunLastTurn
  ) {
    return false;
  }
  if (
    card.playRequiresNoSuccessfulRunLastTurn &&
    state.turn.successfulRunLastTurn
  ) {
    return false;
  }
  if (
    card.playRequiresUnsuccessfulRunLastTurn &&
    !state.turn.unsuccessfulRunLastTurn
  ) {
    return false;
  }
  if (
    card.playRequiresRunnerAccessedCardLastTurn &&
    !state.turn.accessedACardLastTurn
  ) {
    return false;
  }
  if (
    card.playRequiresRunnerMadeRunLastTurn &&
    !state.turn.runnerMadeRunLastTurn
  ) {
    return false;
  }
  if (
    typeof card.playRequiresRunnerAgendaPointsGte === "number" &&
    agendaPointsFor(state, "runner") < card.playRequiresRunnerAgendaPointsGte
  ) {
    return false;
  }
  if (card.playRequiresAgendaInRunnerScoreArea) {
    const hasAgenda = state.runner.scoreArea.some(
      (id) => state.cards[id]?.type === "agenda",
    );
    if (!hasAgenda) return false;
  }
  if (
    card.playRequiresNoSuccessfulHqRunLastTurn &&
    state.turn.successfulHqRunLastTurn
  ) {
    return false;
  }
  if (typeof card.playRequiresThreat === "number") {
    const threatPts = Math.max(
      agendaPointsFor(state, "corp"),
      agendaPointsFor(state, "runner"),
    );
    if (threatPts < card.playRequiresThreat) return false;
  }
  if (
    card.playRequiresAgendaStolenLastTurn &&
    (state.turn.agendaPointsStolenLastTurn ?? 0) <= 0
  ) {
    return false;
  }
  if (
    card.playRequiresRunnerStoleOrTrashedCorpCardLastTurn &&
    !state.turn.runnerStoleOrTrashedCorpCardLastTurn
  ) {
    return false;
  }
  if (
    card.playRequiresRunnerTrashedCorpCardLastTurn &&
    !state.turn.runnerTrashedCorpCardLastTurn
  ) {
    return false;
  }
  if (
    card.playRequiresRunnerTrashedAccessedCardLastTurn &&
    !state.turn.runnerTrashedAccessedCardLastTurn
  ) {
    return false;
  }
  if (card.playRequiresRunnerHasInstalledHardwareOrNonVirtualResource) {
    const okTarget = state.runner.installed.some((id) => {
      // A facedown card has no card type or subtypes (CR 8.1.4a).
      const c = withCharacteristics(state, id);
      if (!c) return false;
      if (c.type === "hardware") return true;
      if (c.type === "resource" && !(c.subtypes ?? []).includes("virtual")) {
        return true;
      }
      return false;
    });
    if (!okTarget) return false;
  }
  if (card.playRequiresRunnerHasInstalledCard) {
    if (state.runner.installed.length === 0) return false;
  }
  if (card.playRequiresCorpHasInstalledCard) {
    let hasInstalled = false;
    for (const server of Object.values(state.servers)) {
      if (server.root.length > 0 || server.ice.length > 0) {
        hasInstalled = true;
        break;
      }
    }
    if (!hasInstalled) return false;
  }
  if (
    card.playRequiresAgendaStolenThisTurn &&
    (state.turn.agendaPointsStolenThisTurn ?? 0) <= 0
  ) {
    return false;
  }
  if (
    card.playRequiresVirusCounterPlacedOnProgramThisTurn &&
    (state.turn.programsWithVirusPlacedThisTurn?.length ?? 0) === 0
  ) {
    return false;
  }
  if (
    card.playRequiresSuccessfulRunThisTurn &&
    !state.turn.successfulRunThisTurn
  ) {
    return false;
  }
  if (
    card.playRequiresSuccessfulHqRunThisTurn &&
    !state.turn.successfulHqRunThisTurn
  ) {
    return false;
  }
  if (
    card.playRequiresSuccessfulAllCentralsThisTurn &&
    !(
      state.turn.successfulHqRunThisTurn &&
      state.turn.successfulRdRunThisTurn &&
      state.turn.successfulArchivesRunThisTurn
    )
  ) {
    return false;
  }
  if (
    card.playRequiresCorpScoredNoAgendasLastTurn &&
    state.turn.corpScoredAgendaLastTurn
  ) {
    return false;
  }
  if (
    card.playRequiresCorpBadPublicityGte &&
    (state.corp.badPublicity ?? 0) < card.playRequiresCorpBadPublicityGte
  ) {
    return false;
  }
  if (card.playRequiresScoredAgendaNotInstalledThisTurn) {
    const scored = state.turn.scoredCardIdsThisTurn ?? [];
    const installed = state.turn.installedThisTurn ?? [];
    if (!scored.some((id) => !installed.includes(id))) return false;
  }
  if (card.playRequiresScoredAgendaThisTurn) {
    if ((state.turn.scoredCardIdsThisTurn ?? []).length === 0) return false;
  }
  if (
    card.playRequiresNoCorpActionFinished &&
    (state.turn.corpActionsCompletedThisTurn ?? 0) > 0
  ) {
    return false;
  }
  if (
    card.playRequiresFirstClick &&
    (state.turn.runnerClicksSpentThisTurn ?? 0) > 0
  ) {
    return false;
  }
  if (
    typeof card.playRequiresOtherGripCardsGte === "number" &&
    state.runner.hand.filter((id) => id !== cardId).length <
      card.playRequiresOtherGripCardsGte
  ) {
    return false;
  }
  if (
    typeof card.playRequiresOtherCardsInHq === "number" &&
    state.corp.hand.filter((id) => id !== cardId).length <
      card.playRequiresOtherCardsInHq
  ) {
    return false;
  }
  if (
    (card.playRequiresNoActiveLockdown ||
      (card.subtypes ?? []).includes("lockdown")) &&
    hasActiveLockdown(state)
  ) {
    return false;
  }
  return true;
}

function listServers(state: GameState): Server[] {
  return Object.values(state.servers);
}

/** What the Corp would pay to install this ice protecting `server` (mirrors installCorp). */
function corpIceInstallCost(
  state: GameState,
  card: GameState["cards"][string],
  server: Server,
): number {
  let cost = corpInstallCost(card, server.ice.length);
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const diwan = state.cards[id];
    const extra = diwan?.additionalCreditCostToInstallInChosenServer ?? 0;
    if (extra > 0 && diwan?.chosenServerId === server.id) cost += extra;
  }
  // Network Exchange: only an installed, active copy raises the cost
  // (CR 1.8.3a, 1.8.4a).
  if (server.ice.length > 0) {
    for (const id of state.runner.installed) {
      if (abilitiesSuppressed(state, id)) continue;
      cost += state.cards[id]?.iceNotInnermostInstallCostIncrease ?? 0;
    }
  }
  if (
    !state.turn.ignoredFirstIceInstallCostThisTurn &&
    Object.values(state.cards).some(
      (other) =>
        other &&
        !abilitiesSuppressed(state, other.id) &&
        other.ignoreInstallCostFirstIceEachTurn &&
        other.zone === "corp:score",
    )
  ) {
    cost = 0;
  }
  return cost;
}

export function addClickActionCandidates(
  state: GameState,
  actions: Action[],
  step: TimingStepDef,
): void {
  const start = actions.length;
  addClickActions(state, actions, step);
  // A Corp install is offered only where installCorp would put the card
  // (CR 8.5.12, 9.3.3b; Research Station, region and "cannot install" limits).
  // A Runner install is not offered while the Runner cannot install
  // (CR 1.2.2; Jua, Signal Jamming).
  for (let i = actions.length - 1; i >= start; i--) {
    const a = actions[i]!;
    if (a.type !== "basic_install") continue;
    const card = state.cards[a.cardId];
    if (!card) continue;
    const refused =
      card.side === "corp"
        ? corpInstallDestinationRefusal(state, card, a.destination)
        : installBlockReason(state, card);
    if (refused) actions.splice(i, 1);
  }
}

function addClickActions(
  state: GameState,
  actions: Action[],
  step: TimingStepDef,
): void {
  for (const card of Object.values(state.cards)) {
    if (
      card?.longTermInvestmentGainAbilityAtHostedCredits &&
      !abilitiesSuppressed(state, card.id)
    ) {
      syncLongTermInvestment(state, card);
    }
  }
  if (step.kind === "action" && !state.run) {
    const p = state.activeSide === "corp" ? state.corp : state.runner;
    if (p.clicks > 0) {
      if (
        step.allows?.includes("basic_gain_credit") &&
        !isForbidden(state, "basic_gain_credit")
      ) {
        actions.push({ type: "basic_gain_credit" });
      }
      if (
        step.allows?.includes("basic_draw") &&
        p.deck.length > 0 &&
        !isForbidden(state, "basic_draw")
      ) {
        actions.push({ type: "basic_draw" });
      }
      if (
        state.activeSide === "corp" &&
        step.allows?.includes("basic_purge_virus") &&
        state.corp.clicks >= 3 &&
        !isForbidden(state, "basic_purge_virus")
      ) {
        actions.push({ type: "basic_purge_virus" });
      }
      if (
        state.activeSide === "corp" &&
        step.allows?.includes("basic_install") &&
        !isForbidden(state, "basic_install")
      ) {
        for (const id of state.corp.hand) {
          const card = state.cards[id];
          const firstOffer = actions.length;
          // A second offer with trashFirst asks which other cards in the
          // destination to trash before installing (CR 8.5.6a, 8.5.6b).
          const offerTrashFirst = (
            destination: {
              kind: "remote_root" | "protect";
              serverId: ServerId;
            },
            face: { faceup?: true } = {},
          ): void => {
            const { optional } = installTrashPick(
              state,
              id,
              destination.serverId,
              false,
            );
            if (optional.length > 0) {
              actions.push({
                type: "basic_install",
                cardId: id,
                destination,
                trashFirst: true,
                ...face,
              });
            }
          };
          // A root: for a card the Runner cannot see where the root holds a
          // card, or any card where the root holds a facedown card, one
          // offer, which always asks what to trash first, so the steps do
          // not show a hidden card's type (CR 8.5.6a, 10.2.2a). A card
          // installed faceup is open from step 8.5.16a (CR 10.2.3b).
          const offerRoot = (serverId: ServerId, faceup = false): void => {
            const destination = { kind: "remote_root" as const, serverId };
            const face = faceup ? { faceup: true as const } : {};
            const hidden = installHiddenFromRunner(state, id, faceup);
            if (asksWhatToTrashFirst(state, id, serverId, hidden)) {
              actions.push({
                type: "basic_install",
                cardId: id,
                destination,
                trashFirst: true,
                ...face,
              });
              return;
            }
            actions.push({
              type: "basic_install",
              cardId: id,
              destination,
              ...face,
            });
            offerTrashFirst(destination, face);
          };
          if (card.type === "asset" || card.type === "agenda") {
            actions.push({
              type: "basic_install",
              cardId: id,
              destination: { kind: "new_remote" },
            });
            // Any remote server's root (CR 4.6.8a). An asset or agenda
            // already there is trashed first (CR 8.5.6a).
            for (const s of listServers(state)) {
              if (s.kind !== "remote") continue;
              offerRoot(s.id);
            }
            // Onto a host whose ability allows it (CR 8.5.1a): Full
            // Immersion RecStudio.
            for (const hostId of Object.keys(state.cards)) {
              if (!state.cards[hostId]?.hostAssetsOrAgendas) continue;
              if (corpHostRefusal(state, card, hostId)) continue;
              const onHost = { kind: "host_card", hostId } as const;
              if (corpInstallDestinationRefusal(state, card, onHost)) continue;
              actions.push({
                type: "basic_install",
                cardId: id,
                destination: onHost,
              });
            }
          }
          if (card.type === "upgrade") {
            actions.push({
              type: "basic_install",
              cardId: id,
              destination: { kind: "new_remote" },
            });
            for (const s of listServers(state)) offerRoot(s.id);
          }
          if (card.type === "ice" && !corpIceInstallBlockReason(state, card)) {
            actions.push({
              type: "basic_install",
              cardId: id,
              destination: { kind: "new_remote" },
            });
            for (const s of listServers(state)) {
              const destination = { kind: "protect" as const, serverId: s.id };
              // Ice trashed first is not counted for the cost (CR 8.5.6b),
              // so this is on offer even when the full cost is not.
              offerTrashFirst(destination);
              if (
                !canSpendCredits(
                  state,
                  "corp",
                  corpIceInstallCost(state, card, s),
                  { for: "install", cardId: id, serverId: s.id },
                )
              ) {
                continue;
              }
              actions.push({ type: "basic_install", cardId: id, destination });
            }
            if ((card.subtypes ?? []).includes("bioroid")) {
              for (const s of listServers(state)) {
                for (const rid of state.servers[s.id].root) {
                  if (abilitiesSuppressed(state, rid)) continue;
                  const host = state.cards[rid];
                  if (host?.rezzed && host.hostsBioroidIceIgnoreInstallCost) {
                    actions.push({
                      type: "basic_install",
                      cardId: id,
                      destination: { kind: "host_upgrade", hostId: rid },
                    });
                  }
                }
              }
            }
          }
          // BANGUN: each install of an agenda may also be made faceup
          // (CR 1.2.1); the plain offer stays facedown (CR 8.5.2). Faceup,
          // the agenda is open from step 8.5.16a (CR 10.2.3b), so a root
          // gets the offers of a card the Runner can see.
          if (
            card.type === "agenda" &&
            !card.installFaceup &&
            corpMayInstallAgendasFaceup(state)
          ) {
            for (const offer of actions.slice(firstOffer)) {
              if (offer.type !== "basic_install") continue;
              if (offer.destination.kind !== "remote_root") {
                actions.push({ ...offer, faceup: true });
              }
            }
            for (const s of listServers(state)) {
              if (s.kind === "remote") offerRoot(s.id, true);
            }
          }
        }
      }
      if (
        state.activeSide === "corp" &&
        step.allows?.includes("basic_trash_resource") &&
        !isForbidden(state, "basic_trash_resource") &&
        state.runner.tags > 0
      ) {
        const corpPts = agendaPointsFor(state, "corp");
        const runnerPts = agendaPointsFor(state, "runner");
        const threat = Math.max(corpPts, runnerPts);
        for (const id of state.runner.installed) {
          const card = state.cards[id];
          if (card?.type !== "resource") continue;
          const threatCost = card.threatBasicTrashAdditionalCostTrashHq;
          const connectionCost = runnerAbilityCarrierIds(state).some((cid) => {
            if (abilitiesSuppressed(state, cid)) return false;
            return (
              Boolean(
                state.cards[cid]?.connectionBasicTrashAdditionalCostTrashHq,
              ) && (card.subtypes ?? []).includes("connection")
            );
          });
          if (
            typeof threatCost === "number" &&
            threat >= threatCost &&
            state.corp.hand.length < 1
          ) {
            continue;
          }
          if (connectionCost && state.corp.hand.length < 1) {
            continue;
          }
          const pavilionExtra = wirelessNetPavilionExtra(state);
          if (
            !canSpendCredits(
              state,
              "corp",
              basicTrashResourceCreditCost(state) + pavilionExtra,
              ANY_OTHER_USE,
            )
          ) {
            continue;
          }
          actions.push({ type: "basic_trash_resource", cardId: id });
        }
      }
      if (
        state.activeSide === "corp" &&
        step.allows?.includes("play_operation")
      ) {
        for (const id of state.corp.hand) {
          const card = state.cards[id];
          if (card.type === "operation") {
            // The play cost, as modified, and every additional cost
            // (CR 1.16.1, 1.16.10b).
            if (
              canPayAll(
                state,
                "corp",
                playCostParts(state, card, { basicClick: true }),
                playingCard(id),
              ) &&
              playRestrictionOk(state, id)
            ) {
              actions.push({ type: "play_operation", cardId: id });
            }
          }
        }
      }
      if (
        state.activeSide === "corp" &&
        step.allows?.includes("advance") &&
        !state.turn.cannotAdvanceCards
      ) {
        for (const server of listServers(state)) {
          // A card installed onto a root card can be advanced too (CR 8.5.1a).
          for (const id of [
            ...withCorpCardsInstalledOnThem(state, server.root),
            ...server.ice,
          ]) {
            const card = state.cards[id];
            if (!card || !mayAdvanceInstalledCard(card)) continue;
            if (
              canSpendCredits(state, "corp", 1, { for: "advance", cardId: id })
            ) {
              actions.push({ type: "advance", cardId: id });
            }
          }
        }
      }
      if (state.activeSide === "runner") {
        if (
          step.allows?.includes("basic_install") &&
          !isForbidden(state, "basic_install")
        ) {
          addRunnerInstallOffers(state, actions);
        }
        // startsRun paid abilities as click actions
        for (const rid of state.runner.installed) {
          const card = state.cards[rid];
          for (const ab of card.paidAbilities ?? []) {
            if (!ab.startsRun) continue;
            if (
              hasAbilityFlag(ab.flag, "once_per_turn") &&
              wasAbilityUsed(state, rid, ab.id)
            ) {
              continue;
            }
            const cost = abilityCost(ab, state, card);
            // Stryker disable next-line StringLiteral: equivalent: only a credit cost reads the side by name, and no ability that starts a run has one
            if (!canPayCost(state, "runner", cost, card)) continue;
            for (const sid of serversMatchingSpec(state, ab.startsRun)) {
              if (!isServerAllowedForSpec(state, ab.startsRun, sid)) continue;
              const tax = additionalRunInitiateTax(state, sid);
              const clicksNeeded = (cost.clicks ?? 0) + tax.clicks;
              if (
                (tax.clicks > 0 && state.runner.clicks < clicksNeeded) ||
                !canSpendCredits(state, "runner", tax.credits, ANY_OTHER_USE)
              )
                continue;
              actions.push({
                type: "use_paid_ability",
                cardId: rid,
                abilityId: ab.id,
                serverId: sid,
              });
            }
          }
        }
        if (!firstBasicRunCostRefusal(state)) {
          for (const s of listServers(state)) {
            if (!isRunTargetAllowed(state, s.id)) continue;
            const tax = additionalRunInitiateTax(state, s.id);
            if (
              state.runner.clicks < 1 + tax.clicks ||
              !canSpendCredits(state, "runner", tax.credits, ANY_OTHER_USE)
            )
              continue;
            if (
              tax.requireForfeitAgenda &&
              state.runner.scoreArea.filter(
                (id) => !state.cards[id]!.cannotForfeit,
              ).length === 0
            ) {
              continue;
            }
            actions.push({ type: "basic_run", serverId: s.id });
          }
        }
        if (
          state.runner.tags > 0 &&
          canSpendCredits(state, "runner", basicRemoveTagCreditCost(state), {
            for: "remove_tag",
          })
        ) {
          actions.push({ type: "basic_remove_tag" });
        }
        if (step.allows?.includes("play_event")) {
          const playableIds = [
            ...state.runner.hand,
            ...state.runner.installed.flatMap((hid) => {
              if (abilitiesSuppressed(state, hid)) return [];
              const host = state.cards[hid];
              if (!host?.hostedCardsPlayableAsGrip) return [];
              return host.hostedCardIds ?? [];
            }),
          ];
          let patchworkDisc = 0;
          if (!state.turn.patchworkDiscountUsedThisTurn) {
            for (const rid of state.runner.installed) {
              if (abilitiesSuppressed(state, rid)) continue;
              const n =
                state.cards[rid]
                  ?.playOrInstallDiscountByTrashingGripOncePerTurn;
              if (n) {
                patchworkDisc = n;
                break;
              }
            }
          }
          for (const id of playableIds) {
            const card = state.cards[id];
            if (card.type !== "event") continue;
            const cost = effectiveEventPlayCost(state, card.playCost, card);
            const extra = additionalCreditsToPlay(state, card);
            const credits = creditsAvailable(state, "runner", playingCard(id));
            const canPayBase = credits >= cost + extra;
            // The grip card is trashed before the cost is paid, so a copy of
            // the event trashed that way is in the heap (CR 1.16.2).
            const discounted = (gid: string) =>
              Math.max(0, cost - patchworkDisc) +
              additionalCreditsToPlay(state, card, [gid]);
            const patchworkTrashes =
              patchworkDisc > 0
                ? state.runner.hand.filter(
                    (gid) => gid !== id && credits >= discounted(gid),
                  )
                : [];
            const canPayWithPw = patchworkTrashes.length > 0;
            if (!canPayBase && !canPayWithPw) continue;
            if (state.runner.clicks < eventClicksToPlay(state, card)) continue;
            if (!playRestrictionOk(state, id)) continue;
            // Scavenge, The Price of Freedom, Trade-In: all costs, the
            // additional one included, are paid at once or the event is not
            // played (CR 1.16.10b). Apply is the one place that pays it, so
            // the list asks apply rather than copying the cost.
            // So too for credits asked to run a server: which credits may pay
            // them depends on the event (CR 6.3.2b, 1.10.4c).
            const pushPlay = (
              serverId?: ServerId,
              affordable: (price: number) => boolean = () => true,
            ) => {
              const asksApply =
                // Stryker disable next-line ConditionalExpression,LogicalOperator: equivalent: as on the next line
                card.playAdditionalCost ||
                // Stryker disable next-line ConditionalExpression,LogicalOperator: equivalent: apply refuses only a play it cannot take, so asking it more often gives the same list
                (serverId && additionalRunInitiateTax(state, serverId).credits);
              const push = (action: Action) => {
                if (asksApply && !applyTakes(state, action)) return;
                actions.push(action);
              };
              if (canPayBase && affordable(cost + extra)) {
                push(
                  serverId
                    ? { type: "play_event", cardId: id, serverId }
                    : { type: "play_event", cardId: id },
                );
              }
              for (const gid of patchworkTrashes) {
                if (!affordable(discounted(gid))) continue;
                push(
                  serverId
                    ? {
                        type: "play_event",
                        cardId: id,
                        serverId,
                        trashGripForDiscountCardId: gid,
                      }
                    : {
                        type: "play_event",
                        cardId: id,
                        trashGripForDiscountCardId: gid,
                      },
                );
              }
            };
            if (card.runEvent) {
              for (const sid of serversMatchingSpec(state, card.runEvent)) {
                if (!isServerAllowedForSpec(state, card.runEvent, sid)) {
                  continue;
                }
                const tax = additionalRunInitiateTax(state, sid);
                if (
                  state.runner.clicks <
                  eventClicksToPlay(state, card) + tax.clicks
                ) {
                  continue;
                }
                // An event that asks something before its run would ask it, then
                // have every answer refused (CR 1.16.10b).
                pushPlay(
                  sid,
                  (price) =>
                    !hasPlayEffect(card) ||
                    canSpendAfter(
                      state,
                      "runner",
                      { amount: price, use: playingCard(id) },
                      tax.credits,
                      ANY_OTHER_USE,
                    ),
                );
              }
              if (card.runEventOptional) {
                pushPlay();
              }
            } else {
              pushPlay();
            }
          }
        }
        if (step.allows?.includes("use_identity_ability")) {
          const idCard = state.cards[state.runner.identityId];
          for (const ab of idCard?.paidAbilities ?? []) {
            if (!costBeginsWithClick(ab)) continue;
            if (!ab.windows.includes("runner_action_paw")) continue;
            const cost = abilityCost(ab, state, idCard);
            if (canPayCost(state, "runner", cost, idCard)) {
              actions.push({
                type: "use_identity_ability",
                abilityId: ab.id,
              });
            }
          }
        }
      }
      if (state.activeSide === "runner" && firstClickMustIsActive(state)) {
        for (let i = actions.length - 1; i >= 0; i--) {
          const action = actions[i]!;
          if (
            (action.type === "basic_gain_credit" ||
              action.type === "basic_draw" ||
              action.type === "basic_install" ||
              action.type === "basic_remove_tag" ||
              action.type === "play_event" ||
              action.type === "use_paid_ability" ||
              action.type === "use_identity_ability") &&
            !actionMeetsFirstClickMust(state, action)
          ) {
            actions.splice(i, 1);
          }
        }
      }
      if (
        state.activeSide === "corp" &&
        step.allows?.includes("score_agenda") === false
      ) {
        // no-op
      }
      const corpId = state.cards[state.corp.identityId];
      if (state.activeSide === "corp" && corpId?.paidAbilities) {
        for (const ab of corpId.paidAbilities) {
          if (!costBeginsWithClick(ab)) continue;
          if (!ab.windows.includes("corp_action_paw")) continue;
          const act =
            ab.effect?.op === "do"
              ? (ab.effect.action as {
                  kind?: string;
                  attackedServerOnly?: boolean;
                })
              : undefined;
          if (act?.kind === "trash_installed") {
            if (act.attackedServerOnly && !state.run) continue;
            if (
              trashInstalledLegalTargets(state, corpId.id, act as never)
                .length === 0
            ) {
              continue;
            }
          }
          const cost = abilityCost(ab, state, corpId);
          if (canPayCost(state, "corp", cost, corpId)) {
            actions.push({
              type: "use_identity_ability",
              abilityId: ab.id,
            });
          }
        }
      }
    }
  }
}

export function addFreeScoreCandidates(
  state: GameState,
  actions: Action[],
): void {
  // CR 9.2.7d / 1.17.3: score in an (S) paid ability window.
  if (
    state.activeSide === "corp" &&
    !state.turn.cannotScoreAgendas &&
    corpMayScore(state.timingKey)
  ) {
    for (const server of listServers(state)) {
      // An agenda installed onto a root card is scored too (CR 8.5.1a).
      for (const id of withCorpCardsInstalledOnThem(state, server.root)) {
        if (scoreAgendaBlockedByCannot(state, id)) continue;
        if (canScoreAgenda(state, state.cards[id])) {
          if (
            !actions.some((a) => a.type === "score_agenda" && a.cardId === id)
          ) {
            actions.push({ type: "score_agenda", cardId: id });
          }
        }
      }
    }
  }
}

/**
 * The Runner's basic install offers (CR 5.2.7d): each grip card (and each
 * card a host lets the Runner install as if from the grip) at each
 * destination the Runner install procedure accepts (CR 8.5.16b–d). A
 * program that does not fit is offered when trashing installed programs
 * first leaves room; the action then asks which (CR 3.9.3b, 8.5.6c). A
 * program that fits gets a second offer that asks which programs to trash
 * first, since the Runner may trash any number (CR 8.5.6c). Patchwork's
 * discount gets one offer per grip card it could trash, and with it the
 * same two offers.
 */
function addRunnerInstallOffers(state: GameState, actions: Action[]): void {
  const fromGrip = [
    ...state.runner.hand,
    ...state.runner.installed.flatMap((hid) => {
      if (abilitiesSuppressed(state, hid)) return [];
      const host = state.cards[hid];
      if (!host?.hostedCardsPlayableAsGrip) return [];
      return host.hostedCardIds ?? [];
    }),
  ];
  const patchwork =
    !state.turn.patchworkDiscountUsedThisTurn && state.runner.hand.length > 1
      ? patchworkDiscountSource(state)
      : null;
  for (const id of fromGrip) {
    const card = state.cards[id];
    if (!card || !["program", "hardware", "resource"].includes(card.type)) {
      continue;
    }
    for (const destination of runnerInstallDestinations(state, card)) {
      const candidates =
        card.type === "program"
          ? runnerInstallTrashCandidates(state, id, destination)
          : [];
      const needsRoom = runnerInstallNeedsRoom(state, id, destination);
      if (needsRoom && candidates.length === 0) continue;
      // A program that needs room is offered when some programs trashed
      // first let it go ahead (CR 8.5.6c).
      const installs = (options: RunnerInstallOptions): boolean =>
        needsRoom
          ? runnerInstallTrashSet(state, id, destination, [], options) !== null
          : !runnerInstallRefusal(state, id, destination, options);
      const base = {
        type: "basic_install" as const,
        cardId: id,
        destination,
      };
      if (installs({})) {
        actions.push(base);
        if (!needsRoom && candidates.length > 0) {
          actions.push({ ...base, trashFirst: true });
        }
      }
      if (!patchwork) continue;
      if (!installs({ costMode: { discount: patchwork.amount } })) continue;
      for (const gid of state.runner.hand) {
        if (gid === id) continue;
        actions.push({ ...base, trashGripForDiscountCardId: gid });
        // With Patchwork too, a program that fits may first have programs
        // trashed (CR 8.5.6c).
        if (!needsRoom && candidates.length > 0) {
          actions.push({
            ...base,
            trashFirst: true,
            trashGripForDiscountCardId: gid,
          });
        }
      }
    }
  }
}
