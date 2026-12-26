/**
 * End-the-run primitives. The subroutine and its nested "unless" costs
 * live here; the rest of the run flow stays in eval.ts.
 */
import {
  canPayForAbility,
  costAsPayment,
} from "../keywordsAndCredits/paidOptions.js";
import { revealCards } from "../../state/visibility/reveal.js";
import { pickRandomSubset } from "../../state/rng.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import {
  hasPayableEndTheRunInterrupt,
  openPendingEndTheRun,
  endTheRunNow,
} from "../../state/run/endTheRun.js";
import { jackOutRefusal } from "../../state/run/jackOutCosts.js";
import type { GameState } from "../../state/types/game.js";
import type { RuleCite } from "../../state/types/restrictions.js";
import { CR } from "../../timing/labels.js";
import { evalEffect, type EffectCtx } from "../eval.js";
import { abilityCreditTally } from "../keywordsAndCredits/creditTally.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";

type PrimResult =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

type TrashCorpCard = (
  state: GameState,
  cardId: string,
  trashedBy: "corp" | "runner",
) => void;

type CanPayTakeTags = (state: GameState, amount: number) => boolean;

/**
 * "[instruction] unless [player] [cost]" (CR 1.16.11b).
 * An empty cost does not resolve the instruction. An unpayable cost
 * resolves it immediately (CR 1.16.1b when the caller marks it unpayable).
 */
function offerNestedUnless(
  ctx: EffectCtx,
  opts: {
    payer: "corp" | "runner";
    empty?: boolean;
    payable: boolean;
    unpaidLog?: string;
    offerLog: string;
    payFirst?: boolean;
    pay: { id: string; label: string; effect: Effect };
    instruction: { id: string; label: string; effect: Effect };
  },
): PrimResult {
  const { state, sourceId } = ctx;
  if (opts.empty) return { ok: true };
  if (!opts.payable) {
    if (opts.unpaidLog) log(state, opts.unpaidLog);
    return evalEffect(ctx, opts.instruction.effect);
  }
  const afterChoice = (effect: Effect): Effect => ({
    op: "seq",
    effects: [{ op: "do", action: { kind: "end_choice_instruction" } }, effect],
  });
  const pay = { ...opts.pay, effect: afterChoice(opts.pay.effect) };
  const instruction = {
    ...opts.instruction,
    effect: afterChoice(opts.instruction.effect),
  };
  const options =
    opts.payFirst === false ? [instruction, pay] : [pay, instruction];
  openPendingChoose(state, { sourceId, chooser: opts.payer, options });
  if (opts.offerLog) log(state, opts.offerLog);
  return { ok: true };
}

function instructionLabel(effect: Effect): string {
  if (effect.op === "do" && effect.action.kind === "end_the_run") {
    return "End the run";
  }
  return "Resolve the instruction";
}

/**
 * Payability for the shared `unless` primitive (CR 1.16.11b).
 * Credit (lose or pay, including a tally), click, tag, net, core,
 * trash-an-installed-card, shuffle-grip and jack-out costs are recognized.
 * Anything else fails closed. Tag payability includes CR 1.16.1b.
 */
type NestedCostPart = {
  empty: boolean;
  payable: boolean;
  unpaidLog: string;
  costLabel: string;
  payLabel: string;
};

/** One primitive of a nested cost: is it empty, can it be paid, how it reads. */
function nestedCostPart(
  ctx: EffectCtx,
  payer: "corp" | "runner",
  prim: Primitive,
  canPayTakeTagsNestedCost: CanPayTakeTags,
): NestedCostPart | Extract<PrimResult, { ok: false }> {
  const { state } = ctx;
  const pool = payer === "corp" ? state.corp : state.runner;
  let empty: boolean;
  let payable: boolean;
  let unpaidLog = "";
  let costLabel: string;
  let payLabel: string;
  switch (prim.kind) {
    case "lose_credits":
    case "runner_pay_credits":
    case "corp_pay_credits":
    case "corp_pay_credits_to_prevent": {
      if (prim.kind === "lose_credits" && prim.tally) {
        const tallied = abilityCreditTally(state, ctx.sourceId, prim.tally);
        if (tallied.side !== payer) {
          return {
            ok: false,
            error: "unless payer must match the credit cost.",
            cites: [CR.nestedCostUnless],
          };
        }
        const amount = Math.max(0, tallied.amount);
        empty = amount <= 0;
        payable = canPayForAbility(ctx, payer, amount);
        costLabel = `pays ${amount}¢`;
        payLabel = `Pay ${amount}¢`;
        unpaidLog = `${payer} cannot pay ${amount}¢ — the instruction resolves (CR ${CR.nestedCostUnless.number}).`;
        break;
      }
      if (prim.kind === "lose_credits" && prim.side !== payer) {
        return {
          ok: false,
          error: "unless payer must match the credit cost.",
          cites: [CR.nestedCostUnless],
        };
      }
      if (
        (prim.kind === "runner_pay_credits" && payer !== "runner") ||
        ((prim.kind === "corp_pay_credits" ||
          prim.kind === "corp_pay_credits_to_prevent") &&
          payer !== "corp")
      ) {
        return {
          ok: false,
          error: "unless payer must match the credit cost.",
          cites: [CR.nestedCostUnless],
        };
      }
      const amount = Math.max(0, prim.amount ?? 0);
      empty = amount <= 0;
      payable = canPayForAbility(ctx, payer, amount);
      costLabel = `pays ${amount}¢`;
      payLabel = `Pay ${amount}¢`;
      unpaidLog = `${payer} cannot pay ${amount}¢ — the instruction resolves (CR ${CR.nestedCostUnless.number}).`;
      break;
    }
    case "lose_clicks": {
      if (prim.side !== payer) {
        return {
          ok: false,
          error: "unless payer must match the click cost.",
          cites: [CR.nestedCostUnless],
        };
      }
      const amount = Math.max(0, prim.amount);
      empty = amount <= 0;
      payable = pool.clicks >= amount;
      costLabel = `spends ${amount} [click]`;
      payLabel = `Spend ${amount} [click]`;
      unpaidLog = `${payer} cannot spend ${amount} [click] — the instruction resolves (CR ${CR.nestedCostUnless.number}).`;
      break;
    }
    case "give_tags": {
      if (payer !== "runner") {
        return {
          ok: false,
          error: "unless tag costs are paid by the Runner.",
          cites: [CR.nestedCostUnless],
        };
      }
      const amount = Math.max(0, prim.amount);
      empty = amount <= 0;
      payable =
        prim.cannotBeAvoided === true ||
        canPayTakeTagsNestedCost(state, amount);
      costLabel = `takes ${amount} tag(s)`;
      payLabel = `Take ${amount} tag(s)`;
      unpaidLog = `Cannot take ${amount} tag(s) as nested cost — the instruction resolves (CR ${CR.costInterruptStaticMandatory.number} / ${CR.nestedCostUnless.number}).`;
      break;
    }
    case "net_damage":
    case "core_damage": {
      if (payer !== "runner") {
        return {
          ok: false,
          error: "unless damage costs are suffered by the Runner.",
          cites: [CR.nestedCostUnless],
        };
      }
      const amount = Math.max(0, prim.amount);
      empty = amount <= 0;
      payable = true;
      const word = prim.kind === "net_damage" ? "net" : "core";
      costLabel = `suffers ${amount} ${word} damage`;
      payLabel = `Suffer ${amount} ${word} damage`;
      break;
    }
    case "trash_installed_runner": {
      if (payer !== "runner") {
        return {
          ok: false,
          error: "unless trash-installed costs are paid by the Runner.",
          cites: [CR.nestedCostUnless],
        };
      }
      empty = false;
      payable = state.runner.installed.length > 0;
      costLabel = "trashes 1 installed card";
      payLabel = "Trash 1 of your installed cards";
      unpaidLog = `Runner has no installed card to trash — the instruction resolves (CR ${CR.nestedCostUnless.number}).`;
      break;
    }
    case "shuffle_all_grip_into_stack": {
      if (payer !== "runner") {
        return {
          ok: false,
          error: "unless shuffle-grip costs are paid by the Runner.",
          cites: [CR.nestedCostUnless],
        };
      }
      empty = false;
      payable = true;
      const cards = state.runner.hand.length;
      costLabel =
        cards === 0
          ? "shuffles their grip into the stack (empty)"
          : "shuffles their grip into the stack";
      payLabel =
        cards === 0
          ? "Shuffle grip into stack (empty)"
          : "Shuffle all cards from grip into stack";
      break;
    }
    case "jack_out": {
      // "... unless the Runner jacks out" (Lionsmane): the Runner can pay
      // only when they could jack out now; otherwise the instruction
      // resolves (CR 1.16.11b, 6.1.5). Paying runs the jack-out procedure.
      if (payer !== "runner") {
        return {
          ok: false,
          error: "unless jack-out costs are paid by the Runner.",
          cites: [CR.nestedCostUnless],
        };
      }
      const refused =
        !state.run || state.run.endedTheRun
          ? "no run to jack out of"
          : jackOutRefusal(state);
      empty = false;
      payable = refused === null;
      costLabel = "jacks out";
      payLabel = "Jack out";
      unpaidLog = `The Runner cannot jack out (${refused ?? ""}) — the instruction resolves (CR ${CR.nestedCostUnless.number}).`;
      break;
    }
    default:
      return {
        ok: false,
        error: `unless cost ${prim.kind} is not a recognized nested cost.`,
        cites: [CR.nestedCostUnless],
      };
  }
  return { empty, payable, unpaidLog, costLabel, payLabel };
}

function offerGeneralUnless(
  ctx: EffectCtx,
  action: Extract<Primitive, { kind: "unless" }>,
  canPayTakeTagsNestedCost: CanPayTakeTags,
): PrimResult {
  const cost = action.cost;
  const payer = action.payer;
  // A cost is one primitive, or several that are all paid together
  // ("pays [click] and 2 credits"). It is paid in full or not at all
  // (CR 1.16.11b).
  const prims: Primitive[] = [];
  if (cost.op === "do") {
    prims.push(cost.action);
  } else if (
    cost.op === "seq" &&
    cost.effects.length > 0 &&
    cost.effects.every((part) => part.op === "do")
  ) {
    for (const part of cost.effects) {
      if (part.op === "do") prims.push(part.action);
    }
  } else {
    return {
      ok: false,
      error: "unless cost must be a primitive or a list of primitives.",
      cites: [CR.nestedCostUnless],
    };
  }
  const parts: NestedCostPart[] = [];
  for (const prim of prims) {
    const part = nestedCostPart(ctx, payer, prim, canPayTakeTagsNestedCost);
    if ("ok" in part) return part;
    parts.push(part);
  }
  const empty = parts.every((part) => part.empty);
  const payable = parts.every((part) => part.payable);
  const unpaidLog =
    parts.find((part) => !part.payable)?.unpaidLog ?? parts[0]!.unpaidLog;
  const costLabel = parts.map((part) => part.costLabel).join(" and ");
  const payLabel = parts
    .map((part, index) =>
      index === 0
        ? part.payLabel
        : part.payLabel.charAt(0).toLowerCase() + part.payLabel.slice(1),
    )
    .join(" and ");
  const label = instructionLabel(action.instruction);
  return offerNestedUnless(ctx, {
    payer,
    empty,
    payable,
    unpaidLog,
    offerLog: `${label} unless the ${payer} ${costLabel} (CR ${CR.nestedCostUnless.number}).`,
    pay: {
      id: "unless-pay",
      label: payLabel,
      effect: costAsPayment(ctx, action.cost, payer),
    },
    instruction: {
      id: "unless-instruction",
      label,
      effect: action.instruction,
    },
  });
}

function endTheRun(ctx: EffectCtx): PrimResult {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  if (!state.run) {
    log(
      state,
      `End the run does nothing — no run and no encounter (CR ${CR.endTheRunNoRun.number}).`,
    );
    return { ok: true };
  }
  if (state.run.encounterOutsideRun) {
    state.run.endedTheRun = true;
    log(
      state,
      `End the run ends the encounter — no run is in progress (CR ${CR.endEncounterOutsideRun.number}).`,
    );
    return { ok: true };
  }
  if (state.run.encounter?.forbidEndTheRunThisEncounter) {
    log(
      state,
      `End the run suppressed this encounter (Banner) (CR ${CR.endTheRun.number}).`,
    );
    return { ok: true };
  }
  if (
    state.run.shredPreventFirstEndTheRun &&
    !state.run.shredFirstEndTheRunUsed
  ) {
    state.run.shredFirstEndTheRunUsed = true;
    const sid = state.run.attackedServerId;
    const rootN = state.servers[sid]?.root.length ?? 0;
    // "Prevent the run from ending unless the Corp reveals and trashes X
    // cards from HQ at random" is a nested cost (CR 1.16.11b). The Corp
    // decides whether to pay it, a cost of 0 included (CR 1.16.1d), and
    // cannot pay it with fewer than X cards in HQ (CR 1.16.1).
    if (state.corp.hand.length < rootN) {
      log(
        state,
        `Shred — the run does not end: the Corp cannot trash ${rootN} card(s) from HQ (CR ${CR.nestedCostUnless.number}).`,
      );
      return { ok: true };
    }
    openPendingChoose(state, {
      sourceId,
      chooser: "corp",
      options: [
        {
          id: "end-run-pay",
          label: `Reveal and trash ${rootN} card(s) from HQ at random to end the run`,
          effect: {
            op: "seq",
            effects: [
              {
                op: "do",
                action: { kind: "reveal_trash_random_from_hq", amount: rootN },
              },
              { op: "do", action: { kind: "end_the_run" } },
            ],
          },
        },
        {
          id: "end-run-decline",
          label: "Do not: the run does not end",
          effect: {
            op: "do",
            action: { kind: "gain_credits", side: "corp", amount: 0 },
          },
        },
      ],
      logLine: `Shred — the run does not end unless the Corp reveals and trashes ${rootN} card(s) from HQ at random (CR ${CR.nestedCostUnless.number}).`,
    });
    return { ok: true };
  }
  // Lucky Charm-class: Corp card ability ETR may open interrupt PAW.
  const fromCorpAbility = Boolean(source && source.side === "corp");
  if (
    fromCorpAbility &&
    hasPayableEndTheRunInterrupt(state) &&
    !state.pendingEndTheRun
  ) {
    openPendingEndTheRun(state, sourceId, true);
    return { ok: true };
  }
  endTheRunNow(state);
  return { ok: true };
}

export function applyRunPrimitive(
  ctx: EffectCtx,
  action: Primitive,
  trashCorpCardToArchives: TrashCorpCard,
  canPayTakeTagsNestedCost: CanPayTakeTags,
): PrimResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];

  switch (action.kind) {
    case "prevent_declare_run_successful": {
      if (!state.run) {
        log(state, `Prevent declare successful — no run.`);
        return { ok: true };
      }
      state.run.cannotDeclareSuccessful = true;
      log(state, `${source.title} — this run cannot be declared successful.`);
      return { ok: true };
    }
    case "end_the_run":
      return endTheRun(ctx);
    case "reveal_trash_random_from_hq": {
      const picks = pickRandomSubset(state, state.corp.hand, action.amount);
      // Revealed first, so the Runner sees each card as it is trashed and it
      // goes to Archives faceup (CR 1.21.3, CR 4.4.6b).
      revealCards(state, picks, sourceId, undefined, "corp");
      for (const id of picks) {
        trashCorpCardToArchives(state, id, "corp");
        const card = state.cards[id]!;
        if (card.zone === "corp:archives") card.faceup = true;
      }
      log(
        state,
        `The Corp reveals and trashes ${picks.length} card(s) from HQ at random.`,
      );
      return { ok: true };
    }
    case "forbid_end_the_run_this_encounter": {
      if (!state.run?.encounter) {
        log(state, `${source.title} — forbid ETR: no encounter.`);
        return { ok: true };
      }
      state.run.encounter.forbidEndTheRunThisEncounter = true;
      log(
        state,
        `${source.title} — subroutines cannot end the run this encounter.`,
      );
      return { ok: true };
    }
    case "end_choice_instruction":
      log(
        state,
        `The choice ends this instruction (CR ${CR.resolveAbility.number}).`,
      );
      return { ok: true };
    case "unless":
      return offerGeneralUnless(ctx, action, canPayTakeTagsNestedCost);
    default:
      return null;
  }
}
