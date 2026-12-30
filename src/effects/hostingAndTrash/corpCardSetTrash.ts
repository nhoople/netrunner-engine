/**
 * Trashing a set of Corp cards as one instruction, such as Apocalypse's "all
 * installed Corp cards": the additional costs to trash them, then the set.
 */
import { type EffectCtx } from "../eval.js";
import { fx } from "../ir/fx.js";
import { type Primitive } from "../ir/primitive.js";
import { activeRonaldFives, noteRonaldFiveOnRunnerTrash } from "./corpTrash.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";
import { askAdditionalTrashCost } from "../../state/access/additionalTrashCost.js";
import { abilitiesSuppressed } from "../../state/continuous/abilities.js";
import { controllerOf, trashCard } from "../../state/hostingAndTrash/trash.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { noteInlineConditional } from "../../state/triggers/inlineConditionalHooks.js";
import { noteStoredConditional } from "../../state/triggers/storedConditionalHooks.js";
import type { GameState } from "../../state/types/game.js";
import { CR } from "../../timing/labels.js";

/**
 * The cards of a set the Runner is told to trash together, once each
 * additional cost to trash one of them is settled: one whose cost is not paid
 * stays, and the rest are still trashed (CR 1.16.10a, 1.2.4, 9.12.2a). Null
 * while the Runner is asked; the answer resolves `action` again.
 */
export function askForSetCosts(
  ctx: EffectCtx,
  action: Extract<Primitive, { costsPaidFor?: string[] }>,
  ids: readonly string[],
): string[] | null {
  const { state, sourceId } = ctx;
  if (controllerOf(state, sourceId) !== "runner") return [...ids];
  // Stryker disable ArrayDeclaration: equivalent: a made-up entry is no card's id
  const paidFor = action.costsPaidFor ?? [];
  const kept = [...(action.notPaidFor ?? [])];
  // Stryker restore ArrayDeclaration
  for (const cardId of ids) {
    if (paidFor.includes(cardId) || kept.includes(cardId)) continue;
    const asked = askAdditionalTrashCost(state, {
      cardId,
      sourceId,
      paid: fx.do({
        ...action,
        costsPaidFor: [...paidFor, cardId],
        notPaidFor: kept,
      }),
      notPaid: fx.do({ ...action, notPaidFor: [...kept, cardId] }),
    });
    if (asked === "asked") return null;
    if (asked === "unpayable") kept.push(cardId);
  }
  return ids.filter((id) => !kept.includes(id));
}

/**
 * Trash a set of Corp cards together, as one instruction (CR 9.12.2a). Each
 * card goes through the trash procedure; its own trash triggers (Calvin
 * B4L3Y) are noted there. "Whenever the Runner trashes a Corp card"
 * (Hostile Infrastructure) meets its condition once for each card of the
 * set, its own copy included, and stays active for those instances
 * (CR 9.6.4b, 9.1.8g). All of them become pending at the one checkpoint
 * after the set and resolve in its reaction window, where the Corp orders
 * its abilities (CR 10.3.1a, 10.3.2, 9.2.8d). Singularity and Apocalypse
 * call this.
 */
export function trashCorpCardSet(
  state: GameState,
  ids: readonly string[],
  opts: {
    by: "corp" | "runner" | null;
    /** The instruction, for the checkpoint's log. */
    instruction: string;
    logEach?: (title: string) => string;
  },
): void {
  // Every active Hostile Infrastructure sees each card of the set, the
  // trashed ones and those elsewhere alike (CR 9.12.2a, 9.1.8g).
  const infrastructure = Object.values(state.servers)
    .flatMap((server) => [...server.root, ...server.ice])
    .filter((id) => {
      const card = state.cards[id]!;
      return (
        Boolean(card.rezzed) &&
        (card.netDamageWheneverRunnerTrashesCorpCard ?? 0) > 0 &&
        !abilitiesSuppressed(state, id)
      );
    });
  // "Whenever the Runner trashes at least 1 card from the root of or
  // protecting this server" (Warroid Tracker): one instance for the set per
  // source whose server lost a card, itself included (CR 9.12.2a, 9.1.8g).
  const atLeastOne = Object.entries(state.servers).flatMap(([sid, server]) =>
    server.root
      .filter((id) => {
        const card = state.cards[id]!;
        return (
          Boolean(card.rezzed) &&
          Boolean(card.onRunnerTrashFromThisServerRootOrProtecting) &&
          !abilitiesSuppressed(state, id)
        );
      })
      .map((id) => ({ id, sid })),
  );
  // Ronald Five meets its trigger once per card of the set, itself
  // included, so its sources are gathered before any card moves to
  // Archives (CR 9.12.2a, 9.1.8g).
  const ronaldFive = activeRonaldFives(state);
  const trashed: string[] = [];
  const trashedFrom = new Set<string>();
  for (const id of ids) {
    const card = state.cards[id]!;
    const zoneBefore = card.zone;
    trashCard(state, id, { by: opts.by, simultaneousSet: true });
    // A card the trash procedure refused is still where it was; one that a
    // replacement sent elsewhere (Marilyn Campaign) is still trashed.
    if (card.zone !== zoneBefore) {
      trashed.push(id);
      // Stryker disable next-line Regex: equivalent: a zone id has one form for a server's root and ice, so the anchors change nothing
      const m = /^server:([^:]+):(root|ice)$/.exec(zoneBefore);
      if (m) trashedFrom.add(m[1]!);
    }
    // Stryker disable next-line ConditionalExpression,CallExpression,StringLiteral: log line only; tests check state, not the log (log-reading baseline)
    if (opts.logEach) log(state, opts.logEach(card.title));
  }
  let noted = 0;
  if (opts.by === "runner") {
    for (const trashedId of trashed) {
      noted += noteRonaldFiveOnRunnerTrash(
        state,
        ronaldFive,
        trashedId,
        trashed,
      );
    }
    for (const id of infrastructure) {
      const card = state.cards[id]!;
      const per = card.netDamageWheneverRunnerTrashesCorpCard!;
      // Stryker disable next-line ConditionalExpression: equivalent: with no card trashed the rest only writes a log line
      if (trashed.length === 0) break;
      // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
      log(
        state,
        `${card.title} remains active — ${trashed.length} instances become pending (CR ${CR.abilityRemainsActive.number}).`,
      );
      trashed.forEach((trashedId, n) => {
        noteInlineConditional(state, {
          cardId: id,
          // Stryker disable next-line StringLiteral: equivalent: the key only tells apart two abilities of one card, and Hostile Infrastructure has one
          abilityKey: "hostile-infrastructure:net-on-trash",
          controller: "corp",
          // Stryker disable next-line BooleanLiteral: equivalent: recorded on the pending ability, and nothing reads it there
          mandatory: true,
          // CR 9.1.8g: the trigger met by the move into Archives stays
          // active until these instances resolve.
          independentOfSource: true,
          effect: { op: "do", action: { kind: "net_damage", amount: per } },
          // Stryker disable next-line StringLiteral,ArithmeticOperator: log line only; tests check state, not the log (log-reading baseline)
          logLine: `${card.title} becomes pending — the Runner trashed ${state.cards[trashedId]!.title} (${n + 1} of ${trashed.length}).`,
        });
        noted += 1;
      });
    }
    for (const { id, sid } of atLeastOne) {
      if (!trashedFrom.has(sid)) continue;
      noteStoredConditional(state, {
        cardId: id,
        // Stryker disable next-line StringLiteral: equivalent: the key only tells apart two abilities of one card, and Warroid Tracker has one
        abilityKey: "warroid-tracker:on-trash-set",
        effectKey: "onRunnerTrashFromThisServerRootOrProtecting",
        controller: "corp",
        mandatory: true,
        independentOfSource: true,
        // Stryker disable next-line StringLiteral: log line only; tests check state, not the log (log-reading baseline)
        logLine: `${state.cards[id]!.title} — one instance becomes pending for this trash (CR ${CR.actOnSet.number}).`,
      });
    }
  }
  // Warroid Tracker's instance is a stored one, counted by the check below.
  // Calvin B4L3Y-class trash triggers of the set were noted by the trash
  // procedure for this same checkpoint.
  if (noted > 0 || state.turn.storedConditionalPending.length > 0) {
    checkpointAfterInstruction(state, opts.instruction);
  }
}
