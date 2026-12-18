/**
 * Additional costs to jack out (CR 1.16.10): Port Anson Grid's installed
 * program to trash, Mind Game's installed card to add to the bottom of the
 * stack, and Armored Servers' card from the grip to trash. Jacking out
 * normally costs nothing, so these are paid, with a checkpoint, before the
 * jack out happens (CR 1.16.10c). They are paid together: when the Runner
 * cannot pay all of them, they pay none and cannot jack out (CR 1.16.10b).
 */
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { withCharacteristics } from "../visibility/facedown.js";
import { log } from "../setupAndEnd/createGame.js";
import { trashCard } from "../hostingAndTrash/trash.js";
import { uninstallCard } from "../uninstallAndPosition/uninstall.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
import { isForbidden, withCostCheckpoint } from "../../legality/checkpoints.js";
import type { GameState } from "../types/game.js";
import type { RuleCite } from "../types/restrictions.js";
import { CR } from "../../timing/labels.js";

/** One additional cost still owed for this jack out. */
type JackOutCost =
  /** Port Anson Grid: trash 1 installed program. */
  | { kind: "trash_program"; sourceId: string }
  /** Mind Game: add 1 installed Runner card to the bottom of the stack. */
  | { kind: "add_installed_to_stack_bottom" }
  /** Armored Servers: trash 1 card from the grip. */
  | { kind: "trash_from_grip" };

/** The option id prefix of each cost's choice. */
const OPTION_PREFIX: Record<JackOutCost["kind"], string> = {
  trash_program: "anson:",
  add_installed_to_stack_bottom: "jackout-stack:",
  trash_from_grip: "jackout-grip:",
};

/** Rezzed Port Anson Grids in the root of the attacked server. */
function portAnsonSources(state: GameState): string[] {
  const run = state.run;
  if (!run) return [];
  const root = state.servers[run.attackedServerId]?.root ?? [];
  return root.filter((id) => {
    const card = state.cards[id];
    return (
      Boolean(card?.jackOutOnThisServerTrashRunnerProgram) &&
      card?.rezzed === true &&
      !abilitiesSuppressed(state, id)
    );
  });
}

/**
 * Every additional cost of jacking out now, in the order the Runner pays
 * them: programs first, so any installed card left can pay Mind Game's.
 */
function jackOutCosts(state: GameState): JackOutCost[] {
  const run = state.run;
  if (!run) return [];
  const costs: JackOutCost[] = portAnsonSources(state).map((sourceId) => ({
    kind: "trash_program" as const,
    sourceId,
  }));
  for (let i = 0; i < (run.jackOutCostStackBottom ?? 0); i++) {
    costs.push({ kind: "add_installed_to_stack_bottom" });
  }
  for (let i = 0; i < (run.jackOutCostTrashGrip ?? 0); i++) {
    costs.push({ kind: "trash_from_grip" });
  }
  return costs;
}

/** Faceup installed programs: a facedown card has no card type (CR 8.1.4a). */
function installedPrograms(state: GameState): string[] {
  return state.runner.installed.filter((id) => {
    // A facedown card has no card type, so it is not a program (CR 8.1.4a).
    return withCharacteristics(state, id)?.type === "program";
  });
}

/** The cards that can pay one cost now. */
function candidates(state: GameState, cost: JackOutCost): string[] {
  switch (cost.kind) {
    case "trash_program":
      return installedPrograms(state);
    case "add_installed_to_stack_bottom":
      return [...state.runner.installed];
    case "trash_from_grip":
      return [...state.runner.hand];
  }
}

/**
 * Why the Runner cannot pay every additional cost of jacking out at once
 * (CR 1.16.10b), or null when they can. Each cost takes a different card:
 * the programs for Port Anson Grid also count among the installed cards
 * Mind Game needs.
 */
export function jackOutCostRefusal(
  state: GameState,
): { reason: string; cite: RuleCite } | null {
  const costs = jackOutCosts(state);
  if (costs.length === 0) return null;
  const count = (kind: JackOutCost["kind"]) =>
    costs.filter((c) => c.kind === kind).length;
  const programs = count("trash_program");
  const installed = programs + count("add_installed_to_stack_bottom");
  const grip = count("trash_from_grip");
  const short =
    installedPrograms(state).length < programs
      ? "an installed program to trash"
      : state.runner.installed.length < installed
        ? "an installed card to add to the bottom of the stack"
        : state.runner.hand.length < grip
          ? "a card in the grip to trash"
          : null;
  if (!short) return null;
  return {
    reason: `the Runner has no ${short} to pay the additional cost to jack out`,
    cite: CR.additionalCostsTogether,
  };
}

/**
 * Why the Runner cannot jack out now: a "cannot jack out" (CR 1.2.2) or an
 * additional cost they cannot pay (CR 1.16.10b). Null when they can.
 */
export function jackOutRefusal(state: GameState): string | null {
  const blocked = isForbidden(state, "jack_out");
  if (blocked) return blocked.source;
  return jackOutCostRefusal(state)?.reason ?? null;
}

/** Pay one cost with `cardId`. */
function pay(state: GameState, cost: JackOutCost, cardId: string): void {
  const title = state.cards[cardId]?.title ?? cardId;
  const cite = CR.additionalCost.number;
  switch (cost.kind) {
    case "trash_program":
      trashCard(state, cardId, { by: "runner" });
      log(
        state,
        `${state.cards[cost.sourceId]?.title ?? "Port Anson Grid"} — the Runner trashes ${title} to jack out (CR ${cite}).`,
      );
      return;
    case "add_installed_to_stack_bottom":
      uninstallCard(state, cardId, "deck-bottom");
      log(
        state,
        `Mind Game — the Runner adds ${title} to the bottom of the stack to jack out (CR ${cite}).`,
      );
      return;
    case "trash_from_grip":
      trashCard(state, cardId, { by: "runner" });
      log(
        state,
        `Armored Servers — the Runner trashes ${title} from the grip to jack out (CR ${cite}).`,
      );
      return;
  }
}

/** The costs this jack out has not paid yet. */
function owed(state: GameState): JackOutCost[] {
  const paid = state.run?.jackOutCostsPaid ?? 0;
  return jackOutCosts(state).slice(paid);
}

function notePaid(state: GameState): void {
  if (state.run)
    state.run.jackOutCostsPaid = (state.run.jackOutCostsPaid ?? 0) + 1;
}

/**
 * Pay the additional costs still owed, paying a cost with its only card at
 * once and opening the Runner's choice when there are several. True when a
 * choice is open; false when every cost is paid, after the checkpoint that
 * follows paying them (CR 1.16.10c, 10.3.4).
 */
export function payJackOutCosts(state: GameState): boolean {
  for (;;) {
    const cost = owed(state)[0];
    if (!cost) {
      if ((state.run?.jackOutCostsPaid ?? 0) > 0) {
        withCostCheckpoint(state, "jack out", () => {});
      }
      return false;
    }
    const cards = candidates(state, cost);
    if (cards.length === 1) {
      notePaid(state);
      pay(state, cost, cards[0]!);
      continue;
    }
    openPendingChoose(state, {
      sourceId:
        cost.kind === "trash_program"
          ? cost.sourceId
          : (state.run!.runSourceId ?? state.runner.identityId),
      chooser: "runner",
      options: cards.map((id) => ({
        id: `${OPTION_PREFIX[cost.kind]}${id}`,
        label: `${cost.kind === "add_installed_to_stack_bottom" ? "Add" : "Trash"} ${state.cards[id]!.title}`,
        effect: {
          op: "do" as const,
          action: {
            kind: "gain_credits" as const,
            side: "runner" as const,
            amount: 0,
          },
        },
      })),
      logLine: `The Runner chooses a card to pay the additional cost to jack out (CR ${CR.additionalCostNoCost.number}).`,
    });
    return true;
  }
}

/** True when `optionId` answers a jack-out cost choice. */
export function isJackOutCostOption(optionId: string): boolean {
  return Object.values(OPTION_PREFIX).some((p) => optionId.startsWith(p));
}

/**
 * Pay the owed cost the Runner chose a card for. Null when the card cannot
 * pay it; otherwise true when another choice is open.
 */
export function payChosenJackOutCost(
  state: GameState,
  optionId: string,
): boolean | null {
  const cost = owed(state)[0];
  if (!cost) return null;
  const prefix = OPTION_PREFIX[cost.kind];
  if (!optionId.startsWith(prefix)) return null;
  const cardId = optionId.slice(prefix.length);
  if (!candidates(state, cost).includes(cardId)) return null;
  notePaid(state);
  pay(state, cost, cardId);
  return payJackOutCosts(state);
}
