/** Shared helpers for starting runs from events / paid abilities. */

import type { Effect } from "../../effects/ir/effect.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { currentMark } from "../keywordsAndCredits/keywords.js";
import { agendaPointsFor } from "../turnAndActions/scoring.js";
import { isRunTargetAllowed } from "./runLegality.js";
import type { GameState } from "../types/game.js";
import type { ServerId } from "../types/servers.js";
import type { StartsRunSpec } from "../types/abilities.js";

export function serversMatchingSpec(
  state: GameState,
  spec: StartsRunSpec,
): ServerId[] {
  const all = Object.keys(state.servers) as ServerId[];
  let matched: ServerId[];
  switch (spec.servers) {
    case "any":
      matched = all;
      break;
    case "central":
      matched = all.filter(
        (id) => id === "hq" || id === "rd" || id === "archives",
      );
      break;
    case "hq_rd":
      matched = all.filter((id) => id === "hq" || id === "rd");
      break;
    case "rd":
      matched = all.filter((id) => id === "rd");
      break;
    case "hq":
      matched = all.filter((id) => id === "hq");
      break;
    case "archives":
      matched = all.filter((id) => id === "archives");
      break;
    case "mark": {
      const mark = currentMark(state);
      matched = mark !== null && state.servers[mark] ? [mark] : [];
      break;
    }
    case "remote":
      matched = all.filter((id) => state.servers[id]?.kind === "remote");
      break;
    default:
      matched = all;
      break;
  }
  if (spec.requiresProtectingIce) {
    matched = matched.filter((id) => (state.servers[id]?.ice.length ?? 0) > 0);
  }
  if (spec.requiresUnrezzedIce) {
    matched = matched.filter((id) =>
      (state.servers[id]?.ice ?? []).some(
        (iceId) => !state.cards[iceId]?.rezzed,
      ),
    );
  }
  return matched;
}

export function isServerAllowedForSpec(
  state: GameState,
  spec: StartsRunSpec,
  serverId: ServerId,
): boolean {
  if (!serversMatchingSpec(state, spec).includes(serverId)) return false;
  if (spec.requireNotRunThisTurn) {
    if (state.turn.serversRunThisTurn.includes(serverId)) return false;
  }
  if (!isRunTargetAllowed(state, serverId)) return false;
  return true;
}

export interface RunModifiers {
  bonusAccess?: number;
  /** Conduit: +X R&D access, X read when the breach begins (CR 7.3.5b). */
  bonusAccessFromSourceVirus?: boolean;
  iceRezCostIncrease?: number;
  iceRezAdditionalCostEqualsRezCost?: boolean;
  /** Bribery: +X rez on first unrezzed ice approached. */
  firstApproachedIceAdditionalRezCost?: number;
  eventCredits?: number;
  runSourceId?: string;
  successTiedToServers?: StartsRunSpec["servers"];
  onSuccessfulRunEffect?: Effect;
  addPowerCounterOnSubroutineResolve?: number;
  onRunEndEffect?: Effect;
  persistentTagsIfAgendaStolen?: number;
  bypassFirstEncounter?: boolean;
  bypassEncountersRemaining?: number;
  mayJackOutOnFirstIceEncounter?: boolean;
  /** Spear Phishing: bypass innermost ice protecting the attacked server. */
  bypassInnermostEncounter?: boolean;
  /** S-Dobrado Threat: click-spend bypass on second encounter. */
  bypassSecondEncounterForClick?: boolean;
  /**
   * Alarm Clock: at the first ice encounter, Runner may spend this many
   * clicks to bypass.
   */
  bypassFirstEncounterForClicks?: number;
  /** Always Have a Backup Plan: ignore additional costs to run (CR 1.16.5a). */
  backupPlanIgnoreAdditionalCosts?: boolean;
  /** Always Have a Backup Plan: bypass this ice when encountered. */
  backupPlanBypassIceId?: string;
  redirectSuccessTo?: "hq" | "rd" | "archives";
  redirectSuccessChooseHqOrRd?: boolean;
  skipBreach?: boolean;
  immolationScriptAccessReplace?: boolean;
  accessTrashFree?: boolean;
  trashFirstNonAgendaAccessCorpMayPayRezOrPlayCostToPrevent?: boolean;
  accessFromBottomOfRd?: boolean;
  trashFirstFullyBrokenSubtype?: string;
  blankAttackedServerRoot?: boolean;
  /** Direct Access: blank both identities during the run. */
  blankIdentities?: boolean;
  derezProtectingIceOnRunBegin?: boolean;
  mayRezEventDerezzedIceOnRunEndIgnoreCosts?: boolean;
  redirectApproachArchivesToHq?: boolean;
  shredPreventFirstEndTheRun?: boolean;
  mayRedirectApproachArchivesToHqOrRdPayingStealthCredits?: number;
  blockCreditPoolSpendAndLose?: boolean;
  forbidCorpRezIceDuringRun?: boolean;
  preventAllDamageThisRun?: boolean;
  /** Dorm Computer: prevent all tags during this run. */
  preventAllTagsThisRun?: boolean;
  icebreakerStrengthBonusIfGripLte?: { gripMax: number; bonus: number };
  icebreakerStrengthBonusIfInstalledProgramsLte?: {
    programsMax: number;
    bonus: number;
  };
  onEncounterMayInstallProgramFromGripIgnoringCosts?: boolean;
  trashProgramsInstalledThisWayOnRunEnd?: boolean;
  /** Watch the World Burn */
  rfgFirstNonAgendaAccess?: boolean;
  lastingRfgCopiesOnAccess?: boolean;
  /** Hired Help: agenda forfeit already paid for this startRun call. */
  hiredHelpAgendaTaxPaid?: boolean;
  /** Tracker: prevent the first subroutine that would resolve this run. */
  preventFirstSubroutine?: boolean;
}

export function modifiersFromStartsRun(
  state: GameState,
  spec: StartsRunSpec,
  sourceId: string,
): RunModifiers {
  const mods: RunModifiers = {
    runSourceId: sourceId,
    successTiedToServers: spec.successNotTiedToServers
      ? undefined
      : spec.servers,
    onSuccessfulRunEffect: spec.onSuccessfulRun
      ? structuredClone(spec.onSuccessfulRun)
      : undefined,
    onRunEndEffect: spec.onRunEnd ? structuredClone(spec.onRunEnd) : undefined,
  };
  if (spec.addPowerCounterOnSubroutineResolve) {
    mods.addPowerCounterOnSubroutineResolve =
      spec.addPowerCounterOnSubroutineResolve;
  }
  if (spec.bonusAccess) mods.bonusAccess = spec.bonusAccess;
  if (spec.bonusAccessFromVirus) mods.bonusAccessFromSourceVirus = true;
  if (spec.iceRezCostIncrease) {
    mods.iceRezCostIncrease = spec.iceRezCostIncrease;
  }
  if (spec.iceRezAdditionalCostEqualsRezCost) {
    mods.iceRezAdditionalCostEqualsRezCost = true;
  }
  if (spec.briberyFirstIceAdditionalRezEqualsX) {
    mods.firstApproachedIceAdditionalRezCost = state.turn.briberyXPaid ?? 0;
  }
  if (spec.placeEventCredits) {
    mods.eventCredits = spec.placeEventCredits;
  }
  if (spec.transferHostedCreditsToEventCredits) {
    const source = state.cards[sourceId];
    const hosted = source?.hostedCredits ?? 0;
    if (hosted > 0) {
      mods.eventCredits = (mods.eventCredits ?? 0) + hosted;
      source!.hostedCredits = 0;
    }
  }
  if (spec.icebreakerStrengthBonusIfGripLte) {
    mods.icebreakerStrengthBonusIfGripLte = {
      ...spec.icebreakerStrengthBonusIfGripLte,
    };
  }
  if (spec.icebreakerStrengthBonusIfInstalledProgramsLte) {
    mods.icebreakerStrengthBonusIfInstalledProgramsLte = {
      ...spec.icebreakerStrengthBonusIfInstalledProgramsLte,
    };
  }
  if (spec.onEncounterMayInstallProgramFromGripIgnoringCosts) {
    mods.onEncounterMayInstallProgramFromGripIgnoringCosts = true;
  }
  if (spec.trashProgramsInstalledThisWayOnRunEnd) {
    mods.trashProgramsInstalledThisWayOnRunEnd = true;
  }
  if (spec.bypassFirstEncounter) {
    (mods as RunModifiers).bypassFirstEncounter = true;
  }
  if (spec.bypassEncountersRemaining) {
    mods.bypassEncountersRemaining = spec.bypassEncountersRemaining;
  }
  if (spec.mayJackOutOnFirstIceEncounter) {
    mods.mayJackOutOnFirstIceEncounter = true;
  }
  if (spec.bypassInnermostEncounter) {
    (mods as RunModifiers).bypassInnermostEncounter = true;
  }
  if (spec.bypassSecondEncounterForClickIfThreat) {
    const corpPts = agendaPointsFor(state, "corp");
    const runnerPts = agendaPointsFor(state, "runner");
    if (
      Math.max(corpPts, runnerPts) >= spec.bypassSecondEncounterForClickIfThreat
    ) {
      mods.bypassSecondEncounterForClick = true;
    }
  }
  if (spec.redirectSuccessTo) {
    (mods as RunModifiers).redirectSuccessTo = spec.redirectSuccessTo;
  }
  if (spec.redirectSuccessChooseHqOrRd) {
    (mods as RunModifiers).redirectSuccessChooseHqOrRd = true;
  }
  if (spec.skipBreach) {
    mods.skipBreach = true;
  }
  if (spec.immolationScriptAccessReplace) {
    mods.immolationScriptAccessReplace = true;
  }
  if (spec.accessTrashFree) {
    mods.accessTrashFree = true;
  }
  if (spec.trashFirstNonAgendaAccessCorpMayPayRezOrPlayCostToPrevent) {
    mods.trashFirstNonAgendaAccessCorpMayPayRezOrPlayCostToPrevent = true;
  }
  if (spec.accessFromBottomOfRd) {
    mods.accessFromBottomOfRd = true;
  }
  if (spec.trashFirstFullyBrokenSubtype) {
    mods.trashFirstFullyBrokenSubtype = spec.trashFirstFullyBrokenSubtype;
  }
  if (spec.blankAttackedServerRoot) {
    mods.blankAttackedServerRoot = true;
  }
  const srcCard = state.cards[sourceId];
  if (srcCard?.blankIdentitiesWhileResolving) {
    mods.blankIdentities = true;
  }
  if (spec.derezProtectingIceOnRunBegin) {
    mods.derezProtectingIceOnRunBegin = true;
  }
  if (spec.mayRezEventDerezzedIceOnRunEndIgnoreCosts) {
    mods.mayRezEventDerezzedIceOnRunEndIgnoreCosts = true;
  }
  if (spec.redirectApproachArchivesToHq) {
    mods.redirectApproachArchivesToHq = true;
  }
  if (spec.mayRedirectApproachArchivesToHqOrRdPayingStealthCredits) {
    mods.mayRedirectApproachArchivesToHqOrRdPayingStealthCredits =
      spec.mayRedirectApproachArchivesToHqOrRdPayingStealthCredits;
  }
  if (spec.blockCreditPoolSpendAndLose) {
    mods.blockCreditPoolSpendAndLose = true;
  }
  if (spec.forbidCorpRezIceDuringRun) {
    mods.forbidCorpRezIceDuringRun = true;
  }
  if (spec.shredPreventFirstEndTheRun) {
    mods.shredPreventFirstEndTheRun = true;
  }
  if (spec.preventAllDamageThisRun) {
    mods.preventAllDamageThisRun = true;
  }
  if (spec.rfgFirstNonAgendaAccess) {
    mods.rfgFirstNonAgendaAccess = true;
  }
  if (spec.lastingRfgCopiesOnAccess) {
    mods.lastingRfgCopiesOnAccess = true;
  }
  return mods;
}

/** Collect persistent Amaze-style effects when a run begins / upgrade is present. */
export function collectPersistentAmazeTags(state: GameState): {
  tags: number;
  sourceId?: string;
} {
  let tags = 0;
  let sourceId: string | undefined;
  const sid = state.run?.attackedServerId;
  if (!sid) return { tags: 0 };
  const server = state.servers[sid];
  for (const id of server.root) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (card.rezzed && (card.tagsIfAgendaStolenThisRun ?? 0) > 0) {
      tags += card.tagsIfAgendaStolenThisRun ?? 0;
      sourceId = id;
    }
  }
  return { tags, sourceId };
}
