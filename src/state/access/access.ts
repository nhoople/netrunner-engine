import { creditUseOf } from "../keywordsAndCredits/creditSources.js";
import { canSpendCredits } from "../keywordsAndCredits/spendCredits.js";
import { cardsInRoot } from "../hostingAndTrash/host.js";
import { carryEarlierNames } from "../visibility/runCardNames.js";
import { getCardDef } from "../../cards/load.js";
import { runnerIsTagged } from "../keywordsAndCredits/tags.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
/** Central / remote breach access candidate building (CR 7.3–7.4). */

import { log } from "../setupAndEnd/createGame.js";
import {
  applyRunAccessRestrictions,
  otherAccessCapReached,
} from "./accessFilter.js";
import {
  abilitiesSuppressed,
  installedAbilitiesActive,
} from "../continuous/abilities.js";
import type { Effect } from "../../effects/ir/effect.js";
import { holdUntilBreachEnds } from "../../effects/continuation.js";
import type { GameState } from "../types/game.js";
import type { RunState } from "../types/run.js";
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
  isStillCandidate,
  noteCandidateAdded,
  pruneDepartedCandidates,
} from "./candidateZones.js";
import { beginBreach, serverBeingBreached } from "../run/run.js";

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
  // Root upgrades, a card installed onto a root card included (CR 4.1.7c).
  const inRoot = cardsInRoot(state, serverId);
  const sources = [...state.runner.installed, ...inRoot];
  for (const rid of sources) {
    // A Corp upgrade in the root counts only while rezzed (CR 9.1.7).
    if (!installedAbilitiesActive(state, rid)) continue;
    const card = state.cards[rid];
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
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.onBreachHqIfHostingCorpCard) continue;
    if (!canSpendCredits(state, "runner", 1, creditUseOf(state, id))) continue;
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
 * Whether a card has a trash cost (CR 2.6.1, 7.1.5a). It is printed, and
 * the card carries a copy; no card gives or removes one, so the answer is
 * the same whenever it is read. Aeneas Informant's "a card with a trash
 * cost" reads it.
 */
export function hasTrashCost(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card) return false;
  return (
    typeof card.trashCost === "number" ||
    (card.defId != null && getCardDef(card.defId)?.trashCost != null)
  );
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

function buildBreachCandidates(state: GameState): void {
  const run = state.run;
  if (!run) return;
  const serverId = run.attackedServerId;
  const server = state.servers[serverId];
  // Counter Surveillance's accesses are "instead of breaching": they follow
  // the breach's procedure, but the server is not breached (CR 7.1.10).
  // Read once: a fixed total belongs to this procedure only.
  const fixedTotal = run.accessTotal;
  delete run.accessTotal;
  if (fixedTotal === undefined) {
    beginBreach(state);
    run.breached = true;
  }
  // Whether this procedure is a breach, for its "finish breaching"
  // abilities: `breached` stays set from an earlier breach of the run.
  run.accessesInsteadOfBreach = fixedTotal !== undefined;
  run.accessingCardId = null;
  run.randomAccessLimitZoneOnly = false;
  // "Once each time you breach" starts again (Archives Interface).
  delete run.preAccessUsedThisBreach;
  delete run.preAccessPassed;
  delete run.preAccessChoice;
  // Each breach notes its own candidates' zones (CR 7.4.5).
  run.accessCandidateZones = [];
  delete run.accessTotalLeft;
  delete run.reducedZoneAccessesLeft;

  if (run.accessCandidatesPreset) {
    run.accessCandidatesPreset = false;
    log(
      state,
      `Breach begins with ${run.accessCandidates.length} preset candidate(s) (access up to ${run.randomAccessLimit ?? "all"}).`,
    );
    return;
  }

  if (fixedTotal !== undefined) {
    buildFixedTotalCandidates(state, fixedTotal);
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

  // Conduit: X is the virus counters it hosts as the breach begins
  // (CR 7.3.5b). Trashed before then, it hosts none (ruling 2); counters
  // placed or purged later do not change this breach (ruling 3).
  if (
    serverId === "rd" &&
    run.bonusAccessFromSourceVirus &&
    run.successful === true &&
    run.runSourceId
  ) {
    const source = state.cards[run.runSourceId];
    const x =
      source && state.runner.installed.includes(source.id)
        ? (source.virusCounters ?? 0)
        : 0;
    if (x > 0) run.bonusAccess = (run.bonusAccess ?? 0) + x;
    log(
      state,
      `${source?.title ?? "Conduit"} — access +${x} on R&D breach (hosted virus counters).`,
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
    run.accessCandidates = cardsInRoot(state, serverId);
    run.randomAccessLimit = run.accessCandidates.length;
    applyRunAccessRestrictions(state);
    run.randomAccessLimit = fewerThanCandidates(state, run.randomAccessLimit);
    log(
      state,
      `Breach begins on ${serverId} with ${run.accessCandidates.length} candidate(s) (CR ${CR.breach.number}, ${CR.remoteCandidates.number}).`,
    );
    return;
  }

  // Centrals
  const upgrades = run.cannotAccessRoot ? [] : cardsInRoot(state, serverId);
  const inRoot = cardsInRoot(state, serverId);
  if (run.cannotAccessRoot && inRoot.length > 0) {
    log(
      state,
      `Breach ${serverId} — cannot access ${inRoot.length} root card(s).`,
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
    // A card the Runner is prohibited from accessing is no candidate
    // (CR 7.4.2): Eater, Holmegaard, Hudson 1.0.
    applyRunAccessRestrictions(state);
    // No limit: the random access limit is for HQ and R&D only (CR 7.3.5),
    // so every card in Archives is accessed, including a card that enters
    // the discard pile during the breach (CR 7.4.1d, 7.4.6d).
    run.randomAccessLimit = fewerThanCandidates(state, null);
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
    setReducedBreachTotal(state, state.corp.hand);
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
    // Stryker disable next-line CallExpression: "are there candidates" chooses the deck's candidate again before an access.
    refreshRdDeckCandidate(state);
    log(
      state,
      `Breach R&D: access up to ${run.randomAccessLimit} (CR ${CR.rdAccess.number}, ${CR.breachCentralAccessCount.number}).`,
    );
    applyRunAccessRestrictions(state);
    setReducedBreachTotal(state, state.corp.deck);
    return;
  }

  run.accessCandidates = cardsInRoot(state, serverId);
  run.randomAccessLimit = run.accessCandidates.length;
  applyRunAccessRestrictions(state);
}

/**
 * Counter Surveillance: the Runner accesses `total` cards in and/or in the
 * root of the attacked server, by the breach's procedure except that HQ
 * and R&D have no random access limit and the procedure ends once `total`
 * cards have been chosen, root cards included (CR 7.1.10). No "access
 * additional cards" ability changes it. Cards in HQ and R&D are still
 * chosen at random and from the top (CR 7.3.4a, 7.4.7a).
 */
function buildFixedTotalCandidates(state: GameState, total: number): void {
  const run = state.run!;
  const serverId = run.attackedServerId;
  const root = run.cannotAccessRoot ? [] : cardsInRoot(state, serverId);
  run.accessTotalLeft = total;
  run.randomAccessLimit = total;
  if (serverId === "hq") {
    run.accessCandidates = [...root];
    run.randomAccessLimitZoneOnly = true;
    refreshHqHandCandidate(state);
  } else if (serverId === "rd") {
    run.accessCandidates = [...root];
    run.randomAccessLimitZoneOnly = true;
    // Stryker disable next-line CallExpression: "are there candidates" chooses the deck's candidate again before an access.
    refreshRdDeckCandidate(state);
  } else if (serverId === "archives") {
    run.accessCandidates = [...state.corp.discardPile, ...root];
    for (const id of state.corp.discardPile) state.cards[id]!.faceup = true;
  } else {
    run.accessCandidates = root;
  }
  applyRunAccessRestrictions(state);
  log(
    state,
    `Access ${total} card(s) in or in the root of ${serverId}, not a breach (CR ${CR.accessWithoutBreach.number}).`,
  );
}

/**
 * SYNC BRE on a remote server or Archives, which have no random access
 * limit: the breach accesses that many fewer cards than it has candidates
 * as it begins, not below 0 (CR 7.3.5b by analogy). A card that becomes a
 * candidate later adds one access, as it does on any such breach (CR 7.4.6).
 * `limit` is the breach's limit so far: the candidate count, or null for
 * every card.
 */
function fewerThanCandidates(
  state: GameState,
  limit: number | null,
): number | null {
  const run = state.run!;
  const fewer = run.breachAccessReduction ?? 0;
  if (fewer <= 0) return limit;
  const count = Math.min(limit ?? Infinity, run.accessCandidates.length);
  const reduced = Math.max(0, count - fewer);
  log(
    state,
    `SYNC BRE — access ${fewer} fewer card(s): ${reduced} of ${run.accessCandidates.length} candidate(s) (CR ${CR.randomAccessLimit.number}).`,
  );
  return reduced;
}

/**
 * A card that enters the breached server during the breach becomes a
 * candidate (CR 7.4.6): a card trashed into Archives during its breach
 * (7.4.6d). Where the breach counts its accesses against its candidates
 * (a remote, or Archives under SYNC BRE), it adds one access.
 */
export function addCandidateDuringBreach(
  state: GameState,
  cardId: string,
): void {
  const run = state.run;
  if (!run || run.accessCandidates.includes(cardId)) return;
  noteCandidateAdded(state, cardId);
  countAddedRootCandidate(run);
}

/**
 * A card that became a candidate during the breach, chosen by the Runner and
 * not at random, adds one access where the breach counts its accesses
 * against its candidates: a remote, Archives under SYNC BRE, or the total
 * SYNC BRE lowers during a breach of HQ or R&D. The random access limit
 * there counts only hand or deck choices (CR 7.3.5), and Counter
 * Surveillance's fixed total does not grow (CR 7.1.10).
 */
export function countAddedRootCandidate(run: RunState): void {
  if (run.randomAccessLimit === null) return;
  if (!run.randomAccessLimitZoneOnly) {
    run.randomAccessLimit += 1;
  } else if (
    run.accessTotalLeft !== undefined &&
    !run.accessesInsteadOfBreach
  ) {
    run.accessTotalLeft += 1;
  }
}

/**
 * SYNC BRE: "access 1 fewer card" during a breach of HQ or R&D. No CR rule
 * covers accessing fewer cards, so this follows the ruling on its page
 * (decision 2026-12-22): one access comes off the breach's total, root cards
 * included, and the Runner chooses the order, so they choose which card they
 * miss. The random access limit itself does not change (CR 7.3.5a). `zone` is
 * the Corp's hand or deck. The total is counted as the breach begins: the
 * cards the Runner may choose from `zone`, plus the candidates in the root.
 */
export function setReducedBreachTotal(state: GameState, zone: string[]): void {
  const run = state.run!;
  const fewer = run.breachAccessReduction ?? 0;
  if (fewer <= 0) return;
  applyRunAccessRestrictions(state);
  const fromZone = zoneAccessesLeft(state, zone);
  const fromRoot = run.accessCandidates.filter(
    (id) => id !== HQ_RANDOM_CANDIDATE && !zone.includes(id),
  ).length;
  const total = fromZone + fromRoot;
  run.accessTotalLeft = Math.max(0, total - fewer);
  run.reducedZoneAccessesLeft = fromZone;
  log(
    state,
    `SYNC BRE — access ${fewer} fewer card(s): ${run.accessTotalLeft} of ${total}.`,
  );
}

/**
 * How many cards the Runner may still choose from `zone`, the Corp's hand or
 * deck, in this breach: those they are not prohibited from accessing
 * (CR 7.4.2, 7.4.2b), up to the random access limit (CR 7.3.5).
 */
function zoneAccessesLeft(state: GameState, zone: string[]): number {
  if (otherAccessCapReached(state)) return 0;
  return Math.min(
    state.run!.randomAccessLimit ?? 0,
    eligibleForRandomAccess(state, zone).length,
  );
}

/**
 * Under SYNC BRE, cards that entered the Corp's hand or deck since the last
 * access, where the random access limit has room for them, each add one
 * access to the breach's total (CR 7.4.6b, 7.4.6c). A card that only takes
 * the place of a counted card that left adds none. No rule or ruling covers a
 * total whose cards change: a counted root card that returns to the hand adds
 * one there, where the limit has room, and its access in the root is not
 * taken off.
 */
export function countAddedZoneCards(state: GameState): void {
  const run = state.run!;
  if (
    run.reducedZoneAccessesLeft === undefined ||
    // Stryker disable next-line ConditionalExpression: the two are set together, so this only narrows the type.
    run.accessTotalLeft === undefined
  ) {
    return;
  }
  const now = zoneAccessesLeft(
    state,
    run.attackedServerId === "hq" ? state.corp.hand : state.corp.deck,
  );
  const added = now - run.reducedZoneAccessesLeft;
  // Stryker disable next-line EqualityOperator: adding 0 and keeping the same count changes nothing.
  if (added <= 0) return;
  run.accessTotalLeft += added;
  run.reducedZoneAccessesLeft = now;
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
  if (run.accessTotalLeft !== undefined) {
    run.accessTotalLeft = Math.max(0, run.accessTotalLeft - 1);
  }
  if (run.randomAccessLimitZoneOnly && !zone.includes(cardId)) {
    return;
  }
  if (run.reducedZoneAccessesLeft !== undefined) {
    run.reducedZoneAccessesLeft = Math.max(0, run.reducedZoneAccessesLeft - 1);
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
  if (!run) return false;
  // A total counts every card chosen (Counter Surveillance, SYNC BRE).
  if (run.accessTotalLeft !== undefined && run.accessTotalLeft <= 0) {
    return true;
  }
  if (run.randomAccessLimit === null) return false;
  return run.randomAccessLimit <= 0 && !run.randomAccessLimitZoneOnly;
}

/** The card in R&D's deck that is a candidate now, if any (CR 7.4.7a). */
function rdDeckCandidate(state: GameState): string | null {
  const run = state.run;
  if (!run || run.randomAccessLimit === 0 || run.cannotAccessCardsThisRun) {
    return null;
  }
  // The number of cards to access "instead of breaching" is reached, so the
  // procedure ends (CR 7.1.10). SYNC BRE's total is not read here: it stays
  // hidden, and a missing candidate would tell when it ran out (CR 10.2.2b).
  if (run.accessesInsteadOfBreach && run.accessTotalLeft === 0) return null;
  const { deck } = state.corp;
  const order = run.accessFromBottomOfRd ? [...deck].reverse() : deck;
  return eligibleForRandomAccess(state, order)[0] ?? null;
}

/**
 * The candidates as they are now, for a seat's view and the legal moves. The
 * engine drops a card that left the breached server when the breach next
 * reads its candidates (`pruneDepartedCandidates`), but it ceased to be one
 * as it left (CR 7.4.5), and R&D's top card is chosen again as cards leave
 * or enter the deck (CR 7.4.7a). The list the engine still holds would show,
 * while the Corp installs a facedown card, whether it is one that was a
 * candidate (CR 10.2.2a, 10.2.2b).
 *
 * R&D's deck has one candidate at a time, so an upgrade that went from the
 * root into the deck is not a second one (CR 7.4.6c, 7.4.7, 7.4.7a).
 */
export function candidatesNow(
  state: GameState,
): Pick<RunState, "accessCandidates" | "accessCandidateZones"> {
  const run = state.run;
  if (!run) return { accessCandidates: [] };
  const root = cardsInRoot(state, run.attackedServerId);
  const stays = (id: string): boolean => {
    // HQ's random card is offered until the breach next reads its candidates:
    // dropping it as the hand changes would show which card left (CR 10.2.2b).
    if (id === HQ_RANDOM_CANDIDATE) return true;
    if (root.includes(id)) {
      // A card that left the root and is in it again is a new object
      // (CR 1.12.1). One that has since left the root for Archives may be a
      // candidate there (CR 7.4.6d).
      if (run.cardsEnteredRootSinceCheckpoint?.includes(id)) return false;
    } else if (run.attackedServerId === "rd") {
      // R&D's one candidate outside the root is the deck's: `top`, below.
      return false;
    }
    return isStillCandidate(state, id);
  };
  // The deck has its candidate from the breach's first count of accesses
  // until the random access limit is reached (CR 7.4.4) or the breach ends,
  // during an access too (CR 7.4.7a), whichever cards are stored: a stored
  // card that went into the deck must not be what shows it.
  const deckPresented =
    run.attackedServerId === "rd" &&
    run.randomAccessLimit !== null &&
    (serverBeingBreached(state) || run.accessesInsteadOfBreach === true);
  const top = deckPresented ? rdDeckCandidate(state) : null;
  const ids = [...(top ? [top] : []), ...run.accessCandidates.filter(stays)];
  return {
    accessCandidates: ids,
    ...(run.accessCandidateZones
      ? {
          accessCandidateZones: ids.flatMap((cardId) => {
            const card = state.cards[cardId];
            return card ? [{ cardId, zone: card.zone }] : [];
          }),
        }
      : {}),
  };
}

/** The candidates the Runner may choose now (CR 7.3.4): what `access_card` accepts. */
export function offeredCandidates(state: GameState): string[] {
  return candidatesNow(state).accessCandidates.filter((id) =>
    isStillCandidate(state, id),
  );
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
  const top = rdDeckCandidate(state);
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

/** A server is being breached now (CR 7.3.1): the breach's timing steps. */
function breachInProgress(state: GameState): boolean {
  return (
    state.run !== null &&
    (state.timingKey.startsWith("breach.") ||
      state.timingKey.startsWith("access."))
  );
}

/**
 * An ability tells the Runner to breach `server` now (CR 7.3.1): Hades
 * Shard, Raymond Flint, Shiro, Kitsune. During a run it is a breach of its
 * own: the attacked server does not change, and the run goes on afterwards
 * (from the encounter, or the step it was at). While a breach is in
 * progress it waits until that breach ends (CR 7.3.8). With no run it
 * starts a breach on its own. During a run the breach is left pending; the
 * caller enters `breach.begin` when `armNestedBreachIfPending` arms it.
 */
export function breachServerNow(
  state: GameState,
  sourceId: string,
  server: ServerId,
  opts: {
    cannotAccessRoot?: boolean;
    /** Kitsune: the first card accessed must be this one. */
    firstAccessCardId?: string;
    /** Kitsune: "when the breach ends, trash this ice". */
    trashIceAtBreachEnd?: string;
  } = {},
): void {
  const run = state.run;
  const cannotAccessRoot = opts.cannotAccessRoot ?? false;
  const kitsune = {
    ...(opts.firstAccessCardId
      ? { firstAccessCardId: opts.firstAccessCardId }
      : {}),
    ...(opts.trashIceAtBreachEnd
      ? { trashIceAtBreachEnd: opts.trashIceAtBreachEnd }
      : {}),
  };
  if (!run) {
    const waiting = state.pendingStandaloneBreach;
    if (waiting) {
      // A breach is already asked for: this one takes place when that one
      // ends (CR 7.3.8).
      waiting.queuedAfter = [
        ...(waiting.queuedAfter ?? []),
        { server, ...(cannotAccessRoot ? { cannotAccessRoot: true } : {}) },
      ];
      return;
    }
    state.pendingStandaloneBreach = {
      sourceId,
      serverId: server,
      ...(cannotAccessRoot ? { cannotAccessRoot: true } : {}),
    };
    return;
  }
  // A breach in progress, or one already asked for that has not begun: this
  // one takes place when that one ends (CR 7.3.8).
  if (
    breachInProgress(state) ||
    run.isPostRunBreach ||
    run.pendingNestedBreach
  ) {
    run.queuedBreachesAfterCurrent = [
      ...(run.queuedBreachesAfterCurrent ?? []),
      { server, cannotAccessRoot, ...kitsune },
    ];
    log(
      state,
      `${state.cards[sourceId]?.title ?? sourceId} — the breach of ${server} waits until the current breach ends (CR ${CR.consecutiveBreaches.number}).`,
    );
    return;
  }
  run.pendingNestedBreach = {
    server,
    cannotAccessRoot,
    ...kitsune,
    ...(run.encounter ? { resumeIceId: run.encounter.iceId } : {}),
  };
  carryEarlierNames(run, "encounter.iceId", "pendingNestedBreach.resumeIceId");
}

/**
 * Arm the breach `breachServerNow` left pending (CR 7.3.1), once nothing
 * waits for a player. Caller must `enterStep(state, "breach.begin")` then
 * autoWalk; breach.complete resumes the suspended ice encounter or the step
 * the run was at. Returns true when armed.
 */
export function armNestedBreachIfPending(state: GameState): boolean {
  const run = state.run;
  const pending = run?.pendingNestedBreach;
  if (!run || !pending) return false;
  if (breachInProgress(state)) return false;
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
  holdUntilBreachEnds(state);
  if (pending.resumeIceId) {
    if (run.encounter) {
      run.suspendedEncounter = structuredClone(run.encounter);
      carryEarlierNames(run, "encounter", "suspendedEncounter");
    }
    run.resumeEncounterIceId = pending.resumeIceId;
    carryEarlierNames(
      run,
      "pendingNestedBreach.resumeIceId",
      "resumeEncounterIceId",
    );
    run.nestedBreachFromEncounter = true;
  } else {
    // The run goes on from where it was when the breach completes.
    run.resumeTimingKeyAfterBreach = state.timingKey;
  }
  run.attackedServerIdBeforeNestedBreach = run.attackedServerId;
  setAsideRunBonusAccess(run, pending.server);
  setBreachedServer(state, pending.server);
  run.cannotAccessRoot = pending.cannotAccessRoot ?? false;
  run.accessCandidates = [];
  run.randomAccessLimit = null;
  run.accessedCardIds = [];
  run.accessedCardZones = [];
  run.accessingCardId = null;
  run.accessCandidatesPreset = false;
  // Kitsune: a normal breach of HQ whose first access is the chosen card
  // (CR 1.2.1, 7.3.4a).
  if (pending.firstAccessCardId) {
    run.firstHqAccessCardId = pending.firstAccessCardId;
    carryEarlierNames(
      run,
      "pendingNestedBreach.firstAccessCardId",
      "firstHqAccessCardId",
    );
  }
  if (pending.trashIceAtBreachEnd) {
    run.kitsuneIceToTrashAtBreachEnd = pending.trashIceAtBreachEnd;
    carryEarlierNames(
      run,
      "pendingNestedBreach.trashIceAtBreachEnd",
      "kitsuneIceToTrashAtBreachEnd",
    );
  }
  run.breachStoleOrTrashed = false;
  run.breached = false;
  // A new breach inside the run (CR 7.3.1); the run stays in its phase, and
  // the breach begins at breach.begin.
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

/**
 * The run was ended: a breach in progress ends with it, and nothing is a
 * candidate for access any more (CR 6.1.4a). So do accesses made instead of
 * breaching (CR 7.1.10).
 */
export function endBreachWithRun(state: GameState): void {
  const run = state.run;
  if (!run) return;
  run.breaching = false;
  run.accessesInsteadOfBreach = false;
  run.accessCandidates = [];
  if (run.accessCandidateZones) run.accessCandidateZones = [];
}

/**
 * A breach other than the run's own begins. The run's access bonus is for
 * its breach of the attacked server once the run is successful (CR 6.9.5b;
 * The Maker's Eye: "if successful, ... when you breach R&D"), so another
 * breach starts from none, and one of the same server after success from
 * the run's. The bonuses that breach adds as it
 * begins are its own (CR 7.3.5b). `restoreRunBonusAccess` puts the run's
 * back when the run goes on.
 */
function setAsideRunBonusAccess(run: RunState, server: ServerId): void {
  run.bonusAccessBeforeOtherBreach ??= run.bonusAccess ?? 0;
  // "If successful, access 2 additional cards when you breach HQ"
  // (Legwork): a breach of HQ before the run is successful is not that one.
  run.bonusAccess =
    server === run.attackedServerId && run.successful === true
      ? run.bonusAccessBeforeOtherBreach
      : 0;
}

/** The run goes on after another breach: its own access bonus is back. */
export function restoreRunBonusAccess(run: RunState): void {
  if (run.bonusAccessBeforeOtherBreach === undefined) return;
  run.bonusAccess = run.bonusAccessBeforeOtherBreach;
  run.bonusAccessBeforeOtherBreach = undefined;
}

/**
 * Forget the accesses of the breach that just ended, so the next breach in
 * the run starts with none (CR 7.3.1, 7.4.1). Whether the Runner breached
 * during the run (Info Bounty, Kasi String) is kept.
 */
export function clearBreachAccesses(run: RunState): void {
  run.firstHqAccessCardId = undefined;
  run.accessCandidates = [];
  run.randomAccessLimit = null;
  run.accessCandidatesPreset = false;
  run.accessingCardId = null;
  run.accessedCardIds = [];
  run.accessedCardZones = [];
}

/**
 * A breach that waited for the one in progress (CR 7.3.8; Divide and
 * Conquer, Kitsune) begins now that it, or an access an ability made
 * outside a breach, is over. Returns false when none waits; otherwise the
 * caller enters `breach.begin`.
 */
export function beginQueuedBreach(s: GameState): boolean {
  const queued = s.run?.queuedBreachesAfterCurrent;
  if (!queued || queued.length === 0) return false;
  const next = queued.shift()!;
  const run = s.run!;
  // The breach before it is over, and with it that breach's bonuses: this
  // one counts its own (CR 7.3.5b, 7.3.8).
  setAsideRunBonusAccess(run, next.server);
  run.bonusAccess = 0;
  setBreachedServer(s, next.server);
  clearBreachAccesses(run);
  run.breachStoleOrTrashed = false;
  run.breached = false;
  run.cannotAccessRoot = next.cannotAccessRoot ?? false;
  if (next.firstAccessCardId) {
    run.firstHqAccessCardId = next.firstAccessCardId;
    carryEarlierNames(
      run,
      "queuedBreachesAfterCurrent[].firstAccessCardId",
      "firstHqAccessCardId",
    );
  }
  if (next.trashIceAtBreachEnd) {
    run.kitsuneIceToTrashAtBreachEnd = next.trashIceAtBreachEnd;
    carryEarlierNames(
      run,
      "queuedBreachesAfterCurrent[].trashIceAtBreachEnd",
      "kitsuneIceToTrashAtBreachEnd",
    );
  }
  run.wakeImplantPending = false;
  run.wakeImplantResolved = false;
  run.mercuryBreachPending = false;
  run.mediumBreachPending = false;
  run.cupellationBreachPending = false;
  run.cupellationBreachResolved = false;
  run.onBreachRdPending = false;
  run.onBreachRdResolved = false;
  run.prettyMaryBreachResolved = false;
  run.mercuryBreachOffered = false;
  run.twinningBreachResolved = false;
  log(
    s,
    `Queued breach of ${next.server} begins${
      next.cannotAccessRoot ? " (cannot access root)" : ""
    }.`,
  );
  return true;
}
