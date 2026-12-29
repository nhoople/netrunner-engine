/**
 * When more than one replacement would change the breach, the Runner chooses
 * which applies first. A later replacement applies only if a breach is still
 * expected (CR 9.9.11a).
 */
import { gainCredits } from "../state/keywordsAndCredits/gainCredits.js";
import { log } from "../state/setupAndEnd/createGame.js";
import type { Effect } from "../effects/ir/effect.js";
import type { GameState } from "../state/types/game.js";
import { CR } from "./labels.js";
import { openPendingChoose } from "../state/triggers/pendingChoice.js";
import { breachAlreadyReplaced } from "../state/access/breachAlreadyReplaced.js";
import type { Primitive } from "../effects/ir/primitive.js";

export type BreachReplacementMode =
  | "security_testing"
  | "run_event"
  | "showing_off_first"
  | "security_testing_first"
  | "patron";

function securityTestingId(state: GameState): string | null {
  const serverId = state.run?.attackedServerId;
  if (!serverId) return null;
  for (const id of state.runner.installed) {
    const card = state.cards[id];
    if (card?.securityTesting && card.namedServerId === serverId) return id;
  }
  return null;
}

/**
 * The "if successful" effects that give the Runner an effect they may carry
 * out instead of breaching (CR 6.7.4c): Account Siphon, Retrieval Run,
 * Wanton Destruction and the rest. Each decides when the breach would begin.
 */
const OPTIONAL_BREACH_INSTEAD_KINDS: ReadonlySet<Primitive["kind"]> = new Set([
  "may_breach_instead_account_siphon",
  "may_breach_instead_code_siphon",
  "may_breach_instead_diversion_funds_ka",
  "may_breach_instead_expert_schedule_analyzer",
  "may_breach_instead_exploratory_romp",
  "may_breach_instead_indexing",
  "may_breach_instead_vamp",
  "may_install_heap_program_instead_of_breach",
  "breach_instead_wanton_destruction",
]);

/** The run's own "if successful" effect may replace the breach (CR 6.7.4c). */
export function runEventReplacesBreach(state: GameState): boolean {
  const effect = state.run?.onSuccessfulRunEffect;
  return (
    effect?.op === "do" && OPTIONAL_BREACH_INSTEAD_KINDS.has(effect.action.kind)
  );
}

/**
 * An optional "instead of breaching" effect resolving in the success window
 * waits: the Runner decides at the time the breach would begin, after the
 * window's other abilities (CR 6.7.4c, 6.9.5b). Returns true when it was
 * set aside; `run.success` comes back to it (decideBreachInsteadNow).
 */
export function deferBreachInsteadDecision(
  state: GameState,
  sourceId: string,
  action: Primitive,
): boolean {
  const run = state.run;
  if (!run || run.breachInsteadDecidingNow) return false;
  run.breachInsteadDecisionFrom = sourceId;
  run.breachInsteadDecisionAction = action;
  log(
    state,
    `${state.cards[sourceId]?.title ?? "The run"} — the Runner decides when the breach would begin (CR ${CR.ifSuccessfulOptionalInstead.number}).`,
  );
  return true;
}

function showingOffReplacesBreach(state: GameState): boolean {
  return Boolean(
    state.run?.accessFromBottomOfRd && state.run.attackedServerId === "rd",
  );
}

export function hasCompetingBreachReplacement(state: GameState): boolean {
  if (!securityTestingId(state)) return false;
  return runEventReplacesBreach(state) || showingOffReplacesBreach(state);
}

function applySecurityTesting(state: GameState): void {
  const id = securityTestingId(state);
  const run = state.run;
  if (!id || !run) return;
  const card = state.cards[id]!;
  // "The first time each turn": used whether or not a breach is left to
  // replace (CR 9.9.11a).
  if (breachAlreadyReplaced(state, id)) {
    card.namedServerId = undefined;
    return;
  }
  gainCredits(state, "runner", 2, id);
  run.skipBreach = true;
  run.accessFromBottomOfRd = false;
  card.namedServerId = undefined;
  log(
    state,
    `${card.title} — gain 2¢ instead of breaching ${run.attackedServerId}.`,
  );
}

/**
 * Patron: "the first time each turn you make a successful run on the chosen
 * server, instead of breaching it, draw 2 cards." Replaces the breach and
 * returns how many cards to draw, or null when the breach was already
 * replaced and there is nothing left to replace (CR 9.9.11a).
 */
export function applyPatron(state: GameState, sourceId: string): number | null {
  const run = state.run;
  const card = state.cards[sourceId];
  const drawN = card?.patronChooseServerDrawInsteadOfBreach;
  if (!run || !card || typeof drawN !== "number") return null;
  if (card.namedServerId !== run.attackedServerId) return null;
  card.namedServerId = undefined;
  if (breachAlreadyReplaced(state, sourceId)) return null;
  run.skipBreach = true;
  log(
    state,
    `${card.title} — draw ${drawN} instead of breaching ${run.attackedServerId}.`,
  );
  return drawN;
}

export function skipSecurityTesting(state: GameState): void {
  const id = securityTestingId(state);
  if (!id) return;
  const card = state.cards[id]!;
  card.namedServerId = undefined;
  log(
    state,
    `${card.title}'s replacement has nothing to replace and does not apply (CR ${CR.replacementMustReplace.number}).`,
  );
}

export function openBreachReplacementChoice(state: GameState): void {
  const run = state.run;
  const stId = securityTestingId(state);
  if (!run || !stId) return;
  const runEvent = runEventReplacesBreach(state);
  const runEventTitle =
    state.cards[run.runSourceId ?? ""]?.title ?? "the run's effect";
  const showingOff = showingOffReplacesBreach(state);
  const options: Array<{ id: string; label: string; effect: Effect }> = [];
  if (runEvent) {
    options.push(
      {
        id: "replacement:security-testing",
        label: "Apply Security Testing",
        effect: {
          op: "do",
          action: {
            kind: "resolve_breach_replacement",
            mode: "security_testing",
          },
        },
      },
      {
        id: "replacement:run-event",
        label: `Apply ${runEventTitle}`,
        effect: {
          op: "do",
          action: {
            kind: "resolve_breach_replacement",
            mode: "run_event",
          },
        },
      },
    );
  }
  if (showingOff) {
    options.push(
      {
        id: "replacement:security-testing-first",
        label: "Apply Security Testing first",
        effect: {
          op: "do",
          action: {
            kind: "resolve_breach_replacement",
            mode: "security_testing_first",
          },
        },
      },
      {
        id: "replacement:showing-off-first",
        label: "Apply Showing Off first",
        effect: {
          op: "do",
          action: {
            kind: "resolve_breach_replacement",
            mode: "showing_off_first",
          },
        },
      },
    );
  }
  if (options.length < 2) return;
  run.deferBreachReplacement = false;
  openPendingChoose(state, {
    sourceId: stId,
    chooser: "runner",
    options,
  });
  log(
    state,
    `Choose which replacement applies to the breach (CR ${CR.replacementMustReplace.number}).`,
  );
}

export function resolveBreachReplacement(
  state: GameState,
  mode: BreachReplacementMode,
): void {
  const run = state.run;
  if (run) run.deferBreachReplacement = false;
  if (mode === "security_testing" || mode === "security_testing_first") {
    applySecurityTesting(state);
    if (mode === "security_testing_first") {
      log(
        state,
        `Showing Off's replacement has nothing to replace and does not apply (CR ${CR.replacementMustReplace.number}).`,
      );
    }
    return;
  }
  if (mode === "showing_off_first") {
    log(
      state,
      `Showing Off replaces the breach, and breaching R&D is still expected (CR ${CR.replacementMustReplace.number}).`,
    );
    applySecurityTesting(state);
    log(
      state,
      `Security Testing replaces that breach (CR ${CR.replacementMustReplace.number}).`,
    );
    return;
  }
  skipSecurityTesting(state);
}
