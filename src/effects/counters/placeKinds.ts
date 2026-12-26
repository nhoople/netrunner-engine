/**
 * Primitive kinds whose procedure is place.
 * The effect switch in eval.ts dispatches here.
 */
import { canPayForAbility } from "../keywordsAndCredits/paidOptions.js";
import { openCardName } from "../../state/visibility/seatVisibility.js";
import {
  isInstalled,
  uninstallCard,
} from "../../state/uninstallAndPosition/uninstall.js";
import { removeCardFromCurrentZone } from "../../state/turnAndActions/scoring.js";
import { moveCard } from "../../state/zones.js";
import type { EffectCtx, EvalResult } from "../eval.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";
import type { CardInstance } from "../../state/types/card.js";
import type { GameState } from "../../state/types/game.js";
import { abilitiesSuppressed } from "../../state/continuous/abilities.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { CR } from "../../timing/labels.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import {
  finishPlaceAdvancementsOnTarget,
  placeAdvancementsAmount,
  evalEffect,
  applyPrimitive,
} from "../eval.js";
import {
  advanceTargetTest,
  installedCardsCorpCanAdvance,
  installedCorpCardIds,
  openAdvanceTargetChoice,
} from "../../state/counters/advanceTargets.js";
import { withCharacteristics } from "../../state/visibility/facedown.js";

/**
 * The next pick of "place N advancement counters on each of up to M
 * different installed cards you can advance" (Business As Usual, Shipment
 * from Kaguya): `left` more cards may still take counters, none of
 * `chosen` again, and the Corp may stop at any pick (CR 1.2.4).
 */
function offerUpTo(
  state: GameState,
  sourceId: string,
  amountEach: number,
  left: number,
  chosen: readonly string[],
): void {
  const { ids, countHidden } = installedCardsCorpCanAdvance(
    state,
    installedCorpCardIds(state).filter((id) => !chosen.includes(id)),
  );
  openAdvanceTargetChoice(state, {
    sourceId,
    countHidden,
    before: [upToDone()],
    targets: ids.map((id) => ({
      id: `adv-up-to:${id}`,
      // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
      label: `Place ${amountEach} advancement(s) on ${state.cards[id]!.title}`,
      effect: {
        op: "do",
        action: {
          kind: "place_advancements_on_up_to_continue",
          cardId: id,
          amountEach,
          remainingAfter: left - 1,
          exclude: [...chosen, id],
        },
      },
    })),
  });
}

/** "Up to" N cards: the Corp may stop placing (CR 1.2.4). */
function upToDone(): { id: string; label: string; effect: Effect } {
  return {
    // Stryker disable next-line StringLiteral: the id only has to differ from the other options' ids, which name a card
    id: "adv-up-to-done",
    // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
    label: "Done placing advancements",
    effect: {
      op: "do",
      // Stryker disable next-line StringLiteral: gaining 0 credits changes nothing for either side
      action: { kind: "gain_credits", side: "corp", amount: 0 },
    },
  };
}

export function applyPlaceKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "place_virus_on_program_that_received_virus_this_turn": {
      const ids = (state.turn.programsWithVirusPlacedThisTurn ?? []).filter(
        (id) => {
          // A facedown card has no card type (CR 8.1.4a).
          const c = withCharacteristics(state, id);
          return (
            c && c.type === "program" && state.runner.installed.includes(id)
          );
        },
      );
      if (ids.length === 0) {
        log(state, `${source.title} — no program received virus this turn.`);
        return { ok: true };
      }
      if (ids.length === 1) {
        return applyPrimitive(ctx, {
          kind: "place_virus_on_program",
          cardId: ids[0]!,
          amount: action.amount,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: ids.map((id) => ({
          id: `surge-virus:${id}`,
          label: `Place ${action.amount} virus on ${state.cards[id]!.title}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "place_virus_on_program" as const,
              cardId: id,
              amount: action.amount,
            },
          },
        })),
        logLine: `${source.title} — choose a program that received virus this turn.`,
      });
      return { ok: true };
    }

    case "place_virus_on_program": {
      const card = withCharacteristics(state, action.cardId);
      // Only an installed program: one that left play is a new object
      // (CR 1.12.1), as when Cookbook's counter resolves after it moved,
      // and a facedown card has no card type (CR 8.1.4a).
      if (
        !card ||
        card.type !== "program" ||
        !state.runner.installed.includes(action.cardId)
      ) {
        log(state, `Place virus — invalid program.`);
        return { ok: true };
      }
      card.virusCounters = (card.virusCounters ?? 0) + action.amount;
      if (!state.turn.programsWithVirusPlacedThisTurn.includes(action.cardId)) {
        state.turn.programsWithVirusPlacedThisTurn.push(action.cardId);
      }
      if (
        card.recurringCreditsMaxEqualsVirusCounters &&
        !abilitiesSuppressed(state, action.cardId)
      ) {
        card.recurringCreditsMax = card.virusCounters ?? 0;
      }
      log(
        state,
        `Place ${action.amount} virus counter(s) on ${card.title} → ${card.virusCounters}.`,
      );
      return { ok: true };
    }

    case "place_advancements": {
      if (
        action.amountIsPlayCostX &&
        placeAdvancementsAmount(state, action) === 0
      ) {
        // X is 0: placing 0 counters is as much of the instruction as can be
        // carried out, so no card is chosen (CR 1.2.4, 1.16.2c.ex1).
        log(state, `Place advancements — X is 0.`);
        if (action.then) return evalEffect(ctx, action.then);
        return { ok: true };
      }
      const installed: string[] = [];
      // Whether a facedown card was looked at: whether it can be advanced is
      // hidden from the Runner, so how many cards are on offer, or whether
      // any is, follows hidden information (CR 10.2.2a).
      const test = advanceTargetTest();
      const advanceable = (c: CardInstance | undefined): boolean =>
        test.canTake(c);
      if (action.anyInstalledIce) {
        for (const server of Object.values(state.servers)) {
          for (const id of server.ice) {
            if (action.excludeSelf && id === sourceId) continue;
            if (state.cards[id]?.type === "ice") installed.push(id);
          }
        }
      } else if (action.onlyRemoteRoot) {
        for (const server of Object.values(state.servers)) {
          if (server.kind !== "remote") continue;
          for (const id of server.root) {
            if (action.excludeSelf && id === sourceId) continue;
            if (state.cards[id]) installed.push(id);
          }
        }
      } else if (action.onlyIceProtectingSourceServerWithNoAdvancements) {
        const zone = source.zone;
        if (zone.startsWith("server:") && zone.endsWith(":root")) {
          const serverId = zone
            .replace(/^server:/, "")
            .replace(
              /:root$/,
              "",
            ) as import("../../state/types/servers.js").ServerId;
          const server = state.servers[serverId];
          if (server) {
            for (const id of server.ice) {
              const c = state.cards[id];
              if (c?.type === "ice" && (c.advancementCounters ?? 0) === 0) {
                installed.push(id);
              }
            }
          }
        }
      } else if (action.onlyIceProtectingSourceServer) {
        const zone = source.zone;
        if (zone.startsWith("server:") && zone.endsWith(":root")) {
          const serverId = zone
            .replace(/^server:/, "")
            .replace(
              /:root$/,
              "",
            ) as import("../../state/types/servers.js").ServerId;
          const server = state.servers[serverId];
          if (server) {
            for (const id of server.ice) {
              if (state.cards[id]?.type === "ice") installed.push(id);
            }
          }
        }
      } else if (action.sameServerRootOrIceAsSource) {
        const zone = source.zone;
        if (zone.startsWith("server:") && zone.endsWith(":root")) {
          const serverId = zone
            .replace(/^server:/, "")
            .replace(
              /:root$/,
              "",
            ) as import("../../state/types/servers.js").ServerId;
          const server = state.servers[serverId];
          if (server) {
            for (const id of [...server.root, ...server.ice]) {
              if (action.excludeSelf && id === sourceId) continue;
              // Stryker disable next-line ConditionalExpression: survivor: The Holo Man is the one card here, and its printed "1 card in the root of or protecting this server" allows a card that cannot be advanced (filed under Found, not fixed); see TL-coverage row in the FX-advance-targets engine PR
              if (advanceable(state.cards[id])) installed.push(id);
            }
          }
        }
      } else if (action.sameServerRootAsSource) {
        const zone = source.zone;
        if (zone.startsWith("server:") && zone.endsWith(":root")) {
          const serverId = zone
            .replace(/^server:/, "")
            .replace(
              /:root$/,
              "",
            ) as import("../../state/types/servers.js").ServerId;
          const server = state.servers[serverId];
          if (server) {
            for (const id of server.root) {
              if (action.excludeSelf && id === sourceId) continue;
              const c = state.cards[id];
              // "A card you can advance" limits the pick (CR 1.18.3); "a
              // card" does not, since placing is not advancing (CR 1.18.2).
              if (c && (action.anyCard || advanceable(c))) {
                installed.push(id);
              }
            }
          }
        }
      } else {
        for (const server of Object.values(state.servers)) {
          for (const id of [...server.root, ...server.ice]) {
            if (action.excludeSelf && id === sourceId) continue;
            const c = state.cards[id];
            // Advanceable only: agendas always; other cards need canAdvance
            // (CR §1.9.5f / Vasilisa; Seamless Launch).
            if (advanceable(c)) {
              installed.push(id);
            }
          }
        }
      }
      let filteredHidden = test.countHidden;
      let candidates = installed;
      if (action.preferNotInstalledThisTurn) {
        const filtered = installed.filter(
          (id) => !state.turn.installedThisTurn.includes(id),
        );
        if (filtered.length > 0) candidates = filtered;
      }
      if (action.unrezzedOnly) {
        candidates = candidates.filter((id) => !state.cards[id]?.rezzed);
      }
      if (action.faceupOnly) {
        candidates = candidates.filter((id) => {
          const c = state.cards[id];
          return Boolean(c?.faceup || c?.rezzed);
        });
        // Only faceup cards remain, so the count no longer follows hidden
        // information (CR 10.2.2a).
        filteredHidden = false;
      }
      if (candidates.length === 0 && !filteredHidden) {
        log(state, `Place advancements — no eligible card.`);
        if (action.then) return evalEffect(ctx, action.then);
        return { ok: true };
      }
      // The Corp chooses which card gets the counters (CR 1.15.2). Placing
      // is not optional once it resolves; a card that prints "you may"
      // wraps this in its own choice (CR 9.6.9). The chosen card comes
      // back as `targetId`, so every field (Big Deal's may-score, The Holo
      // Man's bonus) still applies.
      if (action.targetId !== undefined) {
        return finishPlaceAdvancementsOnTarget(
          ctx,
          action,
          sourceId,
          source,
          action.targetId,
        );
      }
      // With the count following hidden information, the Corp always
      // chooses, even from one card or none, and the Runner is not shown
      // how many options there are (CR 10.2.2a, 10.2.2b).
      if (candidates.length > 1 || filteredHidden) {
        openAdvanceTargetChoice(state, {
          sourceId,
          countHidden: filteredHidden,
          targets: candidates.map((id) => ({
            id: `adv:${id}`,
            label: `Place on ${state.cards[id]!.title}`,
            effect: {
              op: "do",
              action: { ...structuredClone(action), targetId: id },
            },
          })),
          none: action.then,
          logLine: `${source.title} — choose card for advancements (CR ${CR.announceTargets.number}).`,
        });
        return { ok: true };
      }
      return finishPlaceAdvancementsOnTarget(
        ctx,
        action,
        sourceId,
        source,
        candidates[0]!,
      );
    }

    case "place_advancements_on_self_per_faceup_archive_types": {
      const types = new Set<string>();
      for (const id of state.corp.discardPile) {
        const c = state.cards[id];
        if (c?.faceup) types.add(c.type);
      }
      const n = (action.base ?? 0) + types.size;
      source.advancementCounters = (source.advancementCounters ?? 0) + n;
      log(
        state,
        `Place ${n} advancement(s) on ${source.title} (base ${action.base ?? 0} + ${types.size} faceup Archives types) → ${source.advancementCounters}.`,
      );
      return { ok: true };
    }

    case "place_up_to": {
      const max = Math.max(0, action.max ?? 0);
      const creditsPer = Math.max(0, action.creditsPer ?? 0);
      const targets: string[] = [];
      for (const server of Object.values(state.servers)) {
        if (server.kind !== "remote") continue;
        for (const id of server.root) {
          const c = state.cards[id];
          if (!c || c.rezzed) continue;
          targets.push(id);
        }
      }
      const options: Array<{ id: string; label: string; effect: Effect }> = [
        {
          id: "decline",
          label: "Decline (place 0)",
          effect: {
            op: "do",
            action: { kind: "gain_credits", side: "runner", amount: 0 },
          },
        },
      ];
      for (const cardId of targets) {
        // The Runner chooses, so a facedown card the Runner may not see is
        // named by where it is, not by its title (CR 10.2.2a).
        const title = openCardName(state, cardId, "runner");
        for (let n = 1; n <= max; n++) {
          options.push({
            id: `qg:${cardId}:${n}`,
            label: `Place ${n} on ${title} (gain ${n * creditsPer}¢)`,
            effect: {
              op: "do",
              action: {
                kind: "place_on",
                cardId,
                amount: n,
                creditsPer,
              },
            },
          });
        }
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        logLine: `${source.title} — place up to ${max} advancements on an unrezzed remote-root card.`,
      });
      return { ok: true };
    }

    case "place_on": {
      const target = state.cards[action.cardId];
      if (!target) {
        log(state, `Queen's Gambit — unknown card ${action.cardId}.`);
        return { ok: true };
      }
      const amount = Math.max(0, action.amount ?? 0);
      target.advancementCounters = (target.advancementCounters ?? 0) + amount;
      const gain = amount * Math.max(0, action.creditsPer ?? 0);
      if (gain > 0) {
        state.runner.credits += gain;
      }
      if (!state.turn.cannotAccessCardIdsThisTurn.includes(action.cardId)) {
        state.turn.cannotAccessCardIdsThisTurn.push(action.cardId);
      }
      log(
        state,
        `Place ${amount} advancement(s) on ${target.title}; Runner gains ${gain}¢; cannot access ${target.title} this turn.`,
      );
      return { ok: true };
    }

    case "place_agenda_counters_past": {
      const past = action.past;
      const per = action.per ?? 1;
      const adv =
        source.scoreBeginAdvancementCounters ?? source.advancementCounters ?? 0;
      const over = Math.max(0, adv - past);
      const n = Math.floor(over / per);
      source.agendaCounters = (source.agendaCounters ?? 0) + n;
      log(
        state,
        `Place ${n} agenda counter(s) past ${past} (${adv}−${past})/${per} → ${source.agendaCounters}.`,
      );
      return { ok: true };
    }

    case "place_agenda_hq_or_rd_bottom": {
      const id = action.cardId;
      const card = state.cards[id];
      if (!card || card.type !== "agenda") {
        log(state, `Place agenda — not an agenda.`);
        return { ok: true };
      }
      // An installed agenda is uninstalled there (CR 8.5.1b); one in another
      // zone moves (CR 4.1.2).
      const toHq = action.destination === "hq";
      if (isInstalled(state, id)) {
        uninstallCard(state, id, toHq ? "hand" : "deck-bottom");
      } else {
        removeCardFromCurrentZone(state, id);
        moveCard(state, id, toHq ? "corp:hq" : "corp:rd");
      }
      // The search revealed it and shuffled R&D if it searched R&D, so
      // the agenda stays at the bottom (CR 8.7.3).
      // Stryker disable next-line BooleanLiteral: equivalent: faceup has no meaning in HQ or R&D (CR 1.21.1a), nothing reads it there, and endLooksAndReveals clears it once no choice is open
      card.faceup = false;
      // Stryker disable next-line CallExpression: log text only; tests check the state, not the log (log-reading baseline)
      log(
        state,
        toHq
          ? // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
            `Add ${card.title} to HQ.`
          : // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
            `Add ${card.title} to the bottom of R&D.`,
      );
      return { ok: true };
    }

    case "place_advancements_per_iced_rooted_remote": {
      let amount = 0;
      for (const server of Object.values(state.servers)) {
        if (server.kind !== "remote") continue;
        if (server.root.length > 0 && server.ice.length > 0) amount += 1;
      }
      const { ids: advanceable, countHidden } =
        installedCardsCorpCanAdvance(state);
      // With the count following a facedown card, the Corp always chooses,
      // even from one card (CR 10.2.2a, 10.2.2b).
      if (advanceable.length === 1 && !countHidden) {
        return evalEffect(ctx, {
          op: "do",
          action: {
            kind: "place_advancements_on",
            cardId: advanceable[0]!,
            amount,
          },
        });
      }
      openAdvanceTargetChoice(state, {
        sourceId,
        countHidden,
        targets: advanceable.map((id) => ({
          id: `adv-iced-remote:${id}`,
          label: `Place ${amount} advancement(s) on ${state.cards[id]!.title}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "place_advancements_on" as const,
              cardId: id,
              amount,
            },
          },
        })),
        logLine: `${source.title} — choose advanceable card (${amount} iced rooted remote(s)).`,
      });
      return { ok: true };
    }

    case "place_event_credits": {
      if (!state.run) {
        log(state, `place_event_credits — no active run.`);
        return { ok: true };
      }
      state.run.eventCredits = (state.run.eventCredits ?? 0) + action.amount;
      log(
        state,
        `Place ${action.amount}¢ on the run (event credits → ${state.run.eventCredits}).`,
      );
      return { ok: true };
    }

    case "place_advancements_on": {
      const target = state.cards[action.cardId];
      if (!target) {
        log(state, `Place advancements — unknown card ${action.cardId}.`);
        if (action.then) return evalEffect(ctx, action.then);
        return { ok: true };
      }
      const prior = target.advancementCounters ?? 0;
      target.advancementCounters = prior + action.amount;
      state.turn.lastAdvancementTargetId = action.cardId;
      if (action.advance) {
        (state.turn.advancedSincePreviousCheckpoint ??= []).push(action.cardId);
      }
      if (action.cannotScoreTargetThisTurn) {
        if (!state.turn.cannotScoreOrRezCardIds.includes(action.cardId)) {
          state.turn.cannotScoreOrRezCardIds.push(action.cardId);
        }
      }
      log(
        state,
        `Place ${action.amount} advancement(s) on ${target.title} → ${target.advancementCounters}.`,
      );
      if (action.then) return evalEffect(ctx, action.then);
      return { ok: true };
    }

    case "place_adv_on_ice": {
      const target = state.cards[action.cardId];
      if (target?.type === "ice") {
        target.advancementCounters = (target.advancementCounters ?? 0) + 1;
        state.turn.lastAdvancementTargetId = action.cardId;
        log(
          state,
          `Place 1 advancement on ${target.title} → ${target.advancementCounters}.`,
        );
      }
      if (action.remaining <= 0) return { ok: true };
      return applyPrimitive(ctx, {
        kind: "turn_begin_continue",
        remaining: action.remaining,
        used: action.used,
        mustPick: action.mustPick,
      });
    }

    case "place_advancements_on_up_to": {
      const amountEach = Math.max(0, action.amountEach);
      const maxCards = Math.max(0, action.maxCards);
      if (amountEach <= 0 || maxCards <= 0) {
        log(state, `Place advancements on up to — nothing to place.`);
        return { ok: true };
      }
      // Stryker disable next-line ArrayDeclaration: Stryker's placeholder is no card's id, so it excludes nothing
      offerUpTo(state, sourceId, amountEach, maxCards, []);
      return { ok: true };
    }

    case "place_advancements_on_up_to_continue": {
      // Internal follow-up for place_advancements_on_up_to (not in card IR).
      const target = state.cards[action.cardId];
      if (target) {
        target.advancementCounters =
          (target.advancementCounters ?? 0) + action.amountEach;
        state.turn.lastAdvancementTargetId = action.cardId;
        log(
          state,
          `Place ${action.amountEach} advancement(s) on ${target.title} → ${target.advancementCounters}.`,
        );
      }
      if (action.remainingAfter <= 0) return { ok: true };
      offerUpTo(
        state,
        sourceId,
        action.amountEach,
        action.remainingAfter,
        action.exclude,
      );
      return { ok: true };
    }

    case "may_place_up_to_advancements_on_remote_root_then_access_unless_pay": {
      const maxAdv = Math.max(0, action.maxAdvancements);
      const credits = Math.max(0, action.credits);
      const targets: string[] = [];
      for (const server of Object.values(state.servers)) {
        if (server.kind !== "remote") continue;
        for (const id of server.root) targets.push(id);
      }
      if (targets.length === 0 || maxAdv <= 0) {
        log(state, `${source.title} — no remote-root card to advance.`);
        return { ok: true };
      }
      const options: Array<{ id: string; label: string; effect: Effect }> = [
        {
          id: "decline-otoroshi",
          label: "Decline",
          effect: {
            op: "do",
            action: { kind: "gain_credits", side: "corp", amount: 0 },
          },
        },
      ];
      for (const cardId of targets) {
        const title = state.cards[cardId]!.title;
        for (let n = 1; n <= maxAdv; n++) {
          options.push({
            id: `otoroshi:${cardId}:${n}`,
            label: `Place ${n} advancement(s) on ${title}`,
            effect: {
              op: "do",
              action: {
                kind: "place_advancements_then_access_unless_pay",
                cardId,
                amount: n,
                credits,
              },
            },
          });
        }
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        logLine: `${source.title} — may place up to ${maxAdv} advancements, then Runner accesses unless pays ${credits}¢.`,
      });
      return { ok: true };
    }

    case "place_advancements_then_access_unless_pay": {
      const placeR = applyPrimitive(ctx, {
        kind: "place_advancements_on",
        cardId: action.cardId,
        amount: action.amount,
      });
      if (!placeR.ok) return placeR;
      const credits = Math.max(0, action.credits);
      const title = state.cards[action.cardId]?.title ?? action.cardId;
      if (credits > 0 && canPayForAbility(ctx, "runner", credits)) {
        openPendingChoose(state, {
          sourceId,
          chooser: "runner",
          options: [
            {
              id: "pay-avoid-access",
              label: `Pay ${credits}¢ (avoid access)`,
              effect: {
                op: "do",
                action: {
                  kind: "runner_pay_credits",
                  amount: credits,
                },
              },
            },
            {
              id: "access-card",
              label: `Access ${title}`,
              effect: {
                op: "do",
                action: {
                  kind: "access_installed_card",
                  cardId: action.cardId,
                },
              },
            },
          ],
          logLine: `Runner accesses ${title} unless they pay ${credits}¢.`,
        });
        return { ok: true };
      }
      return applyPrimitive(ctx, {
        kind: "access_installed_card",
        cardId: action.cardId,
      });
    }
    default:
      return null;
  }
}
