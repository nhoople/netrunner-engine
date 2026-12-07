/**
 * Advancing a card and scoring an agenda.
 * Stealing during a run stays with access resolution.
 */
import { whenScoredEffect } from "../state/turnAndActions/whenScored.js";
import { log } from "../state/setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import { evalEffect } from "../effects/eval.js";
import {
  checkpointAfterInstruction,
  withCostCheckpoint,
} from "../legality/checkpoints.js";
import { dealDamage } from "../state/damageAndPrevention/damage.js";
import { noteCorpActionType } from "../state/turnAndActions/corpActionHooks.js";
import { onCardAdvanced } from "../state/cardFlags/cardDeclarations.js";
import { noteInlineConditional } from "../state/triggers/inlineConditionalHooks.js";
import { noteStoredConditional } from "../state/triggers/storedConditionalHooks.js";
import { fireFirstAdvancementOnServer } from "../state/triggers/storedTriggers.js";
import { fireFirstAgendaScoredOrStolenThisTurn } from "../state/turnAndActions/agendaHooks.js";
import {
  canScoreAgenda,
  effectiveAdvancementRequirement,
  scoreAgenda,
} from "../state/turnAndActions/scoring.js";
import { syncGainsSubroutinesPerAdvancement } from "../state/counters/powerCounters.js";
import {
  applyAdvanceIceRecurringTowardAdvance,
  applyAdvanceThisServerRecurringTowardAdvance,
} from "../cards/stubs.js";
import { corpMayScore } from "../cards/stubs.js";
import { nestPriorityAfterAbility } from "../legality/priority.js";
import { afterBasicAction } from "../timing/machine.js";
import type { ApplyResult } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import type { ServerId } from "../state/types/servers.js";
import { fx } from "../effects/ir/fx.js";
import { mayAdvanceInstalledCard } from "../state/counters/advanceable.js";
import { CR } from "../timing/labels.js";
import { spendClick } from "./spendClick.js";
import {
  fireOnAgendaScoredFromThisServer,
  fireOnAgendaScoredOrStolen,
} from "../state/triggers/miscConditionalHooks.js";
import { fireTdatdOnAgendaAccessedOrScored } from "../effects/access/accessKinds.js";
import { isInstalled } from "../state/uninstallAndPosition/uninstall.js";

function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
}

function ok(state: GameState): ApplyResult {
  return { ok: true, state };
}

/** Clot-class: forbids scoring an agenda installed this turn. */
export function clotForbidsScoreAgendaInstalledThisTurn(
  state: GameState,
): boolean {
  return state.runner.installed.some(
    (id) =>
      !abilitiesSuppressed(state, id) &&
      Boolean(state.cards[id]?.forbidScoreAgendaInstalledThisTurn),
  );
}

export function advanceCard(state: GameState, cardId: string): ApplyResult {
  if (state.activeSide !== "corp") {
    return fail("Only Corp may advance.", [CR.corpBasicAdvance]);
  }
  if (state.turn.cannotAdvanceCards) {
    return fail("Cannot advance cards for the remainder of this turn.", [
      CR.advancing,
    ]);
  }
  const card = state.cards[cardId];
  if (!card) return fail("Unknown card.", [CR.advancing]);
  if (!mayAdvanceInstalledCard(card)) {
    return fail("That card cannot be advanced.", [CR.youCanAdvance]);
  }
  // Installed in a server, or onto a host there (CR 8.5.1a).
  if (!isInstalled(state, cardId)) {
    return fail("Card must be installed to advance.", [CR.advancing]);
  }
  if (state.corp.credits < 1) {
    let avail = 0;
    if (card.type === "ice") {
      const idCardProbe = state.cards[state.corp.identityId];
      for (const c of [
        idCardProbe,
        ...Object.values(state.cards).filter(
          (x) => x.side === "corp" && x.rezzed && x.type !== "identity",
        ),
      ]) {
        if (!c || abilitiesSuppressed(state, c.id)) continue;
        if (!c.recurringSpendFor?.includes("advance_ice")) continue;
        avail += c.recurringCredits ?? 0;
      }
    }
    // Simone Diego-class: recurring for cards in this server.
    for (const server of Object.values(state.servers)) {
      if (!server.root.includes(cardId) && !server.ice.includes(cardId))
        continue;
      for (const id of [...server.root, ...server.ice]) {
        const c = state.cards[id];
        if (!c?.rezzed || abilitiesSuppressed(state, id)) continue;
        if (
          !(c.recurringSpendFor ?? []).includes("advance_cards_this_server")
        ) {
          continue;
        }
        avail += c.recurringCredits ?? 0;
      }
    }
    if (avail < 1) {
      return fail("Need 1¢ to advance.", [CR.advancing]);
    }
  }
  const bad = spendClick(state);
  if (bad) return bad;
  withCostCheckpoint(state, "advance", () => {
    let left = 1;
    left = applyAdvanceThisServerRecurringTowardAdvance(state, cardId, left);
    if (card.type === "ice" && left > 0) {
      left = applyAdvanceIceRecurringTowardAdvance(state, left);
    }
    if (left > 0) state.corp.credits -= left;
  });
  const prior = card.advancementCounters ?? 0;
  card.advancementCounters = prior + 1;
  (state.turn.advancedSincePreviousCheckpoint ??= []).push(cardId);
  const serverId = card.zone.split(":")[1] as ServerId;
  const firstOnThisServer = !state.turn.advancedThisTurn.some((id) => {
    const other = state.cards[id];
    return other?.zone.split(":")[1] === serverId;
  });
  const firstAdvanceThisTurn = !state.turn.advancedThisTurn.includes(cardId);
  if (firstAdvanceThisTurn) {
    state.turn.advancedThisTurn.push(cardId);
    onCardAdvanced(state, cardId);
  }
  if (firstOnThisServer) fireFirstAdvancementOnServer(state, serverId);
  if (card.creditsOnFirstAdvanceThisTurn && firstAdvanceThisTurn) {
    const n = card.creditsOnFirstAdvanceThisTurn;
    noteInlineConditional(state, {
      cardId,
      abilityKey: "credits-on-first-advance-this-turn",
      controller: "corp",
      mandatory: true,
      effect: {
        op: "do",
        action: { kind: "gain_credits", side: "corp", amount: n },
      },
      logLine: `${card.title} becomes pending — first advance this turn (gain ${n}¢).`,
    });
  }
  if (card.creditsOnAdvance) {
    const nextAdvancementCounters = card.advancementCounters ?? 0;
    const spec = card.creditsOnAdvance;
    const gain =
      spec.atOrAbove !== undefined && nextAdvancementCounters >= spec.atOrAbove
        ? (spec.bonus ?? spec.default)
        : spec.default;
    noteInlineConditional(state, {
      cardId,
      abilityKey: "credits-on-advance",
      controller: "corp",
      mandatory: true,
      effect: {
        op: "do",
        action: { kind: "gain_credits", side: "corp", amount: gain },
      },
      logLine: `${card.title} becomes pending — advanced (gain ${gain}¢).`,
    });
  }
  if (card.trashTopOfStackOnAdvance) {
    const nextAdvancementCounters = card.advancementCounters ?? 0;
    const spec = card.trashTopOfStackOnAdvance;
    const n =
      spec.atOrAbove !== undefined && nextAdvancementCounters >= spec.atOrAbove
        ? (spec.bonus ?? spec.default)
        : spec.default;
    noteInlineConditional(state, {
      cardId,
      abilityKey: "trash-top-of-stack-on-advance",
      controller: "corp",
      mandatory: true,
      effect:
        n <= 1
          ? { op: "do", action: { kind: "trash_top_of_stack" } }
          : {
              op: "seq",
              effects: Array.from({ length: n }, () => ({
                op: "do" as const,
                action: { kind: "trash_top_of_stack" as const },
              })),
            },
      logLine: `${card.title} becomes pending — advanced (trash top ${n} of Runner stack).`,
    });
  }
  if (card.placeAdvancementOnAnotherOnAdvance) {
    const nextAdvancementCounters = card.advancementCounters ?? 0;
    const spec = card.placeAdvancementOnAnotherOnAdvance;
    const amount =
      spec.atOrAbove !== undefined && nextAdvancementCounters >= spec.atOrAbove
        ? (spec.bonus ?? spec.default)
        : spec.default;
    noteInlineConditional(state, {
      cardId,
      abilityKey: "place-advancement-on-another-on-advance",
      controller: "corp",
      mandatory: true,
      effect: {
        op: "do",
        action: {
          kind: "place_advancement_on_another_on_advance",
          amount,
        },
      },
      logLine: `${card.title} becomes pending — advanced (may place advancement on another).`,
    });
  }
  if (card.onAdvance) {
    noteStoredConditional(state, {
      cardId,
      abilityKey: "on-advance",
      effectKey: "onAdvance",
      controller: "corp",
      mandatory: true,
      logLine: `${card.title} becomes pending — advanced.`,
    });
  }
  for (const hid of card.hostedCardIds ?? []) {
    const hosted = state.cards[hid];
    if (!hosted?.onAdvance) continue;
    noteStoredConditional(state, {
      cardId: hid,
      abilityKey: "on-advance",
      effectKey: "onAdvance",
      controller: "corp",
      mandatory: true,
      logLine: `${hosted.title} becomes pending — host advanced.`,
    });
  }
  if (
    typeof card.gainCreditsOnAdvance === "number" &&
    card.gainCreditsOnAdvance > 0
  ) {
    state.corp.credits += card.gainCreditsOnAdvance;
    log(
      state,
      `${card.title} — gain ${card.gainCreditsOnAdvance}¢ on advance → ${state.corp.credits}¢.`,
    );
  }
  log(
    state,
    `Corp advances ${card.title} → ${card.advancementCounters} (CR ${CR.corpBasicAdvance.number}, ${CR.advancing.number}).`,
  );
  syncGainsSubroutinesPerAdvancement(card);
  noteCorpActionType(state, "basic_advance");
  afterBasicAction(state);
  return ok(state);
}

function grantCreditsOnScoreOrSteal(state: GameState): void {
  for (const id of state.runner.installed) {
    const card = state.cards[id];
    const n = card.creditsOnScoreOrSteal ?? 0;
    if (n > 0) {
      state.runner.credits += n;
      log(state, `${card.title} — gain ${n}¢ (agenda scored/stolen).`);
    }
  }
}

export function fireScoreOrStealSideEffects(
  state: GameState,
  scoredOrStolenId: string,
  kind: "score" | "steal",
  serverIdBefore?: string,
): ApplyResult {
  if (serverIdBefore && state.servers[serverIdBefore as ServerId]) {
    state.turn.lastAgendaScoredOrStolenServerId = serverIdBefore as ServerId;
  }
  state.turn.lastScoredOrStolenAgendaId = scoredOrStolenId;
  grantCreditsOnScoreOrSteal(state);
  if (kind === "score") {
    fireTdatdOnAgendaAccessedOrScored(state);
    if (state.pendingChoice || state.trace) return ok(state);
  }

  fireFirstAgendaScoredOrStolenThisTurn(state);
  if (state.pendingChoice || state.pendingSabotage) return ok(state);

  // Score/steal flag inlines — note for 10.3.1a (phase 3).
  const corpId = state.cards[state.corp.identityId];
  if (corpId?.netDamageOnAgendaScoredOrStolen) {
    noteInlineConditional(state, {
      cardId: corpId.id,
      abilityKey: "net-damage-on-agenda-scored-or-stolen",
      controller: "corp",
      mandatory: true,
      effect: fx.netDamage(corpId.netDamageOnAgendaScoredOrStolen),
      logLine: `${corpId.title} becomes pending — agenda scored or stolen (net damage).`,
    });
  }

  for (const id of state.runner.installed) {
    const card = state.cards[id];
    if (!card?.mayInstallOnScoreOrSteal) continue;
    noteInlineConditional(state, {
      cardId: id,
      abilityKey: "may-install-on-score-or-steal",
      controller: "runner",
      mandatory: true,
      effect: fx.mayInstallFromGrip(),
      logLine: `${card.title} becomes pending — agenda scored or stolen (may install).`,
    });
  }

  const agenda = state.cards[scoredOrStolenId];
  if (
    agenda.mayRezIceIgnoringCostsOnScoreOrSteal &&
    !abilitiesSuppressed(state, scoredOrStolenId)
  ) {
    noteInlineConditional(state, {
      cardId: scoredOrStolenId,
      abilityKey: "may-rez-ice-ignoring-costs-on-score-or-steal",
      controller: "corp",
      mandatory: true,
      effect: fx.rezIceIgnoringCosts(),
      logLine: `${agenda.title} becomes pending — agenda scored or stolen (may rez ice).`,
    });
  }

  const runnerId = state.cards[state.runner.identityId];
  if (
    runnerId?.maySwapIceOnAgendaScoredOrStolen &&
    !abilitiesSuppressed(state, state.runner.identityId)
  ) {
    noteInlineConditional(state, {
      cardId: runnerId.id,
      abilityKey: "may-swap-ice-on-agenda-scored-or-stolen",
      controller: "runner",
      mandatory: true,
      effect: fx.runnerMaySwapTwoInstalledIce(),
      logLine: `${runnerId.title} becomes pending — agenda scored or stolen (may swap ice).`,
    });
  }

  if (kind === "score" && serverIdBefore) {
    const server = state.servers[serverIdBefore as ServerId];
    if (server) {
      for (const id of server.root) {
        const up = state.cards[id];
        if (!up?.rezzed || !up.searchRdNonAgendaOnScoreFromServer) continue;
        if (abilitiesSuppressed(state, id)) continue;
        // Malapert Data Vault: "you may search R&D for 1 non-agenda card and
        // reveal it" — the Corp may decline (CR 9.6.9a), and the found card
        // is revealed (CR 8.7.3).
        noteInlineConditional(state, {
          cardId: id,
          abilityKey: "search-rd-non-agenda-on-score-from-server",
          controller: "corp",
          mandatory: true,
          effect: {
            op: "choose",
            chooser: "corp",
            options: [
              {
                id: "search",
                label: "Search R&D for 1 non-agenda card and reveal it",
                effect: fx.searchRdNonAgenda(true),
              },
              {
                id: "decline",
                label: "Decline",
                effect: fx.do({
                  kind: "gain_credits",
                  side: "corp",
                  amount: 0,
                }),
              },
            ],
          },
          logLine: `${up.title} becomes pending — agenda scored from this server (may search R&D).`,
        });
      }
    }
  }

  // Daeg-class / Leela-class / Hermes: on agenda scored or stolen (rig +
  // Runner identity). A facedown installed card has no abilities (CR 8.1.4a).
  fireOnAgendaScoredOrStolen(state, [
    state.runner.identityId,
    ...state.runner.installed.filter((id) => !abilitiesSuppressed(state, id)),
  ]);

  // Perfect Recall: power on agenda scored/stolen from this server
  if (serverIdBefore) {
    const server = state.servers[serverIdBefore as keyof typeof state.servers];
    if (server) {
      for (const id of [...server.root, ...server.ice]) {
        if (abilitiesSuppressed(state, id)) continue;
        const card = state.cards[id];
        const n = card?.powerCounterOnAgendaScoredOrStolenFromThisServer;
        if (!n || !card.rezzed) continue;
        card.powerCounters = (card.powerCounters ?? 0) + n;
        log(
          state,
          `${card.title} — place ${n} power (agenda scored/stolen from this server) → ${card.powerCounters}.`,
        );
      }
    }
  }

  // Vera Ivanovna-class: rezzed Corp installed onAgendaScoredOrStolen
  {
    const veraIds = [];
    for (const server of Object.values(state.servers)) {
      for (const id of [...server.root, ...server.ice]) {
        if (abilitiesSuppressed(state, id)) continue;
        const card = state.cards[id];
        if (!card?.onAgendaScoredOrStolen) continue;
        if (!card.rezzed && !card.persistent) continue;
        veraIds.push(id);
      }
    }
    fireOnAgendaScoredOrStolen(state, veraIds);
  }

  if (
    (state.turn.inlineConditionalPending ?? []).length > 0 ||
    (state.turn.storedConditionalPending ?? []).length > 0
  ) {
    checkpointAfterInstruction(state, "scoreOrSteal.sideEffects");
  }
  if (state.pendingChoice || state.pendingDamage || state.pendingSabotage) {
    return ok(state);
  }

  return ok(state);
}

export function scoreAgendaAction(
  state: GameState,
  cardId: string,
): ApplyResult {
  if (state.activeSide !== "corp") {
    return fail("Only Corp scores agendas.", [CR.scoringAgenda]);
  }
  // The target comes before the window: an agenda that could not be scored
  // in any window says why (CR 1.17.3, 1.17.3a).
  const target = state.cards[cardId];
  if (!target) return fail("Unknown card.", [CR.scoreAgenda]);
  if (
    target.type !== "agenda" ||
    target.side !== "corp" ||
    // In a server root, or installed onto a card there (CR 8.5.1a).
    !isInstalled(state, cardId) ||
    target.zone.endsWith(":ice")
  ) {
    return fail("Only an agenda installed in a server root can be scored.", [
      CR.scoreAgenda,
      CR.advancementRequirement,
    ]);
  }
  const required = effectiveAdvancementRequirement(state, target);
  const counters = target.advancementCounters ?? 0;
  if (counters < required) {
    return fail(
      `${target.title} has ${counters} of ${required} advancement counters.`,
      [CR.advancementRequirement],
    );
  }
  // CR 1.17.3 / 9.2.7d: scoring is an option in an (S) window, not an action.
  if (!corpMayScore(state.timingKey)) {
    return fail("Score only in a paid ability window marked (S).", [
      CR.scoringAgenda,
      CR.scoreInPaidWindow,
    ]);
  }
  if (state.turn.cannotScoreAgendas) {
    return fail("Cannot score agendas for the remainder of this turn.", [
      CR.scoringAgenda,
    ]);
  }
  if (
    state.turn.cannotScoreOrRezCardIds.includes(cardId) ||
    (state.turn.cannotScoreCardIds ?? []).includes(cardId) ||
    state.cannotScoreOrRezUntilNextCorpTurnCardIds.includes(cardId) ||
    state.bfCannotScoreUntilNextCorpTurn?.includes(cardId)
  ) {
    return fail("Cannot score this card for the remainder of this turn.", [
      CR.scoringAgenda,
    ]);
  }
  const card = state.cards[cardId];
  if (state.turn.installedThisTurn.includes(cardId)) {
    // Vulnerability Audit-class continuous lock (CR 9.12.1d when blanked).
    if (
      card?.cannotScoreIfInstalledThisTurn &&
      !abilitiesSuppressed(state, cardId)
    ) {
      return fail("Cannot score this agenda if it was installed this turn.", [
        CR.scoringAgenda,
      ]);
    }
    if (clotForbidsScoreAgendaInstalledThisTurn(state)) {
      return fail("Cannot score an agenda installed this turn (Clot).", [
        CR.scoringAgenda,
      ]);
    }
  }
  if (!canScoreAgenda(state, card)) {
    return fail("Agenda cannot be scored.", [CR.scoringAgenda]);
  }

  // Word on the Street-class: additional cost when scoring an agenda installed
  // this turn — add each such resource to Corp score as a −1 agenda.
  if (state.turn.installedThisTurn.includes(cardId)) {
    for (const id of [...state.runner.installed]) {
      if (abilitiesSuppressed(state, id)) continue;
      const runnerCard = state.cards[id];
      if (!runnerCard?.additionalCostOnScoreAgendaInstalledThisTurn) continue;
      const r = evalEffect(
        { state, sourceId: id },
        runnerCard.additionalCostOnScoreAgendaInstalledThisTurn,
      );
      if (!r.ok) return fail(r.error, r.cites);
      if (state.pendingChoice) return ok(state);
    }
  }

  // Additional score cost (Azef): pay before the agenda leaves its server.
  if (card.scoreAdditionalCost) {
    if (state.pendingScoreAgendaId === cardId) {
      // Cost already resolved via choose_option.
      state.pendingScoreAgendaId = null;
    } else {
      state.pendingScoreAgendaId = cardId;
      const r = evalEffect(
        { state, sourceId: cardId },
        card.scoreAdditionalCost,
      );
      if (!r.ok) {
        state.pendingScoreAgendaId = null;
        return fail(r.error, r.cites);
      }
      if (state.pendingChoice) {
        return ok(state);
      }
      // Cost resolved synchronously (unlikely for must_trash) — clear and continue.
      state.pendingScoreAgendaId = null;
    }
  }

  const serverIdBefore = card.zone
    .replace(/^server:/, "")
    .replace(/:root$/, "");
  scoreAgenda(state, cardId);
  state.turn.agendaPointsScoredThisTurn += card.agendaPoints ?? 0;
  if (!state.turn.scoredCardIdsThisTurn) state.turn.scoredCardIdsThisTurn = [];
  state.turn.scoredCardIdsThisTurn.push(cardId);
  // Djupstad Grid-class: core damage when scoring from this server's root.
  // Arella Salvatore-class: onAgendaScoredFromThisServer effect.
  const scoredFromServer = state.servers[serverIdBefore as ServerId];
  if (scoredFromServer) {
    for (const uid of scoredFromServer.root) {
      const up = state.cards[uid];
      if (up?.rezzed && (up.coreDamageOnAgendaScoredFromThisServer ?? 0) > 0) {
        dealDamage(
          state,
          "core",
          up.coreDamageOnAgendaScoredFromThisServer!,
          uid,
        );
        log(
          state,
          `${up.title} — do ${up.coreDamageOnAgendaScoredFromThisServer} core damage (agenda scored from this server).`,
        );
      }
      if (up?.rezzed && up.onAgendaScoredFromThisServer) {
        fireOnAgendaScoredFromThisServer(state, uid);
        if (state.pendingChoice || state.pendingSabotage) return ok(state);
      }
    }
  }
  if ((card.handSizeBonus ?? 0) !== 0) {
    state.corp.maxHandSize += card.handSizeBonus!;
  }
  const sideFx = fireScoreOrStealSideEffects(
    state,
    cardId,
    "score",
    serverIdBefore,
  );
  if (!sideFx.ok) return sideFx;
  if (state.pendingChoice) return sideFx;
  // The when-scored ability, including Hostile Takeover's bad publicity and
  // Market Research's counter (CR 9.6.14c).
  // Market Research's tag requirement is part of its trigger condition, so
  // it is checked now, as the agenda is scored (CR 9.6.5c).
  const taggedRequirement = Boolean(
    card.onScoreIfRunnerTaggedPlaceAgendaCounter,
  );
  const whenScored = whenScoredEffect(
    card,
    taggedRequirement ? state.runner.tags > 0 : undefined,
  );
  if (whenScored && taggedRequirement) {
    noteInlineConditional(state, {
      cardId,
      abilityKey: "on-score",
      controller: "corp",
      mandatory: true,
      effect: whenScored,
      logLine: `${card.title} becomes pending — scored.`,
    });
    checkpointAfterInstruction(state, "scoreAgenda.onScore");
    if (state.pendingChoice || state.pendingSabotage) return ok(state);
  } else if (whenScored) {
    noteStoredConditional(state, {
      cardId,
      abilityKey: "on-score",
      effectKey: "onScore",
      controller: "corp",
      mandatory: true,
      logLine: `${card.title} becomes pending — scored.`,
    });
    // Mark onScore alone first so its choice (e.g. Élivágar may_derez)
    // resolves before identity / installed onAgendaScored (CR §9.5).
    checkpointAfterInstruction(state, "scoreAgenda.onScore");
    if (state.pendingChoice || state.pendingSabotage) return ok(state);
  }
  const idCard = state.cards[state.corp.identityId];
  // Issuaq Adaptics: power if agenda was not installed or advanced this turn
  if (idCard?.powerOnScoreIfAgendaNotInstalledOrAdvancedThisTurn) {
    const touched =
      state.turn.installedThisTurn.includes(cardId) ||
      state.turn.advancedThisTurn.includes(cardId);
    if (!touched) {
      idCard.powerCounters = (idCard.powerCounters ?? 0) + 1;
      log(
        state,
        `${idCard.title} — place 1 power → ${idCard.powerCounters} (agenda not installed/advanced this turn).`,
      );
    }
  }
  if (idCard?.onAgendaScored) {
    noteStoredConditional(state, {
      cardId: idCard.id,
      abilityKey: "on-agenda-scored",
      effectKey: "onAgendaScored",
      controller: "corp",
      mandatory: true,
      logLine: `${idCard.title} becomes pending — agenda scored.`,
    });
  }
  // Marrow-class: installed Runner cards with onAgendaScored
  for (const id of state.runner.installed) {
    const runnerCard = state.cards[id];
    if (!runnerCard?.onAgendaScored) continue;
    noteStoredConditional(state, {
      cardId: id,
      abilityKey: "on-agenda-scored",
      effectKey: "onAgendaScored",
      controller: "runner",
      mandatory: true,
      logLine: `${runnerCard.title} becomes pending — agenda scored.`,
    });
  }
  // Clones are not People-class: corp currents' onAgendaScored
  for (const cur of Object.values(state.cards)) {
    if (cur.zone !== "corp:play-area" || !cur.onAgendaScored) continue;
    noteStoredConditional(state, {
      cardId: cur.id,
      abilityKey: "on-agenda-scored",
      effectKey: "onAgendaScored",
      controller: "corp",
      mandatory: true,
      logLine: `${cur.title} becomes pending — agenda scored.`,
    });
  }
  // The Powers That Be-class: rezzed Corp installed onAgendaScored
  for (const server of Object.values(state.servers)) {
    for (const id of [...server.root, ...server.ice]) {
      const installed = state.cards[id];
      if (!installed?.onAgendaScored) continue;
      if (!installed.rezzed && !installed.persistent) continue;
      noteStoredConditional(state, {
        cardId: id,
        abilityKey: "on-agenda-scored",
        effectKey: "onAgendaScored",
        controller: "corp",
        mandatory: true,
        logLine: `${installed.title} becomes pending — agenda scored.`,
      });
    }
  }
  // Salvo Testing-class: scored agendas with onAgendaScored (incl. this one)
  for (const id of state.corp.scoreArea) {
    const scored = state.cards[id];
    if (!scored?.onAgendaScored) continue;
    noteStoredConditional(state, {
      cardId: id,
      abilityKey: "on-agenda-scored",
      effectKey: "onAgendaScored",
      controller: "corp",
      mandatory: true,
      logLine: `${scored.title} becomes pending — agenda scored.`,
    });
  }
  if ((state.turn.storedConditionalPending ?? []).length > 0) {
    checkpointAfterInstruction(state, "scoreAgenda.onAgendaScored");
  }
  if (state.pendingChoice || state.pendingSabotage) return ok(state);
  nestPriorityAfterAbility(state, "score_agenda");
  return ok(state);
}
