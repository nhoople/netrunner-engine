/**
 * Count, then one aggregated instruction (CR 9.12.2b, 9.12.2c):
 * credits, a draw, net or meat damage, tags, clicks, or bad publicity.
 * `base` is added before count × per.
 * A total of 0 or less does not happen; the caller skips it.
 */
import { powerCountersOnSource } from "../../state/counters/powerCounters.js";
import { effectiveRunnerTags } from "../../state/keywordsAndCredits/tags.js";
import type { GameState } from "../../state/types/game.js";
import type { Side } from "../../state/types/shared.js";
import { badPublicityConsidered } from "../../state/keywordsAndCredits/badPublicity.js";
import type { CreditTally } from "../ir/shared.js";
import { withCharacteristics } from "../../state/visibility/facedown.js";

export function abilityCreditTally(
  state: GameState,
  sourceId: string,
  tally: CreditTally,
): { side: Side; amount: number } {
  const per = tally.per ?? 1;
  const base = tally.base ?? 0;
  return {
    side: tallySide(state, sourceId, tally),
    amount: base + tallyCount(state, sourceId, tally) * per,
  };
}

function tallySide(
  state: GameState,
  sourceId: string,
  tally: CreditTally,
): Side {
  if (tally.side === "corp" || tally.side === "runner") return tally.side;
  const source = state.cards[sourceId];
  if (
    tally.side === "source" ||
    tally.count === "source_advancement_counters" ||
    tally.count === "source_power_counters" ||
    tally.count === "source_virus_counters"
  ) {
    return source?.side === "runner" ? "runner" : "corp";
  }
  if (
    tally.count === "runner_grip" ||
    tally.count === "installed_resource_subtype" ||
    tally.count === "copies_in_runner_heap" ||
    tally.count === "runner_heap_subtype"
  ) {
    return "runner";
  }
  return "corp";
}

function tallyCount(
  state: GameState,
  sourceId: string,
  tally: CreditTally,
): number {
  const source = state.cards[sourceId];
  switch (tally.count) {
    // The counters a [trash] cost set aside are still hosted for the ability
    // (Exposé, CR 9.5.5).
    case "source_advancement_counters": {
      const aside =
        state.resolvingSetAsideAdvancements?.sourceId === sourceId
          ? state.resolvingSetAsideAdvancements.count
          : 0;
      return (source?.advancementCounters ?? 0) + aside;
    }
    case "source_power_counters":
      return powerCountersOnSource(state, sourceId);
    case "source_virus_counters": {
      const aside =
        state.resolvingSetAsideVirus?.sourceId === sourceId
          ? state.resolvingSetAsideVirus.count
          : 0;
      return (source?.virusCounters ?? 0) + aside;
    }
    case "hq_cards":
      return state.corp.hand.length;
    // "Tags the Runner has" counts tags they are considered to have
    // (CR 1.9.4; MCA Informant).
    case "runner_tags":
      return effectiveRunnerTags(state);
    case "runner_grip":
      return state.runner.hand.length;
    case "runner_score":
      return state.runner.scoreArea.length;
    case "bad_publicity":
      return badPublicityConsidered(state);
    // Profiteering: only what the instruction before this one gave.
    case "bad_publicity_taken_this_way":
      return state.turn.badPublicityTakenThisWay?.[sourceId] ?? 0;
    case "rezzed_ice": {
      let n = 0;
      for (const server of Object.values(state.servers)) {
        for (const id of server.ice) {
          if (state.cards[id]?.rezzed) n += 1;
        }
      }
      return n;
    }
    case "remotes_with_root": {
      let n = 0;
      for (const [sid, server] of Object.entries(state.servers)) {
        if (sid === "hq" || sid === "rd" || sid === "archives") continue;
        if (server.root.length > 0) n += 1;
      }
      return n;
    }
    case "installed_corp_advanced": {
      let n = 0;
      for (const server of Object.values(state.servers)) {
        for (const id of [...server.root, ...server.ice]) {
          if ((state.cards[id]?.advancementCounters ?? 0) >= 1) n += 1;
        }
      }
      return n;
    }
    case "installed_resource_subtype": {
      const sub = (tally.subtype ?? "connection").toLowerCase();
      let n = 0;
      for (const id of state.runner.installed) {
        // A facedown card has no card type or subtypes (CR 8.1.4a).
        const c = withCharacteristics(state, id);
        if (
          c?.type === "resource" &&
          (c.subtypes ?? []).some((s) => s.toLowerCase() === sub)
        ) {
          n += 1;
        }
      }
      return n;
    }
    case "rezzed_ice_subtype": {
      let n = 0;
      for (const server of Object.values(state.servers)) {
        for (const id of server.ice) {
          const c = state.cards[id];
          if (c?.rezzed && (c.subtypes ?? []).includes(tally.subtype ?? "")) {
            n += 1;
          }
        }
      }
      return n;
    }
    case "rezzed_subtype": {
      // CFC Excavation Contract: "each rezzed bioroid" is any rezzed Corp
      // card with the subtype, ice, assets and upgrades alike (CR 1.2.1).
      const sub = (tally.subtype ?? "").toLowerCase();
      let n = 0;
      for (const server of Object.values(state.servers)) {
        for (const id of [...server.ice, ...server.root]) {
          const c = state.cards[id];
          if (
            c?.rezzed &&
            (c.subtypes ?? []).some((s) => s.toLowerCase() === sub)
          ) {
            n += 1;
          }
        }
      }
      return n;
    }
    case "copies_in_runner_heap": {
      if (!source) return 0;
      return state.runner.discardPile.filter(
        (id) => state.cards[id]?.defId === source.defId,
      ).length;
    }
    case "passed_ice":
      return state.run?.passedIceIds?.length ?? 0;
    case "runner_heap_subtype": {
      const sub = (tally.subtype ?? "").toLowerCase();
      return state.runner.discardPile.filter((id) =>
        (state.cards[id]?.subtypes ?? []).some((s) => s.toLowerCase() === sub),
      ).length;
    }
    case "clicks_remaining": {
      const side = tallySide(state, sourceId, tally);
      const pool = side === "runner" ? state.runner : state.corp;
      if (
        side === "runner" &&
        state.turn.playingEventId === sourceId &&
        state.turn.clicksWhenEventPlayBegan !== undefined
      ) {
        return Math.max(0, state.turn.clicksWhenEventPlayBegan);
      }
      return Math.max(0, pool.clicks);
    }
    case "ice_protecting_source_server": {
      let serverId: string | null = source?.thisServerWhileResolving ?? null;
      if (
        !serverId &&
        source?.zone.startsWith("server:") &&
        source.zone.endsWith(":ice")
      ) {
        serverId = source.zone.slice("server:".length, -":ice".length);
      } else if (
        !serverId &&
        source &&
        state.corp.discardPile.includes(source.id)
      ) {
        // A card already in Archives was not moved between servers (CR 4.6.6i).
        serverId = "archives";
      } else if (!serverId && state.run) {
        serverId = state.run.attackedServerId;
      }
      if (!serverId) return 0;
      return (
        state.servers[serverId as keyof typeof state.servers]?.ice.length ?? 0
      );
    }
    default: {
      const _n: never = tally.count;
      return _n;
    }
  }
}
