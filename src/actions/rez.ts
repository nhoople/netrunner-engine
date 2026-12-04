/**
 * Rezzing ice and assets, including rez-cost modifiers.
 */
import { moveForfeitedAgendaOutOfGame } from "../state/turnAndActions/scoring.js";
import { iceAtRunnerPosition } from "../state/uninstallAndPosition/runPosition.js";
import { subtractRunnerCreditPool } from "../state/keywordsAndCredits/runnerCredits.js";
import { log } from "../state/setupAndEnd/createGame.js";
import { onCardRezzed } from "../state/cardFlags/staticFlags.js";
import { getCardDef } from "../cards/load.js";
import {
  applyHostServerRecurringTowardCorpRez,
  quoteHostServerRecurringTowardCorpRez,
  applyRezIceRecurringTowardCorpRez,
  corpMayRez,
  currentWindow,
  rezCostDiscountIfAgendaScoredOrStolenThisTurn,
  rezCostDiscountPerOtherUnrezzedIce,
  rezCostDiscountPerRezzedSubtype,
  rootRezCostReduction,
} from "../cards/stubs.js";
import {
  resolveIceRezCostIncrease,
  resolveIceRezCostReduction,
} from "../state/continuous/continuousCosts.js";
import { addRestriction, withCostCheckpoint } from "../legality/checkpoints.js";
import { trashCardsOnForbiddenHosts } from "../legality/checkpointRules.js";
import {
  ensurePriorityWindow,
  nestPriorityAfterAbility,
} from "../legality/priority.js";
import {
  evalEffect,
  fireHostRezStateTriggers,
  fireOnAnyIceRez,
} from "../effects/eval.js";
import { fireIceRezDuringRunHooks } from "../effects/rez/rezDuringRunHooks.js";
import {
  fireOnForfeit,
  fireOnRez,
} from "../state/triggers/cardLifecycleHooks.js";
import {
  fireHostedCreditsOnAnyIceRez,
  firePowerCounterOnAnyCardRez,
  firePowerOnHarmonicIceRez,
} from "../state/counters/powerCounters.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import { runnerAbilityCarrierIds } from "../state/setupAndEnd/additionalIdentities.js";
import { runnerIsTagged } from "../state/keywordsAndCredits/tags.js";
import type { ApplyResult } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { CardInstance } from "../state/types/card.js";
import type { RuleCite } from "../state/types/restrictions.js";
import { CR } from "../timing/labels.js";
import { openPendingChoose } from "../state/triggers/pendingChoice.js";
import { fireOnFirstIceRezEachTurn } from "../state/triggers/miscConditionalHooks.js";
import { random } from "../state/rng.js";
import { trashCard } from "../state/hostingAndTrash/trash.js";
import {
  syncAllTourGuideSubs,
  fireDagAfterCorpRez,
} from "../effects/rez/rezKinds.js";
import { fireSiAfterCorpRezOrPlay } from "../effects/keywordsAndCredits/keywordAndCreditKinds.js";
import { withCorpCardsInstalledOnThem } from "../state/hostingAndTrash/host.js";

function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
}

function ok(state: GameState): ApplyResult {
  return { ok: true, state };
}

/** Hernando Cortez-class: ice rez +subroutine-count when Corp credits ≥ threshold. */
/**
 * Haas-Bioroid: Architects of Tomorrow's "rez 1 bioroid card, paying 4
 * less": the pending discount applies only to a bioroid card (CR 1.2.1).
 */
function bioroidRezDiscount(state: GameState, card: CardInstance): number {
  const pending = state.turn.pendingBioroidRezDiscount ?? 0;
  if (pending <= 0) return 0;
  return (card.subtypes ?? []).some((t) => t.toLowerCase() === "bioroid")
    ? pending
    : 0;
}

export function hernandoIceRezSurcharge(
  state: GameState,
  cardId: string,
): number {
  const ice = state.cards[cardId];
  if (!ice || ice.type !== "ice") return 0;
  const subs = ice.subroutines?.length ?? 0;
  if (subs <= 0) return 0;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const c = state.cards[id];
    const thr = c?.additionalIceRezCostEqualToSubroutineCountWhenCorpCreditsGte;
    if (typeof thr === "number" && state.corp.credits >= thr) {
      return subs;
    }
  }
  return 0;
}

/** Interdiction-class: current forbids non-ice rez on the Runner's turn. */
export function interdictionBlocksNonIceRez(state: GameState): boolean {
  return Object.values(state.cards).some(
    (c) =>
      c?.lingerAsCurrent &&
      c.cannotRezNonIceDuringRunnerTurn &&
      !abilitiesSuppressed(state, c.id),
  );
}

/** Hacktivist Meeting-class: current forces random HQ trash to rez non-ice. */
export function hacktivistMeetingRequiresHqTrash(state: GameState): boolean {
  return Object.values(state.cards).some(
    (c) =>
      c?.rezNonIceAdditionalCostRandomTrashHq &&
      c.lingerAsCurrent &&
      !abilitiesSuppressed(state, c.id),
  );
}

/** Watchdog-class: first ice rez this turn −tags while rezzed. */
export function watchdogFirstIceRezReduction(state: GameState): number {
  if (state.turn.iceRezzedThisTurn > 0) return 0;
  let red = 0;
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      const c = state.cards[id];
      if (
        c?.rezzed &&
        c.firstIceRezCostReductionPerRunnerTag &&
        !abilitiesSuppressed(state, id)
      ) {
        red += state.runner.tags;
      }
    }
  }
  return red;
}

function firstIceRezIncrease(state: GameState): number {
  if (state.turn.iceRezzedThisTurn > 0) return 0;
  let increase = 0;
  for (const carrierId of runnerAbilityCarrierIds(state)) {
    if (abilitiesSuppressed(state, carrierId)) continue;
    increase += state.cards[carrierId]?.firstIceRezCostIncrease ?? 0;
  }
  return increase;
}

export function approachedIceId(state: GameState): string | null {
  return iceAtRunnerPosition(state);
}

function forfeitSpecificAgenda(state: GameState, id: string): void {
  if (!state.corp.scoreArea.includes(id)) return;
  const card = state.cards[id];
  if (!card || card.cannotForfeit) return;
  state.corp.scoreArea = state.corp.scoreArea.filter((x) => x !== id);
  state.lastForfeitedAgendaPoints = card.agendaPoints ?? 0;
  state.lastForfeitedAdvancementRequirement =
    card.advancementRequirement ??
    (card.defId ? getCardDef(card.defId)?.advancementRequirement : undefined) ??
    0;
  fireOnForfeit(state, id);
  // Jemison Astronautics identity
  const jemisonId = state.corp.identityId;
  const jemison = state.cards[jemisonId];
  if (jemison?.jemisonOnForfeitPlaceAdvancementsEqualAgendaPointsPlus1) {
    const jr = evalEffect(
      { state, sourceId: jemisonId },
      {
        op: "do",
        action: {
          kind: "place_advancements_on_forfeit",
          agendaPoints: state.lastForfeitedAgendaPoints,
        },
      },
    );
    if (!jr.ok) {
      log(state, `Jemison forfeit trigger failed: ${jr.error}`);
    }
  }
  moveForfeitedAgendaOutOfGame(state, id);
  log(
    state,
    `Forfeit ${card.title}: it is removed from the game (CR ${CR.forfeit.number}).`,
  );
}

export { forfeitSpecificAgenda };

/** Rezzed ice another card's rez cost may derez (Bloop). */
export function derezCostTargets(state: GameState, cardId: string): string[] {
  const subtype = state.cards[cardId]?.rezAdditionalCostDerezSubtype;
  if (!subtype) return [];
  const targets: string[] = [];
  for (const server of Object.values(state.servers)) {
    for (const id of server.ice) {
      if (id === cardId) continue;
      const c = state.cards[id];
      if (c?.rezzed && (c.subtypes ?? []).includes(subtype)) targets.push(id);
    }
  }
  return targets;
}

function forfeitAgenda(state: GameState): void {
  const pool = state.corp.scoreArea.filter(
    (x) => !state.cards[x]?.cannotForfeit,
  );
  // The Corp's pick for this cost comes with the action (CR 1.16.1).
  const id = (state.costCardIds ?? []).find((x) => pool.includes(x)) ?? pool[0];
  if (!id) return;
  forfeitSpecificAgenda(state, id);
}

function iceServerId(state: GameState, iceId: string): string | null {
  for (const [sid, server] of Object.entries(state.servers)) {
    if (server.ice.includes(iceId)) return sid;
  }
  return null;
}

/**
 * Rime-class ice: "During runs against this server, you can rez this ice any
 * time you could rez non-ice cards" (CR 1.2.1, 8.1.2b). The rez window gate
 * and `rezIce` both read this.
 */
export function rezzesAsNonIce(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  return (
    Boolean(card?.rezAsNonIceDuringRunsOnServer) &&
    !abilitiesSuppressed(state, cardId) &&
    Boolean(state.run) &&
    iceServerId(state, cardId) === state.run!.attackedServerId
  );
}

export function rezIce(state: GameState, cardId: string): ApplyResult {
  const card = state.cards[cardId];
  if (!card || card.type !== "ice") {
    return fail("Not ice.", [CR.rezProcedure]);
  }
  // Only an unrezzed card can be rezzed, in any window (CR 8.1.2).
  if (card.rezzed) {
    return fail("Ice is already rezzed.", [CR.rezUnrezzed, CR.rezProcedure]);
  }
  if (state.turn.dagCannotRezCardIds?.includes(cardId)) {
    return fail("Cannot rez this card for the remainder of this turn.", [
      CR.rezProcedure,
    ]);
  }
  const asNonIce = rezzesAsNonIce(state, cardId);
  if (asNonIce) {
    if (!corpMayRez(state.timingKey)) {
      return fail(
        "This ice may be rezzed as a non-ice card only in a window where the Corp may rez.",
        [CR.rezInPaw, CR.rezProcedure],
      );
    }
  } else if (state.timingKey !== "run.approachPaw") {
    return fail("Ice can only be rezzed during the approach PAW.", [
      CR.rezInPaw,
      CR.rezIceRestriction,
    ]);
  }
  ensurePriorityWindow(state);
  if (!asNonIce) {
    const approached = approachedIceId(state);
    if (approached !== cardId) {
      return fail("Only the approached ice may be rezzed here.", [
        CR.rezIceRestriction,
      ]);
    }
  }
  // Cyber Threat-class: the Corp cannot rez ice at all during this run.
  // (Candidate filters already hide the action; validation must agree.)
  if (state.run?.forbidCorpRezIceDuringRun && card.type === "ice") {
    return fail("The Corp cannot rez ice during this run.", [CR.rezProcedure]);
  }
  // EMP Device: no more than N ice rezzed for the remainder of this run.
  if (
    card.type === "ice" &&
    state.run?.bfMaxIceRezThisRun !== undefined &&
    (state.run.bfIceRezzedThisRun ?? 0) >= state.run.bfMaxIceRezThisRun
  ) {
    return fail(
      `The Corp cannot rez more than ${state.run.bfMaxIceRezThisRun} piece of ice for the remainder of this run.`,
      [CR.cannotPrecedence, CR.rezProcedure],
    );
  }
  // DDoS: Corp cannot rez the outermost piece of ice during a run this turn.
  if (state.turn.uotCannotRezOutermostIce && state.run) {
    const sid = iceServerId(state, cardId);
    if (
      sid &&
      state.servers[sid as import("../state/types/servers.js").ServerId]
        ?.ice[0] === cardId
    ) {
      return fail("DDoS — cannot rez outermost ice during a run this turn.", [
        CR.rezProcedure,
      ]);
    }
  }
  if (
    state.turn.cannotScoreOrRezCardIds.includes(cardId) ||
    state.cannotScoreOrRezUntilNextCorpTurnCardIds.includes(cardId)
  ) {
    return fail("Cannot rez this card for the remainder of this turn.", [
      CR.rezProcedure,
    ]);
  }
  const iqIncrease =
    (card.rezCostIncreasePerCorpCardInHq ?? 0) * state.corp.hand.length;
  const increase =
    (state.run?.iceRezCostIncrease ?? 0) +
    (state.run?.iceRezAdditionalCostEqualsPrintedRezCost
      ? (card.rezCost ?? 0)
      : 0) +
    (!state.run?.briberyFirstIceRezConsumed
      ? (state.run?.firstApproachedIceAdditionalRezCost ?? 0)
      : 0) +
    resolveIceRezCostIncrease(state, cardId) +
    (state.turn.iceAdditionalRezCostThisTurn[cardId] ?? 0) +
    firstIceRezIncrease(state) +
    hernandoIceRezSurcharge(state, cardId) +
    iqIncrease -
    bioroidRezDiscount(state, card) -
    watchdogFirstIceRezReduction(state);
  const discount =
    rezCostDiscountPerRezzedSubtype(state, cardId) +
    rezCostDiscountPerOtherUnrezzedIce(state, cardId) +
    rezCostDiscountIfAgendaScoredOrStolenThisTurn(state, cardId) +
    resolveIceRezCostReduction(state, cardId);
  const advRezReduction =
    (card.rezCostReductionPerAdvancement ?? 0) *
    (card.advancementCounters ?? 0);
  let cost = Math.max(
    0,
    (card.rezCost ?? 0) + increase - discount - advRezReduction,
  );
  const costBeforeRecurring = cost;
  cost = quoteHostServerRecurringTowardCorpRez(state, cardId, cost);
  const recurringToSpend = costBeforeRecurring - cost;
  cost = applyRezIceRecurringTowardCorpRez(state, cost);
  const agendaCreditDiscount = card.rezCostCreditDiscountOnForfeitAgenda ?? 0;
  let payCost = cost;
  let forfeitAgendaOnPay = false;
  if (state.turn.rezIceForfeitDiscountCardId === cardId) {
    state.turn.rezIceForfeitDiscountCardId = null;
    payCost = Math.max(0, cost - agendaCreditDiscount);
    forfeitAgendaOnPay = agendaCreditDiscount > 0;
  } else if (
    agendaCreditDiscount > 0 &&
    state.corp.scoreArea.length > 0 &&
    state.pendingRezCardId !== cardId
  ) {
    const discountedCost = Math.max(0, cost - agendaCreditDiscount);
    const canPayFull = state.corp.credits >= cost;
    const canPayDiscount = state.corp.credits >= discountedCost;
    if (!canPayFull && !canPayDiscount) {
      return fail("Insufficient credits to rez.", [
        CR.inherentRezCost,
        CR.rezProcedure,
      ]);
    }
    if (canPayDiscount && (canPayFull || state.corp.credits < cost)) {
      state.pendingRezCardId = cardId;
      openPendingChoose(state, {
        sourceId: cardId,
        chooser: "corp",
        options: [
          ...(canPayFull
            ? [
                {
                  id: "rez-full",
                  label: `Rez paying full ${cost}¢`,
                  effect: {
                    op: "do" as const,
                    action: {
                      kind: "set_rez_ice_forfeit_discount" as const,
                      cardId,
                      forfeit: false,
                    },
                  },
                },
              ]
            : []),
          {
            id: "rez-forfeit-discount",
            label: `Forfeit 1 agenda (−${agendaCreditDiscount}¢) and rez for ${discountedCost}¢`,
            effect: {
              op: "do" as const,
              action: {
                kind: "set_rez_ice_forfeit_discount" as const,
                cardId,
                forfeit: true,
              },
            },
          },
        ],
        logLine: `${card.title} — may forfeit an agenda for −${agendaCreditDiscount}¢ rez cost.`,
      });
      return ok(state);
    }
  }
  if (state.corp.credits < payCost) {
    return fail("Insufficient credits to rez.", [
      CR.inherentRezCost,
      CR.rezProcedure,
    ]);
  }
  if (card.rezAdditionalCostForfeitAgenda) {
    if (!state.corp.scoreArea.some((id) => !state.cards[id]?.cannotForfeit)) {
      return fail("Rez requires forfeiting 1 agenda.", [CR.rezProcedure]);
    }
  }
  let derezTarget: string | null = null;
  if (card.rezAdditionalCostDerezSubtype) {
    const subtype = card.rezAdditionalCostDerezSubtype;
    const targets = derezCostTargets(state, cardId);
    if (targets.length === 0) {
      return fail(`Rez requires derezzing another rezzed ${subtype} ice.`, [
        CR.rezProcedure,
      ]);
    }
    // The Corp's pick comes with the action (CR 1.16.1).
    derezTarget =
      (state.costCardIds ?? []).find((id) => targets.includes(id)) ??
      targets[0]!;
  }
  // Valentão-class: additional rez cost Effect (may open a choice).
  if (card.rezAdditionalCost) {
    if (state.pendingRezCardId === cardId) {
      state.pendingRezCardId = null;
    } else {
      state.pendingRezCardId = cardId;
      const r = evalEffect({ state, sourceId: cardId }, card.rezAdditionalCost);
      if (!r.ok) {
        state.pendingRezCardId = null;
        return fail(r.error, r.cites);
      }
      if (state.pendingChoice) {
        // Drop remove-tag when Runner has no tags (must take bad publicity).
        if (state.runner.tags <= 0) {
          state.pendingChoice.options = state.pendingChoice.options.filter(
            (o) => o.id !== "remove-tag",
          );
        }
        if (state.pendingChoice.options.length === 1) {
          const only = state.pendingChoice.options[0]!;
          state.pendingChoice = null;
          const paid = evalEffect({ state, sourceId: cardId }, only.effect);
          if (!paid.ok) {
            state.pendingRezCardId = null;
            return fail(paid.error, paid.cites);
          }
          state.pendingRezCardId = null;
        } else if (state.pendingChoice.options.length === 0) {
          state.pendingRezCardId = null;
          state.pendingChoice = null;
          return fail("No legal additional rez cost.", [CR.rezProcedure]);
        } else {
          return ok(state);
        }
      } else {
        state.pendingRezCardId = null;
      }
    }
  }
  withCostCheckpoint(state, "rez_ice", () => {
    applyHostServerRecurringTowardCorpRez(state, cardId, recurringToSpend);
    state.corp.credits -= payCost;
    if (forfeitAgendaOnPay) {
      forfeitAgenda(state);
    }
    if (card.rezAdditionalCostForfeitAgenda) {
      forfeitAgenda(state);
    }
    if (derezTarget) {
      const t = state.cards[derezTarget];
      t.rezzed = false;
      t.faceup = false;
      log(
        state,
        `Additional rez cost: derez ${t.title} (${card.rezAdditionalCostDerezSubtype}).`,
      );
    }
  });
  // Haas-Bioroid: Architects of Tomorrow: only a bioroid card is rezzed
  // paying 4 less (CR 1.2.1), so only that rez uses the discount.
  if (bioroidRezDiscount(state, card) > 0) {
    state.turn.pendingBioroidRezDiscount = 0;
  }
  card.rezzed = true;
  card.faceup = true;
  trashCardsOnForbiddenHosts(state);
  onCardRezzed(state, card);
  if (
    state.run &&
    state.timingKey === "run.approachPaw" &&
    card.type === "ice"
  ) {
    state.run.iceRezzedDuringApproachId = cardId;
  }
  if (state.turn.socialEngineeringMarkedIce === cardId) {
    const gainAmt = card.rezCost ?? 0;
    if (gainAmt > 0) {
      state.runner.credits += gainAmt;
      log(state, `Social Engineering — Runner gains ${gainAmt}¢.`);
    }
    state.turn.socialEngineeringMarkedIce = undefined;
  }
  state.turn.iceRezzedThisTurn += 1;
  if (!state.turn.rezzedThisTurnIds) state.turn.rezzedThisTurnIds = [];
  if (!state.turn.rezzedThisTurnIds.includes(cardId)) {
    state.turn.rezzedThisTurnIds.push(cardId);
  }
  // Bribery: consume first-ice additional rez once any ice is rezzed this run.
  if (card.type === "ice" && state.run?.firstApproachedIceAdditionalRezCost) {
    state.run.briberyFirstIceRezConsumed = true;
  }
  // Collective Consciousness: draw when Corp rezzes ice.
  if (card.type === "ice") {
    for (const rid of [...state.runner.installed]) {
      const rc = state.cards[rid];
      const n = rc?.drawWhenCorpRezzesIce;
      if (typeof n !== "number" || n <= 0) continue;
      let drawn = 0;
      for (let i = 0; i < n; i++) {
        const top = state.runner.deck.shift();
        if (!top) break;
        state.runner.hand.push(top);
        state.cards[top]!.zone = "runner:grip";
        drawn += 1;
      }
      if (drawn > 0) {
        log(state, `${rc!.title} — draw ${drawn} (Corp rezzed ice).`);
      }
    }
  }
  const idCard = state.cards[state.corp.identityId];
  if (idCard?.onFirstIceRezEachTurn && state.turn.iceRezzedThisTurn === 1) {
    fireOnFirstIceRezEachTurn(state, state.corp.identityId);
    if (state.pendingChoice) return ok(state);
  }
  // Los: Data Hijacker — first ice rez each turn → Runner identity effect.
  if (card.type === "ice") {
    const iceRezzedCount = (state.turn.rezzedThisTurnIds ?? []).filter(
      (id) => state.cards[id]?.type === "ice",
    ).length;
    if (iceRezzedCount === 1) {
      const runnerId = state.cards[state.runner.identityId];
      if (runnerId?.onFirstIceRezEachTurn) {
        fireOnFirstIceRezEachTurn(state, state.runner.identityId);
        if (state.pendingChoice) return ok(state);
      }
    }
  }
  if (
    !abilitiesSuppressed(state, cardId) &&
    ((card.recurringCreditsMax ?? 0) > 0 ||
      card.recurringCreditsMaxEqualsRunnerLink ||
      card.recurringCreditsMaxEqualsVirusCounters ||
      card.recurringCreditsMaxEqualsRemoteServers ||
      card.recurringCreditsMaxEqualsIceProtectingHq)
  ) {
    if (card.recurringCreditsMaxEqualsRunnerLink) {
      card.recurringCreditsMax = state.runner.link;
    }
    if (card.recurringCreditsMaxEqualsVirusCounters) {
      card.recurringCreditsMax = card.virusCounters ?? 0;
    }
    if (card.recurringCreditsMaxEqualsRemoteServers) {
      card.recurringCreditsMax = Object.keys(state.servers).filter((id) =>
        id.startsWith("remote"),
      ).length;
    }
    if (card.recurringCreditsMaxEqualsIceProtectingHq) {
      card.recurringCreditsMax = state.servers.hq?.ice.length ?? 0;
    }
    card.recurringCredits = card.recurringCreditsMax;
  }
  const base = card.rezCost ?? 0;
  let rezDetail = "";
  if (increase > 0 || discount > 0) {
    const parts: string[] = [`base ${base}`];
    if (increase > 0) parts.push(`+${increase}`);
    if (discount > 0) parts.push(`−${discount}`);
    rezDetail = ` (${parts.join("")})`;
  }
  log(
    state,
    `Corp rezzes ${card.title} for ${payCost}¢${rezDetail} (CR ${CR.rezInPaw.number}, ${CR.rezProcedure.number}).`,
  );
  // Amaze becomes persistent once rezzed during the run.
  if (state.run && (card.tagsIfAgendaStolenThisRun ?? 0) > 0) {
    const server = state.servers[state.run.attackedServerId];
    if (server.root.includes(cardId)) {
      state.run.persistentTagsIfAgendaStolen = Math.max(
        state.run.persistentTagsIfAgendaStolen ?? 0,
        card.tagsIfAgendaStolenThisRun ?? 0,
      );
      state.run.persistentAmazeSourceId = cardId;
    }
  }
  if (card.onRez) {
    fireOnRez(state, cardId);
  } else if (card.prevention?.jackOutForRun && state.run) {
    state.run.cannotJackOut = true;
    addRestriction(state, "jack_out", CR.cannotPrecedence, card.id);
  }
  if ((card.subtypes ?? []).includes("harmonic")) {
    firePowerOnHarmonicIceRez(state, cardId);
  }
  if (card.type === "ice") {
    fireHostedCreditsOnAnyIceRez(state, cardId);
    if (state.run) {
      if (!state.run.iceRezzedThisRunIds) state.run.iceRezzedThisRunIds = [];
      if (!state.run.iceRezzedThisRunIds.includes(cardId)) {
        state.run.iceRezzedThisRunIds.push(cardId);
      }
      if (state.run.bfMaxIceRezThisRun !== undefined) {
        state.run.bfIceRezzedThisRun = (state.run.bfIceRezzedThisRun ?? 0) + 1;
      }
    }
  }
  firePowerCounterOnAnyCardRez(state, cardId);
  fireDagAfterCorpRez(state, cardId);
  fireSiAfterCorpRezOrPlay(state, cardId);
  if (state.pendingChoice) return ok(state);
  if (card.type === "ice") {
    fireHostRezStateTriggers(state, cardId, "rez");
    fireIceRezDuringRunHooks(state, cardId);
    fireOnAnyIceRez(state, cardId);
  }
  nestPriorityAfterAbility(state, "rez_ice");
  return ok(state);
}

export function rezAsset(state: GameState, cardId: string): ApplyResult {
  const paw = currentWindow(state.timingKey);
  // The target comes before the window (CR 8.1.2, 8.1.2a).
  const card = state.cards[cardId];
  if (!card || (card.type !== "asset" && card.type !== "upgrade")) {
    return fail("Not an asset/upgrade.", [CR.rezProcedure]);
  }
  if (card.rezzed) {
    return fail("Already rezzed.", [CR.rezUnrezzed, CR.rezProcedure]);
  }
  if (!corpMayRez(state.timingKey)) {
    return fail(
      "Rez an asset or upgrade only in a paid ability window marked (R).",
      [CR.rezInPaw, CR.rezProcedure],
    );
  }
  ensurePriorityWindow(state);
  if (state.turn.dagCannotRezCardIds?.includes(cardId)) {
    return fail("Cannot rez this card for the remainder of this turn.", [
      CR.rezProcedure,
    ]);
  }
  if (card.rezRequiresTagged && !runnerIsTagged(state)) {
    return fail("Can only be rezzed if the Runner is tagged.", [
      CR.rezProcedure,
    ]);
  }
  if (
    state.turn.cannotScoreOrRezCardIds.includes(cardId) ||
    state.cannotScoreOrRezUntilNextCorpTurnCardIds.includes(cardId)
  ) {
    return fail("Cannot rez this card for the remainder of this turn.", [
      CR.rezProcedure,
    ]);
  }
  // Interdiction: Corp cannot rez non-ice during the Runner's turn.
  if (state.activeSide === "runner" && interdictionBlocksNonIceRez(state)) {
    return fail(
      "Cannot rez non-ice cards during the Runner's turn (Interdiction).",
      [CR.rezProcedure],
    );
  }
  // A card installed onto a root card is in that root (CR 8.5.1a, 1.13.12).
  const inRootOf = (srv: { root: readonly string[] }) =>
    withCorpCardsInstalledOnThem(state, srv.root).includes(cardId);
  if (!Object.values(state.servers).some(inRootOf)) {
    return fail("Card is not installed in a server root.", [CR.rezProcedure]);
  }
  if (paw === "approach_server_paw") {
    const sid = state.run?.attackedServerId;
    if (!sid || !inRootOf(state.servers[sid])) {
      return fail("Only upgrades on the attacked server may be rezzed here.", [
        CR.rezProcedure,
      ]);
    }
  }
  const reduction = rootRezCostReduction(state, cardId);
  const discount = rezCostDiscountIfAgendaScoredOrStolenThisTurn(state, cardId);
  const cost = Math.max(0, (card.rezCost ?? 0) - reduction - discount);
  if (state.corp.credits < cost) {
    return fail("Insufficient credits to rez.", [
      CR.inherentRezCost,
      CR.rezProcedure,
    ]);
  }
  // Hacktivist Meeting: additional cost to rez non-ice — randomly trash HQ.
  {
    if (hacktivistMeetingRequiresHqTrash(state)) {
      if (state.corp.hand.length === 0) {
        return fail(
          "Hacktivist Meeting — must randomly trash a card from HQ.",
          [CR.rezProcedure],
        );
      }
      const pick =
        state.corp.hand[Math.floor(random(state) * state.corp.hand.length)]!;
      const trashed = state.cards[pick];
      // An additional cost to rez, paid by the Corp; facedown from HQ
      // (CR 1.16.1a, 4.4.6b).
      trashCard(state, pick, { by: "corp", cause: "cost" });
      log(
        state,
        `Hacktivist Meeting — randomly trash ${trashed?.title ?? pick} from HQ.`,
      );
    }
  }
  if (card.rezAdditionalCostForfeitAgenda) {
    if (!state.corp.scoreArea.some((id) => !state.cards[id]?.cannotForfeit)) {
      return fail("Rez requires forfeiting 1 agenda.", [CR.rezProcedure]);
    }
  }
  if (card.rezOnlyDuringCorpTurn && state.activeSide !== "corp") {
    return fail("This card can only be rezzed during your turn.", [
      CR.rezProcedure,
    ]);
  }
  withCostCheckpoint(state, "rez_asset", () => {
    state.corp.credits -= cost;
    if (card.rezAdditionalCostForfeitAgenda) {
      forfeitAgenda(state);
    }
  });
  card.rezzed = true;
  card.faceup = true;
  trashCardsOnForbiddenHosts(state);
  onCardRezzed(state, card);
  if (
    !abilitiesSuppressed(state, cardId) &&
    ((card.recurringCreditsMax ?? 0) > 0 ||
      card.recurringCreditsMaxEqualsRunnerLink ||
      card.recurringCreditsMaxEqualsVirusCounters ||
      card.recurringCreditsMaxEqualsRemoteServers ||
      card.recurringCreditsMaxEqualsIceProtectingHq)
  ) {
    if (card.recurringCreditsMaxEqualsRunnerLink) {
      card.recurringCreditsMax = state.runner.link;
    }
    if (card.recurringCreditsMaxEqualsVirusCounters) {
      card.recurringCreditsMax = card.virusCounters ?? 0;
    }
    if (card.recurringCreditsMaxEqualsRemoteServers) {
      card.recurringCreditsMax = Object.keys(state.servers).filter((id) =>
        id.startsWith("remote"),
      ).length;
    }
    if (card.recurringCreditsMaxEqualsIceProtectingHq) {
      card.recurringCreditsMax = state.servers.hq?.ice.length ?? 0;
    }
    card.recurringCredits = card.recurringCreditsMax;
  }
  if ((card.badPublicityCountersOnRez ?? 0) > 0) {
    card.badPublicityCounters = card.badPublicityCountersOnRez;
    log(
      state,
      `Load ${card.badPublicityCounters} bad publicity counter(s) on ${card.title}.`,
    );
  }
  if ((card.powerCountersOnRez ?? 0) > 0) {
    card.powerCounters = card.powerCountersOnRez;
    log(state, `Load ${card.powerCounters} power counter(s) on ${card.title}.`);
  }
  if (card.rezSpendCreditsForPowerCounters) {
    const max = card.rezSpendCreditsForPowerCounters.max;
    const affordable = Math.min(max, state.corp.credits);
    if (affordable > 0) {
      const options: import("../effects/ir/effect.js").ChoiceOption[] = [];
      for (let n = 0; n <= affordable; n++) {
        options.push({
          id: `rez-power:${n}`,
          label:
            n === 0
              ? "Place 0 power counters"
              : `Pay ${n}¢ → place ${n} power counter(s)`,
          effect: {
            op: "do",
            action: {
              kind: "rez_spend_credits_for_power_counters",
              amount: n,
            },
          },
        });
      }
      openPendingChoose(state, {
        sourceId: cardId,
        chooser: "corp",
        options,
        logLine: `${card.title} — may pay up to ${affordable}¢ for power counters.`,
      });
    }
  }
  log(
    state,
    `Corp rezzes ${card.title} for ${cost}¢ (CR ${CR.rezInPaw.number}, ${CR.rezProcedure.number}).`,
  );
  if ((card.handSizeBonus ?? 0) !== 0) {
    state.corp.maxHandSize += card.handSizeBonus!;
    log(
      state,
      `${card.title} — Corp max hand size +${card.handSizeBonus} → ${state.corp.maxHandSize}.`,
    );
  }
  syncAllTourGuideSubs(state);
  fireSparkAgencyOnAdvertisementRez(state, cardId);
  fireOnRez(state, cardId);
  firePowerCounterOnAnyCardRez(state, cardId);
  fireDagAfterCorpRez(state, cardId);
  fireSiAfterCorpRezOrPlay(state, cardId);
  if (state.pendingChoice) return ok(state);
  nestPriorityAfterAbility(state, "rez_asset");
  return ok(state);
}

/** Spark Agency: first advertisement rez each turn — Runner loses N¢. */
function fireSparkAgencyOnAdvertisementRez(
  state: GameState,
  rezzedId: string,
): void {
  const rezzed = state.cards[rezzedId];
  if (!rezzed || !(rezzed.subtypes ?? []).includes("advertisement")) return;
  if (state.turn.advertisementRezzedThisTurn) return;
  state.turn.advertisementRezzedThisTurn = true;
  const idCard = state.cards[state.corp.identityId];
  const lose = idCard?.loseCreditsOnFirstAdvertisementRezThisTurn;
  if (!lose || lose < 1) return;
  const lost = Math.min(lose, state.runner.credits);
  subtractRunnerCreditPool(state, lost);
  log(
    state,
    `${idCard!.title} — Runner loses ${lost}¢ (first advertisement rez this turn).`,
  );
}
