/**
 * Primitive kinds for accessing and breaching cards: access restrictions and
 * bonuses, breach replacements. The kind registry (`applyCoreKinds`)
 * dispatches here.
 */
import { removePowerCounters } from "../../state/counters/powerCounters.js";
import {
  canPayForAbility,
  spendClicksThen,
} from "../keywordsAndCredits/paidOptions.js";
import {
  carryEarlierNames,
  nameCardInRun,
} from "../../state/visibility/runCardNames.js";
import { deferBreachInsteadDecision } from "../../timing/breachReplacementOrder.js";
import { trashAccessedCard } from "../../state/access/accessTrash.js";
import { accessCardOutsideBreach } from "../../state/access/accessOutsideBreach.js";
import { shuffleSetAsideIntoRd } from "../triggers/resolveKinds.js";
import { cardsInRoot, rootServerOf } from "../../state/hostingAndTrash/host.js";
import { isInstalled } from "../../state/uninstallAndPosition/uninstall.js";
import type { ServerId } from "../../state/types/servers.js";
import {
  accessRefusal,
  runnerCannotAccessCards,
} from "../../state/access/accessCard.js";
import { openCardName } from "../../state/visibility/seatVisibility.js";
import { lookAtCards } from "../../state/visibility/reveal.js";
import {
  type EffectCtx,
  type EvalResult,
  evalEffect,
  applyPrimitive,
} from "../eval.js";
import { noteSearchConditionalAbilities } from "../searchAndDeck/searchAndArrange.js";
import { type Effect } from "../ir/effect.js";
import { type Primitive } from "../ir/primitive.js";
import { fx } from "../ir/fx.js";
import { chooseCards } from "../triggers/chooseCards.js";
import { applyRunAccessRestrictions } from "../../state/access/accessFilter.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { CR } from "../../timing/labels.js";
import { shuffleRunnerStack } from "../install/runnerInstall.js";
import { trashCard } from "../../state/hostingAndTrash/trash.js";
import { serverLabel } from "../install/corpAbilityInstall.js";
import type { RuleCite } from "../../state/types/restrictions.js";
import type { GameState } from "../../state/types/game.js";
import { breachAlreadyReplaced } from "../../state/access/breachAlreadyReplaced.js";
import {
  armNestedBreachIfPending,
  breachServerNow,
} from "../../state/access/access.js";
import { shuffleInPlace, random } from "../../state/rng.js";
import { fireOnAgendaAccessedOrScored } from "../../state/triggers/miscConditionalHooks.js";
import { runnerEffectCanInstall } from "../install/runnerEffectInstall.js";
import {
  faceHiddenFromOpponent,
  gripInsteadOfBreachCards,
} from "../../state/access/gripInsteadOfBreach.js";
import { installRunnerCardEffect } from "../install/runnerInstallFromGripKinds.js";
import { applyRunnerInstalledTrashKinds } from "../hostingAndTrash/runnerInstalledTrashKinds.js";
import { activeInPlayArea } from "../../state/continuous/active.js";

type PrimResult =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

/**
 * Quest Completed: "Access 1 installed card (non-ice)." The Runner chooses
 * any installed Corp card that is not ice: in the root of any server, or
 * installed on another card (CR 1.13.6a, 8.5.1a). The access is not a
 * breach (CR 7.1, 6.7.4b), so the Runner may trash it by paying its trash
 * cost and must steal an agenda (CR 7.1.5, 7.1.6). A facedown card's title
 * is not in its label: the Runner may not see it until the access
 * (CR 7.1.2, 10.2.2a).
 */
function accessOneInstalledNonIce(ctx: EffectCtx): EvalResult {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  const name = source?.title ?? "Quest Completed";
  const options: { id: string; label: string; effect: Effect }[] = [];
  for (const card of Object.values(state.cards)) {
    if (!card || card.side !== "corp" || card.type === "ice") continue;
    if (!isInstalled(state, card.id)) continue;
    // Named as the Runner sees it: a facedown card by where it is
    // (`openCardName`, CR 10.2.3a).
    const seen = openCardName(state, card.id, "runner");
    const sid = rootServerOf(state, card.id);
    options.push({
      id: `access-installed:${card.id}`,
      label:
        seen === card.title && sid
          ? `Access ${seen} in the root of ${serverLabel(sid)}`
          : `Access ${seen}`,
      effect: fx.do({
        kind: "access_installed",
        cardId: card.id,
        onAccess: fx.do({ kind: "gain_credits", side: "runner", amount: 0 }),
      }),
    });
  }
  if (options.length === 0) {
    log(state, `${name} — no installed non-ice card to access.`);
    return { ok: true };
  }
  openPendingChoose(state, {
    sourceId,
    chooser: "runner",
    options,
    logLine: `${name} — the Runner chooses 1 installed card (non-ice) to access.`,
  });
  return { ok: true };
}

/** Fire Kill Switch-class onAgendaAccessedOrScored from active currents / play area. */
export function fireTdatdOnAgendaAccessedOrScored(state: GameState): void {
  for (const card of Object.values(state.cards)) {
    if (!card?.onAgendaAccessedOrScored) continue;
    const inPlay =
      activeInPlayArea(state, card.id) ||
      (card.rezzed &&
        Object.values(state.servers).some(
          (s) => s.root.includes(card.id) || s.ice.includes(card.id),
        ));
    if (!inPlay) continue;
    fireOnAgendaAccessedOrScored(state, card.id);
    if (state.pendingChoice || state.trace) return;
  }
}

/**
 * CBI Raid: Corp chooses the order of every HQ card onto the top of R&D
 * (printed "in the order of their choice"). One pick at a time; a lone
 * remaining card is placed automatically.
 */
export function offerCbiRaidHqToRd(ctx: EffectCtx): PrimResult {
  const { state, sourceId } = ctx;
  const hq = [...state.corp.hand];
  if (hq.length === 0) {
    log(state, `CBI Raid — HQ empty; skip breach.`);
    return { ok: true };
  }
  if (hq.length === 1) {
    const id = hq[0]!;
    state.corp.hand = [];
    state.corp.deck.unshift(id);
    const card = state.cards[id]!;
    card.zone = "corp:rd";
    card.faceup = false;
    log(state, `CBI Raid — ${card.title} to top of R&D.`);
    return { ok: true };
  }
  openPendingChoose(state, {
    sourceId,
    chooser: "corp",
    options: hq.map((id) => ({
      id: `cbi:${id}`,
      label: `Top of R&D: ${state.cards[id]!.title}`,
      effect: fx.do({ kind: "place_hq_on_top_rd_continue", cardId: id }),
    })),
    logLine: `CBI Raid — Corp chooses next HQ card for top of R&D (${hq.length} left).`,
  });
  return { ok: true };
}

/**
 * Corp assigns each remaining HQ card to pile A or B. When none remain,
 * the Runner chooses which pile to access.
 */
function offerInfoSiftAssign(ctx: EffectCtx): PrimResult {
  const { state, sourceId } = ctx;
  const remaining = state.turn.tlmInfoSiftRemaining ?? [];
  if (remaining.length === 0) {
    return offerInfoSiftRunnerPick(ctx);
  }
  const cardId = remaining[0]!;
  const title = state.cards[cardId]?.title ?? cardId;
  openPendingChoose(state, {
    sourceId,
    chooser: "corp",
    options: [
      {
        id: `sift-a:${cardId}`,
        label: `Pile A: ${title}`,
        effect: fx.do({
          kind: "place_info_sift_card_continue",
          cardId,
          pile: "a",
        }),
      },
      {
        id: `sift-b:${cardId}`,
        label: `Pile B: ${title}`,
        effect: fx.do({
          kind: "place_info_sift_card_continue",
          cardId,
          pile: "b",
        }),
      },
    ],
    logLine: `Information Sifting — Corp assigns ${title} (${remaining.length} left).`,
  });
  return { ok: true };
}

function offerInfoSiftRunnerPick(ctx: EffectCtx): PrimResult {
  const { state, sourceId } = ctx;
  const pileA = state.turn.tlmInfoSiftPileA ?? [];
  const pileB = state.turn.tlmInfoSiftPileB ?? [];
  state.turn.tlmInfoSiftRemaining = undefined;
  openPendingChoose(state, {
    sourceId,
    chooser: "runner",
    options: [
      {
        id: "pile-a",
        label: `Access pile A (${pileA.length} card(s))`,
        effect: fx.do({ kind: "access_pile", pile: "a" }),
      },
      {
        id: "pile-b",
        label: `Access pile B (${pileB.length} card(s))`,
        effect: fx.do({ kind: "access_pile", pile: "b" }),
      },
    ],
    logLine: `Information Sifting — Runner chooses a pile (${pileA.length}/${pileB.length}).`,
  });
  return { ok: true };
}

/**
 * An ability's access in place of the breach (Pinhole Threading, Otoroshi,
 * Raymond Flint, Counter Surveillance, Information Sifting) clears the
 * "skip the breach" a replacement set, so the access happens. Holmegaard's
 * "the Runner cannot access cards or breach the attacked server" still
 * stands: a "cannot" wins (CR 1.2.2, 7.4.2), so the breach stays skipped.
 */
function reopenBreachUnlessAccessForbidden(state: GameState): void {
  if (!state.run || runnerCannotAccessCards(state)) return;
  state.run.skipBreach = false;
}

export function applyAccessKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "mark_additional_trash_cost_paid": {
      // The trash that waits goes ahead (Daniela Jorge Inácio, CR 1.16.10c).
      const paid = state.pendingPaidAccess;
      // Stryker disable next-line ConditionalExpression,OptionalChaining: equivalent: only a waiting trash asks for this cost
      if (paid?.act === "trash") paid.additionalCost = "paid";
      return { ok: true };
    }

    case "trash_accessed_card": {
      const cardId = state.run?.accessingCardId;
      if (!cardId) {
        log(state, `${source?.title ?? sourceId} — no card is being accessed.`);
        return { ok: true };
      }
      // Stryker disable next-line ObjectLiteral: equivalent: this means refuses nothing, costs nothing and only names the card in the log
      const done = trashAccessedCard(state, cardId, {
        // Stryker disable next-line StringLiteral: equivalent: as above
        kind: "ability_at_no_cost",
        sourceId,
      });
      if (!done.ok) {
        // A "cannot" or the card's place stops the trash; the instruction
        // does what it can (CR 1.2.2, 7.1.5b).
        log(state, `${done.error} (CR ${done.cites[0]?.number ?? ""}).`);
      }
      return { ok: true };
    }

    case "corp_choose_hq_access": {
      const run = state.run;
      if (!run) return { ok: true };
      if (action.cardId === undefined) {
        // "You choose which cards the Runner accesses from HQ for the
        // remainder of this run" (CR 7.3.4b).
        run.corpChoosesHqAccess = true;
        log(
          state,
          `${source?.title ?? sourceId} — the Corp chooses which cards the Runner accesses from HQ this run (CR ${CR.corpChoosesHqAccess.number}).`,
        );
        return { ok: true };
      }
      // The Corp's pick for the access the Runner chose from HQ, treated as
      // the Runner's choice; the breach takes it from here (`accessActions`).
      run.corpChosenHqCardId = action.cardId;
      return { ok: true };
    }

    case "spend_power_for_bonus_access": {
      const have = source.powerCounters ?? 0;
      const n = Math.min(action.amount, have);
      if (n <= 0 || !state.run) return { ok: true };
      removePowerCounters(state, source, n);
      state.run.bonusAccess = (state.run.bonusAccess ?? 0) + n;
      log(state, `${source.title} — spend ${n} power → +${n} bonus access.`);
      return { ok: true };
    }

    case "hangeki_runner_may_access": {
      const card = state.cards[action.cardId];
      if (!card) {
        log(state, `Hangeki — chosen card missing.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "hangeki-access",
            label: `Access ${openCardName(state, action.cardId, "runner")}`,
            effect: {
              op: "do" as const,
              action: {
                kind: "access_installed" as const,
                cardId: action.cardId,
                onAccess: action.onAccess,
              },
            },
          },
          {
            id: "hangeki-decline",
            label: "Decline",
            effect: action.onDecline,
          },
        ],
        logLine: `${source.title} — Runner may access ${card.title}.`,
      });
      return { ok: true };
    }

    case "access_installed": {
      const rfg = evalEffect({ state, sourceId }, action.onAccess);
      if (!rfg.ok) return rfg;
      const card = state.cards[action.cardId];
      if (!card || !isInstalled(state, action.cardId)) {
        log(state, `${source.title} access — card no longer installed.`);
        return { ok: true };
      }
      // An access, not a breach (CR 7.1, 6.7.4b); it begins once the
      // choice is done (`startPendingAccess`).
      accessCardOutsideBreach(state, { sourceId, cardId: action.cardId });
      return { ok: true };
    }

    case "access_one_root_other_server": {
      if (!state.run) {
        // Quest Completed shares this kind but is played outside a run:
        // "Access 1 installed card (non-ice)" names no server and no steal
        // or trash restriction, so the access follows CR 7.1.5 and 7.1.6.
        return accessOneInstalledNonIce(ctx);
      }
      // Pinhole Threading: "instead of breaching the attacked server,
      // access 1 card in the root of another server". The access replaces
      // the breach and is not one (CR 6.7.4b); cards installed onto a root
      // card are in that root (CR 4.1.7c, decided 2026-12-06).
      const attacked = state.run.attackedServerId;
      const cands: string[] = [];
      for (const sid of Object.keys(state.servers) as ServerId[]) {
        if (sid === attacked) continue;
        // A card the Runner cannot access is not offered (CR 7.4.2).
        cands.push(
          ...cardsInRoot(state, sid).filter((id) => !accessRefusal(state, id)),
        );
      }
      if (cands.length === 0 || runnerCannotAccessCards(state)) {
        log(
          state,
          cands.length === 0
            ? `${source.title} — no card in the root of another server to access.`
            : `${source.title} — the Runner cannot access cards this run (CR ${CR.prohibitingAccess.number}).`,
        );
        return { ok: true };
      }
      const access = (cardId: string): Effect =>
        fx.do({
          kind: "access_installed_card",
          cardId,
          cannotStealOrTrashAgenda: true,
        });
      if (cands.length === 1) {
        return applyPrimitive(ctx, {
          kind: "access_installed_card",
          cardId: cands[0]!,
          cannotStealOrTrashAgenda: true,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: cands.map((id) => {
          const sid = rootServerOf(state, id);
          const seen = openCardName(state, id, "runner");
          return {
            id: `pinhole-access:${id}`,
            label:
              // A facedown card's name already says where it is.
              seen === state.cards[id]!.title && sid
                ? `Access ${seen} in the root of ${serverLabel(sid)}`
                : `Access ${seen}`,
            effect: access(id),
          };
        }),
        logLine: `${source.title} — instead of breaching, the Runner chooses 1 card in the root of another server to access (CR ${CR.ifSuccessfulReplacesBreach.number}).`,
      });
      return { ok: true };
    }

    case "access_set_aside": {
      // Khusyuk: "Access 1 of the set-aside cards. The Corp shuffles the
      // set-aside cards into R&D." The access replaces the breach and is
      // not one (CR 6.7.4b); it goes through the access procedure (CR 7.1).
      const pick = action.cardId;
      if (state.cards[pick]?.zone !== "corp:set-aside") {
        log(state, `${source.title} — Khusyuk access: card not set aside.`);
        shuffleSetAsideIntoRd(state, source.title);
        return { ok: true };
      }
      accessCardOutsideBreach(state, {
        sourceId,
        cardId: pick,
        then: fx.do({ kind: "shuffle_set_aside_into_rd" }),
      });
      return { ok: true };
    }

    case "access_random_hq": {
      // Detente: "the Runner may access 1 card in HQ at random". An access,
      // not a breach, through the access procedure (CR 7.1); accessing does
      // not turn the card faceup (CR 7.1.2).
      const hq = state.corp.hand;
      if (hq.length === 0) {
        log(state, `${source?.title ?? "Detente"} — HQ is empty.`);
        return { ok: true };
      }
      const cardId = hq[Math.floor(random(state) * hq.length)]!;
      log(
        state,
        `${source?.title ?? "Detente"} — the Runner accesses a random card from HQ (CR ${CR.hqRandomCandidate.number}).`,
      );
      accessCardOutsideBreach(state, { sourceId, cardId });
      return { ok: true };
    }

    case "access_installed_card": {
      const card = state.cards[action.cardId];
      if (!card || !isInstalled(state, action.cardId)) {
        log(state, `Access installed card — not installed.`);
        return { ok: true };
      }
      // "The Runner accesses that card" (Otoroshi): now, not at a later
      // breach (CR 7.1.1, 1.2.1); it is no breach (CR 6.7.4b).
      accessCardOutsideBreach(state, {
        sourceId,
        cardId: action.cardId,
        ...(action.cannotStealOrTrashAgenda
          ? { cannotStealOrTrashAgenda: true }
          : {}),
      });
      return { ok: true };
    }

    case "climactic_register_bonus_access": {
      const amount = Math.max(0, action.amount ?? 2);
      state.turn.climacticBonusAccessOnFirstHqRdBreach = amount;
      log(
        state,
        `${source.title} — first HQ or R&D breach this turn: access +${amount}.`,
      );
      return { ok: true };
    }

    case "name_agenda": {
      if (!state.run) {
        log(state, `Whistleblower name — no run.`);
        return { ok: true };
      }
      state.run.whistleblowerNamedTitle = action.title;
      log(
        state,
        `${source.title} — name ${action.title}; next access of that agenda this run is stolen ignoring costs.`,
      );
      return { ok: true };
    }

    case "queue_breaches_after_current": {
      if (!state.run) {
        log(state, `queue_breaches_after_current — no active run.`);
        return { ok: true };
      }
      if (!state.run.queuedBreachesAfterCurrent) {
        state.run.queuedBreachesAfterCurrent = [];
      }
      for (const server of action.servers) {
        state.run.queuedBreachesAfterCurrent.push({
          server: server as import("../../state/types/servers.js").ServerId,
          ...(action.cannotAccessRoot ? { cannotAccessRoot: true } : {}),
        });
      }
      log(
        state,
        `${source.title} — queue breaches after current: ${action.servers.join(
          ", ",
        )}${action.cannotAccessRoot ? " (cannot access root)" : ""}.`,
      );
      return { ok: true };
    }

    case "bonus_access": {
      if (!state.run) {
        return {
          ok: false,
          error: "bonus_access requires an active run.",
          cites: [CR.breach],
        };
      }
      const n = action.amount;
      if (action.oncePerTurn === "mercury") {
        state.turn.mercuryBreachBonusUsedThisTurn = true;
      }
      if (n <= 0) return { ok: true };
      state.run.bonusAccess = (state.run.bonusAccess ?? 0) + n;
      log(
        state,
        `${source.title} — +${n} bonus access (CR ${CR.breach.number}).`,
      );
      return { ok: true };
    }

    case "restrict_run_access": {
      if (!state.run) {
        log(state, `restrict_run_access — no active run.`);
        return { ok: true };
      }
      const ids = action.cardIdsFromSource
        ? [sourceId]
        : (action.cardIds ?? []);
      if (action.mode === "only_source") {
        state.run.accessOnlyCardIds = [
          ...(state.run.accessOnlyCardIds ?? []),
          ...ids,
        ];
      } else {
        state.run.forbiddenAccessCardIds = [
          ...(state.run.forbiddenAccessCardIds ?? []),
          ...ids,
        ];
      }
      applyRunAccessRestrictions(state);
      log(
        state,
        `Run access restricted (${action.mode}) for ${ids.join(", ")}.`,
      );
      return { ok: true };
    }

    case "cap_run_access_remaining": {
      // "The Runner cannot access more than N cards during this run": once
      // N different cards are accessed, no other card may be; never the
      // breach's random access limit (CR 1.2.2, 7.3.6, 7.4.2b).
      if (!state.run) return { ok: true };
      state.run.accessCapThisRun = Math.min(
        state.run.accessCapThisRun ?? action.max,
        action.max,
      );
      log(
        state,
        `${source.title} — the Runner cannot access more than ${state.run.accessCapThisRun} card(s) this run.`,
      );
      // A card the Runner is now prohibited from accessing ceases to be a
      // candidate (CR 7.4.2).
      applyRunAccessRestrictions(state);
      return { ok: true };
    }
    case "ss_activate_by_any_means": {
      state.turn.ssByAnyMeansActive = true;
      log(
        state,
        `${source?.title ?? "By Any Means"} — remainder of turn: access not in Archives → trash + 1 meat.`,
      );
      return { ok: true };
    }
    case "may_breach_instead_code_siphon": {
      if (breachAlreadyReplaced(state, sourceId)) return { ok: true };
      // Decided when the breach would begin (CR 6.7.4c).
      if (deferBreachInsteadDecision(state, sourceId, action))
        return { ok: true };
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "code-siphon-decline",
            label: "Breach R&D normally",
            effect: fx.gainCredits("runner", 0),
          },
          {
            id: "code-siphon-search",
            label: "Instead of breaching: search stack for a program",
            effect: fx.do({ kind: "breach_instead_code_siphon" }),
          },
        ],
      });
      return { ok: true };
    }
    case "breach_instead_code_siphon": {
      // "Search your stack for 1 program. Install it, paying 3[credit] less
      // for each piece of ice protecting R&D, and then take 1 tag." Only a
      // program that can be installed can be found (CR 8.7.2b); the search
      // may find nothing (CR 8.7.2e); the stack is shuffled once the search
      // is complete, before the install (CR 8.7.3). The install is the
      // Runner install procedure (CR 8.5.16).
      const spec = {
        from: "stack" as const,
        discount: (state.servers.rd?.ice.length ?? 0) * 3,
      };
      if (!action.cardIds) {
        if (state.run) state.run.skipBreach = true;
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "runner",
            candidates: state.runner.deck.filter(
              (id) =>
                state.cards[id]?.type === "program" &&
                runnerEffectCanInstall(state, id, spec),
            ),
            count: 1,
            search: true,
            purpose: "resume",
            label: "install",
            resume: { kind: "breach_instead_code_siphon" },
          }),
        );
      }
      const id = action.cardIds.find((cid) => state.runner.deck.includes(cid));
      shuffleRunnerStack(state);
      noteSearchConditionalAbilities(state);
      if (!id) {
        // "Install it ... and then take 1 tag" has no "if able": with no
        // program found the install is skipped and the tag is still taken
        // (CR 1.2.4).
        log(state, `Code Siphon — no program found; shuffle the stack.`);
        return evalEffect(ctx, fx.do({ kind: "give_tags", amount: 1 }));
      }
      // The tag goes through the tag procedure, so it can be avoided
      // (CR 9.9.6a).
      return evalEffect(ctx, {
        op: "seq",
        effects: [
          installRunnerCardEffect(id, spec),
          fx.do({ kind: "give_tags", amount: 1 }),
        ],
      });
    }
    case "may_breach_instead_diversion_funds_ka": {
      if (breachAlreadyReplaced(state, sourceId)) return { ok: true };
      // Decided when the breach would begin (CR 6.7.4c).
      if (deferBreachInsteadDecision(state, sourceId, action))
        return { ok: true };
      if (!state.run || state.run.attackedServerId !== "hq") {
        log(state, `Diversion of Funds — not a successful HQ run.`);
        return { ok: true };
      }
      const maxLose = Math.min(5, state.corp.credits);
      const options: Array<{
        id: string;
        label: string;
        effect: ReturnType<typeof fx.do>;
      }> = [
        {
          id: "breach",
          label: "Breach HQ",
          effect: fx.do({ kind: "gain_credits", side: "runner", amount: 0 }),
        },
      ];
      for (let n = 0; n <= maxLose; n++) {
        options.push({
          id: `divert:${n}`,
          label:
            n === 0
              ? "Force Corp to lose 0¢"
              : `Force Corp to lose ${n}¢; gain ${n}¢`,
          effect: fx.do({
            kind: "resolve_diversion_of_funds",
            loseAmount: n,
          }),
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        logLine: `Diversion of Funds — may instead of breaching HQ.`,
      });
      return { ok: true };
    }

    case "ka_black_hat_bonus_access": {
      // Each Black Hat adds its own 2 (read at each HQ or R&D breach).
      state.turn.kaBlackHatBonusAccess =
        (state.turn.kaBlackHatBonusAccess ?? 0) + 2;
      log(
        state,
        `Black Hat — +2 access whenever you breach HQ or R&D remainder of turn.`,
      );
      return { ok: true };
    }
    case "breach_hq": {
      const hq = [...state.corp.hand];
      if (hq.length === 0 || !state.run) {
        log(state, `Kitsune — no cards in HQ.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "decline",
            label: "Do not breach HQ",
            effect: fx.gainCredits("corp", 0),
          },
          ...hq.map((id) => ({
            id: `kitsune:${id}`,
            label: `Choose ${state.cards[id]!.title} — breach HQ`,
            effect: fx.do({ kind: "breach_hq_resolve", cardId: id }),
          })),
        ],
      });
      return { ok: true };
    }
    case "breach_hq_resolve": {
      const cardId = (action as { cardId: string }).cardId;
      if (!state.run) return { ok: true };
      // Kitsune: "the Runner breaches HQ. During this breach, the Runner
      // cannot access cards in the root of HQ, and the first card they
      // access must be the chosen card. When the breach ends, trash this
      // ice." A breach of its own during the encounter, which resumes
      // after it unless Kitsune is gone (CR 7.3.1); during another breach it
      // waits for that one to end (CR 7.3.8).
      breachServerNow(state, sourceId, "hq", {
        cannotAccessRoot: true,
        firstAccessCardId: cardId,
        trashIceAtBreachEnd: sourceId,
      });
      log(state, `Kitsune — breach HQ; the chosen card is accessed first.`);
      // Stryker disable next-line CallExpression: the choice this resolves arms the breach too
      armNestedBreachIfPending(state);
      return { ok: true };
    }
    case "shattered_remains_access": {
      const adv = source?.advancementCounters ?? 0;
      if (adv <= 0) {
        log(state, `Shattered Remains — no advancement counters.`);
        return { ok: true };
      }
      // "You may pay 1[credit]" is a cost only a Corp with 1 credit can pay
      // (CR 1.16.11a).
      if (!canPayForAbility(ctx, "corp", 1)) return { ok: true };
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "decline",
            label: "Do not pay 1¢",
            effect: fx.gainCredits("corp", 0),
          },
          {
            id: "pay",
            label: `Pay 1¢ — trash ${adv} hardware`,
            effect: fx.do({
              kind: "pay_shattered_remains",
              hardwareCount: adv,
            }),
          },
        ],
      });
      return { ok: true };
    }
    case "breach_archives": {
      // Hades Shard: "Breach Archives. You cannot access cards in the root
      // of Archives during this breach." A breach of its own: during a run
      // the attacked server does not change (CR 7.3.1).
      breachServerNow(state, sourceId, "archives", { cannotAccessRoot: true });
      log(state, `${source.title} — breach Archives (no root access).`);
      return { ok: true };
    }
    case "may_breach_instead_keyhole": {
      if (breachAlreadyReplaced(state, sourceId)) return { ok: true };
      // Printed: "If successful, instead of breaching R&D, look at the top
      // 3 cards of R&D." There is no "may": the Runner does not breach.
      if (!state.run || state.run.attackedServerId !== "rd") {
        log(state, `Keyhole — not a successful R&D run.`);
        return { ok: true };
      }
      // Stryker disable LogicalOperator,ObjectLiteral,BooleanLiteral: equivalent: breach_instead_keyhole is handled here and always returns { ok: true }, so the fallback never runs
      return (
        applyAccessKinds(ctx, { kind: "breach_instead_keyhole" }) ?? {
          ok: true,
        }
      );
    }
    // Stryker restore LogicalOperator,ObjectLiteral,BooleanLiteral
    case "breach_instead_keyhole": {
      if (state.run) state.run.skipBreach = true;
      // Deck top is index 0 (commitDraw shifts).
      const looked: string[] = state.corp.deck.splice(0, 3);
      // Only the Runner looks (CR 1.21.2): the cards are not turned faceup,
      // and the log does not name them.
      lookAtCards(state, looked, sourceId, "runner");
      state.turn.rdLookedCards = looked;
      log(
        state,
        `Keyhole — the Runner looks at the top ${looked.length} card(s) of R&D instead of breaching.`,
      );
      // The Runner trashes 1 of the looked cards, whatever its type, then
      // R&D is shuffled.
      if (looked.length === 0) {
        state.turn.rdLookedCards = [];
        shuffleInPlace(state, state.corp.deck);
        log(state, `Keyhole — R&D is empty; shuffle R&D.`);
        return { ok: true };
      }
      if (looked.length === 1) {
        // Stryker disable LogicalOperator,ObjectLiteral,BooleanLiteral: equivalent: trash_looked_program is handled there and always returns { ok: true }, so the fallback never runs
        return (
          applyRunnerInstalledTrashKinds(ctx, {
            kind: "trash_looked_program",
            cardId: looked[0]!,
          }) ?? { ok: true }
        );
      }
      // Stryker restore LogicalOperator,ObjectLiteral,BooleanLiteral
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: looked.map((id) => ({
          id: `keyhole-trash:${id}`,
          label: `Trash ${state.cards[id]!.title}`,
          effect: fx.do({ kind: "trash_looked_program", cardId: id }),
        })),
      });
      return { ok: true };
    }

    case "breach_reduce_access_remainder_of_run": {
      const amount = action.amount ?? 1;
      if (!state.run) {
        log(state, `SYNC BRE — no active run.`);
        return { ok: true };
      }
      state.run.breachAccessReduction =
        (state.run.breachAccessReduction ?? 0) + amount;
      log(
        state,
        `SYNC BRE — Runner accesses ${amount} fewer card(s) on each breach this run.`,
      );
      return { ok: true };
    }

    case "dtwn_rng_key": {
      // Name a number 0..20 (practical bound).
      const options = Array.from({ length: 21 }, (_, n) => ({
        id: `rng:${n}`,
        label: `Name ${n}`,
        effect: fx.do({ kind: "dtwn_rng_key_set_number", named: n }),
      }));
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        logLine: `RNG Key — name a number.`,
      });
      return { ok: true };
    }

    case "dtwn_rng_key_set_number": {
      if (!state.run) return { ok: true };
      state.run.dtwnRngKeyNamedNumber = action.named;
      nameCardInRun(state.run, "dtwnRngKeySourceId", sourceId);
      state.run.dtwnRngKeyPendingReveal = true;
      log(
        state,
        `RNG Key — named ${action.named}; reveal next access this run.`,
      );
      return { ok: true };
    }

    case "dtwn_rng_key_reward": {
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "credits",
            label: "Gain 3¢",
            effect: fx.do({ kind: "gain_credits", side: "runner", amount: 3 }),
          },
          {
            id: "draw",
            label: "Draw 2 cards",
            effect: fx.do({ kind: "draw", side: "runner", amount: 2 }),
          },
        ],
      });
      return { ok: true };
    }

    case "breach_instead_wanton_destruction": {
      if (breachAlreadyReplaced(state, sourceId)) return { ok: true };
      // Decided when the breach would begin (CR 6.7.4c).
      if (deferBreachInsteadDecision(state, sourceId, action))
        return { ok: true };
      const clicks = state.runner.clicks;
      // "You may": declining leaves the breach of HQ as normal; only the
      // replacement skips it (CR 6.7.4c, 9.6.9).
      const opts: { id: string; label: string; effect: Effect }[] = [
        {
          id: "wanton-decline",
          label: "Breach HQ",
          effect: fx.gainCredits("runner", 0),
        },
      ];
      for (let n = 1; n <= clicks; n++) {
        opts.push({
          id: `wanton:${n}`,
          label: `Instead of breaching: spend ${n} [click], the Corp trashes ${n} from HQ at random`,
          effect: fx.seq(
            fx.do({ kind: "set_skip_breach" }),
            fx.do({ kind: "spend_wanton_clicks_trash_hq", amount: n }),
          ),
        });
      }
      openPendingChoose(state, { sourceId, chooser: "runner", options: opts });
      return { ok: true };
    }

    case "spend_wanton_clicks_trash_hq": {
      const { amount } = action;
      if (!action.paid) {
        return spendClicksThen(
          ctx,
          "runner",
          amount,
          fx.do({ kind: "spend_wanton_clicks_trash_hq", amount, paid: true }),
        );
      }
      const hq = [...state.corp.hand];
      for (let i = 0; i < amount && hq.length > 0; i++) {
        const idx = Math.floor(random(state) * hq.length);
        const id = hq.splice(idx, 1)[0]!;
        const card = state.cards[id]!;
        // "Force the Corp to trash": the Corp carries it out (CR 1.14.5).
        // Not visible to the Runner when trashed: facedown (CR 4.4.6b).
        trashCard(state, id, { by: "corp" });
        log(state, `Wanton Destruction — trash ${card.title} from HQ.`);
      }
      return { ok: true };
    }

    case "top_hat_may_instead_of_breach": {
      const n = Math.max(1, action.n ?? 5);
      if (!state.run || state.run.attackedServerId !== "rd") {
        log(state, `Top Hat — no successful R&D run.`);
        return { ok: true };
      }
      const ordered = state.corp.deck.slice(0, n);
      if (ordered.length === 0) {
        log(state, `Top Hat — R&D empty.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          ...ordered.map((id) => ({
            id: `top-hat-access:${id}`,
            label: `Access ${openCardName(state, id, "runner")}`,
            effect: fx.do({
              kind: "top_hat_access_instead_of_breach",
              cardId: id,
            }),
          })),
          {
            id: "top-hat-decline",
            label: "Breach R&D normally",
            effect: fx.do({ kind: "gain_credits", side: "runner", amount: 0 }),
          },
        ],
        logLine: `Top Hat — may access 1 of top ${ordered.length} instead of breach.`,
      });
      return { ok: true };
    }

    case "top_hat_access_instead_of_breach": {
      const cardId = action.cardId;
      if (!state.run || !cardId || !state.corp.deck.includes(cardId)) {
        log(state, `Top Hat — chosen card not on R&D.`);
        return { ok: true };
      }
      state.run.skipBreach = true;
      // An access in place of the breach, not one (CR 6.7.4b).
      accessCardOutsideBreach(state, { sourceId, cardId });
      log(
        state,
        `Top Hat — access ${state.cards[cardId]!.title} instead of breaching R&D.`,
      );
      return { ok: true };
    }

    case "force_encounter_accessed_ice": {
      const iceId = state.run?.accessingCardId ?? sourceId;
      const ice = state.cards[iceId];
      if (!ice || ice.type !== "ice") {
        log(state, `force_encounter — no ice to encounter.`);
        return { ok: true };
      }
      ice.faceup = true;
      if (state.run) {
        const parent = state.run.encounter;
        if (parent && parent.iceId !== iceId) {
          state.run.suspendedEncounter = structuredClone(parent);
          state.run.resumeEncounterIceId = parent.iceId;
          carryEarlierNames(state.run, "encounter", "suspendedEncounter");
          carryEarlierNames(
            state.run,
            "encounter.iceId",
            "resumeEncounterIceId",
          );
          log(
            state,
            `After ${ice.title}, return to ${state.cards[parent.iceId]?.title ?? parent.iceId}'s subroutines (CR ${CR.forcedEncounter.number}).`,
          );
        } else {
          state.run.resumeAccessAfterReencounter = true;
        }
        state.run.forceEncounterIceId = iceId;
        state.run.reencounterIceId = iceId;
        state.run.pendingReencounterIceId = undefined;
        state.run.encounter = null;
      }
      log(state, `Runner encounters ${ice.title} (Archangel access).`);
      return { ok: true };
    }

    case "breach_instead_cbi_raid": {
      if (breachAlreadyReplaced(state, sourceId)) return { ok: true };
      // Printed: instead of breaching HQ, the Corp adds all cards in HQ to
      // the top of R&D in the order of their choice (CR 1.2.1).
      if (!state.run) return { ok: true };
      state.run.skipBreach = true;
      return offerCbiRaidHqToRd(ctx);
    }
    case "may_corp_pay_credits_else_breach": {
      const credits = action.credits ?? 1;
      const server = action.server ?? "rd";
      const cannotAccessRoot = action.cannotAccessRoot ?? true;
      const breach = fx.do({
        kind: "breach_server_during_encounter" as const,
        server,
        cannotAccessRoot,
      });
      if (!canPayForAbility(ctx, "corp", credits)) {
        return applyAccessKinds(ctx, {
          kind: "breach_server_during_encounter",
          server,
          cannotAccessRoot,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "pay",
            label: `Pay ${credits}¢`,
            effect: fx.do({ kind: "corp_pay_credits", amount: credits }),
          },
          {
            id: "breach",
            label: `Do not pay — Runner breaches ${server}${
              cannotAccessRoot ? " (no root)" : ""
            }`,
            effect: breach,
          },
        ],
        logLine: `Corp may pay ${credits}¢ or the Runner breaches ${server}${
          cannotAccessRoot ? " without root access" : ""
        }.`,
      });
      return { ok: true };
    }
    case "breach_server_during_encounter": {
      const server = action.server ?? "rd";
      const cannotAccessRoot = action.cannotAccessRoot ?? true;
      if (!state.run) {
        breachServerNow(state, sourceId, server, { cannotAccessRoot });
        log(
          state,
          `${state.cards[sourceId]?.title ?? sourceId} — pending standalone breach of ${server}.`,
        );
        return { ok: true };
      }
      if (state.run.breaching || state.run.breached) {
        state.run.queuedBreachesAfterCurrent = [
          ...(state.run.queuedBreachesAfterCurrent ?? []),
          { server, ...(cannotAccessRoot ? { cannotAccessRoot: true } : {}) },
        ];
        log(
          state,
          `${state.cards[sourceId]?.title ?? sourceId} — ${server} breach waits until the current breach ends (CR ${CR.consecutiveBreaches.number}).`,
        );
        return { ok: true };
      }
      state.run.pendingNestedBreach = {
        server,
        cannotAccessRoot,
        resumeIceId: state.run.encounter?.iceId ?? sourceId,
      };
      carryEarlierNames(
        state.run,
        "encounter.iceId",
        "pendingNestedBreach.resumeIceId",
      );
      log(
        state,
        `${state.cards[sourceId]?.title ?? sourceId} — Runner will breach ${server}${
          cannotAccessRoot ? " (cannot access root)" : ""
        } mid-encounter.`,
      );
      return { ok: true };
    }

    case "analog_dreamers_run_rd": {
      state.turn.ccAnalogDreamersRun = true;
      state.pendingStartRun = { sourceId, serverId: "rd" };
      log(state, `Analog Dreamers — run R&D.`);
      return { ok: true };
    }

    case "may_breach_instead_analog_dreamers": {
      if (breachAlreadyReplaced(state, sourceId)) return { ok: true };
      if (!state.run || state.run.attackedServerId !== "rd") {
        log(state, `Analog Dreamers — not a successful R&D run.`);
        return { ok: true };
      }
      const candidates: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.root) {
          const c = state.cards[id];
          if (!c) continue;
          if (c.rezzed) continue;
          if (c.type === "ice") continue;
          if ((c.advancementCounters ?? 0) > 0) continue;
          candidates.push(id);
        }
      }
      const options: Array<{ id: string; label: string; effect: Effect }> = [
        {
          id: "breach",
          label: "Breach R&D",
          effect: {
            op: "do",
            action: { kind: "gain_credits", side: "runner", amount: 0 },
          },
        },
      ];
      for (const id of candidates) {
        options.push({
          id: `ad-shuffle:${id}`,
          // A facedown card is named by where it is (CR 4.6.3, 10.2.2a).
          label: `Shuffle ${openCardName(state, id, "runner")} into R&D`,
          effect: {
            op: "do" as const,
            action: {
              kind: "shuffle_into_rd" as const,
              cardId: id,
            },
          },
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        logLine: `Analog Dreamers — may instead of breaching R&D.`,
      });
      return { ok: true };
    }

    case "access_n": {
      // Counter Surveillance: "instead of breaching ... access that many
      // cards in and/or in the root of the attacked server". The run goes
      // on to access with that fixed total, by the breach's procedure but
      // not breaching (CR 7.1.10).
      const amount = action.amount ?? 0;
      if (amount <= 0 || !state.run) {
        log(state, `Counter Surveillance — access 0.`);
        return { ok: true };
      }
      state.run.accessTotal = amount;
      reopenBreachUnlessAccessForbidden(state);
      log(
        state,
        `Counter Surveillance — access ${amount} in or in the root of ${state.run.attackedServerId}.`,
      );
      return { ok: true };
    }
    case "breach_instead_singularity_trash_root": {
      if (breachAlreadyReplaced(state, sourceId)) return { ok: true };
      if (!state.run) {
        log(state, `Singularity — no active run.`);
        return { ok: true };
      }
      // The printed replacement of the breach has no "may", so it is not
      // optional (CR 6.7.4c).
      log(
        state,
        `Singularity — instead of breaching, trash all cards in the server root.`,
      );
      return evalEffect(
        ctx,
        fx.seq(
          fx.do({ kind: "set_run_skip_breach" }),
          fx.do({ kind: "trash_attacked_server_root" }),
        ),
      );
    }

    case "information_sifting_corp_split_hq": {
      // Printed: the Corp separates all cards in HQ into 2 facedown piles;
      // the Runner then chooses one pile to access (CR 1.2.1).
      if (!state.run) return { ok: true };
      state.run.skipBreach = true;
      const hq = [...state.corp.hand];
      if (hq.length === 0) {
        log(state, `Information Sifting — HQ empty.`);
        return { ok: true };
      }
      state.turn.tlmInfoSiftPileA = [];
      state.turn.tlmInfoSiftPileB = [];
      state.turn.tlmInfoSiftRemaining = hq;
      return offerInfoSiftAssign(ctx);
    }

    case "place_info_sift_card_continue": {
      const remaining = state.turn.tlmInfoSiftRemaining ?? [];
      const cardId = action.cardId;
      if (!remaining.includes(cardId)) return { ok: true };
      state.turn.tlmInfoSiftRemaining = remaining.filter((id) => id !== cardId);
      if (action.pile === "b") {
        state.turn.tlmInfoSiftPileB = [
          ...(state.turn.tlmInfoSiftPileB ?? []),
          cardId,
        ];
      } else {
        state.turn.tlmInfoSiftPileA = [
          ...(state.turn.tlmInfoSiftPileA ?? []),
          cardId,
        ];
      }
      log(
        state,
        `Information Sifting — ${state.cards[cardId]?.title ?? cardId} → pile ${action.pile.toUpperCase()}.`,
      );
      return offerInfoSiftAssign(ctx);
    }

    case "access_pile": {
      // Information Sifting: "access each card in the chosen pile". Each is
      // a separate access, not a breach (CR 7.1.9). The piles are facedown,
      // so the Runner cannot tell the cards apart: they are accessed in the
      // pile's order. A card no longer in HQ is no longer in the pile.
      const pile =
        action.cardIds ??
        (action.pile === "b"
          ? (state.turn.tlmInfoSiftPileB ?? [])
          : (state.turn.tlmInfoSiftPileA ?? []));
      state.turn.tlmInfoSiftPileA = undefined;
      state.turn.tlmInfoSiftPileB = undefined;
      const left = pile.filter((id) => state.cards[id]?.zone === "corp:hq");
      const [first, ...rest] = left;
      if (!first) return { ok: true };
      if (action.cardIds === undefined) {
        log(
          state,
          `Information Sifting — access ${left.length} card(s) from the chosen pile (CR ${CR.accessByOtherMethod.number}).`,
        );
      }
      accessCardOutsideBreach(state, {
        sourceId,
        cardId: first,
        ...(rest.length > 0
          ? {
              then: fx.do({
                kind: "access_pile",
                pile: action.pile,
                cardIds: rest,
              }),
            }
          : {}),
      });
      return { ok: true };
    }

    case "choose_turning_wheel_central_bonus_access": {
      if (!state.run) {
        log(state, `The Turning Wheel — no active run.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "hq",
            label: "HQ — +1 access when breaching HQ this run",
            effect: fx.do({
              kind: "turning_wheel_set_bonus_access",
              server: "hq",
            }),
          },
          {
            id: "rd",
            label: "R&D — +1 access when breaching R&D this run",
            effect: fx.do({
              kind: "turning_wheel_set_bonus_access",
              server: "rd",
            }),
          },
        ],
      });
      return { ok: true };
    }

    case "turning_wheel_set_bonus_access": {
      if (!state.run) return { ok: true };
      const server = action.server === "rd" ? "rd" : "hq";
      state.run.tlmTurningWheelBonusServer = server;
      state.run.bonusAccess = (state.run.bonusAccess ?? 0) + 1;
      log(
        state,
        `The Turning Wheel — +1 access when breaching ${server.toUpperCase()} this run.`,
      );
      return { ok: true };
    }
    case "may_install_instead_of_breach": {
      // Eden Shard, Hades Shard, Utopia Shard: "Whenever you make a
      // successful run on R&D (Archives, HQ), instead of breaching it, you
      // may install this resource from your grip, ignoring all costs." The
      // Runner may breach instead (CR 9.6.9); a breach another replacement
      // already took leaves nothing to replace (CR 9.9.11a).
      // The card is in the grip: the log line does not name it (CR 10.2.2a).
      if (breachAlreadyReplaced(state, sourceId, "A card in the grip"))
        return { ok: true };
      if (!state.run) return { ok: true };
      // The ability works from the grip (CR 9.1.8b): a card that left it,
      // or a stand-in that did, asks nothing, and the question it would
      // have opened is not shown with a card now open to the Corp
      // (CR 10.2.2a).
      if (!state.runner.hand.includes(sourceId)) {
        log(state, `The Runner breaches as usual.`);
        return { ok: true };
      }
      const spec = { from: "grip" as const, ignoreCosts: "all" as const };
      // Until it is installed the card is in the grip, so no log line
      // names it (CR 10.2.2a); the choice is hidden from the Corp too
      // (choiceHiddenFrom). The Runner is asked even when no Shard can be
      // installed (another grip card stands in for it), so the Corp cannot
      // tell from the pause whether the grip holds one (CR 10.2.2b).
      const canInstall =
        gripInsteadOfBreachCards(state, state.run.attackedServerId).includes(
          sourceId,
        ) && runnerEffectCanInstall(state, sourceId, spec);
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "breach",
            label: `Breach ${serverLabel(state.run.attackedServerId)}`,
            effect: fx.gainCredits("runner", 0),
          },
          ...(canInstall
            ? [
                {
                  id: "install",
                  label: `Install ${source?.title ?? "it"} from grip, ignoring all costs, instead of breaching`,
                  effect: {
                    op: "seq" as const,
                    effects: [
                      fx.do({ kind: "set_skip_breach" }),
                      installRunnerCardEffect(sourceId, spec),
                    ],
                  },
                },
              ]
            : []),
        ],
        logLine: `The Runner may install a card from the grip instead of breaching.`,
        // One option or two: how many is hidden too while the card is
        // (CR 10.2.2a); a revealed Shard's choice is open (CR 10.2.3a).
        optionCountHidden: faceHiddenFromOpponent(state, sourceId),
      });
      return { ok: true };
    }

    default:
      return null;
  }
}
