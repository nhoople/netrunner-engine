/**
 * Power, virus, and agenda counters. Formulas that derive a count
 * from another number stay in eval.ts.
 */
import { derezCard } from "../../state/rez/rez.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { removePowerCounters } from "../../state/counters/powerCounters.js";
import {
  afterPlacingOwnCounter,
  loadCounters,
} from "../../state/keywordsAndCredits/loadAndEmpty.js";
import { purgeVirusCounters } from "../../state/hostingAndTrash/trashHooks.js";
import { CR } from "../../timing/labels.js";
import { evalEffect, type EffectCtx, type EvalResult } from "../eval.js";
import type { Primitive } from "../ir/primitive.js";

export function applyCounterPrimitive(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];

  switch (action.kind) {
    case "add_virus_counter": {
      source.virusCounters = (source.virusCounters ?? 0) + action.amount;
      log(
        state,
        `Place ${action.amount} virus counter(s) on ${source.title} → ${source.virusCounters}.`,
      );
      if (source.type === "program") {
        if (!state.turn.programsWithVirusPlacedThisTurn.includes(sourceId)) {
          state.turn.programsWithVirusPlacedThisTurn.push(sourceId);
        }
      }
      // Tranquilizer: at threshold, derez host ice.
      const threshold = source.derezHostAtVirus;
      if (
        threshold !== undefined &&
        (source.virusCounters ?? 0) >= threshold &&
        source.hostId
      ) {
        const host = state.cards[source.hostId];
        if (host?.type === "ice" && host.rezzed) {
          derezCard(state, source.hostId, {
            by: source.side,
            logLine: `${source.title} derezzes host ${host.title} (${source.virusCounters} virus).`,
          });
        }
      }
      // Trypano's and Parasite's static conditions are checked at the next
      // checkpoint (CR 9.6.7a).
      return { ok: true };
    }
    case "purge_virus_counters": {
      purgeVirusCounters(state, sourceId);
      return { ok: true };
    }
    case "add_agenda_counter": {
      // Titan Transnational: "place 1 agenda counter on it", the agenda
      // just scored, not the identity (CR 1.2.1).
      const agendaId = action.onTriggerAgenda
        ? state.turn.lastScoredOrStolenAgendaId
        : sourceId;
      const target = agendaId ? state.cards[agendaId] : undefined;
      if (!target) return { ok: true };
      target.agendaCounters = (target.agendaCounters ?? 0) + action.amount;
      log(
        state,
        `Add ${action.amount} agenda counter(s) to ${target.title} → ${target.agendaCounters}.`,
      );
      return { ok: true };
    }
    case "remove_agenda_counters": {
      const have = source.agendaCounters ?? 0;
      const removed = Math.min(action.amount, have);
      source.agendaCounters = have - removed;
      log(
        state,
        `Remove ${removed} agenda counter(s) from ${source.title} → ${source.agendaCounters}.`,
      );
      return { ok: true };
    }
    case "remove_power_counter": {
      const rem = removePowerCounters(state, source, action.amount);
      log(
        state,
        `Remove ${rem} power counter(s) from ${source.title} → ${source.powerCounters}.`,
      );
      if (source.strengthPerPowerCounter && rem > 0) {
        log(
          state,
          `${source.title}'s static strength ends with the removed power counter (CR ${CR.staticNoLingering.number}).`,
        );
      }
      return { ok: true };
    }
    case "remove_all_power_counters": {
      const have = removePowerCounters(state, source, "all");
      log(state, `Remove all ${have} power counter(s) from ${source.title}.`);
      return { ok: true };
    }
    case "add_power_counter": {
      loadCounters(state, source, "powerCounters", action.amount);
      log(
        state,
        `Place ${action.amount} power counter(s) on ${source.title} → ${source.powerCounters}.`,
      );
      const rest = afterPlacingOwnCounter(source);
      return rest ? evalEffect(ctx, rest) : { ok: true };
    }
    default:
      return null;
  }
}
