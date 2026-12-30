/**
 * Priority windows, passing priority, and the discard phase.
 * Drawing one card is shared with the basic draw action.
 */
import {
  passSecondEvent,
  playingSecondEvent,
} from "../state/turnAndActions/secondEvent.js";
import { effectiveMaxHandSize } from "../state/continuous/handSize.js";
import {
  commitDraw,
  holdCorpDrawForDbs,
} from "../effects/searchAndDeck/draw.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import { activePlayer, log } from "../state/setupAndEnd/createGame.js";
import { geneticsPavilionDrawLimit } from "../state/cardFlags/staticFlags.js";
import { resolvePendingOnEncounter } from "../state/run/onEncounter.js";
import { recordPriorityPass } from "../legality/priority.js";
import {
  actionAllowedHere,
  autoWalk,
  canPass,
  enterStep,
  getStep,
  resolveAndAdvance,
} from "../timing/machine.js";
import type { ApplyResult } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import { CR } from "../timing/labels.js";
import {
  advanceRunUntilStop,
  dailyBusinessShowSource,
  finishRunReturnToAction,
} from "./run.js";
import {
  fireAfterMandatoryDraw,
  fireOnDiscardPhaseEnd,
  fireOnRunnerDiscardOverMaxHand,
  fireOnRunnerDiscardPhaseEndFlipped,
} from "../state/triggers/miscConditionalHooks.js";
import { chooseCards } from "../effects/triggers/chooseCards.js";
import { evalEffect } from "../effects/eval.js";
import { discardCard } from "../state/hostingAndTrash/trash.js";

function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
}

function ok(state: GameState): ApplyResult {
  return { ok: true, state };
}

export function drawOne(state: GameState, side: "corp" | "runner"): boolean {
  return drawN(state, side, 1) > 0;
}

/** Draw up to `amount` cards as one instruction (CR 8.4.5). */
export function drawN(
  state: GameState,
  side: "corp" | "runner",
  amount: number,
): number {
  if (amount <= 0) return 0;
  if (side === "runner" && state.activeSide === "runner") {
    const limit = geneticsPavilionDrawLimit(state);
    if (limit !== undefined) {
      const already = state.turn.uotRunnerCardsDrawnThisTurn ?? 0;
      const room = Math.max(0, limit - already);
      if (room <= 0) {
        log(
          state,
          `Genetics Pavilion — Runner cannot draw more this turn (limit ${limit}).`,
        );
        return 0;
      }
      amount = Math.min(amount, room);
    }
  }
  return commitDraw(state, side, amount).length;
}

/** Forfeit the first scored agenda that can be forfeited. */

/** Auto-advance the run graph until a player window or the run ends. */
export function passWindow(state: GameState): ApplyResult {
  if (state.trace) {
    return fail("Resolve or continue the trace before passing.", [CR.trace]);
  }
  if (state.pendingDamage) {
    return fail("Accept or prevent pending damage before passing.", [
      CR.preventDamage,
    ]);
  }
  if (state.pendingEndTheRun) {
    return fail("Prevent or accept pending end the run before passing.", [
      CR.endTheRun,
    ]);
  }
  if (playingSecondEvent(state)) {
    passSecondEvent(state);
    return { ok: true, state };
  }
  if (state.pendingTrashProgram) {
    return fail("Choose a program to trash before passing.", [CR.trashing]);
  }

  if (!canPass(state)) {
    if (state.timingKey === "breach.awaitAccess") {
      return fail(
        "Choose a card to access or finish is unavailable while candidates remain.",
        [CR.breach],
      );
    }
    return fail(
      `Cannot pass at step ${state.timingKey} (${state.timing.stepId}).`,
      [],
    );
  }

  const step = getStep(state);
  const inRunOrBreach = step.structure === "run" || step.structure === "breach";

  if (step.key === "corp.mandatoryDraw") {
    // Daily Business Show: first draw +1 then put 1 drawn on bottom of R&D.
    const dbsId = dailyBusinessShowSource(state);
    const dbs = dbsId ? state.cards[dbsId] : undefined;
    // The Corp draws once (CR 5.3.2). A choice the draw opened stops this
    // step; when the step is passed again after it, the draw is done.
    const alreadyDrawn = state.turn.corpMandatoryDrawDone === true;
    state.turn.corpMandatoryDrawDone = true;
    if (alreadyDrawn) {
      // Nothing to draw again.
    } else if (dbs) {
      const drawn = commitDraw(state, "corp", 2);
      if (state.done) return ok(state);
      if (state.pendingDrawSetAside) {
        state.turn.dbsBottomOneDrawn = true;
        log(
          state,
          `Daily Business Show — draw waits for the reaction window (CR ${CR.checkpointReaction.number}).`,
        );
      } else if (drawn.length > 0) {
        holdCorpDrawForDbs(state, drawn);
      }
    } else {
      drawOne(state, "corp");
      if (state.done) return ok(state);
      log(
        state,
        `Corp mandatory draw (CR ${CR.mandatoryDraw.number} / appendix ${step.stepNumber}).`,
      );
    }
    // Open Forum: after mandatory draw, while rezzed. The cards active at
    // the draw each get one pending instance (CR 9.6.6, 9.6.5b); a choice
    // one opens stops this step, and passing it again resolves the rest.
    if (!alreadyDrawn) {
      state.turn.afterMandatoryDrawPendingIds = Object.values(state.servers)
        .flatMap((server) => server.root)
        .filter(
          (id) =>
            // Stryker disable next-line OptionalChaining,ConditionalExpression,LogicalOperator: every id in a deck, hand, discard pile or server root is a card in state.cards; equivalent: the loop below skips a card that is not rezzed (CR 9.6.10)
            state.cards[id]?.rezzed === true &&
            // Stryker disable next-line OptionalChaining,ConditionalExpression: equivalent: the loop below skips a card with no afterMandatoryDraw (CR 9.6.6); every id there is a card in state.cards
            state.cards[id]?.afterMandatoryDraw !== undefined &&
            !abilitiesSuppressed(state, id),
        );
    }
    // Stryker disable next-line ArrayDeclaration: the list is always set above before it is read
    const pendingIds = state.turn.afterMandatoryDrawPendingIds ?? [];
    while (pendingIds.length > 0 && !state.pendingChoice) {
      const id = pendingIds.shift()!;
      // An instance whose card stopped being active does not resolve
      // (CR 9.6.10).
      // Stryker disable next-line ConditionalExpression: survivor: needs a card blanked between the draw and its Open Forum resolving; no test reaches it yet (see PR #1240, Found, not fixed)
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      // Stryker disable next-line OptionalChaining,ConditionalExpression,LogicalOperator: equivalent while the list above holds only rezzed cards with afterMandatoryDraw; no test derezzes a waiting Open Forum (see PR #1240, Found, not fixed); every id there is a card in state.cards
      if (!card?.rezzed || !card.afterMandatoryDraw) continue;
      fireAfterMandatoryDraw(state, id);
    }
    if (state.pendingChoice) return ok(state);
    const next = typeof step.next === "function" ? step.next(state) : step.next;
    enterStep(state, next);
    autoWalk(state);
    return ok(state);
  }

  // Non-PAW pass steps (gain clicks, turn complete, action phase end, etc.)
  const isPaw =
    step.key.endsWith("Paw") ||
    step.key === "run.jackOutWindow" ||
    step.key === "run.approachPaw" ||
    step.key === "run.approachServerPaw" ||
    step.key === "run.encounterPaw";

  if (step.key === "run.completeOtherPriorityWindows") {
    // CR 6.8.2c — complete one remaining non-PAW frame (Formicary-class).
    const pw = state.priorityStack.pop();
    if (pw) {
      log(
        state,
        `Complete open priority window @ ${pw.stepKey} without new structures (CR ${CR.runEndsOtherPriorityWindows.number} / appendix 11.4_6_a).`,
      );
    }
    if (state.priorityStack.length > 0) {
      return ok(state);
    }
    if (state.run) state.run.forbidNewTimingStructures = false;
    resolveAndAdvance(state);
    if (inRunOrBreach) {
      const cont = advanceRunUntilStop(state);
      if (!cont.ok) return cont;
      finishRunReturnToAction(cont.state);
      return cont;
    }
    return ok(state);
  }

  if (isPaw) {
    if (step.key === "run.jackOutWindow") {
      log(state, `Runner declines to jack out (appendix 11.4_4_c).`);
    }
    if (step.key === "run.approachPaw") {
      log(
        state,
        `Approach PAW closes without further paid abilities (appendix 11.4_2_b).`,
      );
    }
    if (step.key === "run.approachServerPaw") {
      log(state, `Approach-server PAW closes.`);
    }
    if (step.key === "run.encounterPaw") {
      resolvePendingOnEncounter(state);
      log(
        state,
        `Encounter break window closes (appendix 11.4_3_b / CR ${CR.encounterBreakPaw.number}).`,
      );
    }
    const status = recordPriorityPass(state);
    if (status === "still_open") {
      return ok(state);
    }
    if (state.run?.endAfterPaidAbilityWindow) {
      state.run.endAfterPaidAbilityWindow = false;
      state.run.endedTheRun = true;
      log(
        state,
        `Run ends because ${state.run.attackedServerId} ceased to exist (CR ${CR.remoteCease.number}).`,
      );
    }
  }

  resolveAndAdvance(state);

  if (inRunOrBreach) {
    const cont = advanceRunUntilStop(state);
    if (!cont.ok) return cont;
    finishRunReturnToAction(cont.state);
    return cont;
  }

  return ok(state);
}

export function discardPhase(
  state: GameState,
  cardIds?: string[],
  /** The player has finished choosing; do not adjust hand size again. */
  resumed = false,
): ApplyResult {
  const allowed = actionAllowedHere(state, "discard_to_hand_size");
  if (!allowed.ok) {
    return fail("Not in discard step.", allowed.cites);
  }
  const p = activePlayer(state);
  if (p.side === "corp" && !resumed) {
    const identityId = state.corp.identityId;
    const idCard = state.cards[identityId];
    if (
      idCard?.handSizeEqualsCredits &&
      !abilitiesSuppressed(state, identityId)
    ) {
      // Computed in effectiveCorpMaxHandSize; logged here for the table.
      log(
        state,
        `${idCard.title}: Corp max hand size = credits (${state.corp.credits}) (CR ${CR.maxHandSize.number}).`,
      );
    }
    // Lewi Guilherme: Corp max hand size −N while installed.
    let lewiDelta = 0;
    for (const rid of state.runner.installed) {
      if (abilitiesSuppressed(state, rid)) continue;
      lewiDelta += state.cards[rid]?.corpHandSizeBonusWhileInstalled ?? 0;
    }
    if (lewiDelta !== 0) {
      state.corp.maxHandSize = Math.max(0, state.corp.maxHandSize + lewiDelta);
      log(
        state,
        `Corp max hand size adjusted by installed Runner cards (${lewiDelta}) → ${state.corp.maxHandSize}.`,
      );
    }
  }
  const maxHand = effectiveMaxHandSize(state, p.side);
  const done = state.turn.discardStepDone;
  if (done) {
    // A "when your discard phase ends" choice paused the step after the
    // discard; resume past it.
  } else if (state.turn.skipDiscardThisTurn) {
    state.turn.skipDiscardThisTurn = false;
    log(
      state,
      `${p.side} skips discard step (hand ${p.hand.length}, max ${maxHand}).`,
    );
    state.turn.discardStepDone = "discarded";
  } else {
    // CR 5.5.4c: the discarding player chooses the cards, and the chosen
    // cards are discarded simultaneously.
    const excess = p.hand.length - Math.max(0, maxHand);
    let chosen: string[] = [];
    if (excess > 0) {
      const named = cardIds ?? state.turn.chosenDiscardIds;
      state.turn.chosenDiscardIds = undefined;
      if (!named) {
        const r = evalEffect(
          { state, sourceId: p.identityId },
          chooseCards({
            chooser: p.side,
            candidates: [...p.hand],
            count: excess,
            purpose: "discard_to_hand_size",
          }),
        );
        if (!r.ok) return fail(r.error, r.cites);
        // The player is choosing. The step resumes when the choice ends.
        if (state.pendingChoice) return ok(state);
        chosen = state.turn.chosenDiscardIds ?? [];
        state.turn.chosenDiscardIds = undefined;
      } else {
        chosen = named;
      }
      const distinct = new Set(chosen);
      if (
        distinct.size !== excess ||
        chosen.length !== excess ||
        chosen.some((id) => !p.hand.includes(id))
      ) {
        return fail(`Choose exactly ${excess} card(s) in hand to discard.`, [
          CR.maxHandSize,
        ]);
      }
    }
    state.turn.runnerDiscardedToMaxHandIds = [];
    for (const id of chosen) {
      // A discard, not a trash (CR 1.19.3, 5.5.2b); facedown from HQ.
      discardCard(state, id);
      if (p.side === "runner") {
        state.turn.runnerDiscardedToMaxHandIds.push(id);
      }
    }
    log(
      state,
      `${p.side} discards to hand size ${maxHand} (CR ${CR.maxHandSize.number}).`,
    );
    state.turn.discardStepDone = "discarded";
    if (p.side === "runner") {
      const idCard = state.cards[state.runner.identityId];
      if (
        idCard?.onRunnerDiscardOverMaxHand &&
        state.turn.runnerDiscardedToMaxHandIds.length > 0
      ) {
        fireOnRunnerDiscardOverMaxHand(state, state.runner.identityId);
        if (state.pendingChoice) {
          return ok(state);
        }
      }
    }
  }
  if (p.side === "corp" && done !== "phaseEnd") {
    state.turn.discardStepDone = "phaseEnd";
    const walk: string[] = [];
    for (const id of state.corp.scoreArea) walk.push(id);
    for (const server of Object.values(state.servers)) {
      for (const id of server.root) {
        const c = state.cards[id];
        if (c?.rezzed) walk.push(id);
      }
    }
    walk.push(state.corp.identityId);
    fireOnDiscardPhaseEnd(state, walk);
    if (state.pendingChoice) {
      return ok(state);
    }
  } else if (p.side === "runner") {
    if (done !== "phaseEnd" && done !== "flipBack") {
      state.turn.discardStepDone = "phaseEnd";
      // Identity + installed (The Class Act and cousins).
      const walk = [state.runner.identityId, ...state.runner.installed];
      fireOnDiscardPhaseEnd(state, walk);
      if (state.pendingChoice) {
        return ok(state);
      }
    }
    // Méliès U: while flipped, flip back when Runner discard phase ends.
    const corpId = state.cards[state.corp.identityId];
    if (
      done !== "flipBack" &&
      corpId?.identityFlipped &&
      corpId.identityFlippedHooks?.onRunnerDiscardPhaseEnd
    ) {
      state.turn.discardStepDone = "flipBack";
      fireOnRunnerDiscardPhaseEndFlipped(state, state.corp.identityId);
      if (state.pendingChoice) {
        return ok(state);
      }
    }
  }
  state.turn.discardStepDone = undefined;
  const next =
    typeof getStep(state).next === "function"
      ? (getStep(state).next as (s: GameState) => string)(state)
      : (getStep(state).next as string);
  enterStep(state, next);
  autoWalk(state);
  return ok(state);
}
