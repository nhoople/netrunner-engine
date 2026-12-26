/**
 * Primitive kinds whose procedure is set.
 * The effect switch in eval.ts dispatches here.
 */
import { carryEarlierNames } from "../../state/visibility/runCardNames.js";
import type { EffectCtx, EvalResult } from "../eval.js";
import type { GameState } from "../../state/types/game.js";
import type { Primitive } from "../ir/primitive.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { enterSetAside } from "../../state/zones.js";
import { withCharacteristics } from "../../state/visibility/facedown.js";
import {
  markAbilityUsed,
  markAbilityUsedThisRun,
} from "../../state/turnAndActions/turn.js";

export function applySetKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "set_aside_access_shuffle": {
      const cost = action.installCost;
      // Khusyuk: a facedown card has no install cost (CR 8.1.4a).
      const matching = state.runner.installed.filter((id) => {
        const c = withCharacteristics(state, id);
        return c !== undefined && (c.installCost ?? 0) === cost;
      });
      const x = Math.min(6, matching.length);
      if (x === 0) {
        log(state, `${source.title} — X=0; no set-aside.`);
        return { ok: true };
      }
      const aside: string[] = [];
      for (let i = 0; i < x && state.corp.deck.length > 0; i++) {
        aside.push(state.corp.deck.shift()!);
      }
      enterSetAside(state, aside, {
        side: "corp",
        faceup: true,
        bag: "corpSetAside",
        replace: true,
      });
      if (aside.length === 0) {
        log(state, `${source.title} — R&D empty; nothing to access.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: aside.map((id) => ({
          id: `khusyuk-access:${id}`,
          label: `Access ${state.cards[id]!.title}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "access_set_aside" as const,
              cardId: id,
            },
          },
        })),
        logLine: `${source.title} — set aside top ${aside.length} of R&D (cost ${cost}); access 1.`,
      });
      return { ok: true };
    }

    case "mark_ability_used": {
      if (action.oncePer === "run")
        markAbilityUsedThisRun(state, sourceId, action.abilityId);
      else markAbilityUsed(state, sourceId, action.abilityId);
      return { ok: true };
    }

    case "set_skip_breach": {
      if (state.run) state.run.skipBreach = true;
      return { ok: true };
    }

    case "set_named_server": {
      source.namedServerId =
        action.serverId as import("../../state/types/servers.js").ServerId;
      log(state, `${source.title} names ${action.serverId}.`);
      return { ok: true };
    }

    case "set_chosen_server": {
      source.chosenServerId =
        action.serverId as import("../../state/types/servers.js").ServerId;
      log(state, `${source.title} chooses ${action.serverId}.`);
      return { ok: true };
    }

    case "set_encounter_chosen_card_type": {
      if (!state.run?.encounter) {
        log(state, `Set encounter card type — no encounter.`);
        return { ok: true };
      }
      state.run.encounter.chosenCardType = action.cardType;
      log(
        state,
        `${source.title} — encounter card type set to ${action.cardType}.`,
      );
      return { ok: true };
    }

    case "set_run_skip_breach": {
      if (!state.run) {
        log(state, `set_run_skip_breach — no active run.`);
        return { ok: true };
      }
      state.run.skipBreach = true;
      log(state, `${source.title} — skip breach this run.`);
      return { ok: true };
    }

    case "set_reencounter_ice": {
      if (!state.run) {
        log(state, `set_reencounter_ice — no run.`);
        return { ok: true };
      }
      const ice = state.cards[action.iceId];
      if (!ice || ice.type !== "ice") {
        log(state, `set_reencounter_ice — not ice.`);
        return { ok: true };
      }
      if (!isInstalledIce(state, action.iceId)) {
        log(state, `set_reencounter_ice — ice not installed.`);
        return { ok: true };
      }
      // A forced encounter: the Runner encounters this ice without changing
      // their position, if any (CR 6.5.9a).
      state.run.forceEncounterIceId = action.iceId;
      state.run.reencounterIceId = action.iceId;
      if (state.run.accessingCardId) {
        state.run.resumeAccessAfterReencounter = true;
      }
      log(state, `Runner will encounter ${ice.title} (Ganked!/reencounter).`);
      return { ok: true };
    }

    case "set_nested_encounter_then_resume_source": {
      if (!state.run) {
        log(state, `set_nested_encounter_then_resume_source — no run.`);
        return { ok: true };
      }
      const ice = state.cards[action.iceId];
      if (!ice || ice.type !== "ice" || !ice.rezzed) {
        log(state, `set_nested_encounter_then_resume_source — invalid ice.`);
        return { ok: true };
      }
      if (state.run.encounter) {
        state.run.suspendedEncounter = structuredClone(state.run.encounter);
        carryEarlierNames(state.run, "encounter", "suspendedEncounter");
      }
      state.run.resumeEncounterIceId = sourceId;
      state.run.forceEncounterIceId = action.iceId;
      state.run.reencounterIceId = action.iceId;
      state.run.encounter = null;
      // The Runner stays in their position (CR 6.5.9a).
      log(
        state,
        `Runner will encounter ${ice.title}, then resume ${source.title}.`,
      );
      return { ok: true };
    }
    default:
      return null;
  }
}

/** `iceId` is ice protecting a server (CR 4.6.3). */
function isInstalledIce(state: GameState, iceId: string): boolean {
  return Object.values(state.servers).some((server) =>
    server.ice.includes(iceId),
  );
}
