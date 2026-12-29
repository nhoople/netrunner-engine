/**
 * Static declarations that name one card's procedure. Each function runs
 * at the moment that declaration describes.
 */
import { giveTags, runnerIsTagged } from "../keywordsAndCredits/tags.js";
import {
  cardsWithSpentRecurringCredit,
  replaceSpentRecurringCredit,
} from "../keywordsAndCredits/recurringCredits.js";
import { creditUseOf } from "../keywordsAndCredits/creditSources.js";
import {
  canSpendCredits,
  spendCredits,
  creditsInPool,
} from "../keywordsAndCredits/spendCredits.js";
import { nameCardInRun } from "../visibility/runCardNames.js";
import { setReducedBreachTotal } from "../access/access.js";
import { markFaceupWithoutRez } from "../rez/active.js";
import type { RunState } from "../types/run.js";
import {
  abilitiesSuppressed,
  installedAbilitiesActive,
} from "../continuous/abilities.js";
import { noteTargetedMarketing } from "../continuous/currents.js";
import { noteAzmariNamedTypeMatch } from "../install/programHardwareInstall.js";
import { log } from "../setupAndEnd/createGame.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type { ServerId } from "../types/servers.js";
import type { Side, ZoneId } from "../types/shared.js";
import { runnerWinsOnEmptyRnd } from "../setupAndEnd/gameEnd.js";
import { CR } from "../../timing/labels.js";
import { openCardName } from "../visibility/seatVisibility.js";
import { beginExpose, exposeLegalTargets } from "../visibility/expose.js";
import { resolveIceSubtypes } from "../continuous/continuousEffects.js";
import { iceStrength } from "../../effects/continuous/iceStrength.js";
import { evalEffect } from "../../effects/eval.js";
import { chooseCards } from "../../effects/triggers/chooseCards.js";
import { moveCard } from "../zones.js";
import {
  deferContinuationAfter,
  effectResolutionBlocked,
} from "../../effects/continuation.js";
import { currentReactionWindow } from "../triggers/pendingAbilities.js";
import { dealDamage } from "../damageAndPrevention/damage.js";
import { fx } from "../../effects/ir/fx.js";
import type { Effect } from "../../effects/ir/effect.js";
import { startTrace } from "../turnAndActions/trace.js";
import { memoryLimit, usedMemory } from "../turnAndActions/turn.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
import {
  runnerInstallDestinations,
  runnerInstallRefusal,
} from "../install/installRunner.js";
import { hiddenGripCard } from "../access/gripInsteadOfBreach.js";
import {
  dropHqHandCandidates,
  eligibleForRandomAccess,
} from "../access/candidateZones.js";
import { trashCard } from "../hostingAndTrash/trash.js";
import { noteInlineConditional } from "../triggers/inlineConditionalHooks.js";
import { uninstallCard } from "../uninstallAndPosition/uninstall.js";
import { activeInPlayArea } from "../continuous/active.js";

const noop = (side: Side) => fx.do({ kind: "gain_credits", side, amount: 0 });

function offer(
  state: GameState,
  sourceId: string,
  chooser: Side,
  options: Array<{ id: string; label: string }>,
  shown: {
    hiddenFromOpponent?: boolean;
    optionCountHidden?: boolean;
    prompt?: string;
  } = {},
): boolean {
  if (state.pendingChoice || state.trace || state.psi || state.done)
    return false;
  openPendingChoose(state, {
    sourceId,
    chooser,
    ...shown,
    options: options.map((option) => ({
      ...option,
      effect: noop(chooser),
    })),
  });
  return true;
}

export function badPublicityConsidered(state: GameState): number {
  let n = state.corp.badPublicity ?? 0;
  for (const card of Object.values(state.cards)) {
    if (!card) continue;
    if (abilitiesSuppressed(state, card.id)) continue;
    if (card.zone !== "runner:play-area" && card.zone !== "corp:play-area")
      continue;
    const extra = card.corpAdditionalBadPublicity ?? 0;
    if (extra <= 0) continue;
    n += extra;
    if (card.corpAdditionalBadPublicityCannotBeRemoved) {
      // The additional publicity is not in the removable pool.
    }
  }
  return n;
}

export function runnerHeapLocked(state: GameState): boolean {
  for (const server of Object.values(state.servers)) {
    for (const id of [...server.root, ...server.ice]) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (card?.rezzed && card.cardsCannotLeaveRunnerHeap) return true;
    }
  }
  return false;
}

/** Navi Mumbai City Grid: blocks non-breaker paid abilities on this server. */
export function naviMumbaiBlocksPaidAbilities(state: GameState): boolean {
  const sid = state.run?.attackedServerId;
  if (!sid) return false;
  const server = state.servers[sid];
  if (!server) return false;
  return server.root.some((id) => {
    if (abilitiesSuppressed(state, id)) return false;
    const up = state.cards[id];
    return (
      !!up?.rezzed && !!up.blockRunnerPaidAbilitiesExceptIcebreakersAndMidAccess
    );
  });
}

export function gripRevealed(state: GameState): boolean {
  if (!runnerIsTagged(state)) return false;
  const identityId = state.corp.identityId;
  if (
    !abilitiesSuppressed(state, identityId) &&
    state.cards[identityId]?.revealGripWhileRunnerTagged
  ) {
    return true;
  }
  return state.runner.installed.some(
    (id) =>
      !abilitiesSuppressed(state, id) &&
      state.cards[id]?.revealGripWhileRunnerTagged,
  );
}

export function consideredAdvancement(
  state: GameState,
  card: CardInstance,
): number {
  let n = card.advancementCounters ?? 0;
  if (card.type !== "ice") return n;
  const server = Object.values(state.servers).find((s) =>
    s.ice.includes(card.id),
  );
  if (!server) return n;
  for (const id of server.root) {
    if (abilitiesSuppressed(state, id)) continue;
    const upgrade = state.cards[id];
    if (!upgrade?.rezzed) continue;
    n += upgrade.iceProtectingThisServerAdditionalAdvancementCounters ?? 0;
  }
  return n;
}

/** Kessleroid-class: Runner cannot trash this card while it is rezzed. */
export function runnerCannotTrashWhileRezzed(
  state: GameState,
  cardId: string,
): boolean {
  if (abilitiesSuppressed(state, cardId)) return false;
  const card = state.cards[cardId];
  return Boolean(card?.rezzed && card.cannotBeTrashedByRunnerWhileRezzed);
}

export function virusCountersAvailable(
  state: GameState,
  card: CardInstance,
): number {
  let n = card.virusCounters ?? 0;
  if (card.type !== "program" || !(card.subtypes ?? []).includes("virus"))
    return n;
  if (card.hivemindSharesVirusCounters) return n;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const hive = state.cards[id];
    if (hive?.hivemindSharesVirusCounters) n += hive.virusCounters ?? 0;
  }
  return n;
}

export function spendVirusCounters(
  state: GameState,
  card: CardInstance,
  amount: number,
): void {
  let left = amount;
  const own = Math.min(left, card.virusCounters ?? 0);
  card.virusCounters = (card.virusCounters ?? 0) - own;
  left -= own;
  if (left <= 0 || card.hivemindSharesVirusCounters) return;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const hive = state.cards[id];
    if (!hive?.hivemindSharesVirusCounters || left <= 0) continue;
    const take = Math.min(left, hive.virusCounters ?? 0);
    hive.virusCounters = (hive.virusCounters ?? 0) - take;
    left -= take;
  }
}

export function hostLimitReason(
  state: GameState,
  host: CardInstance,
  guest: CardInstance,
): string | null {
  if (host.hostAssetsOnly && guest.type !== "asset") {
    return `${host.title} can only host assets.`;
  }
  if (
    host.hostAssetsOrAgendas &&
    guest.type !== "asset" &&
    guest.type !== "agenda"
  ) {
    return `${host.title} can only host assets and agendas.`;
  }
  if (
    host.daemonHostVirusProgramsOnly &&
    (guest.type !== "program" || !(guest.subtypes ?? []).includes("virus"))
  ) {
    return `${host.title} can only host virus programs.`;
  }
  if (
    host.daemonHostMaxMuFromInstalledCopiesOfSelf &&
    guest.type === "program"
  ) {
    const copies = state.runner.installed.filter(
      (id) => state.cards[id]?.defId === host.defId,
    ).length;
    if ((guest.memoryCost ?? 0) > Math.max(1, copies)) {
      return `${guest.title} uses more memory than ${host.title} can host.`;
    }
  }
  return null;
}

export function daemonInstallDiscount(host: CardInstance | undefined): number {
  return host?.daemonHostInstallCreditDiscount ?? 0;
}

export function ensureConditionalSubroutine(
  state: GameState,
  ice: CardInstance,
): void {
  if (!ice.gainsEtrSubroutineWhileCurrentActive) return;
  // An unrezzed News Hound's ability is not active (CR 9.1.7).
  const current =
    installedAbilitiesActive(state, ice.id) &&
    Object.values(state.cards).some(
      (card) =>
        (card.zone === "corp:play-area" || card.zone === "runner:play-area") &&
        // Stryker disable next-line ArrayDeclaration: equivalent: Stryker's placeholder is no subtype
        (card.subtypes ?? []).includes("current"),
    );
  const mark = `${ice.id}:conditional-etr`;
  const has = (ice.subroutines ?? []).some((sub) => sub.id === mark);
  if (current && !has) {
    ice.subroutines = [
      ...(ice.subroutines ?? []),
      {
        id: mark,
        text: "End the run.",
        effect: fx.do({ kind: "end_the_run" }),
      },
    ];
    log(state, `${ice.title} gains End the run while a current is active.`);
  }
  if (!current && has) {
    ice.subroutines = (ice.subroutines ?? []).filter((sub) => sub.id !== mark);
  }
}

/**
 * Charlatan: "The first time you approach a rezzed piece of ice during this
 * run, you may pay credits equal to the strength of that ice. If you do,
 * when you encounter that ice after this approach, bypass it." The first
 * approach of a rezzed ice spends it, paid or not (CR 9.3.2b, 6.5.8a).
 */
function offerCharlatanBypass(state: GameState, iceId: string): boolean {
  const run = state.run;
  const ice = state.cards[iceId];
  const source = run?.runSourceId ? state.cards[run.runSourceId] : undefined;
  if (!run || !ice?.rezzed || !state.turn.charlatanArmed) return false;
  if (source?.defId !== "charlatan") return false;
  const cost = Math.max(0, iceStrength(state, iceId));
  if (!canSpendCredits(state, "runner", cost, creditUseOf(state, source.id))) {
    state.turn.charlatanArmed = false;
    return false;
  }
  // Spent once the Runner is asked (CR 9.3.2b); an offer that cannot open
  // yet (another choice is open) keeps it for when it can.
  const offered = offer(state, source.id, "runner", [
    {
      id: `decl:charlatan:${iceId}:${cost}`,
      label: `Pay ${cost}¢ to bypass ${ice.title} when you encounter it`,
    },
    { id: `decl:charlatan-skip:${iceId}`, label: "Decline" },
  ]);
  if (offered) state.turn.charlatanArmed = false;
  return offered;
}

/** GPI Net Tap: offer to trash it to jack out (CR 1.16.1a). */
export function offerGpiJackOut(state: GameState, sourceId: string): void {
  if (!state.run || !state.runner.installed.includes(sourceId)) return;
  offer(state, sourceId, "runner", [
    {
      id: `decl:gpi-jack:${sourceId}`,
      label: "Trash GPI Net Tap to jack out",
    },
    { id: "decl:decline", label: "Continue" },
  ]);
}

export function noteApproachIce(state: GameState, iceId: string): void {
  ensureConditionalSubroutine(state, state.cards[iceId]);
  // One offer at a time: GPI Net Tap's follows Charlatan's once it is
  // answered (CR 9.6.4b).
  if (offerCharlatanBypass(state, iceId)) return;
  offerGpiOnApproach(state, iceId);
}

/** GPI Net Tap: "Whenever you approach a piece of ice, you may expose it." */
function offerGpiOnApproach(state: GameState, iceId: string): void {
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.mayExposeApproachedIceThenMayTrashSelfToJackOut) continue;
    // Only installed unrezzed ice can be exposed (CR 1.21.4): on rezzed ice
    // (or a server whose cards cannot be exposed) only the jack-out is left.
    if (!exposeLegalTargets(state).includes(iceId)) {
      if (
        offer(state, id, "runner", [
          { id: `decl:gpi-jack:${id}`, label: "Trash GPI Net Tap to jack out" },
          { id: "decl:decline", label: "Continue" },
        ])
      ) {
        return;
      }
      continue;
    }
    if (
      offer(state, id, "runner", [
        {
          id: `decl:gpi-expose:${id}:${iceId}`,
          // Named by position: the ice may be facedown (CR 10.2.2a).
          label: `Expose ${openCardName(state, iceId, "runner")}`,
        },
        { id: `decl:gpi-skip:${id}`, label: "Decline" },
      ])
    ) {
      return;
    }
  }
}

/**
 * Engolo, Laamb: "When you encounter a piece of ice, you may pay ...". Each
 * copy is offered in turn; `after` is the copy just answered, so the next
 * one is offered after it (CR 9.6.4b).
 */
export function noteEncounterIce(
  state: GameState,
  iceId: string,
  after?: string,
): void {
  const installed = state.runner.installed;
  const at = after ? installed.indexOf(after) : -1;
  // The copy just answered left play: the later copies cannot be placed
  // after it, so none is offered again on this encounter.
  if (after && at < 0) return;
  const from = at + 1;
  for (const id of installed.slice(from)) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    const spec = card?.onEncounterMayPayCreditsGrantIceSubtype;
    // Once per turn for each copy, used only when the Runner pays
    // (CR 9.1.6b, 9.3.6g).
    if (!spec || state.turn.engoloUsedCardIds?.includes(id)) continue;
    const cost = spec.credits;
    const subtype = spec.subtype;
    if (
      offer(state, id, "runner", [
        {
          id: `decl:engolo:${id}:${iceId}:${cost}:${subtype}`,
          label: `Pay ${cost}¢ to give ${subtype}`,
        },
        { id: `decl:engolo-skip:${id}:${iceId}`, label: "Decline" },
      ])
    ) {
      return;
    }
  }
}

export function onSuccessfulRunEnded(state: GameState): void {
  const run = state.run;
  if (!run?.successful) return;
  const server = state.servers[run.attackedServerId];
  if (server) {
    for (const id of server.root) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (
        !card?.rezzed ||
        !card.additionalClickNextTurnOnSuccessfulRunEndIfRunnerLt6cOrNoClicks
      ) {
        continue;
      }
      if (creditsInPool(state, "runner") < 6 || state.runner.clicks <= 0) {
        state.corpAllottedClicksDeltaNextTurn =
          (state.corpAllottedClicksDeltaNextTurn ?? 0) + 1;
        log(state, `${card.title} — Corp has +1 allotted click next turn.`);
      }
    }
  }
  if (run.attackedServerId === "hq") state.turn.hqRunPaidWindowOpen = true;
  if (run.attackedServerId === "rd") {
    for (const id of state.runner.installed) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (!card?.onSuccessfulRdRunMayReplaceSpentRecurringCredit) continue;
      // Mirror: "you may replace 1 spent recurring credit". It names no
      // player's card, so a Corp card's counts too (CR 9.6.9: optional;
      // 1.14.5: you choose).
      const spent = cardsWithSpentRecurringCredit(state);
      if (spent.length === 0) continue;
      offer(state, id, "runner", [
        ...spent.map((card) => ({
          id: `decl:mirror:${card.id}`,
          label: `Replace 1 spent recurring credit on ${card.title}`,
        })),
        { id: "decl:decline", label: "Decline" },
      ]);
      break;
    }
  }
}

/**
 * Kasi String: "The first time each turn a successful run on a remote server
 * ends" is the trigger, spent by the first such run whatever happened in
 * it; "if you breached the server but stole no agendas" is checked then.
 * Trashing an accessed card does not matter (CR 9.6.5c, 1.2.1). Called when
 * the run ends (CR 6.9.6), after its breach.
 */
export function noteKasiStringOnRunEnd(state: GameState, run: RunState): void {
  if (!run.successful) return;
  // A remote whose root the breach emptied has ceased to exist by now
  // (CR 10.3.1h); the run was still on a remote server.
  const remote =
    state.servers[run.attackedServerId]?.kind === "remote" ||
    run.attackedServerId.startsWith("remote-");
  if (!remote || state.turn.kasiFiredThisTurn) return;
  state.turn.kasiFiredThisTurn = true;
  if (!run.breached || (run.agendasStolenThisRun ?? 0) > 0) return;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.placePowerOnFirstSuccessfulRemoteRunEndIfBreachedNoSteal)
      continue;
    card.powerCounters = (card.powerCounters ?? 0) + 1;
    log(state, `${card.title} — place 1 power → ${card.powerCounters}.`);
    notePowerCounters(state, card);
  }
}

export function notePowerCounters(state: GameState, card: CardInstance): void {
  if ((card.powerCounters ?? 0) > 0) card.powerHosted = true;
  const threshold = card.scoreWhenPowerGte?.threshold ?? 0;
  if (
    threshold > 0 &&
    (card.powerCounters ?? 0) >= threshold &&
    card.zone === "runner:installed"
  ) {
    uninstallCard(state, card.id, "score-area");
    card.convertedInto = "agenda";
    log(
      state,
      `${card.title} is added to the Runner's score area as an agenda.`,
    );
    return;
  }
  if (
    (card.trashWhenPowerEmpty || card.trashWhenPowerCountersEmpty) &&
    card.powerHosted &&
    (card.powerCounters ?? 0) === 0 &&
    card.zone.startsWith("server:")
  ) {
    // The card's own ability trashes it, so the Corp does (CR 1.14.5).
    trashCard(state, card.id, { by: "corp" });
    log(state, `${card.title} is trashed — power counters are empty.`);
  }
}

export function onRunnerTurnBegan(state: GameState): void {
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const shop = state.cards[id];
    if (!shop?.aesopPawnshop || shop.onTurnBegin) continue;
    const targets = state.runner.installed.filter((other) => other !== id);
    offer(state, id, "runner", [
      ...targets.slice(0, 8).map((other) => ({
        id: `decl:aesop:${other}`,
        label: `Trash ${state.cards[other]?.title ?? other} and gain 3¢`,
      })),
      { id: "decl:decline", label: "Decline" },
    ]);
  }
  // Personal Workshop's turn-begin removal is its own conditional ability
  // (card IR), and its install a static condition (`markWorkshopInstalls`).
}

export function onCorpCardInstalledInRemote(state: GameState): void {
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (!card?.rezzed || !card.placePowerCounterOnInstallCardInRemoteRoot)
        continue;
      if (server.kind !== "remote") continue;
      card.powerCounters = (card.powerCounters ?? 0) + 1;
      log(
        state,
        `${card.title} — place 1 power (remote root install) → ${card.powerCounters}.`,
      );
    }
  }
}

export function onCardAdvanced(state: GameState, cardId: string): void {
  if (state.turn.oberthFiredThisTurn) return;
  const card = state.cards[cardId];
  if (!card) return;
  const serverId = card.zone.split(":")[1] as ServerId | undefined;
  const server = serverId ? state.servers[serverId] : undefined;
  if (!server) return;
  for (const id of server.root) {
    if (abilitiesSuppressed(state, id)) continue;
    const upgrade = state.cards[id];
    const n = upgrade?.rezzed
      ? (upgrade.oberthFirstAdvanceThisServerAdditionalAdvancement ?? 0)
      : 0;
    if (n <= 0 || upgrade.id === cardId) continue;
    card.advancementCounters = (card.advancementCounters ?? 0) + n;
    state.turn.oberthFiredThisTurn = true;
    log(
      state,
      `${upgrade.title} — place ${n} additional advancement on ${card.title}.`,
    );
    return;
  }
}

export function onIceRezzed(state: GameState, iceId: string): void {
  const ice = state.cards[iceId];
  if (!ice || ice.type !== "ice") return;
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (!card?.rezzed || !card.mayMoveAnyAdvancementsFromSelfToRezzedIce)
        continue;
      const held = card.advancementCounters ?? 0;
      if (held <= 0) continue;
      // Anson Rose: the Corp may move any number of its advancement
      // tokens to the rezzed ice (CR 1.2.1, 9.6.9).
      offer(state, id, "corp", [
        ...Array.from({ length: held }, (_, i) => ({
          id: `decl:anson:${id}:${iceId}:${i + 1}`,
          label: `Move ${i + 1} advancement token${i === 0 ? "" : "s"} to ${ice.title}`,
        })),
        { id: "decl:decline", label: "Decline" },
      ]);
      return;
    }
  }
}

export function onAgendaScored(state: GameState, agenda: CardInstance): void {
  const subs = (agenda.subtypes ?? []).map((s) => s.toLowerCase());
  if (!subs.includes("initiative") && !subs.includes("security")) return;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    const base = card?.archivistOnCorpScoresInitiativeOrSecurityTrace ?? 0;
    if (base <= 0) continue;
    startTrace(
      state,
      id,
      base,
      noop("corp"),
      fx.do({ kind: "suffer_bad_publicity", amount: 1 }),
    );
    log(state, `${card.title} — trace ${base} (Corp scored ${agenda.title}).`);
    return;
  }
}

export function onAccessed(state: GameState, cardId: string): void {
  const card = state.cards[cardId];
  if (!card) return;
  if (
    card.addToCorpScoreOnAccessIfRunnerTagged &&
    !abilitiesSuppressed(state, cardId) &&
    runnerIsTagged(state) &&
    card.zone !== "corp:score"
  ) {
    const zone = card.zone;
    if (zone === "corp:hq")
      state.corp.hand = state.corp.hand.filter((id) => id !== cardId);
    if (zone === "corp:rd")
      state.corp.deck = state.corp.deck.filter((id) => id !== cardId);
    if (zone === "corp:archives") {
      state.corp.discardPile = state.corp.discardPile.filter(
        (id) => id !== cardId,
      );
    }
    state.corp.scoreArea.push(cardId);
    card.zone = "corp:score";
    markFaceupWithoutRez(card);
    log(
      state,
      `${card.title} is added to the Corp's score area (Runner is tagged).`,
    );
    return;
  }
}

/**
 * MaW: "The first time each turn you access a card not in Archives and do
 * not steal or trash it". Called as each access completes (CR 7.2.4): a
 * card still out of Archives and out of the Runner's score area was not
 * accessed in Archives, stolen or trashed. Only the first such access each
 * turn meets the condition, MaW installed or not (CR 9.3.2b).
 */
export function onAccessFinishedWithoutStealOrTrash(
  state: GameState,
  cardId: string,
): void {
  const card = state.cards[cardId];
  if (
    !card ||
    card.zone === "corp:archives" ||
    card.zone === "runner:score" ||
    state.turn.mawFiredThisTurn
  )
    return;
  state.turn.mawFiredThisTurn = true;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const maw = state.cards[id];
    if (!maw?.mawFirstAccessNotArchivesNoStealOrTrashForceCorpTrashHq) continue;
    // A conditional ability: it becomes pending and resolves at the
    // checkpoint after the access completes (CR 9.3.2, 10.3.1a). "Force the
    // Corp to trash": the Corp carries it out (CR 1.14.5), facedown from HQ
    // (CR 4.4.6b). If the trashed card was a breach candidate, the breach
    // drops it at its next step (CR 7.4.5, candidateZones.ts).
    noteInlineConditional(state, {
      cardId: id,
      abilityKey: "maw-corp-trashes-hq-at-random",
      controller: "runner",
      mandatory: true,
      effect: {
        op: "do",
        action: { kind: "trash_hq", pick: "random", amount: 1 },
      },
      logLine: `${maw.title} becomes pending — first access this turn not in Archives, not stolen or trashed (Corp trashes 1 card from HQ at random).`,
    });
    return;
  }
}

export function maybeRipDeal(state: GameState): void {
  const run = state.run;
  if (!run || run.attackedServerId !== "hq") return;
  if (!run.randomAccessLimitZoneOnly || !run.randomAccessLimit) return;
  const inHq = eligibleForRandomAccess(state, state.corp.hand).length;
  if (inHq === 0) return;
  // Rip Deal is the run event in the play area, not an installed card: it
  // is active while it resolves (CR 1.8.3a, 3.7.1). "That many" is the
  // number of HQ cards the Runner may access: the random access limit
  // (CR 7.3.5), which a Flagship cap does not change (CR 7.4.2b), at most
  // the cards in HQ, and at most the breach's total under SYNC BRE.
  const allowed = Math.min(
    run.randomAccessLimit,
    inHq,
    run.accessTotalLeft ?? Infinity,
  );
  if (allowed === 0) return;
  const sources = [
    ...(run.runSourceId ? [run.runSourceId] : []),
    ...state.runner.installed,
  ];
  for (const id of new Set(sources)) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.ripDealHeapInsteadOfHqAccess) continue;
    if (state.runner.discardPile.length === 0) continue;
    offer(state, id, "runner", [
      {
        id: `decl:rip:${id}:${allowed}`,
        label: `Add ${allowed} from the heap to the grip`,
      },
      { id: "decl:decline", label: "Access HQ" },
    ]);
    return;
  }
}

/**
 * Synth DNA Modification: "The first time a subroutine on a piece of AP ice
 * is broken each turn, do 1 net damage." Called whenever the Runner breaks
 * a subroutine. Only the turn's first AP break meets it, whether or not the
 * asset was rezzed then (CR 9.3.2b), and the damage is net damage through
 * the damage procedure (CR 10.4.2a).
 */
export function noteSubroutineBrokenOnApIce(
  state: GameState,
  iceId: string,
): void {
  const ice = state.cards[iceId];
  if (
    !ice ||
    !resolveIceSubtypes(state, iceId).some((s) => s.toLowerCase() === "ap")
  ) {
    return;
  }
  if (state.turn.synthDnaFiredThisTurn) return;
  state.turn.synthDnaFiredThisTurn = true;
  for (const server of Object.values(state.servers)) {
    for (const id of [...server.root, ...server.ice]) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      const n = card?.rezzed
        ? (card.synthDnaFirstApSubBrokenEachTurnNetDamage ?? 0)
        : 0;
      if (n <= 0) continue;
      log(state, `${card!.title} — do ${n} net damage (AP subroutine broken).`);
      dealDamage(state, "net", n, id);
    }
  }
}

export function onFullBreak(state: GameState, iceId: string): void {
  const ice = state.cards[iceId];
  if (state.turn.hippoFiredThisTurn || !ice) return;
  const server = Object.values(state.servers).find((s) =>
    s.ice.includes(iceId),
  );
  if (!server || server.ice[0] !== iceId) return;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const hippo = state.cards[id];
    if (!hippo?.mayRfgSelfToTrashOutermostIceOnFirstFullBreakEachTurn) continue;
    state.turn.hippoFiredThisTurn = true;
    offer(state, id, "runner", [
      {
        id: `decl:hippo:${id}:${iceId}`,
        label: `Remove ${hippo.title} from the game to trash ${ice.title}`,
      },
      { id: "decl:decline", label: "Decline" },
    ]);
    return;
  }
}

export function onPassedAllIce(state: GameState): void {
  if (
    state.run?.attackedServerId !== "hq" ||
    state.turn.polyhistorFiredThisTurn
  )
    return;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.polyhistorPassAllHqIceMayDrawForceCorpDraw) continue;
    state.turn.polyhistorFiredThisTurn = true;
    offer(state, id, "runner", [
      { id: `decl:poly:${id}`, label: "Draw 1 and force the Corp to draw 1" },
      { id: "decl:decline", label: "Decline" },
    ]);
    return;
  }
}

export function onProgramOrHardwareInstalled(
  state: GameState,
  cardId: string,
  from: ZoneId,
): void {
  offerOnProgramOrHardwareInstalled(state, cardId, from);
  // After the Runner's own offer, which is open first if there is one.
  const installed = state.cards[cardId];
  if (
    installed &&
    // Stryker disable next-line ArrayDeclaration: equivalent: the card or list is always there; the fallback only satisfies the type
    ((installed.subtypes ?? []).includes("icebreaker") || installed.breaker)
  ) {
    // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
    offerBetterCitizenTag(state, "installs an icebreaker");
  }
}

function offerOnProgramOrHardwareInstalled(
  state: GameState,
  cardId: string,
  from: ZoneId,
): void {
  const installed = state.cards[cardId];
  if (!installed) return;
  if (installed.powerCountersOnInstallFromUnusedMu) {
    const unused = Math.max(0, memoryLimit(state) - usedMemory(state));
    installed.powerCounters = (installed.powerCounters ?? 0) + unused;
    installed.powerHosted = unused > 0;
    log(state, `${installed.title} — place ${unused} power (unused memory).`);
  }
  // Bazaar: "Whenever you install a piece of hardware from your grip, you
  // may install another copy of that hardware from your grip (paying all
  // costs)" (CR 1.2.1): not from the heap or the stack, and only a copy the
  // procedure can install (CR 1.16.4b, 8.5.14).
  if (installed.type === "hardware" && from === "runner:grip") {
    const bazaar = state.runner.installed.find(
      (id) =>
        !abilitiesSuppressed(state, id) &&
        state.cards[id]?.onInstallHardwareFromGripMayInstallAnotherCopy,
    );
    // A copy that installs onto an icebreaker names that host as its
    // destination (CR 8.5.16b): one option per host it can go on.
    const copy = state.runner.hand.find(
      (hid) => state.cards[hid]?.defId === installed.defId,
    );
    const hosts = copy
      ? installed.installOnIcebreaker
        ? runnerInstallDestinations(state, state.cards[copy]!).flatMap((d) =>
            d.kind === "host_card" && !runnerInstallRefusal(state, copy, d)
              ? [d.hostId]
              : [],
          )
        : runnerInstallRefusal(state, copy, { kind: "installed" })
          ? []
          : [null]
      : [];
    // Asked whenever the grip holds a card the Corp or a spectator cannot
    // see, copy or not, so the question does not tell them the grip holds
    // one (CR 10.2.2a, 10.2.2b). A grip they can see is asked only when a
    // copy can be installed.
    const hidden = hiddenGripCard(state) !== undefined;
    if (bazaar && (hosts.length > 0 || hidden)) {
      offer(
        state,
        bazaar,
        "runner",
        [
          ...hosts.map((hostId) =>
            hostId === null
              ? {
                  id: `decl:bazaar:${copy}`,
                  label: `Install another ${installed.title}`,
                }
              : {
                  id: `decl:bazaar:${copy}:${hostId}`,
                  label: `Install another ${installed.title} on ${state.cards[hostId]!.title}`,
                },
          ),
          { id: "decl:decline", label: "Decline" },
        ],
        hidden
          ? {
              hiddenFromOpponent: true,
              optionCountHidden: true,
              prompt: `${state.cards[bazaar]!.title}: you may install another copy of ${installed.title} from your grip.`,
            }
          : {},
      );
      return;
    }
  }
  if (
    (installed.subtypes ?? []).some(
      (s) => s.toLowerCase() === "caïssa" || s.toLowerCase() === "caissa",
    )
  ) {
    for (const id of state.runner.installed) {
      if (abilitiesSuppressed(state, id)) continue;
      const deep = state.cards[id];
      if (!deep?.triggerCaissaClickAbilityOnCaissaInstall || id === cardId)
        continue;
      offer(state, id, "runner", [
        {
          id: `decl:deep:${id}:${cardId}`,
          label: `Resolve ${installed.title}'s click ability`,
        },
        { id: "decl:decline", label: "Decline" },
      ]);
      return;
    }
  }
}

/**
 * Better Citizen Program: "The first time the Runner plays a run event or
 * installs an icebreaker program each turn, you may give the Runner 1 tag."
 * The first time counts whether or not a copy was active for it (CR 9.6.5c),
 * and each copy has its own offer (CR 9.2.8d).
 */
function offerBetterCitizenTag(state: GameState, reason: string): void {
  if (state.turn.betterCitizenFiredThisTurn) return;
  state.turn.betterCitizenFiredThisTurn = true;
  for (const card of Object.values(state.cards)) {
    if (abilitiesSuppressed(state, card.id)) continue;
    if (!card?.mayTagOnFirstRunEventOrIcebreakerInstallEachTurn) continue;
    // Active: scored, rezzed, or an active card in the play area. An agenda
    // waiting there to be installed is not (CR 1.8.3a, 8.5.16a).
    if (
      card.zone !== "corp:score" &&
      !activeInPlayArea(state, card.id) &&
      !card.rezzed
    )
      continue;
    offerInTurn(state, card.id, "corp", [
      { id: `decl:tag:${card.id}`, label: "Give the Runner 1 tag" },
      { id: "decl:decline", label: "Decline" },
    ]);
    log(state, `${card.title} — ${reason}.`);
  }
}

export function onRunnerEventPlayed(state: GameState, cardId: string): void {
  noteTargetedMarketing(state, cardId, "plays");
  const playedCard = state.cards[cardId];
  if (playedCard) noteAzmariNamedTypeMatch(state, playedCard);
  const event = state.cards[cardId];
  if (event && (event.subtypes ?? []).includes("run"))
    // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
    offerBetterCitizenTag(state, "plays a run event");
  if (!state.turn.cometEventPlayedThisTurn) {
    state.turn.cometEventPlayedThisTurn = true;
    for (const id of state.runner.installed) {
      if (abilitiesSuppressed(state, id)) continue;
      const comet = state.cards[id];
      if (!comet?.onFirstEventEachTurnMayPlayAnother) continue;
      offerInTurn(state, id, "runner", [
        {
          id: "decl:comet",
          label: "Play another event without spending a click",
        },
        { id: "decl:decline", label: "Decline" },
      ]);
      return;
    }
  }
}

/**
 * Open an offer now, or after the choice already open. Abilities pending
 * together are triggered one after another, each fully resolved before the
 * next, so an open choice never costs a player the offer (CR 9.2.8d).
 */
export function openOfferInTurn(
  state: GameState,
  sourceId: string,
  effect: Effect,
): void {
  if (effectResolutionBlocked(state)) {
    deferContinuationAfter(state, {
      sourceId,
      effects: [effect],
      windowId: currentReactionWindow(state)?.id,
    });
    return;
  }
  evalEffect({ state, sourceId }, effect);
}

/** `offer`, waiting its turn behind a choice already open (CR 9.2.8d). */
function offerInTurn(
  state: GameState,
  sourceId: string,
  chooser: Side,
  options: Array<{ id: string; label: string }>,
): void {
  openOfferInTurn(state, sourceId, turnChoice(chooser, options));
}

/** A choice whose answer `resolveDeclarationOption` carries out. */
function turnChoice(
  chooser: Side,
  options: Array<{ id: string; label: string }>,
): Effect {
  return fx.choose(
    chooser,
    options.map((option) => ({ ...option, effect: noop(chooser) })),
  );
}

export function onCorpAbilityGainedCredits(state: GameState): void {
  if (state.turn.padTapFiredThisTurn) return;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.mayGainCreditOnFirstCorpCardAbilityCreditGainEachTurn) continue;
    state.turn.padTapFiredThisTurn = true;
    openOfferInTurn(
      state,
      id,
      fx.choose("runner", [
        {
          id: "pad-tap:gain",
          label: "Gain 1¢",
          // Stryker disable next-line StringLiteral: equivalent: with no side, the card's own side gains, and PAD Tap is the Runner's
          effect: fx.do({ kind: "gain_credits", side: "runner", amount: 1 }),
        },
        { id: "decline", label: "Decline", effect: fx.seq() },
      ]),
    );
    return;
  }
}

export function onTrashAbility(state: GameState, side: Side): void {
  const ids = side === "runner" ? state.runner.installed : [];
  for (const id of ids) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.gainCreditOnTrashAbilityUse) continue;
    state.runner.credits += 1;
    log(
      state,
      `${card.title} — gain 1¢ (trash ability) → ${state.runner.credits}¢.`,
    );
  }
  for (const card of Object.values(state.cards)) {
    if (abilitiesSuppressed(state, card.id)) continue;
    if (
      card?.side === "corp" &&
      card.gainCreditOnTrashAbilityUse &&
      (card.rezzed || card.zone === "corp:score")
    ) {
      state.corp.credits += 1;
      log(
        state,
        `${card.title} — gain 1¢ (trash ability) → ${state.corp.credits}¢.`,
      );
    }
  }
}

export function onRunnerTrashedFromServer(
  state: GameState,
  serverId: ServerId,
): void {
  const server = state.servers[serverId];
  if (!server) return;
  for (const id of server.root) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (
      !card?.rezzed ||
      !card.mayPayCreditsToTagWhenRunnerTrashesFromThisServerOrRoot
    )
      continue;
    // Each copy has its own offer (CR 9.2.8d). The Corp cannot choose to pay
    // a cost they cannot pay, and paying for one copy can leave too little
    // for the next (CR 1.16.1).
    openOfferInTurn(
      state,
      id,
      fx.if(
        // Stryker disable next-line StringLiteral: equivalent: a side that is not named is the source card's own, and Overseer Matrix is a Corp card
        { op: "credits_gte", side: "corp", amount: 1 },
        turnChoice("corp", [
          { id: `decl:overseer:${id}`, label: "Pay 1¢ to give a tag" },
          // Stryker disable next-line StringLiteral: equivalent: an id no declaration names resolves the option's empty effect, as declining does; label text is read by a test
          { id: "decl:decline", label: "Decline" },
        ]),
      ),
    );
  }
}

export function prepareTraceSpendOrder(state: GameState): void {
  if (!state.trace || !state.run) return;
  const sweep = Object.values(state.cards).some(
    (card) =>
      !abilitiesSuppressed(state, card.id) &&
      card?.runnerSpendsFirstForTracesDuringRun &&
      (card.zone === "corp:play-area" || card.zone === "runner:play-area"),
  );
  if (sweep) state.trace.runnerSpendsFirst = true;
}

export function syncLongTermInvestment(
  state: GameState,
  card: CardInstance,
): void {
  void state;
  const threshold = card.longTermInvestmentGainAbilityAtHostedCredits ?? 0;
  if (threshold <= 0) return;
  const id = `${card.id}:take-hosted`;
  const ready = (card.hostedCredits ?? 0) >= threshold && card.rezzed;
  const has = (card.paidAbilities ?? []).some((ability) => ability.id === id);
  if (ready && !has) {
    card.paidAbilities = [
      ...(card.paidAbilities ?? []),
      {
        id,
        label: "Take all hosted credits",
        clickCost: 1,
        creditCost: 0,
        cost: { clicks: 1 },
        windows: ["corp_action_paw"],
        effect: fx.do({
          kind: "take_hosted_credits",
          amount: card.hostedCredits ?? 0,
        }),
      },
    ];
  }
  if (!ready && has) {
    card.paidAbilities = (card.paidAbilities ?? []).filter(
      (ability) => ability.id !== id,
    );
  }
}

export function paidAbilitiesIncludingHosted(
  state: GameState,
  card: CardInstance,
) {
  const own = card.paidAbilities ?? [];
  if (
    !card.gainsPaidAbilitiesOfHostedIcebreakers ||
    abilitiesSuppressed(state, card.id)
  ) {
    return own;
  }
  const hosted = (card.hostedCardIds ?? []).flatMap((id) => {
    const guest = state.cards[id];
    if (!guest?.breaker && !(guest?.subtypes ?? []).includes("icebreaker"))
      return [];
    return guest.paidAbilities ?? [];
  });
  return [...own, ...hosted];
}

function drawOne(state: GameState, side: Side): void {
  const player = side === "corp" ? state.corp : state.runner;
  const zone = side === "corp" ? "corp:hq" : "runner:grip";
  const id = player.deck.shift();
  if (!id) {
    if (side === "corp") runnerWinsOnEmptyRnd(state);
    return;
  }
  player.hand.push(id);
  const card = state.cards[id];
  if (card) card.zone = zone;
}

export function resolveDeclaration(
  state: GameState,
  optionId: string,
): "jackout" | "ok" {
  if (optionId === "decl:decline") return "ok";
  if (optionId.startsWith("decl:aesop:")) {
    const cardId = optionId.slice("decl:aesop:".length);
    // Aesop's Pawnshop: the Runner trashes it (CR 1.14.5).
    trashCard(state, cardId, { by: "runner" });
    state.runner.credits += 3;
    log(
      state,
      `Aesop's Pawnshop — trash an installed card and gain 3¢ → ${state.runner.credits}¢.`,
    );
    return "ok";
  }
  if (optionId.startsWith("decl:gpi-expose:")) {
    const [, , sourceId, iceId] = optionId.split(":");
    // GPI Net Tap exposes the approached ice through the expose procedure
    // (CR 1.21.4), so expose interrupts and "when exposed" abilities apply.
    // "You may then trash GPI Net Tap to jack out": the offer follows the
    // expose, also one the Corp holds open (a rez first, an interrupt),
    // once it finishes (CR 1.2.1).
    const status = beginExpose(state, iceId!);
    if (sourceId && status === "done") {
      offerGpiJackOut(state, sourceId);
    } else if (sourceId) {
      deferContinuationAfter(state, {
        sourceId,
        effects: [fx.do({ kind: "offer_trash_source_to_jack_out" })],
        windowId: currentReactionWindow(state)?.id,
      });
    }
    return "ok";
  }
  if (optionId.startsWith("decl:mirror:")) {
    const card = state.cards[optionId.slice("decl:mirror:".length)]!;
    replaceSpentRecurringCredit(card);
    // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
    log(state, `Mirror — replace 1 spent recurring credit on ${card.title}.`);
    return "ok";
  }
  if (optionId.startsWith("decl:charlatan:")) {
    // `decl:charlatan:<ice id>:<cost>`; a card id may hold colons.
    const rest = optionId.slice("decl:charlatan:".length);
    const at = rest.lastIndexOf(":");
    const iceId = at < 0 ? "" : rest.slice(0, at);
    const cost = at < 0 ? NaN : Number(rest.slice(at + 1));
    if (
      state.run &&
      iceId &&
      Number.isFinite(cost) &&
      spendCredits(
        state,
        "runner",
        cost,
        creditUseOf(state, state.run.runSourceId!),
      )
    ) {
      // The encounter step bypasses this ice when the Runner encounters it
      // after this approach (CR 6.5.8a).
      nameCardInRun(state.run, "bypassNextEncounterIceId", iceId);
      log(state, `Charlatan — pay ${cost}¢; bypass the ice when encountered.`);
    }
    if (iceId) offerGpiOnApproach(state, iceId);
    return "ok";
  }
  if (optionId.startsWith("decl:charlatan-skip:")) {
    const iceId = optionId.slice("decl:charlatan-skip:".length);
    offerGpiOnApproach(state, iceId);
    return "ok";
  }
  if (optionId.startsWith("decl:gpi-jack:")) {
    const sourceId = optionId.slice("decl:gpi-jack:".length);
    // Trashing GPI Net Tap is the cost of jacking out (CR 1.16.1a).
    trashCard(state, sourceId, { by: "runner", cause: "cost" });
    return "jackout";
  }
  if (optionId.startsWith("decl:engolo:")) {
    const [, , sourceId, iceId, costText, ...subtypeParts] =
      optionId.split(":");
    const cost = Number(costText);
    const ice = iceId ? state.cards[iceId] : undefined;
    const enc = state.run?.encounter;
    if (
      ice &&
      spendCredits(state, "runner", cost, creditUseOf(state, sourceId!))
    ) {
      state.turn.engoloUsedCardIds = [
        ...(state.turn.engoloUsedCardIds ?? []),
        sourceId,
      ];
      const subtype = subtypeParts.join(":") || "code gate";
      // "For the remainder of that encounter" (CR 9.10.1): the encounter's
      // granted subtypes, which end with it.
      if (enc?.iceId === iceId) {
        enc.grantedSubtypes = [...(enc.grantedSubtypes ?? [])];
        if (!enc.grantedSubtypes.includes(subtype)) {
          enc.grantedSubtypes.push(subtype);
        }
      }
      log(state, `${ice.title} gains ${subtype} for this encounter.`);
    }
    if (sourceId && iceId) noteEncounterIce(state, iceId, sourceId);
    return "ok";
  }
  if (optionId.startsWith("decl:engolo-skip:")) {
    const [, , sourceId, iceId] = optionId.split(":");
    if (sourceId && iceId) noteEncounterIce(state, iceId, sourceId);
    return "ok";
  }
  if (optionId.startsWith("decl:anson:")) {
    const [, , sourceId, iceId, countText] = optionId.split(":");
    const source = sourceId ? state.cards[sourceId] : undefined;
    const ice = iceId ? state.cards[iceId] : undefined;
    if (source && ice) {
      const n = Math.min(Number(countText), source.advancementCounters ?? 0);
      source.advancementCounters = (source.advancementCounters ?? 0) - n;
      ice.advancementCounters = (ice.advancementCounters ?? 0) + n;
      log(state, `${source.title} — move ${n} advancement to ${ice.title}.`);
    }
    return "ok";
  }
  if (optionId.startsWith("decl:rip:")) {
    const [, , sourceId, countText] = optionId.split(":");
    const n = Number(countText ?? 0);
    const run = state.run;
    if (run) {
      // "You cannot access any cards in HQ during this breach": no choice
      // from the Corp's hand is left (CR 7.3.5, 7.4.4); root cards stay.
      dropHqHandCandidates(state);
      run.randomAccessLimit = 0;
      // Under SYNC BRE the total now counts the root alone.
      setReducedBreachTotal(state, state.corp.hand);
    }
    // "Add that many cards from your heap to your grip": the Runner chooses
    // which (CR 1.2.1). With no more than that many, all of them.
    const heap = [...state.runner.discardPile];
    if (heap.length <= n) {
      for (const id of heap) moveCard(state, id, "runner:grip");
      log(state, `Rip Deal — add ${heap.length} from the heap to the grip.`);
      return "ok";
    }
    const r = evalEffect(
      { state, sourceId: sourceId ?? state.runner.identityId },
      chooseCards({
        chooser: "runner",
        candidates: heap,
        count: n,
        purpose: "resume",
        label: "add to the grip",
        open: true,
        resume: { kind: "add_from_heap_to_grip", pick: "choose" },
      }),
    );
    if (!r.ok) log(state, `Rip Deal — ${r.error}`);
    return "ok";
  }
  if (optionId.startsWith("decl:hippo:")) {
    const [, sourceId, iceId] = optionId.split(":");
    if (sourceId) {
      uninstallCard(state, sourceId, "removed-from-game");
    }
    const ice = iceId ? state.cards[iceId] : undefined;
    if (ice) {
      // Hippo is the Runner's card, so the Runner trashes the ice (CR 1.14.5).
      trashCard(state, ice.id, { by: "runner" });
      log(state, `${ice.title} is trashed.`);
    }
    return "ok";
  }
  if (optionId.startsWith("decl:poly:")) {
    drawOne(state, "runner");
    drawOne(state, "corp");
    log(state, `Polyhistor — each player draws 1 (CR ${CR.drawing.number}).`);
    return "ok";
  }
  if (optionId === "decl:comet") {
    state.turn.cometFreeEvent = true;
    log(state, `Comet — the next event this turn does not spend a click.`);
    return "ok";
  }
  if (optionId.startsWith("decl:tag:")) {
    log(state, `Better Citizen Program — give 1 tag.`);
    giveTags(state, 1, optionId.slice("decl:tag:".length));
    return "ok";
  }
  if (optionId.startsWith("decl:overseer:")) {
    // Stryker disable next-line MethodExpression,StringLiteral: equivalent: no Corp card holds credits for using a card
    const sourceId = optionId.slice("decl:overseer:".length);
    if (spendCredits(state, "corp", 1, creditUseOf(state, sourceId))) {
      log(state, `Overseer Matrix — pay 1¢ and give 1 tag.`);
      giveTags(state, 1, sourceId);
    }
    return "ok";
  }
  return "ok";
}
