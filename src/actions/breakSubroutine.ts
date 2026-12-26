/**
 * Breaking ice subroutines, including bioroid break and the Tyrs Hand interrupt.
 */
import {
  canSpendCredits,
  spendCredits,
} from "../state/keywordsAndCredits/spendCredits.js";
import { subtractRunnerCreditPool } from "../state/keywordsAndCredits/runnerCredits.js";
import {
  listCardInRun,
  pairCardsInRun,
  withCardNamed,
} from "../state/visibility/runCardNames.js";
import { rezCard } from "../state/rez/rez.js";
import { noteRunnerClickDuringRun } from "../state/turnAndActions/clickHooks.js";
import { log } from "../state/setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import {
  noteSubroutineBrokenOnApIce,
  onFullBreak,
} from "../state/cardFlags/cardDeclarations.js";
import { noteVacuousFullBreak } from "../timing/vacuousBreak.js";
import { withCostCheckpoint } from "../legality/checkpoints.js";
import {
  ensurePriorityWindow,
  nestPriorityAfterAbility,
  breakInterruptPriorityHolder,
} from "../legality/priority.js";
import { evalEffect, maybeFireFluxFirstBreakCharge } from "../effects/eval.js";
import { fireAfterBreakSubroutineHooks } from "../effects/turnAndActions/breakAndPlayHooks.js";
import {
  noteRunnerFullyBreak,
  checkpointStoredConditionals,
} from "../state/triggers/cardLifecycleHooks.js";
import { effectiveBreakerStrength } from "../cards/stubs.js";
import {
  allSubroutinesBrokenByRunner,
  breakActionCost,
  declaredBreakBlock,
  interfaceBlock,
  markSubroutineBroken,
  markSubroutineBrokenByRunner,
  runnerBreakBlock,
  subroutineBreakBlock,
  subroutineBrokenByRunner,
} from "../state/turnAndActions/break.js";
import { noteHardwareUsedDuringRun } from "./paidAbility.js";
import type { ApplyResult } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import { CR } from "../timing/labels.js";
import {
  fireOnFullyBreakProtectingIce,
  fireOnHostFullyBrokenThisEncounter,
} from "../state/triggers/miscConditionalHooks.js";
import {
  allocateEffectIdentity,
  applyActiveReplacementsAtInterruptOpen,
} from "../state/triggers/replacements.js";
import { trashCard, whoTrashes } from "../state/hostingAndTrash/trash.js";

function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
}

function ok(state: GameState): ApplyResult {
  return { ok: true, state };
}

export function breakSubroutine(
  state: GameState,
  breakerId: string,
  subIndex: number,
): ApplyResult {
  if (state.timingKey !== "run.encounterPaw") {
    return fail("Subroutines can only be broken during the encounter PAW.", [
      CR.encounterBreakPaw,
    ]);
  }
  ensurePriorityWindow(state);
  const run = state.run;
  if (!run?.encounter) {
    return fail("No encounter in progress.", [CR.encounterIce]);
  }
  const ice = state.cards[run.encounter.iceId];
  const subs = ice.subroutines ?? [];
  if (subIndex < 0 || subIndex >= subs.length) {
    return fail("Invalid subroutine index.", [CR.encounterSubResolve]);
  }
  if (!state.runner.installed.includes(breakerId)) {
    return fail("Breaker is not installed.", [CR.encounterBreakPaw]);
  }
  const breaker = state.cards[breakerId];
  if (!breaker.breaker) {
    return fail("Card is not an icebreaker.", [CR.encounterBreakPaw]);
  }
  if (breaker.breaker.breakViaPaidAbilityOnly) {
    return fail(
      `${breaker.title} breaks only via paid abilities (not credit break).`,
      [CR.encounterBreakPaw],
    );
  }
  if (breaker.breakOnAtMostOneIcePerRun && state.run?.encounter?.iceId) {
    const used = state.run.kgBreakerUsedOnIceIds ?? {};
    const prior = used[breakerId];
    const encIce = state.run.encounter.iceId;
    if (prior && prior !== encIce) {
      return fail(`Cannot use ${breaker.title} on more than one ice per run.`, [
        CR.encounterBreakPaw,
      ]);
    }
  }
  const declaredBlock = declaredBreakBlock(state, breakerId, ice.id);
  if (declaredBlock) return fail(declaredBlock.error, declaredBlock.cites);
  const iceBlock =
    runnerBreakBlock(state, breakerId, ice.id) ??
    subroutineBreakBlock(state, breakerId, subIndex) ??
    interfaceBlock(state, breakerId, ice.id, {
      maxIceStrength: breaker.breaker.breakRequiresIceStrengthLte,
    });
  if (iceBlock) return fail(iceBlock.error, iceBlock.cites);
  const brStr = effectiveBreakerStrength(state, breakerId);

  const free = run.encounter.freeBreaksRemaining;
  let cost = 0;
  if (free && free.breakerId === breakerId && free.remaining > 0) {
    free.remaining -= 1;
    if (free.remaining <= 0) {
      delete run.encounter.freeBreaksRemaining;
    }
    cost = 0;
  } else {
    cost = breakActionCost(state, breakerId);
    const use = { for: "use", cardId: breakerId } as const;
    if (!canSpendCredits(state, "runner", cost, use)) {
      return fail("Insufficient credits to break.", [CR.encounterBreakPaw]);
    }
    state.turn.counterSpendSourceIds = [];
    withCostCheckpoint(state, "break_subroutine", () => {
      spendCredits(state, "runner", cost, use);
    });
    const counterSources = state.turn.counterSpendSourceIds ?? [];
    state.turn.counterSpendSourceIds = undefined;
    if (counterSources.length > 0) {
      const sourceTitles = counterSources.map(
        (id) => state.cards[id]?.title ?? id,
      );
      log(
        state,
        `${breaker.title} and ${sourceTitles.join(" and ")} have been used (CR ${CR.hostedCounterUsed.number}).`,
      );
      if (counterSources.some((id) => state.cards[id]?.type === "hardware")) {
        const hardwareUse = noteHardwareUsedDuringRun(state);
        if (hardwareUse) return hardwareUse;
      }
    }
    const maxSubs = breaker.breaker.breakMaxSubs ?? 1;
    if (maxSubs > 1) {
      run.encounter.freeBreaksRemaining = {
        breakerId,
        remaining: maxSubs - 1,
      };
    }
  }
  markSubroutineBroken(state, breakerId, subIndex);
  // Eater: "Break 1 subroutine. You cannot access cards for the remainder
  // of this run" (CR 1.2.1).
  if (breaker.breaker.breakPreventsCardAccessForRun) {
    run.cannotAccessCardsThisRun = true;
  }
  if (allSubroutinesBrokenByRunner(run.encounter)) {
    run.encounter.fullyBrokenByRunner = true;
    noteVacuousFullBreak(state);
  }
  maybeFireOnHostFullyBrokenThisEncounter(state);
  // Mayfly's trash is a delayed "when the run ends" ability. An encounter
  // outside a run never creates that ability (CR 9.6.13d).
  if (!run.encounterOutsideRun) {
    listCardInRun(run, "breakersThatBroke", breakerId);
  }
  if (run.encounter) {
    run.encounter.breakersThatBrokeThisEncounter = withCardNamed(
      run,
      "encounter.breakersThatBrokeThisEncounter[]",
      run.encounter.breakersThatBrokeThisEncounter,
      breakerId,
    );
  }
  if (breaker.breakOnAtMostOneIcePerRun && run.encounter?.iceId) {
    pairCardsInRun(
      run,
      "kgBreakerUsedOnIceIds",
      breakerId,
      run.encounter.iceId,
    );
  }
  if ((breaker.subtypes ?? []).includes("decoder")) {
    run.encounter.brokePrintedSubWithDecoder = true;
  }
  log(
    state,
    `Runner breaks "${subs[subIndex].text}" with ${breaker.title} (str ${brStr}) for ${cost}¢ (CR ${CR.encounterBreakPaw.number}, ${CR.fullyBreak.number}).`,
  );
  // Chiyashi: break while AI installed → trash top N of stack.
  const chiyashiN = ice.trashTopOfStackOnBreakSubIfRunnerHasAi ?? 0;
  if (chiyashiN > 0) {
    const hasAi = state.runner.installed.some((id) =>
      (state.cards[id]?.subtypes ?? []).includes("ai"),
    );
    if (hasAi) {
      for (let i = 0; i < chiyashiN; i++) {
        if (state.runner.deck.length === 0) break;
        const top = state.runner.deck.shift()!;
        trashCard(state, top, { by: whoTrashes(state, ice.id, top) });
      }
      log(
        state,
        `${ice.title} — trash top ${chiyashiN} of stack (AI installed).`,
      );
    }
  }
  const loseOnBreak = ice.runnerLoseCreditsOnBreakPrintedSubroutine ?? 0;
  if (loseOnBreak > 0) {
    const lost = Math.min(loseOnBreak, state.runner.credits);
    subtractRunnerCreditPool(state, lost);
    log(
      state,
      `${ice.title} — Runner loses ${lost}¢ for breaking a printed subroutine → ${state.runner.credits}¢.`,
    );
  }
  if (maybeFireFluxFirstBreakCharge(state) && state.pendingChoice) {
    return ok(state);
  }
  // Curupira: every full break.
  const fully = allSubroutinesBrokenByRunner(run.encounter);
  if (fully) onFullBreak(state, run.encounter.iceId);
  if (fully) {
    // Orca / Abaasy: first full break this turn by this program.
    const firstFullBreakThisTurn = Boolean(
      breaker.onFullyBreakOncePerTurn &&
      !state.turn.onFullyBreakFiredIds.includes(breakerId),
    );
    // Stryker disable next-line ConditionalExpression: equivalent: onFullyBreakFiredIds is read only for a breaker with onFullyBreakOncePerTurn, and this pushes such a breaker on its first full break
    if (firstFullBreakThisTurn) state.turn.onFullyBreakFiredIds.push(breakerId);
    noteRunnerFullyBreak(state, breakerId, { firstFullBreakThisTurn });
  }
  fireAfterBreakSubroutineHooks(state, breakerId);
  if (state.pendingChoice) return ok(state);
  // Stryker disable ConditionalExpression,LogicalOperator,StringLiteral,BlockStatement: equivalent while the Runner holds priority: without this, the checkpoint before priority in nestPriorityAfterAbility (CR 9.2.4e) offers the same waiting full-break triggers (state compared identical); the label names the checkpoint frame only
  if (
    fully &&
    checkpointStoredConditionals(state, "cardConditional.on-fully-break")
  ) {
    return ok(state);
  }
  // Stryker restore ConditionalExpression,LogicalOperator,StringLiteral,BlockStatement
  nestPriorityAfterAbility(state, "break_subroutine");
  return ok(state);
}

/**
 * Bioroid Efficiency Research: fire `onHostFullyBrokenThisEncounter` once
 * per encounter for condition counters hosted on the just-fully-broken ice.
 */
function maybeFireOnHostFullyBrokenThisEncounter(state: GameState): void {
  const enc = state.run?.encounter;
  if (!enc?.fullyBrokenByRunner) return;
  const ice = state.cards[enc.iceId];
  if (ice?.trashSelfWhenFullyBrokenByRunner) {
    evalEffect(
      { state, sourceId: enc.iceId },
      { op: "do", action: { kind: "trash_self" } },
    );
  }
  // Valley Grid: fully break ice protecting this server.
  {
    const server = Object.values(state.servers).find((s) =>
      s.ice.includes(enc.iceId),
    );
    if (server) {
      for (const rid of server.root) {
        const up = state.cards[rid];
        if (!up?.rezzed || !up.onFullyBreakProtectingIce) continue;
        fireOnFullyBreakProtectingIce(state, rid);
      }
    }
  }
  const fired = enc.hostFullyBrokenFiredIds ?? [];
  for (const [id, card] of Object.entries(state.cards)) {
    if (card.hostId !== enc.iceId) continue;
    if (!card.onHostFullyBrokenThisEncounter) continue;
    if (fired.includes(id)) continue;
    fired.push(id);
    enc.hostFullyBrokenFiredIds = fired;
    log(state, `${card.title} — host ice fully broken this encounter.`);
    fireOnHostFullyBrokenThisEncounter(state, id);
    if (state.pendingChoice || state.done) return;
  }
}

/**
 * Tyr's Hand-class: opens a `break_interrupt` pending window instead of
 * immediately marking `subIndex` broken, when the encountered ice is a
 * bioroid protecting a server whose root holds a card that could prevent
 * the break: a rezzed one with that ability, or any facedown card. The
 * Runner may not see what a facedown card is (CR 10.2.2a), so whether the
 * window opens, and its log line, never depend on whether a facedown card
 * is Tyr's Hand or whether the Corp could rez it; in the window the Corp
 * rezzes Tyr's Hand only when it can (`resolveTyrsHandRezDuringBreakInterrupt`).
 * Returns true when the window was opened (caller must not finalize yet).
 */
function maybeOpenTyrsHandInterrupt(
  state: GameState,
  ice: GameState["cards"][string],
  subIndex: number,
): boolean {
  if (!(ice.subtypes ?? []).includes("bioroid")) return false;
  const server = Object.values(state.servers).find((s) =>
    s.ice.includes(ice.id),
  );
  if (!server) return false;
  const mayPrevent = server.root.some((id) => {
    const c = state.cards[id];
    if (!c) return false;
    // Any card not yet active opens it: the window opening tells the
    // Runner nothing about a hidden card (CR 10.2.2a).
    if (!c.rezzed) return true;
    return (
      c.rezzed &&
      Boolean(c.preventSubroutineBreakOnBioroidByTrash) &&
      !abilitiesSuppressed(state, id)
    );
  });
  if (!mayPrevent) return false;
  const effectId = allocateEffectIdentity(state, `break:${ice.id}:${subIndex}`);
  const expectedEffects = applyActiveReplacementsAtInterruptOpen(
    state,
    { breakSubroutine: { iceId: ice.id, subIndex } },
    effectId,
  );
  // Both players get priority, the active player first (CR 9.2.9c).
  state.pendingSubroutineBreak = {
    iceId: ice.id,
    subIndex,
    expectedEffects,
    priorityHolder: state.activeSide,
  };
  log(
    state,
    `Interrupt — "${ice.subroutines?.[subIndex]?.text ?? ""}" on ${ice.title} would be broken; the Corp may act first.`,
  );
  return true;
}

/**
 * Rez an upgrade eligible for the `break_interrupt` window as an
 * interrupt reaction, bypassing the normal PAW-window gate on `rezAsset`
 * (this window is a `pendingSubroutineBreak` pause, not a graph step).
 */
export function resolveTyrsHandRezDuringBreakInterrupt(
  state: GameState,
  cardId: string,
): ApplyResult {
  const pending = state.pendingSubroutineBreak;
  if (!pending) {
    return fail("No pending subroutine-break interrupt.", [
      CR.encounterBreakPaw,
    ]);
  }
  const card = state.cards[cardId];
  if (
    !card ||
    card.type !== "upgrade" ||
    !card.preventSubroutineBreakOnBioroidByTrash ||
    abilitiesSuppressed(state, cardId)
  ) {
    return fail("Not eligible to rez during this interrupt.", [
      CR.rezProcedure,
    ]);
  }
  if (card.rezzed) {
    return fail("Already rezzed.", [CR.rezProcedure]);
  }
  const server = Object.values(state.servers).find((s) =>
    s.root.includes(cardId),
  );
  if (!server || !server.ice.includes(pending.iceId)) {
    return fail("This upgrade does not protect the ice's server.", [
      CR.rezProcedure,
    ]);
  }
  // "You may rez this upgrade": the rez procedure, with its rez cost's
  // modifiers and additional costs (CR 8.1.2b, 1.16.2a, 1.16.4c).
  const rezzed = rezCard(state, cardId, { costMode: "pay" });
  if (rezzed.ok && card.rezzed) {
    const ice = state.cards[pending.iceId];
    log(
      state,
      `${card.title} is rezzed in the interrupt before a subroutine on ${ice?.title ?? "bioroid ice"} is broken.`,
    );
  }
  return rezzed;
}

/**
 * A pass in the break interrupt window. The other player receives
 * priority; once a player who received priority from their opponent
 * passes without acting, the window closes and the subroutine is broken
 * (CR 9.2.9c).
 */
export function passInBreakInterrupt(state: GameState): ApplyResult {
  const pending = state.pendingSubroutineBreak;
  if (!pending) {
    return fail("No pending subroutine-break interrupt.", [
      CR.encounterBreakPaw,
    ]);
  }
  if (pending.passedTo) return finalizePendingSubroutineBreak(state, false);
  const holder = breakInterruptPriorityHolder(pending, state);
  pending.priorityHolder = holder === "corp" ? "runner" : "corp";
  pending.passedTo = true;
  log(
    state,
    `Pass priority in the interrupt window → ${pending.priorityHolder} (CR ${CR.interruptWindowPriority.number}).`,
  );
  return ok(state);
}

/**
 * The player holding priority in the break interrupt window acted, so
 * they keep it, and a pass by either player no longer closes the window
 * until the other has had priority again (CR 9.2.9c).
 */
export function noteActInBreakInterrupt(state: GameState): void {
  if (state.pendingSubroutineBreak) {
    state.pendingSubroutineBreak.passedTo = false;
  }
}

/**
 * Finalize a `pendingSubroutineBreak` window: either the subroutine is
 * marked broken as normal (`prevented` false — Corp declined/passed), or it
 * is not (Tyr's Hand-class `[trash]` prevented it).
 */
export function finalizePendingSubroutineBreak(
  state: GameState,
  prevented: boolean,
): ApplyResult {
  const pending = state.pendingSubroutineBreak;
  if (!pending) {
    return fail("No pending subroutine-break interrupt.", [
      CR.encounterBreakPaw,
    ]);
  }
  if (prevented && pending.expectedEffects) {
    pending.expectedEffects.breakSubroutine = null;
  }
  state.pendingSubroutineBreak = null;
  const ice = state.cards[pending.iceId];
  const run = state.run;
  if (
    prevented ||
    !run?.encounter ||
    run.encounter.iceId !== pending.iceId ||
    !ice
  ) {
    if (prevented) {
      log(
        state,
        `Prevent "${ice?.subroutines?.[pending.subIndex]?.text ?? ""}" from being broken on ${ice?.title ?? pending.iceId}.`,
      );
    }
    nestPriorityAfterAbility(state, "break_bioroid_subroutine");
    return ok(state);
  }
  markSubroutineBrokenByRunner(run.encounter, pending.subIndex);
  noteSubroutineBrokenOnApIce(state, pending.iceId);
  log(
    state,
    `Break "${ice.subroutines?.[pending.subIndex]?.text ?? ""}" on bioroid ${ice.title} (CR ${CR.encounterBreakPaw.number}).`,
  );
  if (ice.bioroidBreakGivesCorpAllottedClickNextTurn) {
    state.corpAllottedClicksDeltaNextTurn =
      (state.corpAllottedClicksDeltaNextTurn ?? 0) + 1;
    log(
      state,
      `${ice.title} — Corp allotted clicks next turn +1 → pending ${state.corpAllottedClicksDeltaNextTurn} (CR ${CR.corpAllottedClicks.number}).`,
    );
  }
  if (allSubroutinesBrokenByRunner(run.encounter)) {
    run.encounter.fullyBrokenByRunner = true;
    noteVacuousFullBreak(state);
  }
  maybeFireOnHostFullyBrokenThisEncounter(state);
  if (state.pendingChoice) return ok(state);
  if (maybeFireFluxFirstBreakCharge(state) && state.pendingChoice) {
    return ok(state);
  }
  fireAfterBreakSubroutineHooks(state, null);
  if (state.pendingChoice) return ok(state);
  nestPriorityAfterAbility(state, "break_bioroid_subroutine");
  return ok(state);
}

export function breakBioroidSubroutine(
  state: GameState,
  subIndex: number,
): ApplyResult {
  const run = state.run;
  if (!run?.encounter) {
    return fail("No encounter in progress.", [CR.encounterIce]);
  }
  if (state.turn.bioroidIcePaidAbilitiesForbidden) {
    return fail(
      "Runner cannot use paid abilities printed on bioroid ice this turn.",
      [CR.paidAbility, CR.cannotPrecedence],
    );
  }
  const ice = state.cards[run.encounter.iceId];
  if (!(ice.subtypes ?? []).includes("bioroid")) {
    return fail("Encountered ice is not a bioroid.", [CR.encounterBreakPaw]);
  }
  const subs = ice.subroutines ?? [];
  if (subIndex < 0 || subIndex >= subs.length) {
    return fail("Invalid subroutine index.", [CR.encounterSubResolve]);
  }
  if (subroutineBrokenByRunner(run.encounter, subIndex)) {
    return fail("Subroutine already broken.", [CR.fullyBreak]);
  }
  if (
    subs[subIndex].requireLostClickToBreakThisRun &&
    !run.lostClickToBreakThisRun
  ) {
    return fail(
      "This subroutine cannot be broken unless the Runner has spent [click] to break a subroutine on a bioroid this run.",
      [CR.encounterBreakPaw],
    );
  }
  if (state.runner.clicks < 1) {
    return fail("Insufficient clicks to break bioroid subroutine.", [
      CR.spendClicks,
      CR.encounterBreakPaw,
    ]);
  }
  withCostCheckpoint(state, "break_bioroid_subroutine", () => {
    state.runner.clicks -= 1;
    noteRunnerClickDuringRun(state);
  });
  run.lostClickToBreakThisRun = true;
  if (maybeOpenTyrsHandInterrupt(state, ice, subIndex)) {
    log(
      state,
      `Runner spends [click] to attempt to break "${subs[subIndex].text}" on bioroid ${ice.title} — Corp may interrupt (Tyr's Hand-class).`,
    );
    return ok(state);
  }
  markSubroutineBrokenByRunner(run.encounter, subIndex);
  noteSubroutineBrokenOnApIce(state, run.encounter.iceId);
  log(
    state,
    `Runner spends [click] to break "${subs[subIndex].text}" on bioroid ${ice.title} (CR ${CR.encounterBreakPaw.number}, ${CR.spendClicks.number}).`,
  );
  if (ice.bioroidBreakGivesCorpAllottedClickNextTurn) {
    state.corpAllottedClicksDeltaNextTurn =
      (state.corpAllottedClicksDeltaNextTurn ?? 0) + 1;
    log(
      state,
      `${ice.title} — Corp allotted clicks next turn +1 → pending ${state.corpAllottedClicksDeltaNextTurn} (CR ${CR.corpAllottedClicks.number}).`,
    );
  }
  if (allSubroutinesBrokenByRunner(run.encounter)) {
    run.encounter.fullyBrokenByRunner = true;
    noteVacuousFullBreak(state);
  }
  maybeFireOnHostFullyBrokenThisEncounter(state);
  if (state.pendingChoice) return ok(state);
  if (maybeFireFluxFirstBreakCharge(state) && state.pendingChoice) {
    return ok(state);
  }
  fireAfterBreakSubroutineHooks(state, null);
  if (state.pendingChoice) return ok(state);
  nestPriorityAfterAbility(state, "break_bioroid_subroutine");
  return ok(state);
}

/**
 * Bioroid 2.0-class (Heimdall/Ichi/Viktor 2.0): [click] × N breaks up to N
 * subroutines on this bioroid in one paid ability. Cost is always
 * `ice.bioroidBreakMaxSubs` clicks, regardless of how many subs (1..N) are
 * chosen (card text: "[click][click]: Break up to N subroutines").
 */
export function breakBioroidSubroutines(
  state: GameState,
  subIndexes: number[],
): ApplyResult {
  const run = state.run;
  if (!run?.encounter) {
    return fail("No encounter in progress.", [CR.encounterIce]);
  }
  if (state.turn.bioroidIcePaidAbilitiesForbidden) {
    return fail(
      "Runner cannot use paid abilities printed on bioroid ice this turn.",
      [CR.paidAbility, CR.cannotPrecedence],
    );
  }
  const ice = state.cards[run.encounter.iceId];
  if (!(ice.subtypes ?? []).includes("bioroid")) {
    return fail("Encountered ice is not a bioroid.", [CR.encounterBreakPaw]);
  }
  const maxSubs = ice.bioroidBreakMaxSubs;
  if (!maxSubs || maxSubs < 2) {
    return fail("This bioroid does not support multi-sub breaking.", [
      CR.encounterBreakPaw,
    ]);
  }
  const uniq = [...new Set(subIndexes)];
  if (uniq.length === 0 || uniq.length > maxSubs) {
    return fail(`Choose 1 to ${maxSubs} subroutines to break.`, [
      CR.encounterBreakPaw,
    ]);
  }
  const subs = ice.subroutines ?? [];
  for (const subIndex of uniq) {
    if (subIndex < 0 || subIndex >= subs.length) {
      return fail("Invalid subroutine index.", [CR.encounterSubResolve]);
    }
    if (subroutineBrokenByRunner(run.encounter, subIndex)) {
      return fail("Subroutine already broken.", [CR.fullyBreak]);
    }
    if (
      subs[subIndex].requireLostClickToBreakThisRun &&
      !run.lostClickToBreakThisRun
    ) {
      return fail(
        "This subroutine cannot be broken unless the Runner has spent [click] to break a subroutine on a bioroid this run.",
        [CR.encounterBreakPaw],
      );
    }
  }
  if (state.runner.clicks < maxSubs) {
    return fail("Insufficient clicks to break bioroid subroutines.", [
      CR.spendClicks,
      CR.encounterBreakPaw,
    ]);
  }
  withCostCheckpoint(state, "break_bioroid_subroutines", () => {
    state.runner.clicks -= maxSubs;
    noteRunnerClickDuringRun(state);
  });
  for (const subIndex of uniq) {
    markSubroutineBrokenByRunner(run.encounter, subIndex);
  }
  noteSubroutineBrokenOnApIce(state, run.encounter.iceId);
  run.lostClickToBreakThisRun = true;
  log(
    state,
    `Runner spends [click]×${maxSubs} to break ${uniq.length} subroutine(s) on bioroid ${ice.title} (CR ${CR.encounterBreakPaw.number}, ${CR.spendClicks.number}).`,
  );
  if (ice.bioroidBreakGivesCorpAllottedClickNextTurn) {
    state.corpAllottedClicksDeltaNextTurn =
      (state.corpAllottedClicksDeltaNextTurn ?? 0) + 1;
    log(
      state,
      `${ice.title} — Corp allotted clicks next turn +1 → pending ${state.corpAllottedClicksDeltaNextTurn} (CR ${CR.corpAllottedClicks.number}).`,
    );
  }
  if (allSubroutinesBrokenByRunner(run.encounter)) {
    run.encounter.fullyBrokenByRunner = true;
    noteVacuousFullBreak(state);
  }
  maybeFireOnHostFullyBrokenThisEncounter(state);
  if (state.pendingChoice) return ok(state);
  if (maybeFireFluxFirstBreakCharge(state) && state.pendingChoice) {
    return ok(state);
  }
  fireAfterBreakSubroutineHooks(state, null);
  if (state.pendingChoice) return ok(state);
  nestPriorityAfterAbility(state, "break_bioroid_subroutines");
  return ok(state);
}
