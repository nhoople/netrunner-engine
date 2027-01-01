/**
 * Primitive kinds whose procedure is resolve.
 * The effect switch in eval.ts dispatches here.
 */
import { canPayCost } from "../../state/keywordsAndCredits/payability.js";
import { gainCredits } from "../../state/keywordsAndCredits/gainCredits.js";
import {
  payOffered,
  spendClicksThen,
} from "../keywordsAndCredits/paidOptions.js";
import { loseCredits } from "../../state/keywordsAndCredits/spendCredits.js";
import type { GameState } from "../../state/types/game.js";
import { revealCards } from "../../state/visibility/reveal.js";
import type { EffectCtx, EvalResult } from "../eval.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { accessCardOutsideBreach } from "../../state/access/accessOutsideBreach.js";
import { enterSetAside, moveCard } from "../../state/zones.js";
import {
  applyPatron,
  resolveBreachReplacement,
} from "../../timing/breachReplacementOrder.js";
import { CR } from "../../timing/labels.js";
import {
  findPendingAbility,
  resolveInWindow,
} from "../../state/triggers/pendingAbilities.js";
import { resolveStoredOrInlineConditionalInstance } from "../../state/triggers/storedTriggers.js";
import {
  deferContinuationBefore,
  effectResolutionBlocked,
} from "../continuation.js";
import { drawCards } from "../searchAndDeck/draw.js";
import { offerBurnerMoves } from "../searchAndDeck/searchAndArrange.js";
import { grantAbilityCredits } from "../keywordsAndCredits/abilityCreditGain.js";
import { evalEffect, applyPrimitive } from "../eval.js";
import { fx } from "../ir/fx.js";
import { chooseCards } from "./chooseCards.js";
import { shuffleRunnerSetAsideIntoStack } from "../install/runnerInstall.js";
import { runnerEffectCanInstall } from "../install/runnerEffectInstall.js";
import { installLabel } from "../install/runnerInstallFromGripKinds.js";

import { derezCard } from "../../state/rez/rez.js";
import { pickRandomSubset, shuffleInPlace } from "../../state/rng.js";
import { trashCard } from "../../state/hostingAndTrash/trash.js";
import { removeCardFromGame } from "../../state/uninstallAndPosition/uninstall.js";

export function applyResolveKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "resolve_gachapon": {
      const look = 6;
      const discount = 2;
      const aside: string[] = [];
      for (let i = 0; i < look && state.runner.deck.length > 0; i++) {
        aside.push(state.runner.deck.shift()!);
      }
      enterSetAside(state, aside, {
        side: "runner",
        faceup: true,
        replace: true,
      });
      log(
        state,
        `${source.title} — set aside top ${aside.length} card(s) of stack faceup.`,
      );
      // A program or virtual resource the Runner can install, paying 2 less
      // (CR 8.5.16; set aside per CR 4.8.3).
      const spec = { from: "set-aside" as const, discount };
      const installable = aside.filter((id) => {
        const c = state.cards[id]!;
        const fits =
          c.type === "program" ||
          (c.type === "resource" && (c.subtypes ?? []).includes("virtual"));
        return fits && runnerEffectCanInstall(state, id, spec);
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "gacha-decline",
            label: "Decline install",
            effect: {
              op: "do" as const,
              action: { kind: "install_gachapon_after_choice" as const },
            },
          },
          ...installable.map((id) => {
            return {
              id: `gacha-install:${id}`,
              label: installLabel(state, id, spec),
              effect: {
                op: "seq" as const,
                effects: [
                  {
                    op: "do" as const,
                    action: {
                      kind: "install_set_aside" as const,
                      cardId: id,
                      discount,
                    },
                  },
                  {
                    op: "do" as const,
                    action: { kind: "install_gachapon_after_choice" as const },
                  },
                ],
              },
            };
          }),
        ],
        logLine: `${source.title} — may install 1 program or virtual (−${discount}¢).`,
      });
      return { ok: true };
    }

    case "resolve_moon_pool": {
      // Each "up to" and each target is the Corp's choice (CR 1.15.2).
      if (!action.step) {
        // Removing Moon Pool from the game is its cost. A catalog that still
        // trashes it as the cost is caught here.
        if (source.zone !== "removed-from-game") {
          removeCardFromGame(state, sourceId);
          log(state, `${source.title} is removed from the game (Moon Pool).`);
        }
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: [...state.corp.hand],
            count: Math.max(0, action.trashHqMax),
            upTo: true,
            purpose: "resume",
            label: "trash from HQ",
            resume: { ...action, step: "trash" },
          }),
        );
      }
      if (action.step === "trash") {
        const picked = (action.cardIds ?? []).filter((id) =>
          state.corp.hand.includes(id),
        );
        // The Corp trashes them (CR 1.14.5); from HQ they go facedown (CR 4.4.6b).
        for (const id of picked) trashCard(state, id, { by: "corp" });
        log(state, `${source.title} — trash ${picked.length} card(s) from HQ.`);
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: state.corp.discardPile.filter(
              (id) => !state.cards[id].faceup,
            ),
            count: Math.max(0, action.revealArchivesMax),
            upTo: true,
            purpose: "resume",
            label: "reveal from Archives and shuffle into R&D",
            resume: { ...action, step: "reveal", cardIds: undefined },
          }),
        );
      }
      if (action.step === "reveal") {
        const revealed = (action.cardIds ?? []).filter((id) =>
          state.corp.discardPile.includes(id),
        );
        revealCards(state, revealed, sourceId);
        for (const id of revealed) {
          state.corp.discardPile = state.corp.discardPile.filter(
            (x) => x !== id,
          );
          state.corp.deck.push(id);
          state.cards[id].zone = "corp:rd";
          // Revealed, then facedown again once in R&D (CR 1.21.3).
          state.cards[id].faceup = false;
        }
        if (revealed.length > 0) {
          log(
            state,
            `${source.title} — ${revealed.length} revealed card(s) go from Archives into R&D.`,
          );
        }
        // R&D is shuffled even when no card goes into it (Moon Pool ruling,
        // 2022-10-22).
        shuffleInPlace(state, state.corp.deck);
        const agendas = revealed.filter(
          (id) => state.cards[id].type === "agenda",
        ).length;
        return evalEffect(ctx, {
          op: "do",
          action: {
            ...action,
            step: "advance",
            cardIds: undefined,
            agendasLeft: agendas,
          },
        });
      }
      // step "advance": for each agenda revealed, the Corp may place 1
      // advancement counter on an installed card of their choice.
      const left = action.agendasLeft ?? 0;
      if (left <= 0) return { ok: true };
      // "An installed card": placing a counter is not advancing, so the card
      // need not be one the Corp can advance, or the Corp's (CR 1.18.2).
      const targets: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of [...server.root, ...server.ice]) targets.push(id);
      }
      for (const id of state.runner.installed) targets.push(id);
      if (targets.length === 0) {
        log(
          state,
          `${source.title} — no installed card for an advancement counter.`,
        );
        return { ok: true };
      }
      const next: Effect = {
        op: "do",
        action: { ...action, step: "advance", agendasLeft: left - 1 },
      };
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        prompt: `${source.title}: place 1 advancement counter on an installed card (${left} left).`,
        options: [
          ...targets.map((id) => ({
            id: `advance:${id}`,
            label: `Place 1 advancement counter on ${state.cards[id].title}`,
            effect: {
              op: "seq" as const,
              effects: [
                {
                  op: "do" as const,
                  action: {
                    kind: "place_advancement_on_card" as const,
                    cardId: id,
                    amount: 1,
                  },
                },
                next,
              ],
            },
          })),
          { id: "decline", label: "Place none", effect: next },
        ],
      });
      return { ok: true };
    }

    case "resolve_simulation_reset": {
      // The Corp chooses the cards trashed and the cards shuffled back
      // (CR 1.15.2).
      if (!action.step) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: [...state.corp.hand],
            count: Math.max(0, action.trashHqMax),
            upTo: true,
            purpose: "resume",
            label: "trash from HQ",
            resume: { ...action, step: "trash" },
          }),
        );
      }
      if (action.step === "trash") {
        const picked = (action.cardIds ?? []).filter((id) =>
          state.corp.hand.includes(id),
        );
        // The Corp trashes them (CR 1.14.5); from HQ they go facedown (CR 4.4.6b).
        for (const id of picked) trashCard(state, id, { by: "corp" });
        log(state, `${source.title} — trash ${picked.length} card(s) from HQ.`);
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: [...state.corp.discardPile],
            count: picked.length,
            purpose: "resume",
            label: "shuffle into R&D from Archives",
            resume: {
              ...action,
              step: "shuffle",
              cardIds: undefined,
              trashed: picked.length,
            },
          }),
        );
      }
      const trashN = action.trashed ?? 0;
      const back = (action.cardIds ?? []).filter((id) =>
        state.corp.discardPile.includes(id),
      );
      for (const id of back) {
        state.corp.discardPile = state.corp.discardPile.filter((x) => x !== id);
        state.corp.deck.push(id);
        state.cards[id].zone = "corp:rd";
        state.cards[id].faceup = false;
      }
      if (back.length > 0) {
        shuffleInPlace(state, state.corp.deck);
        log(
          state,
          `${source.title} — shuffle ${back.length} from Archives into R&D.`,
        );
      }
      if (trashN > 0) {
        const drawn = drawCards(state, "corp", trashN);
        log(
          state,
          `${source.title} — Corp draws ${drawn} (requested ${trashN}).`,
        );
      }
      removeCardFromGame(state, sourceId);
      log(state, `${source.title} is removed from the game.`);
      return { ok: true };
    }

    case "resolve_deep_dive": {
      const setAsideN = Math.max(0, action.setAside ?? 8);
      const aside: string[] = [];
      for (let i = 0; i < setAsideN && state.corp.deck.length > 0; i++) {
        aside.push(state.corp.deck.shift()!);
      }
      enterSetAside(state, aside, {
        side: "corp",
        faceup: true,
        bag: "corpSetAside",
        replace: true,
      });
      log(
        state,
        `${source.title} — set aside top ${aside.length} of R&D faceup.`,
      );
      // "Access 1 of those cards": the Runner chooses which (CR 1.2.1).
      offerDeepDivePick(state, sourceId, false);
      return { ok: true };
    }

    case "access_set_aside_pick": {
      if (action.cardId !== undefined) {
        // "Access 1 of those cards": an access through the access procedure,
        // so the Runner may trash it and must steal an agenda (CR 7.1.5,
        // 7.1.6). Not a breach (CR 7.1). Then the extra access is offered,
        // or after it the cards are shuffled back.
        accessCardOutsideBreach(state, {
          sourceId,
          cardId: action.cardId,
          then: action.second
            ? fx.do({ kind: "shuffle_set_aside_into_rd" })
            : fx.do({
                kind: "access_set_aside_pick",
                accessedCardId: action.cardId,
              }),
        });
        return { ok: true };
      }
      if (action.second) {
        // "You may spend [click] to access another 1 of those cards": one
        // chance, one click (Deep Dive ruling 1).
        if (!action.paid) {
          if (!canPayCost(state, "runner", { clicks: 1 })) {
            shuffleSetAsideIntoRd(state, source.title);
            return { ok: true };
          }
          return spendClicksThen(
            ctx,
            "runner",
            1,
            fx.do({ ...action, paid: true }),
          );
        }
        log(state, `${source.title} — spend [click] to access another card.`);
        // "Another 1 of those cards": not the one already accessed.
        offerDeepDivePick(state, sourceId, true, action.accessedCardId);
        return { ok: true };
      }
      const left = (state.corp.corpSetAside ?? []).filter(
        (id) =>
          state.cards[id]?.zone === "corp:set-aside" &&
          id !== action.accessedCardId,
      );
      if (canPayCost(state, "runner", { clicks: 1 }) && left.length > 0) {
        openPendingChoose(state, {
          sourceId,
          chooser: "runner",
          options: [
            {
              id: "deep-dive-spend-click",
              label: "Spend [click] to access another card",
              effect: fx.do({
                kind: "access_set_aside_pick",
                second: true,
                ...(action.accessedCardId
                  ? { accessedCardId: action.accessedCardId }
                  : {}),
              }),
            },
            {
              id: "deep-dive-done",
              label: "Do not access another card",
              effect: fx.do({ kind: "shuffle_set_aside_into_rd" }),
            },
          ],
        });
        return { ok: true };
      }
      shuffleSetAsideIntoRd(state, source.title);
      return { ok: true };
    }

    case "shuffle_set_aside_into_rd": {
      shuffleSetAsideIntoRd(state, source.title);
      return { ok: true };
    }

    case "resolve_realloc": {
      const [iceId, ...rest] = action.iceIds;
      if (!iceId) return { ok: true };
      const ice = state.cards[iceId];
      if (ice) {
        // "Gain credits equal to its printed rez cost": a card's rezCost is
        // copied from its definition and no effect writes it, so it is the
        // printed cost, not the cost as modified (CR 1.16.2a).
        const gain = ice.rezCost ?? 0;
        // Stryker disable next-line StringLiteral: equivalent: with no side named the gain goes to the source card's own side, and only a Corp card does this
        const gained = grantAbilityCredits(ctx, "corp", gain);
        if (!gained.ok) return gained;
        const line = `realloc() — gain ${gain}¢ from ${ice.title}, then derez.`;
        if (!derezCard(state, iceId, { by: "corp", logLine: line })) {
          log(state, line);
        }
      }
      if (rest.length === 0) return { ok: true };
      const next = {
        op: "do" as const,
        action: {
          kind: "resolve_realloc" as const,
          iceIds: rest,
        },
      };
      // Stryker disable next-line ConditionalExpression: equivalent: with nothing open, what is put off goes on at once
      if (effectResolutionBlocked(state)) {
        deferContinuationBefore(state, { sourceId, effects: [next] });
        return { ok: true };
      }
      return applyPrimitive(ctx, { kind: "resolve_realloc", iceIds: rest });
    }

    case "resolve_breach_replacement": {
      if (action.mode === "patron") {
        const drawN = applyPatron(state, sourceId);
        if (drawN === null) return { ok: true };
        // The draw procedure, so draw limits and triggers apply (CR 8.4.2).
        return evalEffect(
          { state, sourceId },
          {
            op: "do",
            action: { kind: "draw", side: "runner", amount: drawN },
          },
        );
      }
      resolveBreachReplacement(state, action.mode);
      if (
        action.mode === "run_event" &&
        state.run?.onSuccessfulRunEffect &&
        state.run.runSourceId
      ) {
        return evalEffect(
          { state, sourceId: state.run.runSourceId },
          state.run.onSuccessfulRunEffect,
        );
      }
      return { ok: true };
    }

    case "resolve_account_siphon": {
      if (state.run) state.run.skipBreach = true;
      const lose = loseCredits(state, "corp", action.loseAmount, sourceId);
      const gain = lose * 2;
      gainCredits(state, "runner", gain, sourceId);
      log(
        state,
        `Account Siphon — Corp loses ${lose}¢; Runner gains ${gain}¢.`,
      );
      return applyPrimitive(ctx, { kind: "give_tags", amount: 2 });
    }

    case "resolve_vamp": {
      if (state.run) state.run.skipBreach = true;
      const spend = action.spendAmount;
      payOffered(ctx, "runner", spend);
      const lose = loseCredits(state, "corp", spend, sourceId);
      log(state, `Vamp — Runner spends ${spend}¢; Corp loses ${lose}¢.`);
      if (spend > 0) {
        return applyPrimitive(ctx, { kind: "give_tags", amount: 1 });
      }
      return { ok: true };
    }

    case "resolve_bioroid_subroutine": {
      // Ravana 1.0 resolves a subroutine on another bioroid ice. The Corp
      // chooses the target subroutine (CR 1.15.2), and two Ravanas with
      // nothing else to resolve are a mandatory loop whose length the Corp
      // names (CR 10.1.6a).
      return applyPrimitive(ctx, {
        kind: "resolve_subroutine_on_rezzed_ice",
        subtype: "bioroid",
        excludeSelf: true,
      });
    }

    case "resolve_ice_subroutine": {
      const ice = state.cards[action.iceId];
      const sub = ice?.subroutines?.[action.subIndex];
      if (!ice?.rezzed || !sub) {
        log(state, `${source.title} — that subroutine is no longer there.`);
        return { ok: true };
      }
      log(
        state,
        `Resolve "${sub.text}" on ${ice.title} (via ${source.title}).`,
      );
      return evalEffect({ state, sourceId: action.iceId }, sub.effect);
    }

    case "resolve_subroutine_on_rezzed_ice": {
      const subtype =
        typeof action.subtype === "string" ? action.subtype.toLowerCase() : "";
      // No card that uses this kind prints "may" (Orion, Wormhole, Upayoga,
      // Mycoweb, Ravana 1.0): the subroutine is resolved if there is one, and
      // the Corp chooses which (CR 1.2.1, 1.15.2). "Another" excludes the
      // source; Upayoga's "a piece of rezzed psi ice" does not.
      const excludeSelf = subtype.length === 0 || Boolean(action.excludeSelf);
      const isResolveOther = (effect: Effect | undefined): boolean =>
        effect?.op === "do" &&
        (effect.action.kind === "resolve_subroutine_on_rezzed_ice" ||
          effect.action.kind === "resolve_bioroid_subroutine");
      const picks: Array<{ iceId: string; subIndex: number }> = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.ice) {
          if (id === sourceId && excludeSelf) continue;
          const ice = state.cards[id];
          if (!ice?.rezzed) continue;
          if (
            subtype &&
            !(ice.subtypes ?? []).some((s) => s.toLowerCase() === subtype)
          ) {
            continue;
          }
          const subs = ice.subroutines ?? [];
          for (let i = 0; i < subs.length; i++) {
            picks.push({ iceId: id, subIndex: i });
          }
        }
      }
      if (picks.length === 0) {
        log(
          state,
          subtype
            ? `Resolve ${subtype} sub — no rezzed ${subtype} ice with subroutines.`
            : `${source.title} — no other rezzed ice with a subroutine.`,
        );
        return { ok: true };
      }
      const closedLoop = picks.every((pick) => {
        const ice = state.cards[pick.iceId];
        const subs = ice?.subroutines ?? [];
        return (
          subs.length > 0 && subs.every((sub) => isResolveOther(sub.effect))
        );
      });
      if (closedLoop) {
        openPendingChoose(state, {
          sourceId,
          chooser: "corp",
          loopCount: true,
          options: [
            {
              id: "loop-times:0",
              label: "Choose how many times the loop resolves",
              effect: fx.gainCredits("corp", 0),
            },
          ],
          logLine: `${source.title} — mandatory loop; choose how many times it resolves (CR ${CR.mandatoryLoop.number}).`,
        });
        return { ok: true };
      }
      // The subroutine resolves as its own ice's, so "this ice" in it is
      // that ice, not the source.
      const options: import("../ir/effect.js").ChoiceOption[] = picks.map(
        (p) => {
          const ice = state.cards[p.iceId]!;
          const sub = ice.subroutines![p.subIndex]!;
          return {
            id: `sub:${p.iceId}:${p.subIndex}`,
            label: `Resolve "${sub.text}" on ${ice.title}`,
            effect: {
              op: "do" as const,
              action: {
                kind: "resolve_ice_subroutine" as const,
                iceId: p.iceId,
                subIndex: p.subIndex,
              },
            },
          };
        },
      );
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        logLine: subtype
          ? `${source.title} — resolve a subroutine on rezzed ${subtype} ice.`
          : `${source.title} — resolve a subroutine on another rezzed ice.`,
      });
      return { ok: true };
    }

    case "resolve_spark_of_inspiration": {
      const discount = Math.max(0, action.discount ?? 10);
      const aside: string[] = [];
      let programId: string | null = null;
      while (state.runner.deck.length > 0) {
        const id = state.runner.deck.shift()!;
        aside.push(id);
        if (state.cards[id]!.type === "program") {
          programId = id;
          break;
        }
      }
      enterSetAside(state, aside, {
        side: "runner",
        faceup: true,
        replace: true,
      });
      log(
        state,
        `${source.title} — set aside ${aside.length} card(s) from stack faceup.`,
      );
      if (!programId) {
        shuffleRunnerSetAsideIntoStack(state);
        return { ok: true };
      }
      const prog = state.cards[programId]!;
      const spec = { from: "set-aside" as const, discount };
      if (!runnerEffectCanInstall(state, programId, spec)) {
        log(
          state,
          `${source.title} — cannot install ${prog.title}; shuffle set-aside.`,
        );
        shuffleRunnerSetAsideIntoStack(state);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "install",
            label: installLabel(state, programId, spec),
            effect: {
              op: "do" as const,
              action: {
                kind: "install_set_aside_program" as const,
                cardId: programId,
                discount,
              },
            },
          },
          {
            id: "decline",
            label: "Decline",
            effect: {
              op: "do" as const,
              action: { kind: "shuffle_runner_set_aside_into_stack" as const },
            },
          },
        ],
        logLine: `${source.title} — may install ${prog.title} (${discount}¢ discount).`,
      });
      return { ok: true };
    }

    case "resolve_fully_operational": {
      if (!action.repeat) {
        return applyPrimitive(ctx, { kind: "fully_operational_step" });
      }
      // The servers are counted, and the number locked in, when "Repeat this
      // process" resolves: after the first time (ruling 2019-04-27).
      let remotes = 0;
      for (const server of Object.values(state.servers)) {
        if (server.kind !== "remote") continue;
        if (server.root.length > 0 && server.ice.length > 0) remotes += 1;
      }
      log(
        state,
        `${source.title} — repeat ${remotes} time(s), once for each remote server with a card in its root and ice.`,
      );
      return applyPrimitive(ctx, {
        kind: "fully_operational_step",
        remaining: remotes,
      });
    }

    case "resolve_meeting_of_minds": {
      // "You may search your stack for 1 resource with the chosen subtype
      // and reveal it." The Runner is asked the same question whatever the
      // stack holds (CR 9.6.9, 10.2.2b), and the search may find none
      // (CR 8.7.2e).
      const subtype = action.subtype.toLowerCase();
      if (action.search) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "runner",
            candidates: state.runner.deck.filter((id) => {
              const c = state.cards[id];
              return (
                // Stryker disable next-line OptionalChaining,ConditionalExpression: every id in a deck, hand, discard pile or server root is a card in state.cards; equivalent in the pinned pool: only resources have the connection or virtual subtype
                c?.type === "resource" &&
                // Stryker disable next-line ArrayDeclaration: no subtype or type equals Stryker's placeholder string
                (c.subtypes ?? []).some((s) => s.toLowerCase() === subtype)
              );
            }),
            count: 1,
            search: true,
            purpose: "resume",
            // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
            label: "reveal and add to the grip",
            resume: {
              kind: "meeting_of_minds_fetch",
              // Stryker disable next-line ArrayDeclaration: chooseCards replaces cardIds with the picks when it resumes
              cardIds: [],
              subtype: action.subtype,
            },
          }),
        );
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "decline-search",
            label: "Decline to search",
            effect: {
              op: "do",
              action: {
                kind: "reveal_gain",
                subtype: action.subtype,
              },
            },
          },
          {
            // Stryker disable next-line StringLiteral: equivalent: an option id only has to differ from the other options' ids, and tests pick this option by its label
            id: "search",
            label: `Search stack for a ${subtype} resource`,
            effect: {
              op: "do",
              action: {
                kind: "resolve_meeting_of_minds",
                subtype: action.subtype,
                search: true,
              },
            },
          },
        ],
        logLine: `Meeting of Minds — may search stack for a ${subtype} resource.`,
      });
      return { ok: true };
    }

    case "resolve_burner": {
      const revealN = Math.min(
        Math.max(0, action.reveal),
        state.corp.hand.length,
      );
      // The cards are revealed at random.
      const revealed = pickRandomSubset(state, [...state.corp.hand], revealN);
      for (const id of revealed) {
        revealCards(state, [id], sourceId);
        log(state, `Reveal ${state.cards[id]!.title} from HQ.`);
      }
      const moves = Math.min(Math.max(0, action.move), revealed.length);
      return offerBurnerMoves(state, sourceId, revealed, moves);
    }

    case "resolve_wizard_chest": {
      const types: Array<"hardware" | "program" | "resource"> = [
        "hardware",
        "program",
        "resource",
      ];
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: types.map((cardType) => ({
          id: `wizard-type:${cardType}`,
          label: `Choose ${cardType}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "wizard_chest_for_type" as const,
              cardType,
              untilCount: action.untilCount,
              ignoreAllCosts: action.ignoreAllCosts,
            },
          },
        })),
        logLine: `${source.title} — choose card type.`,
      });
      return { ok: true };
    }
    case "resolve_pending_ability": {
      // The chosen instance resolves fully before another is chosen
      // (CR 9.2.8d). The caller resumes the rest of the window afterward.
      resolveInWindow(
        state,
        // Stryker disable next-line OptionalChaining: equivalent: the options list only pending instances, so there is one
        findPendingAbility(state, action.pendingId)?.windowId,
        () => resolveStoredOrInlineConditionalInstance(state, action.pendingId),
      );
      return { ok: true };
    }
    default:
      return null;
  }
}

/** Deep Dive: the Runner picks a set-aside card to access. */
function offerDeepDivePick(
  state: GameState,
  sourceId: string,
  second: boolean,
  accessedCardId?: string,
): void {
  const aside = (state.corp.corpSetAside ?? []).filter(
    (id) => state.cards[id]?.zone === "corp:set-aside" && id !== accessedCardId,
  );
  if (aside.length === 0) {
    shuffleSetAsideIntoRd(state, state.cards[sourceId]?.title ?? "Deep Dive");
    return;
  }
  openPendingChoose(state, {
    sourceId,
    chooser: "runner",
    options: aside.map((id) => ({
      id: `deep-dive-access:${id}`,
      label: `Access ${state.cards[id]!.title}`,
      effect: fx.do({ kind: "access_set_aside_pick", cardId: id, second }),
    })),
  });
}

/**
 * Deep Dive and Khusyuk: "the Corp shuffles the set-aside cards into R&D".
 * Each goes into R&D facedown (CR 4.1.7a) and the deck is shuffled.
 */
export function shuffleSetAsideIntoRd(state: GameState, title: string): void {
  const back = (state.corp.corpSetAside ?? []).filter(
    (id) => state.cards[id]?.zone === "corp:set-aside",
  );
  for (const id of back) {
    moveCard(state, id, "corp:rd");
    state.cards[id]!.faceup = false;
  }
  shuffleInPlace(state, state.corp.deck);
  state.corp.corpSetAside = [];
  log(state, `${title} — shuffle ${back.length} set-aside card(s) into R&D.`);
}
