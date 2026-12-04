import { withCorpCardsInstalledOnThem } from "../hostingAndTrash/host.js";
import { runnerIsTagged } from "../keywordsAndCredits/tags.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
/** Central / remote breach access candidate building (CR 7.3–7.4). */

import { log } from "../setupAndEnd/createGame.js";
import {
  applyRunAccessRestrictions,
  otherAccessCapReached,
} from "./accessFilter.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import type { Effect } from "../../effects/ir/effect.js";
import type { GameState } from "../types/game.js";
import type { ServerId } from "../types/servers.js";
import { CR } from "../../timing/labels.js";
import { maybeRipDeal } from "../cardFlags/cardDeclarations.js";
import { noteStoredConditionals } from "../triggers/storedConditionalHooks.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";
import { fireOnArchivesFacedownTurnedFaceupGte } from "../triggers/miscConditionalHooks.js";
import { memoryLimit, usedMemory } from "../turnAndActions/turn.js";
import { setBreachedServer } from "../uninstallAndPosition/runPosition.js";
import {
  HQ_RANDOM_CANDIDATE,
  eligibleForRandomAccess,
  pruneDepartedCandidates,
} from "./candidateZones.js";
import { beginBreach } from "../run/run.js";

/** The Twinning: remove power for bonus HQ/R&D access at breach begin. */
/**
 * The Twinning: "Whenever you breach HQ or R&D, you may remove up to 2
 * hosted power counters to access that many additional cards." The Runner
 * chooses how many, none included (CR 9.6.9, 1.15.2). Offered once per
 * breach; the breach resumes after the choice.
 */
function offerTwinningBonusAccess(
  state: GameState,
  serverId: ServerId,
): boolean {
  if (serverId !== "hq" && serverId !== "rd") return false;
  const run = state.run;
  if (!run || run.twinningBreachResolved) return false;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    const max = card.removePowerForBonusAccessOnHqRdBreach;
    if (!max || max <= 0) continue;
    const have = card.powerCounters ?? 0;
    if (have <= 0) continue;
    const upTo = Math.min(max, have);
    const options: Array<{ id: string; label: string; effect: Effect }> = [];
    for (let n = 1; n <= upTo; n++) {
      options.push({
        id: `twinning-access:${n}`,
        label: `Remove ${n} power for +${n} access`,
        effect: {
          op: "do",
          action: { kind: "spend_power_for_bonus_access", amount: n },
        },
      });
    }
    options.push({
      id: "decline",
      label: "Decline",
      effect: {
        op: "do",
        action: { kind: "gain_credits", side: "runner", amount: 0 },
      },
    });
    if (!openPendingChoose(state, { sourceId: id, chooser: "runner", options }))
      continue;
    run.twinningBreachResolved = true;
    run.mercuryBreachPending = true;
    log(
      state,
      `${card.title} — may remove up to ${upTo} power for bonus access on ${serverId}.`,
    );
    return true;
  }
  return false;
}

/**
 * Mercury: once/turn when breaching HQ/R&D with no breaks this run,
 * may access +N additional cards.
 */
function offerMercuryBreachBonusAccess(
  state: GameState,
  serverId: ServerId,
): boolean {
  if (serverId !== "hq" && serverId !== "rd") return false;
  const run = state.run;
  if (!run) return false;
  if (state.turn.mercuryBreachBonusUsedThisTurn) return false;
  // One breach per run: offered once, and a declined offer does not use the
  // once per turn (CR 9.3.6g).
  if (run.mercuryBreachOffered) return false;
  if ((run.breakersThatBroke ?? []).length > 0) return false;
  if (abilitiesSuppressed(state, state.runner.identityId)) return false;
  const idCard = state.cards[state.runner.identityId];
  const amount = idCard?.onBreachHqRdIfNoBreaksOncePerTurnMayBonusAccess;
  if (!amount || amount <= 0) return false;
  if (
    !openPendingChoose(state, {
      sourceId: idCard.id,
      chooser: "runner",
      options: [
        {
          id: "mercury-bonus",
          label: `Access ${amount} additional card(s)`,
          effect: {
            op: "do",
            action: { kind: "bonus_access", amount, oncePerTurn: "mercury" },
          },
        },
        {
          id: "decline",
          label: "Decline",
          effect: {
            op: "do",
            action: { kind: "gain_credits", side: "runner", amount: 0 },
          },
        },
      ],
    })
  )
    return false;
  run.mercuryBreachOffered = true;
  run.mercuryBreachPending = true;
  log(state, `${idCard.title} — may access +${amount} (no breaks this run).`);
  return true;
}

/**
 * Medium: on R&D breach, choose a number less than hosted virus counters
 * for additional card access.
 * Nerve Agent: same on HQ breach.
 */
function offerMediumBreachBonusAccess(
  state: GameState,
  serverId: ServerId,
): boolean {
  if (serverId !== "rd" && serverId !== "hq") return false;
  const run = state.run;
  if (!run) return false;
  if (state.pendingChoice) return false;
  if (run.mediumBreachPending) return false;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    const matches =
      (serverId === "rd" && card?.chooseBonusAccessLessThanVirusOnRdBreach) ||
      (serverId === "hq" && card?.chooseBonusAccessLessThanVirusOnHqBreach);
    if (!matches) continue;
    const virus = card.virusCounters ?? 0;
    const options: Array<{ id: string; label: string; effect: Effect }> = [];
    for (let n = 0; n < virus; n++) {
      options.push({
        id: `medium-bonus:${n}`,
        label:
          n === 0
            ? "Access no additional cards"
            : `Access ${n} additional card(s)`,
        effect: {
          op: "do",
          action: { kind: "bonus_access", amount: n },
        },
      });
    }
    if (options.length === 0) {
      // 0 virus → no positive choice; no additional access, continue.
      continue;
    }
    if (!openPendingChoose(state, { sourceId: id, chooser: "runner", options }))
      continue;
    run.mediumBreachPending = true;
    log(
      state,
      `${card.title} — choose a number less than ${virus} virus for bonus ${serverId.toUpperCase()} access.`,
    );
    return true;
  }
  return false;
}

/**
 * Rotary: whenever breaching HQ/R&D, may take 1 tag to access +N.
 */
function offerRotaryBreachBonusAccess(
  state: GameState,
  serverId: ServerId,
): boolean {
  if (serverId !== "hq" && serverId !== "rd") return false;
  const run = state.run;
  if (!run) return false;
  if (state.pendingChoice) return false;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    const amount = card?.mayTakeTagForBonusAccessOnHqRdBreach;
    if (!amount || amount <= 0) continue;
    if (
      !openPendingChoose(state, {
        sourceId: id,
        chooser: "runner",
        options: [
          {
            id: "rotary-tag-bonus",
            label: `Take 1 tag: access ${amount} additional card(s)`,
            effect: {
              op: "seq",
              effects: [
                {
                  op: "do",
                  action: { kind: "give_tags", amount: 1 },
                },
                {
                  op: "do",
                  action: { kind: "bonus_access", amount },
                },
              ],
            },
          },
          {
            id: "decline",
            label: "Decline",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "runner", amount: 0 },
            },
          },
        ],
      })
    )
      continue;
    run.mercuryBreachPending = true;
    log(
      state,
      `${card.title} — may take 1 tag to access +${amount} on ${serverId}.`,
    );
    return true;
  }
  return false;
}

/**
 * The "+N access" abilities that this breach meets with no choice: Manuel
 * Lattes de Moura while tagged, and the HQ Interface / R&D Interface /
 * Mwanza family. They are conditional abilities on the breach; the Runner
 * may resolve them before an optional one such as Pretty Mary, whose
 * condition is checked as it resolves (CR 9.6.5d, 9.6.9a).
 */
function staticBreachAccessBonuses(
  state: GameState,
  serverId: ServerId,
): { manuel: number; interface: number; interfaceTitle: string | null } {
  const out = {
    manuel: 0,
    interface: 0,
    interfaceTitle: null as string | null,
  };
  if (serverId !== "hq" && serverId !== "rd") return out;
  if (runnerIsTagged(state)) {
    for (const rid of state.runner.installed) {
      if (abilitiesSuppressed(state, rid)) continue;
      const n = state.cards[rid]?.bonusAccessOnHqRdBreachWhileTagged ?? 0;
      if (n > 0) out.manuel += n;
    }
  }
  const server = state.servers[serverId];
  const sources = [...state.runner.installed, ...(server?.root ?? [])];
  for (const rid of sources) {
    if (abilitiesSuppressed(state, rid)) continue;
    const card = state.cards[rid];
    // Corp root upgrades must be rezzed (or persistent) to contribute.
    if (
      (server?.root ?? []).includes(rid) &&
      !card?.rezzed &&
      !card?.persistent
    ) {
      continue;
    }
    const n =
      serverId === "hq"
        ? (card?.bonusAccessOnHqBreach ?? 0)
        : (card?.bonusAccessOnRdBreach ?? 0);
    if (n > 0) {
      out.interface += n;
      out.interfaceTitle ??= card!.title;
    }
  }
  return out;
}

/**
 * Pretty Mary: when breaching R&D, if already allowed ≥ min R&D accesses,
 * may access +amount more. The breach bonuses with no choice (Manuel, R&D
 * Interface) can resolve first, so they count (CR 9.6.5d, 9.6.9a).
 */
function offerPrettyMaryBreachBonusAccess(
  state: GameState,
  serverId: ServerId,
): boolean {
  if (serverId !== "rd") return false;
  const run = state.run;
  if (!run || run.prettyMaryBreachResolved) return false;
  // Base R&D access is 1 (top card) + existing bonusAccess + the constant
  // bonuses that are added later in this breach.
  const statics = staticBreachAccessBonuses(state, serverId);
  const allowed =
    1 + (run.bonusAccess ?? 0) + statics.manuel + statics.interface;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    const spec = card?.onBreachRdIfAccessGteMayBonusAccess;
    if (!spec) continue;
    if (allowed < spec.min) continue;
    const amount = spec.amount;
    if (amount <= 0) continue;
    if (
      !openPendingChoose(state, {
        sourceId: id,
        chooser: "runner",
        options: [
          {
            id: "pretty-mary-bonus",
            label: `Access ${amount} additional card(s)`,
            effect: {
              op: "do",
              action: { kind: "bonus_access", amount },
            },
          },
          {
            id: "decline",
            label: "Decline",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "runner", amount: 0 },
            },
          },
        ],
      })
    )
      continue;
    run.prettyMaryBreachResolved = true;
    run.mercuryBreachPending = true;
    log(
      state,
      `${card.title} — may access +${amount} (R&D access ≥ ${spec.min}).`,
    );
    return true;
  }
  return false;
}

/** Wake Implant: may remove up to N power for bonus R&D access. */
function offerWakeImplantBonusAccess(
  state: GameState,
  serverId: ServerId,
): boolean {
  if (serverId !== "rd") return false;
  const run = state.run;
  if (!run || run.wakeImplantResolved) return false;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    const max = card.maySpendPowerCountersForBonusRdAccess?.max ?? 0;
    if (max <= 0) continue;
    const have = card.powerCounters ?? 0;
    if (have <= 0) continue;
    const upTo = Math.min(max, have);
    const options: Array<{ id: string; label: string; effect: Effect }> = [];
    for (let n = 1; n <= upTo; n++) {
      options.push({
        id: `wake-access:${n}`,
        label: `Remove ${n} power for +${n} access`,
        effect: {
          op: "do",
          action: { kind: "spend_power_for_bonus_access", amount: n },
        },
      });
    }
    options.push({
      id: "decline",
      label: "Decline",
      effect: {
        op: "do",
        action: { kind: "gain_credits", side: "runner", amount: 0 },
      },
    });
    if (!openPendingChoose(state, { sourceId: id, chooser: "runner", options }))
      continue;
    run.wakeImplantPending = true;
    log(
      state,
      `${card.title} — may remove up to ${upTo} power for bonus R&D access.`,
    );
    return true;
  }
  return false;
}

/**
 * Cupellation: when breaching HQ with a hosted Corp card, may pay 1¢ and trash
 * for bonus access (Effect on the program).
 */
function offerCupellationHqBreach(
  state: GameState,
  serverId: ServerId,
): boolean {
  if (serverId !== "hq") return false;
  const run = state.run;
  if (!run || run.cupellationBreachResolved) return false;
  if (state.runner.credits < 1) return false;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onBreachHqIfHostingCorpCard) continue;
    const hosted = card.hostedCardIds ?? [];
    const hasCorp = hosted.some((hid) => state.cards[hid]?.side === "corp");
    if (!hasCorp) continue;
    noteStoredConditionals(state, [
      {
        abilityKey: "on-breach-hq-if-hosting-corp",
        sourceId: id,
        controller: "runner",
        mandatory: true,
        effectKey: "onBreachHqIfHostingCorpCard",
        logLine: `${card.title} becomes pending — HQ breach while hosting Corp card.`,
      },
    ]);
    if ((state.turn.storedConditionalPending ?? []).length > 0) {
      checkpointAfterInstruction(state, "breach.hq.cupellation");
    }
    run.cupellationBreachResolved = true;
    if (state.pendingChoice) {
      run.cupellationBreachPending = true;
      log(
        state,
        `${card.title} — may pay and trash for bonus HQ access (hosting Corp card).`,
      );
      return true;
    }
  }
  return false;
}

/**
 * Akiko Nisei-class: fire identity (and installed) onBreachRd before building
 * R&D access candidates. Psi / pendingChoice pauses until resolved.
 */
function offerOnBreachRd(state: GameState, serverId: ServerId): boolean {
  if (serverId !== "rd") return false;
  const run = state.run;
  if (!run || run.onBreachRdResolved) return false;
  const sources: string[] = [];
  if (state.runner.identityId) sources.push(state.runner.identityId);
  for (const id of state.runner.installed) {
    if (!sources.includes(id)) sources.push(id);
  }
  for (const id of sources) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onBreachRd) continue;
    noteStoredConditionals(state, [
      {
        abilityKey: "on-breach-rd",
        sourceId: id,
        controller: "runner",
        mandatory: true,
        effectKey: "onBreachRd",
        logLine: `${card.title} becomes pending — R&D breach.`,
      },
    ]);
    if ((state.turn.storedConditionalPending ?? []).length > 0) {
      checkpointAfterInstruction(state, "breach.rd");
    }
    run.onBreachRdResolved = true;
    if (state.pendingChoice || state.psi) {
      run.onBreachRdPending = true;
      log(state, `${card.title} — onBreachRd (psi/choice before R&D access).`);
      return true;
    }
    // Non-interactive onBreachRd already applied (e.g. future effects).
    break;
  }
  return false;
}

/**
 * Build access candidates when breaching a server.
 * Remotes: all root cards.
 * Archives: all cards in Archives (faceup after access prep).
 * HQ: one "random card from HQ" choice (`HQ_RANDOM_CANDIDATE`) + upgrades in root.
 * R&D: top card of R&D (+ upgrades in root).
 *
 * Multi-access: `randomAccessLimit` tracks how many more cards the Runner
 * may choose from the Corp's hand or deck (default 1 for HQ/R&D; CR 7.3.5).
 */
export function beginBreachAccess(state: GameState): void {
  buildBreachCandidates(state);
  // Note where each candidate is as the breach begins (CR 7.4.5).
  pruneDepartedCandidates(state);
}

/**
 * The cards in a server's root (CR 7.4.1a): those installed there, and the
 * Corp cards installed onto them, which share their host's location
 * (CR 1.13.12, 8.5.1a), such as an asset on Full Immersion RecStudio or
 * Director Haas on Worlds Plaza on Full Immersion RecStudio.
 */
function rootCandidates(state: GameState, root: readonly string[]): string[] {
  return withCorpCardsInstalledOnThem(state, root);
}

function buildBreachCandidates(state: GameState): void {
  const run = state.run;
  if (!run) return;
  const serverId = run.attackedServerId;
  const server = state.servers[serverId];
  beginBreach(state);
  run.breached = true;
  run.accessingCardId = null;
  run.randomAccessLimitZoneOnly = false;
  // Each breach notes its own candidates' zones (CR 7.4.5).
  run.accessCandidateZones = [];

  if (run.accessCandidatesPreset) {
    run.accessCandidatesPreset = false;
    log(
      state,
      `Breach begins with ${run.accessCandidates.length} preset candidate(s) (access up to ${run.randomAccessLimit ?? "all"}).`,
    );
    return;
  }

  if (offerWakeImplantBonusAccess(state, serverId)) {
    return;
  }

  if (offerMercuryBreachBonusAccess(state, serverId)) {
    return;
  }

  if (offerMediumBreachBonusAccess(state, serverId)) {
    return;
  }

  if (offerRotaryBreachBonusAccess(state, serverId)) {
    return;
  }

  if (offerCupellationHqBreach(state, serverId)) {
    return;
  }

  if (offerOnBreachRd(state, serverId)) {
    return;
  }

  if (offerTwinningBonusAccess(state, serverId)) {
    return;
  }

  // Climactic Showdown: first HQ/R&D breach this turn → +N access.
  if (
    (serverId === "hq" || serverId === "rd") &&
    (state.turn.climacticBonusAccessOnFirstHqRdBreach ?? 0) > 0
  ) {
    const n = state.turn.climacticBonusAccessOnFirstHqRdBreach;
    state.turn.climacticBonusAccessOnFirstHqRdBreach = 0;
    run.bonusAccess = (run.bonusAccess ?? 0) + n;
    log(
      state,
      `Climactic Showdown — access +${n} on first ${serverId} breach.`,
    );
  }

  if (offerPrettyMaryBreachBonusAccess(state, serverId)) {
    return;
  }

  // Black Hat: "for the remainder of the turn, access 2 additional cards
  // whenever you breach HQ or R&D" — every such breach this turn, and each
  // copy adds its own 2 (CR 1.2.1, 7.3.5b).
  const blackHat = state.turn.kaBlackHatBonusAccess ?? 0;
  if ((serverId === "hq" || serverId === "rd") && blackHat > 0) {
    run.bonusAccess = (run.bonusAccess ?? 0) + blackHat;
    log(state, `Black Hat — access +${blackHat} on ${serverId} breach.`);
  }

  // Deep Data Mining: "access X additional cards when you breach R&D. X is
  // equal to your unused MU or 4, whichever is less." X is read as the
  // breach begins (CR 7.3.5b, 1.20). Both are added on the breach's last
  // pass, after the optional bonuses above have been offered.
  const runEvent = run.runSourceId
    ? state.cards[run.runSourceId]?.runEvent
    : undefined;
  const muCap = runEvent?.bonusAccessUnusedMuCapped ?? 0;
  // "If successful": nothing for a run not declared successful (CR 6.7.4).
  if (serverId === "rd" && muCap > 0 && run.successful === true) {
    const x = Math.min(
      muCap,
      Math.max(0, memoryLimit(state) - usedMemory(state)),
    );
    if (x > 0) run.bonusAccess = (run.bonusAccess ?? 0) + x;
    log(
      state,
      `${state.cards[run.runSourceId!]!.title} — access +${x} on R&D breach (unused MU, at most ${muCap}).`,
    );
  }

  const statics = staticBreachAccessBonuses(state, serverId);
  if (statics.manuel > 0) {
    run.bonusAccess = (run.bonusAccess ?? 0) + statics.manuel;
    log(
      state,
      `Manuel — access +${statics.manuel} while tagged on ${serverId}.`,
    );
  }
  if (statics.interface > 0) {
    run.bonusAccess = (run.bonusAccess ?? 0) + statics.interface;
    log(
      state,
      `${statics.interfaceTitle ?? "Interface"} — access +${statics.interface} on ${serverId} breach.`,
    );
  }

  if (server.kind === "remote") {
    run.accessCandidates = rootCandidates(state, server.root);
    run.randomAccessLimit = run.accessCandidates.length;
    applyRunAccessRestrictions(state);
    log(
      state,
      `Breach begins on ${serverId} with ${run.accessCandidates.length} candidate(s) (CR ${CR.breach.number}, ${CR.remoteCandidates.number}).`,
    );
    return;
  }

  // Centrals
  const upgrades = run.cannotAccessRoot
    ? []
    : rootCandidates(state, server.root);
  if (run.cannotAccessRoot && server.root.length > 0) {
    log(
      state,
      `Breach ${serverId} — cannot access ${server.root.length} root card(s).`,
    );
  }
  if (serverId === "archives") {
    // All cards in Archives are candidates (CR 7.4.3).
    run.accessCandidates = [...state.corp.discardPile, ...upgrades];
    let turnedFaceup = 0;
    for (const id of state.corp.discardPile) {
      const c = state.cards[id];
      if (!c.faceup) {
        c.faceup = true;
        turnedFaceup++;
      }
    }
    if (turnedFaceup >= 2) {
      for (const rid of state.runner.installed) {
        if (abilitiesSuppressed(state, rid)) continue;
        const card = state.cards[rid];
        const spec = card?.onArchivesFacedownTurnedFaceupGte;
        if (!spec || turnedFaceup < spec.min) continue;
        fireOnArchivesFacedownTurnedFaceupGte(state, rid);
      }
    }
    // No limit: the random access limit is for HQ and R&D only (CR 7.3.5),
    // so every card in Archives is accessed, including a card that enters
    // the discard pile during the breach (CR 7.4.1d, 7.4.6d).
    run.randomAccessLimit = null;
    log(
      state,
      `Breach Archives: ${run.accessCandidates.length} candidate(s) (CR ${CR.archivesAccess.number}, ${CR.breachArchivesFaceup.number}).`,
    );
    return;
  }

  if (serverId === "hq") {
    // Each card in the Corp's hand is a candidate (CR 7.4.1b), and the
    // Runner chooses to access a random one (CR 7.3.4a): the breach offers
    // that choice as `HQ_RANDOM_CANDIDATE` and draws the card only when the
    // Runner takes it. The random access limit counts those choices, not
    // root upgrades (CR 7.3.5).
    run.accessCandidates = [...upgrades];
    run.randomAccessLimitZoneOnly = true;
    let limit = 1;

    // First HQ breach each turn → +N access (Docklands Pass; CR 7.3.5b).
    if (state.turn.hqBreachesThisTurn === 0) {
      let bonus = 0;
      let sourceTitle: string | null = null;
      for (const rid of state.runner.installed) {
        if (abilitiesSuppressed(state, rid)) continue;
        const card = state.cards[rid];
        const n = card?.bonusAccessOnFirstHqBreachThisTurn ?? 0;
        if (n > 0) {
          bonus += n;
          sourceTitle ??= card!.title;
        }
      }
      limit += bonus;
      if (bonus > 0 && sourceTitle) {
        log(state, `${sourceTitle} — access +${bonus} from HQ (first breach).`);
      }
    }
    // Climactic Showdown: first HQ or R&D breach this turn → +N access.
    if ((state.turn.climacticBonusAccessOnFirstHqRdBreach ?? 0) > 0) {
      const n = state.turn.climacticBonusAccessOnFirstHqRdBreach;
      state.turn.climacticBonusAccessOnFirstHqRdBreach = 0;
      run.bonusAccess = (run.bonusAccess ?? 0) + n;
      log(state, `Climactic Showdown — +${n} bonus access on first HQ breach.`);
    }
    state.turn.hqBreachesThisTurn += 1;
    // Jailbreak and the other "access additional cards" (CR 7.3.5b).
    if ((run.bonusAccess ?? 0) > 0) {
      limit += run.bonusAccess ?? 0;
      log(state, `Bonus access +${run.bonusAccess} from HQ.`);
    }
    // The Gauntlet: +1 access per fully broken ice protecting HQ this run.
    {
      let gauntletBonus = 0;
      let gauntletTitle: string | null = null;
      for (const rid of state.runner.installed) {
        if (abilitiesSuppressed(state, rid)) continue;
        const card = state.cards[rid];
        if (!card?.bonusAccessOnHqBreachPerFullyBrokenProtectingIce) continue;
        const n = (run.inFullyBrokenHqProtectingIceIds ?? []).length;
        if (n > 0) {
          gauntletBonus += n;
          gauntletTitle ??= card.title;
        }
      }
      if (gauntletBonus > 0) {
        limit += gauntletBonus;
        if (gauntletTitle) {
          log(
            state,
            `${gauntletTitle} — access +${gauntletBonus} (fully broke ${gauntletBonus} HQ ice).`,
          );
        }
      }
    }
    run.randomAccessLimit = limit;
    refreshHqHandCandidate(state);
    log(
      state,
      `Breach HQ: access up to ${run.randomAccessLimit} card(s) from HQ at random (CR ${CR.hqAccess.number}, ${CR.hqRandomCandidate.number}, ${CR.breachCentralAccessCount.number}).`,
    );
    maybeRipDeal(state);
    applyRunAccessRestrictions(state);
    return;
  }

  if (serverId === "rd") {
    // CR 7.3.5: the random access limit counts the cards the Runner chooses
    // from the deck (1, plus additional accesses); root upgrades are
    // candidates beside the deck and do not count toward it.
    const top = state.corp.deck[0] ?? null;
    run.accessCandidates = top ? [top, ...upgrades] : [...upgrades];
    run.randomAccessLimitZoneOnly = true;
    let remaining = 1;
    // Climactic Showdown: first HQ or R&D breach this turn → +N access.
    if ((state.turn.climacticBonusAccessOnFirstHqRdBreach ?? 0) > 0) {
      const n = state.turn.climacticBonusAccessOnFirstHqRdBreach;
      state.turn.climacticBonusAccessOnFirstHqRdBreach = 0;
      run.bonusAccess = (run.bonusAccess ?? 0) + n;
      log(
        state,
        `Climactic Showdown — +${n} bonus access on first R&D breach.`,
      );
    }
    remaining += run.bonusAccess ?? 0;
    run.randomAccessLimit = remaining;
    refreshRdDeckCandidate(state);
    log(
      state,
      `Breach R&D: access up to ${run.randomAccessLimit} (CR ${CR.rdAccess.number}, ${CR.breachCentralAccessCount.number}).`,
    );
    applyRunAccessRestrictions(state);
    return;
  }

  run.accessCandidates = [...server.root];
  run.randomAccessLimit = run.accessCandidates.length;
  applyRunAccessRestrictions(state);
}

/**
 * The Runner chose `cardId` as the next card to access: use one of the
 * breach's access limit. During a breach of HQ or R&D only a card chosen
 * from the Corp's hand or deck counts toward the random access limit; a root
 * upgrade does not (CR 7.3.5, 7.3.5c). Call before the chosen card leaves
 * its zone.
 */
export function spendAccessLimitOnChoice(
  state: GameState,
  cardId: string,
): void {
  const run = state.run;
  if (!run || run.randomAccessLimit === null) return;
  const zone =
    run.attackedServerId === "hq" ? state.corp.hand : state.corp.deck;
  if (run.randomAccessLimitZoneOnly && !zone.includes(cardId)) {
    return;
  }
  run.randomAccessLimit = Math.max(0, run.randomAccessLimit - 1);
}

/**
 * Whether the access limit ends the breach although candidates remain
 * (CR 7.3.4). It does when the limit is reached and counts every candidate.
 * During a breach of HQ or R&D the limit counts only hand or deck cards, and
 * `refreshHqHandCandidate` and `refreshRdDeckCandidate` stop offering them
 * once it is reached, so the root upgrades left are still accessed
 * (CR 7.4.4).
 */
export function accessLimitEndsBreach(state: GameState): boolean {
  const run = state.run;
  if (!run || run.randomAccessLimit === null) return false;
  return run.randomAccessLimit <= 0 && !run.randomAccessLimitZoneOnly;
}

/**
 * R&D presents one deck card at a time: the topmost object the Runner has
 * not already chosen to access (CR 7.4.7a). Root upgrades stay candidates.
 */
export function refreshRdDeckCandidate(state: GameState): void {
  const run = state.run;
  if (!run || run.attackedServerId !== "rd") return;
  const deck = state.corp.deck;
  const inDeck = new Set(deck);
  const kept = run.accessCandidates.filter((id) => !inDeck.has(id));
  let top: string | null = null;
  if (run.randomAccessLimit !== 0 && !run.cannotAccessCardsThisRun) {
    const order = run.accessFromBottomOfRd ? [...deck].reverse() : deck;
    top = eligibleForRandomAccess(state, order)[0] ?? null;
  }
  run.accessCandidates = run.cannotAccessCardsThisRun
    ? []
    : top
      ? [top, ...kept]
      : [...kept];
}

/**
 * HQ presents its hand as one choice, "a random card from HQ"
 * (`HQ_RANDOM_CANDIDATE`, CR 7.3.4a), offered while the random access limit
 * is not reached and an eligible card is in the Corp's hand, whichever cards
 * are there now (CR 7.4.4, 7.4.6b). No card in HQ is a candidate by its id:
 * `access_card` draws one when the Runner takes the choice
 * (`drawHqCandidate`). Root upgrades stay candidates. A breach whose
 * candidates an effect preset is left alone.
 */
export function refreshHqHandCandidate(state: GameState): void {
  const run = state.run;
  if (!run || run.attackedServerId !== "hq" || !run.randomAccessLimitZoneOnly)
    return;
  const inHand = new Set(state.corp.hand);
  const kept = run.accessCandidates.filter(
    (id) => id !== HQ_RANDOM_CANDIDATE && !inHand.has(id),
  );
  const offer =
    run.randomAccessLimit !== 0 &&
    !run.cannotAccessCardsThisRun &&
    !otherAccessCapReached(state) &&
    eligibleForRandomAccess(state, state.corp.hand).length > 0;
  run.accessCandidates = offer ? [HQ_RANDOM_CANDIDATE, ...kept] : kept;
}

export function isCentral(serverId: ServerId): boolean {
  return serverId === "hq" || serverId === "rd" || serverId === "archives";
}

/**
 * Shiro-class: arm a mid-encounter nested breach (CR 7.3). Caller must
 * `enterStep(state, "breach.begin")` then autoWalk; breach.complete resumes
 * the suspended ice encounter. Returns true when armed.
 */
export function armNestedBreachIfPending(state: GameState): boolean {
  const run = state.run;
  const pending = run?.pendingNestedBreach;
  if (!run || !pending) return false;
  if (
    state.pendingChoice ||
    state.pendingDamage ||
    state.pendingTrashProgram ||
    state.pendingSabotage ||
    state.pendingTags ||
    state.trace ||
    state.psi
  ) {
    return false;
  }
  run.pendingNestedBreach = undefined;
  if (run.encounter) {
    run.suspendedEncounter = structuredClone(run.encounter);
  }
  run.resumeEncounterIceId = pending.resumeIceId;
  run.attackedServerIdBeforeNestedBreach = run.attackedServerId;
  run.nestedBreachFromEncounter = true;
  setBreachedServer(state, pending.server);
  run.cannotAccessRoot = pending.cannotAccessRoot ?? false;
  run.accessCandidates = [];
  run.randomAccessLimit = null;
  run.accessedCardIds = [];
  run.accessedCardZones = [];
  run.accessingCardId = null;
  run.accessCandidatesPreset = false;
  if (pending.firstAccessCardId) {
    run.accessCandidates = [pending.firstAccessCardId];
    run.randomAccessLimit = 1;
    run.accessCandidatesPreset = true;
  }
  run.breachStoleOrTrashed = false;
  run.breached = false;
  // A new breach inside the encounter (CR 7.3.1); the run stays in the
  // Encounter Ice Phase, and the breach begins at breach.begin.
  run.breaching = false;
  run.encounter = null;
  log(
    state,
    `Nested breach of ${pending.server} begins${
      pending.cannotAccessRoot ? " (cannot access root)" : ""
    } (CR ${CR.breach.number}).`,
  );
  return true;
}
