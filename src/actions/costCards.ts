/**
 * Cards a cost has its payer pick.
 *
 * CR 1.16.1: a cost can be any card a player must spend. When more than one
 * set of cards would pay it, the payer says which. The action waits as a
 * pending cost until the picks are in, and nothing is paid before then.
 */
import { revealedBids } from "../state/turnAndActions/psi.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import {
  costCardNeed,
  installedTrashCostCandidates,
  type CostCardNeed,
} from "../state/keywordsAndCredits/costs.js";
import { cloneState, log } from "../state/setupAndEnd/createGame.js";
import type { CreditQuestion } from "../state/keywordsAndCredits/creditChoice.js";
import { openPendingChoose } from "../state/triggers/pendingChoice.js";
import { agendaPointsFor } from "../state/turnAndActions/scoring.js";
import { runnerAbilityCarrierIds } from "../state/setupAndEnd/additionalIdentities.js";
import type { Effect } from "../effects/ir/effect.js";
import { forfeitableAgendas } from "../state/keywordsAndCredits/payability.js";
import type { Action, InstallDestination } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { PendingCost } from "../state/types/pendingChoices.js";
import type { RuleCite } from "../state/types/restrictions.js";
import { CR } from "../timing/labels.js";
import { paidAbilityCostAndPayer } from "./paidAbility.js";
import { derezCostTargets } from "../state/rez/rez.js";
import { pickMayStop } from "../effects/triggers/chooseCards.js";
import {
  runnerInstallRefusal,
  runnerInstallTrashSet,
  type RunnerInstallOptions,
} from "../state/install/installRunner.js";
import { patchworkDiscountSource } from "./play.js";

const NO_EFFECT = {
  op: "do" as const,
  action: { kind: "gain_credits" as const, side: "corp" as const, amount: 0 },
};

/** Which additional HQ cost a basic trash of this resource carries, if any. */
function basicTrashResourceHqCost(
  state: GameState,
  targetId: string,
): { label: string } | null {
  const target = state.cards[targetId];
  if (!target) return null;
  const threat = Math.max(
    agendaPointsFor(state, "corp"),
    agendaPointsFor(state, "runner"),
  );
  const threatCost = target.threatBasicTrashAdditionalCostTrashHq;
  if (typeof threatCost === "number" && threat >= threatCost) {
    return { label: `Threat ${threatCost}` };
  }
  const connection = runnerAbilityCarrierIds(state).some((cid) => {
    if (abilitiesSuppressed(state, cid)) return false;
    return (
      Boolean(state.cards[cid]?.connectionBasicTrashAdditionalCostTrashHq) &&
      (target.subtypes ?? []).includes("connection")
    );
  });
  return connection ? { label: "Sebastião" } : null;
}

/** The Runner card whose ability trashes an accessed card for grip cards. */
function accessTrashFromGripSource(state: GameState) {
  if (!state.run) return undefined;
  const ids: string[] = [...state.runner.installed];
  if (state.run.runSourceId) ids.push(state.run.runSourceId);
  return ids
    .map((id) => state.cards[id])
    .find((c) => {
      if (!c || abilitiesSuppressed(state, c.id)) return false;
      const spec = c.accessTrashFromGrip;
      if (!spec) return false;
      if (spec.oncePerTurn && state.turn.carnivoreAccessTrashUsed) return false;
      return state.runner.hand.length >= spec.gripCards;
    });
}

/** How many grip cards an additional cost to play trashes (Moshing). */
function gripCardsTrashedToPlay(effect: Effect | undefined): number {
  if (!effect) return 0;
  if (effect.op === "do") {
    return effect.action.kind === "trash_n_from_grip"
      ? (effect.action.amount ?? 0)
      : 0;
  }
  if (effect.op === "seq") {
    return effect.effects.reduce(
      (sum, e) => sum + gripCardsTrashedToPlay(e),
      0,
    );
  }
  return 0;
}

/** The cards the additional cost to play `cardId` has its player pick. */
function playCostCardNeed(
  state: GameState,
  cardId: string,
): CostCardNeed | null {
  const card = state.cards[cardId];
  if (!card) return null;
  const cost = card.playAdditionalCost;
  const installed =
    cost?.op === "do" ? installedTrashCostCandidates(state, cost.action) : null;
  if (installed) {
    return {
      payer: card.side,
      candidates: installed,
      count: 1,
      what: "trash as an additional cost",
      hidden: false,
      sourceId: cardId,
    };
  }
  const count = gripCardsTrashedToPlay(cost);
  if (count <= 0) return null;
  return {
    payer: "runner",
    candidates: state.runner.hand.filter((id) => id !== cardId),
    count,
    what: "trash from the grip as an additional cost",
    hidden: true,
    sourceId: cardId,
  };
}

/** The card an option's effect plays, when all its costs are paid. */
function cardPlayedPayingCosts(effect: Effect): string | undefined {
  if (effect.op !== "do") return undefined;
  const { action } = effect;
  // Stryker disable ConditionalExpression: equivalent: each case falls through to one that returns the same, and the default to the end, which returns nothing
  switch (action.kind) {
    case "play_hq_operation_paying_costs":
    case "play_heap_event_card":
    case "play_hq_operation_card":
      return action.cardId;
    // Stryker disable next-line StringLiteral: equivalent in the pinned pool: no transaction operation has an additional cost paid with cards
    case "play_archives_transaction_then_rfg":
      return action.cardId;
    // Stryker disable next-line StringLiteral: equivalent in the pinned pool: no current has an additional cost paid with cards
    case "play_current_card":
      return action.cardId;
    default:
      return undefined;
  }
}
// Stryker restore ConditionalExpression

/**
 * An option that plays a card by an ability: its additional cost is part of
 * that play's cost, so its player picks the cards as the option is taken
 * (CR 1.16.4a, 1.16.10b).
 */
function abilityPlayCostCardNeed(
  state: GameState,
  optionId: string,
): CostCardNeed | null {
  const option = state.pendingChoice?.options.find((o) => o.id === optionId);
  if (!option) return null;
  const cardId = optionId.startsWith("subcontract-play:")
    ? optionId.slice("subcontract-play:".length)
    : cardPlayedPayingCosts(option.effect);
  return cardId ? playedCardCostNeed(state, cardId) : null;
}

/** The cards that pay for playing `cardId`, a forfeited agenda included. */
export function playedCardCostNeed(
  state: GameState,
  cardId: string,
): CostCardNeed | null {
  const card = state.cards[cardId]!;
  if (card.playAdditionalCostForfeitAgenda) {
    return {
      payer: card.side,
      candidates: forfeitableAgendas(state, card.side),
      count: 1,
      what: "forfeit as an additional cost",
      hidden: false,
      sourceId: cardId,
    };
  }
  return playCostCardNeed(state, cardId);
}

/** The cards this action's cost has its payer pick, if any. */
export function costCardNeedForAction(
  state: GameState,
  action: Action,
): CostCardNeed | null {
  switch (action.type) {
    case "use_paid_ability": {
      const found = paidAbilityCostAndPayer(
        state,
        action.cardId,
        action.abilityId,
      );
      if (!found) return null;
      return costCardNeed(state, found.payer, found.cost, found.card);
    }
    case "play_operation":
    case "play_event":
      return playCostCardNeed(state, action.cardId);
    case "choose_option":
      return abilityPlayCostCardNeed(state, action.optionId);
    case "rez_ice":
    case "rez_asset": {
      const card = state.cards[action.cardId];
      if (!card || card.rezzed) return null;
      if (card.rezAdditionalCostForfeitAgenda) {
        return {
          payer: "corp",
          candidates: state.corp.scoreArea.filter(
            (id) => !state.cards[id]?.cannotForfeit,
          ),
          count: 1,
          what: "forfeit as an additional cost",
          hidden: false,
          sourceId: action.cardId,
        };
      }
      if (action.type === "rez_ice" && card.rezAdditionalCostDerezSubtype) {
        return {
          payer: "corp",
          candidates: derezCostTargets(state, action.cardId),
          count: 1,
          what: "derez as an additional cost",
          hidden: false,
          sourceId: action.cardId,
        };
      }
      return null;
    }
    case "basic_trash_resource": {
      if (!basicTrashResourceHqCost(state, action.cardId)) return null;
      return {
        payer: "corp",
        candidates: [...state.corp.hand],
        count: 1,
        what: "trash from HQ as an additional cost",
        hidden: true,
        sourceId: action.cardId,
      };
    }
    case "access_trash_from_grip": {
      const source = accessTrashFromGripSource(state);
      if (!source) return null;
      return {
        payer: "runner",
        candidates: [...state.runner.hand],
        count: source.accessTrashFromGrip!.gripCards,
        what: "trash from the grip as a cost",
        hidden: true,
        sourceId: source.id,
      };
    }
    default:
      return null;
  }
}

/**
 * True when the payer has a decision to make: more candidates than the cost
 * takes, and the candidates are not all copies of one card in a hand.
 */
export function costHasChoice(state: GameState, need: CostCardNeed): boolean {
  if (need.candidates.length <= need.count) return false;
  if (!need.hidden) return true;
  const first = state.cards[need.candidates[0]!]?.defId;
  return need.candidates.some((id) => state.cards[id]?.defId !== first);
}

/** Check picks a host sent with the action. */
export function validateCostCards(
  need: CostCardNeed | null,
  ids: readonly string[],
): { ok: true } | { ok: false; error: string; cites: RuleCite[] } {
  if (!need) {
    return {
      ok: false,
      error: "This cost takes no chosen cards.",
      cites: [CR.cost],
    };
  }
  const want = Math.min(need.count, need.candidates.length);
  if (new Set(ids).size !== ids.length || ids.length !== want) {
    return {
      ok: false,
      error: `Choose exactly ${want} card(s) to ${need.what}.`,
      cites: [CR.cost],
    };
  }
  if (ids.some((id) => !need.candidates.includes(id))) {
    return {
      ok: false,
      error: `That card cannot be chosen to ${need.what}.`,
      cites: [CR.cost],
    };
  }
  return { ok: true };
}

/** The Runner install a trash-first pick is for, or null. */
function runnerInstallOf(pending: PendingCost): {
  cardId: string;
  destination: InstallDestination;
  options: RunnerInstallOptions;
} | null {
  const action = pending.action;
  if (!pending.runnerInstall || action.type !== "basic_install") return null;
  return {
    cardId: action.cardId,
    destination: action.destination,
    options: {},
  };
}

/** The install cost Patchwork takes off a held Runner install. */
function withPatchwork(
  state: GameState,
  pending: PendingCost,
  options: RunnerInstallOptions,
): RunnerInstallOptions {
  const action = pending.action;
  if (action.type !== "basic_install" || !action.trashGripForDiscountCardId) {
    return options;
  }
  const amount = patchworkDiscountSource(state)?.amount ?? 0;
  return amount > 0 ? { ...options, costMode: { discount: amount } } : options;
}

/**
 * Whether the payer may stop picking now: the cards an install trashes
 * anyway are picked (CR 8.5.6a), and a Runner installing a program can
 * install it with the programs picked trashed (CR 3.9.3b, 8.5.6c).
 */
function mayStop(state: GameState, pending: PendingCost): boolean {
  if (!pickMayStop(state, pending.picked, pending.mustPick)) return false;
  const install = runnerInstallOf(pending);
  if (!install) return true;
  return !runnerInstallRefusal(state, install.cardId, install.destination, {
    ...withPatchwork(state, pending, install.options),
    trashFirstIds: pending.picked,
  });
}

/**
 * Whether `id` may be picked: for a Runner install, some choice that
 * includes it lets the install go ahead (CR 8.5.6c).
 */
function mayPick(state: GameState, pending: PendingCost, id: string): boolean {
  const install = runnerInstallOf(pending);
  if (!install) return true;
  return (
    runnerInstallTrashSet(
      state,
      install.cardId,
      install.destination,
      [...pending.picked, id],
      withPatchwork(state, pending, install.options),
    ) !== null
  );
}

function offer(state: GameState): void {
  const pending = state.pendingCost!;
  if (pending.xValues) {
    state.pendingChoice = null;
    openPendingChoose(state, {
      sourceId: pending.sourceId,
      chooser: pending.payer,
      options: pending.xValues.map((x, i) => ({
        id: `cost-x:${x}`,
        label: [`X = ${x}: pay ${x}[credit]`, pending.xNotes?.[i]]
          .filter(Boolean)
          .join(", "),
        effect: NO_EFFECT,
      })),
      prompt: `Choose X, paid with the rest of the cost.`,
    });
    return;
  }
  const left = pending.candidates.filter(
    (id) => !pending.picked.includes(id) && mayPick(state, pending, id),
  );
  const options = left.map((id) => ({
    id: `cost-card:${id}`,
    label: state.cards[id]?.title ?? id,
    effect: NO_EFFECT,
  }));
  if (pending.anyNumber && mayStop(state, pending)) {
    options.push({
      id: "cost-card-done",
      label: pending.picked.length === 0 ? "None" : "Done",
      effect: NO_EFFECT,
    });
  }
  // This picker owns the window: a pick is taken by takeCostPick, not
  // chooseOption, so the previous pick's window is still open here.
  state.pendingChoice = null;
  openPendingChoose(state, {
    sourceId: pending.sourceId,
    chooser: pending.payer,
    options,
    prompt: pending.anyNumber
      ? `Choose a card to ${pending.what}, or stop (${pending.picked.length} chosen).`
      : `Choose a card to ${pending.what} (${pending.picked.length + 1} of ${pending.count}).`,
    hiddenFromOpponent: pending.hidden,
    ...(pending.optionCountHidden ? { optionCountHidden: true } : {}),
  });
}

/**
 * Hold a Corp install and ask which cards already in the destination are
 * trashed first (CR 8.5.6a, 8.5.6b). `mustPick`: cards the install trashes
 * anyway, which the Corp picks itself before it may stop; `optionCountHidden`:
 * the card is hidden, so the Runner sees one hidden option (CR 10.2.2a).
 * The candidates come from `installTrashPick`.
 */
export function openInstallTrashChoice(
  state: GameState,
  action: Action,
  candidates: readonly string[],
  hide: {
    mustPick?: readonly string[];
    optionCountHidden?: boolean;
    runnerInstall?: boolean;
  } = {},
): void {
  const cardId = (action as { cardId: string }).cardId;
  const payer = state.cards[cardId]?.side ?? "corp";
  state.pendingCost = {
    action: structuredClone(action),
    payer,
    candidates: [...candidates],
    count: candidates.length,
    picked: [],
    what: "trash before installing",
    hidden: false,
    sourceId: cardId,
    anyNumber: true,
    into: "trashFirstIds",
    ...(hide.mustPick?.length ? { mustPick: [...hide.mustPick] } : {}),
    ...(hide.optionCountHidden ? { optionCountHidden: true } : {}),
    ...(hide.runnerInstall ? { runnerInstall: true } : {}),
  };
  log(
    state,
    payer === "runner"
      ? `The Runner may trash installed programs before installing (CR ${CR.installTrashProgramsForMemory.number}).`
      : `The Corp may trash cards in the destination before installing (CR ${CR.installTrashLikeCards.number}, ${CR.installTrashIce.number}).`,
  );
  offer(state);
}

/** Hold the action and ask its payer for the cards. */
export function openCostChoice(
  state: GameState,
  need: CostCardNeed,
  action: Action,
): void {
  state.pendingCost = {
    action: structuredClone(action),
    payer: need.payer,
    candidates: [...need.candidates],
    count: need.count,
    picked: [],
    what: need.what,
    hidden: need.hidden,
    sourceId: need.sourceId,
    // Taking the option again needs the choice it belongs to.
    ...(state.pendingChoice && { choice: state.pendingChoice }),
  };
  const who = need.payer === "corp" ? "The Corp" : "The Runner";
  log(
    state,
    `${who} chooses ${need.count} card(s) to ${need.what} (CR ${CR.cost.number}).`,
  );
  offer(state);
}

/**
 * Hold a paid ability whose cost is X credits (Recon Drone: "X[credit],
 * [trash]") and ask its payer for X, among `xValues`, the values the action
 * can be taken with. Nothing is paid until X is chosen; then X is paid with
 * the rest of the cost (CR 1.16.1, 9.1.6a).
 */
export function openCostXChoice(
  state: GameState,
  action: Action,
  payer: "corp" | "runner",
  sourceId: string,
  xValues: number[],
  noteOf: (x: number) => string | null,
): void {
  state.pendingCost = {
    action: structuredClone(action),
    payer,
    candidates: [],
    count: 0,
    picked: [],
    what: "pay X credits",
    hidden: false,
    sourceId,
    xValues: [...xValues],
    xNotes: xValues.map(noteOf),
  };
  offer(state);
}

/**
 * Ask the payer how many credits come from one source (CR 1.10.3c). `state`
 * is a copy of the game before `action`, which waits with the answers so far.
 */
export function openCreditChoice(
  state: GameState,
  action: Action,
  picks: readonly number[],
  question: CreditQuestion,
): void {
  const { payer, amount, lose, from, sourceId, min, max } = question;
  const what = question.what();
  // Both bids are known while a psi game is paid for (CR 10.14.4c).
  if (action.type === "psi_corp_bid")
    state.turn.revealedBids = revealedBids(state.psi!, action.amount);
  const choice = state.pendingChoice;
  const cost = state.pendingCost;
  state.pendingCost = {
    action,
    payer,
    candidates: [],
    count: 1,
    picked: [],
    what,
    hidden: false,
    sourceId,
    credits: { picks: [...picks], choice, cost },
  };
  state.pendingChoice = null;
  openPendingChoose(state, {
    sourceId,
    chooser: payer,
    options: Array.from({ length: max - min + 1 }, (_, i) => ({
      id: `credit-source:${min + i}`,
      label: `${min + i} from ${from}`,
      effect: NO_EFFECT,
    })),
    prompt: lose
      ? `Losing ${amount}[credit]: choose how many come from ${from}.`
      : `Paying ${amount}[credit] for ${what}: choose how many come from ${from}.`,
  });
}

/**
 * The action that waits for a choice of credits, with the answer added, and
 * the game as it was before that action; null when `optionId` is no answer.
 */
export function takeCreditPick(
  state: GameState,
  optionId: string,
): { before: GameState; action: Action; picks: number[] } | null {
  const pending = state.pendingCost!;
  const { picks, choice, cost } = pending.credits!;
  if (!state.pendingChoice!.options.some((o) => o.id === optionId)) return null;
  const before = cloneState(state);
  before.pendingChoice = structuredClone(choice);
  before.pendingCost = structuredClone(cost);
  return {
    before,
    action: pending.action,
    picks: [...picks, Number(optionId.slice("credit-source:".length))],
  };
}

/**
 * Take one pick. Returns the held action with its picks once they are all
 * in, or null while more are needed.
 */
export function takeCostPick(
  state: GameState,
  optionId: string,
):
  | { ok: true; action: Action | null }
  | { ok: false; error: string; cites: RuleCite[] } {
  const pending = state.pendingCost;
  if (!pending)
    return {
      ok: false,
      error: "No cost is waiting for cards.",
      cites: [CR.cost],
    };
  if (pending.xValues) {
    const x = optionId.startsWith("cost-x:")
      ? Number(optionId.slice("cost-x:".length))
      : NaN;
    if (!pending.xValues.includes(x)) {
      return { ok: false, error: "Choose X for the cost.", cites: [CR.cost] };
    }
    state.pendingChoice = null;
    state.pendingCost = undefined;
    return {
      ok: true,
      action: { ...pending.action, costX: x } as Action,
    };
  }
  const stop = Boolean(pending.anyNumber) && optionId === "cost-card-done";
  if (stop && !mayStop(state, pending)) {
    // The cards the install trashes anyway are picked first (CR 8.5.6a),
    // and enough programs to make room (CR 3.9.3b).
    return pending.runnerInstall
      ? {
          ok: false,
          error: `The program cannot be installed with only these programs trashed.`,
          cites: [CR.programInstallMemory, CR.installTrashProgramsForMemory],
        }
      : {
          ok: false,
          error: `Choose the cards that must be trashed before installing first.`,
          cites: [CR.installTrashLikeCards],
        };
  }
  if (!stop) {
    const id = optionId.startsWith("cost-card:")
      ? optionId.slice("cost-card:".length)
      : "";
    if (
      !pending.candidates.includes(id) ||
      pending.picked.includes(id) ||
      !mayPick(state, pending, id)
    ) {
      return {
        ok: false,
        error: `Choose a card to ${pending.what}.`,
        cites: [CR.cost],
      };
    }
    pending.picked.push(id);
    if (pending.picked.length < pending.count) {
      offer(state);
      return { ok: true, action: null };
    }
  }
  state.pendingChoice = pending.choice ?? null;
  state.pendingCost = undefined;
  return {
    ok: true,
    action: {
      ...pending.action,
      [pending.into ?? "costCardIds"]: [...pending.picked],
    } as Action,
  };
}
