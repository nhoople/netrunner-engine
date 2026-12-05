import {
  corpHostRefusal,
  corpInstallDestinationRefusal,
  corpMayInstallAgendasFaceup,
} from "../state/install/installCorp.js";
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
  canPayCost,
  corpInstallCost,
  costBeginsWithClick,
  effectiveEventPlayCost,
  effectiveOperationExtraClicks,
  wirelessNetPavilionExtra,
} from "../state/keywordsAndCredits/costs.js";
import {
  creditsAvailableForInstall,
  runnerCreditsFor,
  runnerAvailableCredits,
} from "../state/keywordsAndCredits/runnerCredits.js";
import { runnerInstallCost } from "../actions/installRunner.js";
import { eventClicksToPlay } from "../actions/play.js";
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
import {
  memoryLimit,
  usedMemory,
  effectiveMemoryCost,
  wasAbilityUsed,
} from "../state/turnAndActions/turn.js";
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
import { hasAbilityFlag } from "../effects/abilityRecord.js";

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
    if (state.runner.credits < card.playRequiresRunnerCreditsGte) return false;
  }
  if (typeof card.playRequiresRunnerCreditsLt === "number") {
    if (state.runner.credits >= card.playRequiresRunnerCreditsLt) return false;
  }
  if (card.playRequiresTagged && !runnerIsTagged(state)) return false;
  if (
    card.playRequiresInstalledResource &&
    !state.runner.installed.some((id) => state.cards[id]?.type === "resource")
  ) {
    return false;
  }
  if (
    card.playRequiresInstalledProgram &&
    !state.runner.installed.some((id) => state.cards[id]?.type === "program")
  ) {
    return false;
  }
  if (
    card.playRequiresInstalledProgramOrHardware &&
    !state.runner.installed.some((id) => {
      const t = state.cards[id]?.type;
      return t === "program" || t === "hardware";
    })
  ) {
    return false;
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
      const c = state.cards[id];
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
            const budget = creditsAvailableForInstall(state, "corp");
            for (const s of listServers(state)) {
              const destination = { kind: "protect" as const, serverId: s.id };
              // Ice trashed first is not counted for the cost (CR 8.5.6b),
              // so this is on offer even when the full cost is not.
              offerTrashFirst(destination);
              if (budget < corpIceInstallCost(state, card, s)) continue;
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
            state.corp.credits <
            basicTrashResourceCreditCost(state) + pavilionExtra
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
            const cost = card.playCost ?? 0;
            const extra = effectiveOperationExtraClicks(state, card);
            const clicksNeeded = 1 + extra;
            if (
              state.corp.credits >= cost &&
              state.corp.clicks >= clicksNeeded &&
              playRestrictionOk(state, id)
            ) {
              if (card.playCostXMaxRunnerTags && state.runner.tags <= 0) {
                continue;
              }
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
        let advanceIceRecurring = 0;
        const idCard = state.cards[state.corp.identityId];
        for (const c of [
          idCard,
          ...Object.values(state.cards).filter(
            (x) => x.side === "corp" && x.rezzed && x.type !== "identity",
          ),
        ]) {
          if (!c || abilitiesSuppressed(state, c.id)) continue;
          if (!c.recurringSpendFor?.includes("advance_ice")) continue;
          advanceIceRecurring += c.recurringCredits ?? 0;
        }
        for (const server of listServers(state)) {
          let advanceThisServerRecurring = 0;
          for (const id of [...server.root, ...server.ice]) {
            const c = state.cards[id];
            if (!c?.rezzed || abilitiesSuppressed(state, id)) continue;
            if (
              !(c.recurringSpendFor ?? []).includes("advance_cards_this_server")
            ) {
              continue;
            }
            advanceThisServerRecurring += c.recurringCredits ?? 0;
          }
          // A card installed onto a root card can be advanced too (CR 8.5.1a).
          for (const id of [
            ...withCorpCardsInstalledOnThem(state, server.root),
            ...server.ice,
          ]) {
            const card = state.cards[id];
            if (!card || !mayAdvanceInstalledCard(card)) continue;
            const recurring =
              card.type === "ice"
                ? advanceIceRecurring + advanceThisServerRecurring
                : advanceThisServerRecurring;
            if (state.corp.credits >= 1 || recurring >= 1) {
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
          for (const id of [
            ...state.runner.hand,
            ...state.runner.installed.flatMap((hid) => {
              if (abilitiesSuppressed(state, hid)) return [];
              const host = state.cards[hid];
              if (!host?.hostedCardsPlayableAsGrip) return [];
              return host.hostedCardIds ?? [];
            }),
          ]) {
            const card = state.cards[id];
            if (["program", "hardware", "resource"].includes(card.type)) {
              if (card.type === "program") {
                const need = effectiveMemoryCost(state, id);
                if (usedMemory(state) + need > memoryLimit(state)) {
                  // Still allow Dinosaurus-host installs (MU exempt).
                  const dinoHosts = state.runner.installed.filter((hid) => {
                    const host = state.cards[hid];
                    if (!host?.hostNonAiIcebreaker) return false;
                    const max = host.maxHostedCards ?? 1;
                    const have = (host.hostedCardIds ?? []).length;
                    return have < max;
                  });
                  const dinoOk =
                    card.breaker &&
                    !(card.subtypes ?? []).includes("ai") &&
                    card.breaker.breaksSubtype !== "*" &&
                    dinoHosts.length > 0;
                  // CR 8.5.6c / 3.9.3b: offer the install when trashing
                  // installed programs could free enough MU.
                  const canFreeMu =
                    need <= memoryLimit(state) &&
                    state.runner.installed.some(
                      (hid) => state.cards[hid]?.type === "program",
                    );
                  if (!dinoOk && !canFreeMu) {
                    continue;
                  }
                }
              }
              if (card.installRequiresSuccessfulCentralRunThisTurn) {
                const okCentral =
                  state.turn.successfulHqRunThisTurn ||
                  state.turn.successfulRdRunThisTurn ||
                  state.turn.successfulArchivesRunThisTurn;
                if (!okCentral) continue;
              }
              if (
                card.installRequiresSuccessfulHqRunThisTurn &&
                !state.turn.successfulHqRunThisTurn
              ) {
                continue;
              }
              const installBudget = creditsAvailableForInstall(
                state,
                "runner",
                card,
              );
              const baseInstallCost = card.installCostX
                ? 0
                : runnerInstallCost(state, card, { kind: "installed" });
              if (
                card.installOnIce ||
                (card.subtypes ?? []).includes("trojan")
              ) {
                if (installBudget >= baseInstallCost) {
                  for (const server of listServers(state)) {
                    for (const iceId of server.ice) {
                      actions.push({
                        type: "basic_install",
                        cardId: id,
                        destination: { kind: "host_ice", iceId },
                      });
                    }
                  }
                }
              } else {
                const pushInstall = (destination: {
                  kind: "installed" | "host_card";
                  hostId?: string;
                }) => {
                  const base =
                    destination.kind === "installed"
                      ? ({
                          type: "basic_install" as const,
                          cardId: id,
                          destination: { kind: "installed" as const },
                        } as const)
                      : ({
                          type: "basic_install" as const,
                          cardId: id,
                          destination: {
                            kind: "host_card" as const,
                            hostId: destination.hostId!,
                          },
                        } as const);
                  // Hosted installs keep their own cost path in apply; the
                  // rig install is only offered when the Runner can pay it.
                  const destinationCost =
                    destination.kind === "installed" ? baseInstallCost : 0;
                  if (installBudget >= destinationCost) actions.push(base);
                  // Patchwork once-per-turn discount variants.
                  if (
                    !state.turn.patchworkDiscountUsedThisTurn &&
                    state.runner.hand.length > 1
                  ) {
                    for (const rid of state.runner.installed) {
                      if (abilitiesSuppressed(state, rid)) continue;
                      const hw = state.cards[rid];
                      const disc =
                        hw?.playOrInstallDiscountByTrashingGripOncePerTurn;
                      if (!disc) continue;
                      if (installBudget < Math.max(0, destinationCost - disc)) {
                        continue;
                      }
                      for (const gid of state.runner.hand) {
                        if (gid === id) continue;
                        actions.push({
                          ...base,
                          trashGripForDiscountCardId: gid,
                        });
                      }
                      break;
                    }
                  }
                };
                pushInstall({ kind: "installed" });
                // Hackerspace: unique companion/connection may install hosted.
                if (
                  card.type === "resource" &&
                  card.unique &&
                  ((card.subtypes ?? []).includes("companion") ||
                    (card.subtypes ?? []).includes("connection"))
                ) {
                  for (const hid of state.runner.installed) {
                    const host = state.cards[hid];
                    if (!host?.hostsUniqueCompanionOrConnectionResources) {
                      continue;
                    }
                    pushInstall({ kind: "host_card", hostId: hid });
                  }
                }
                // Off-Campus Apartment: any connection may install hosted.
                if (
                  card.type === "resource" &&
                  (card.subtypes ?? []).includes("connection")
                ) {
                  for (const hid of state.runner.installed) {
                    const host = state.cards[hid];
                    if (!host?.hostsConnectionResources) continue;
                    pushInstall({ kind: "host_card", hostId: hid });
                  }
                }
                // Dinosaurus: non-AI icebreaker may install hosted.
                if (
                  card.type === "program" &&
                  card.breaker &&
                  !(card.subtypes ?? []).includes("ai") &&
                  card.breaker.breaksSubtype !== "*"
                ) {
                  for (const hid of state.runner.installed) {
                    const host = state.cards[hid];
                    if (!host?.hostNonAiIcebreaker) continue;
                    const max = host.maxHostedCards ?? 1;
                    const have = (host.hostedCardIds ?? []).length;
                    if (have >= max) continue;
                    pushInstall({ kind: "host_card", hostId: hid });
                  }
                }
                // Djinn/Muse: non-daemon programs may install on daemonHost.
                if (
                  card.type === "program" &&
                  !(card.subtypes ?? []).includes("daemon")
                ) {
                  for (const hid of state.runner.installed) {
                    const host = state.cards[hid];
                    if (!host?.daemonHost) continue;
                    if (
                      host.daemonHostExcludeIcebreaker &&
                      (card.breaker ||
                        (card.subtypes ?? []).includes("icebreaker"))
                    ) {
                      continue;
                    }
                    if (
                      typeof host.maxHostedCards === "number" &&
                      (host.hostedCardIds ?? []).length >= host.maxHostedCards
                    ) {
                      continue;
                    }
                    if (typeof host.daemonHostMaxMu === "number") {
                      const used = (host.hostedCardIds ?? []).reduce(
                        (sum, id) => sum + effectiveMemoryCost(state, id),
                        0,
                      );
                      if (
                        used + effectiveMemoryCost(state, id) >
                        host.daemonHostMaxMu
                      ) {
                        continue;
                      }
                    }
                    pushInstall({ kind: "host_card", hostId: hid });
                  }
                }
              }
            }
          }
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
            if (!canPayCost(state, "runner", cost, card)) continue;
            for (const sid of serversMatchingSpec(state, ab.startsRun)) {
              if (!isServerAllowedForSpec(state, ab.startsRun, sid)) continue;
              const tax = additionalRunInitiateTax(state, sid);
              const clicksNeeded = (cost.clicks ?? 0) + tax.clicks;
              if (
                (tax.clicks > 0 && state.runner.clicks < clicksNeeded) ||
                (tax.credits > 0 && runnerAvailableCredits(state) < tax.credits)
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
        if (
          step.allows?.includes("basic_run") &&
          !isForbidden(state, "basic_run") &&
          !firstBasicRunCostRefusal(state)
        ) {
          for (const s of listServers(state)) {
            if (!isRunTargetAllowed(state, s.id)) continue;
            const tax = additionalRunInitiateTax(state, s.id);
            if (
              (tax.clicks > 0 && state.runner.clicks < 1 + tax.clicks) ||
              (tax.credits > 0 && runnerAvailableCredits(state) < tax.credits)
            )
              continue;
            if (
              tax.requireForfeitAgenda &&
              state.runner.scoreArea.filter(
                (id) => !state.cards[id]?.cannotForfeit,
              ).length === 0
            ) {
              continue;
            }
            actions.push({ type: "basic_run", serverId: s.id });
          }
        }
        if (
          step.allows?.includes("basic_remove_tag") &&
          !isForbidden(state, "basic_remove_tag") &&
          state.runner.tags > 0 &&
          runnerCreditsFor(state, "basic_remove_tag") >=
            basicRemoveTagCreditCost(state)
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
            const credits = runnerCreditsFor(state, "play_event");
            const canPayBase = credits >= cost;
            const canPayWithPw =
              patchworkDisc > 0 &&
              credits >= Math.max(0, cost - patchworkDisc) &&
              state.runner.hand.some((gid) => gid !== id);
            if (!canPayBase && !canPayWithPw) continue;
            if (state.runner.clicks < eventClicksToPlay(state, card)) continue;
            if (!playRestrictionOk(state, id)) continue;
            const pushPlay = (serverId?: ServerId) => {
              if (canPayBase) {
                actions.push(
                  serverId
                    ? { type: "play_event", cardId: id, serverId }
                    : { type: "play_event", cardId: id },
                );
              }
              if (canPayWithPw) {
                for (const gid of state.runner.hand) {
                  if (gid === id) continue;
                  actions.push(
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
              }
            };
            if (card.runEvent) {
              for (const sid of serversMatchingSpec(state, card.runEvent)) {
                if (!isServerAllowedForSpec(state, card.runEvent, sid)) {
                  continue;
                }
                const tax = additionalRunInitiateTax(state, sid);
                if (
                  (tax.clicks > 0 &&
                    state.runner.clicks <
                      eventClicksToPlay(state, card) + tax.clicks) ||
                  (tax.credits > 0 &&
                    credits <
                      Math.max(0, cost - (canPayWithPw ? patchworkDisc : 0)) +
                        tax.credits)
                ) {
                  continue;
                }
                pushPlay(sid);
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
