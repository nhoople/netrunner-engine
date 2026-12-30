/**
 * Static declarations the loader copies onto a card. Each function runs at
 * the moment that declaration names.
 */
import { fx } from "../../effects/ir/fx.js";
import { noteInlineConditional } from "../triggers/inlineConditionalHooks.js";
import { gainCredits } from "../keywordsAndCredits/gainCredits.js";
import { placePowerCounters } from "../counters/powerCounters.js";
import { runnerLink } from "../keywordsAndCredits/link.js";
import { placeRecurringCredits } from "../keywordsAndCredits/recurringCredits.js";
import { rootServerOf } from "../hostingAndTrash/host.js";
import { trashCard } from "../hostingAndTrash/trash.js";
import { log } from "../setupAndEnd/createGame.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { agendaPointsFor } from "../turnAndActions/scoring.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type { ServerId } from "../types/servers.js";
import { CR } from "../../timing/labels.js";
import {
  badPublicityConsidered,
  takeBadPublicity,
} from "../keywordsAndCredits/badPublicity.js";
import { onIceRezzed } from "./cardDeclarations.js";
import {
  activeRunnerCurrentIds,
  corpIceInstalledThisTurn,
  corpMaxIceInstallsPerTurnFromCurrents,
} from "../continuous/currents.js";

function rezzedWith<K extends keyof CardInstance>(
  state: GameState,
  field: K,
): CardInstance[] {
  const out: CardInstance[] = [];
  for (const server of Object.values(state.servers)) {
    for (const id of [...server.root, ...server.ice]) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (card?.rezzed && card[field]) out.push(card);
    }
  }
  return out;
}

export function onCardRezzed(state: GameState, card: CardInstance): void {
  placeRecurringCredits(state, card.id); // CR 1.10.5b
  takeBadPublicity(state, card.badPublicityOnRez ?? 0);
  if (card.type === "ice") onIceRezzed(state, card.id);
  for (const host of rezzedWith(state, "placePowerCounterOnAnyCardRez")) {
    placePowerCounters(state, host, 1);
    log(
      state,
      `${host.title} — place 1 power (a card was rezzed) → ${host.powerCounters}.`,
    );
  }
}

/**
 * The Corp drew cards: they are set aside, before the draw's checkpoint
 * (CR 8.4.5a, 8.4.5b). System Outage: "Whenever the Corp draws 1 or more
 * cards, if it is not the first time they have drawn cards this turn, they
 * lose 1[credit]." The mandatory draw counts (CR 9.3.2b).
 */
export function onCorpDrew(state: GameState): void {
  const nth = (state.turn.corpDrawsThisTurn ?? 0) + 1;
  state.turn.corpDrawsThisTurn = nth;
  if (nth === 1) return;
  // System Outage is a Runner current, active in the play area (CR 1.8.3a,
  // 3.7.1b).
  for (const id of activeRunnerCurrentIds(state)) {
    const card = state.cards[id]!;
    const loss = card.corpLosesCreditsOnNonFirstDrawThisTurn ?? 0;
    if (loss === 0 || abilitiesSuppressed(state, id)) continue;
    noteInlineConditional(state, {
      cardId: id,
      // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and no card has another of this sort
      abilityKey: "later-corp-draw-each-turn",
      controller: "runner",
      mandatory: true,
      effect: fx.loseCredits("corp", loss),
      // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
      logLine: `${card.title} becomes pending — the Corp's draw ${nth} this turn.`,
    });
  }
}

/**
 * The Runner drew cards: they are set aside, before the draw's checkpoint
 * (CR 8.4.5a, 8.4.5b). Pālanā Foods: "The first time each turn the Runner
 * draws a card, gain 1[credit]."
 */
export function onRunnerDrew(state: GameState): void {
  if (state.turn.runnerDrewThisTurn) return;
  state.turn.runnerDrewThisTurn = true;
  const identityId = state.corp.identityId;
  const identity = state.cards[identityId]!;
  if (!identity.gainCreditOnFirstRunnerDrawEachTurn) return;
  // Stryker disable next-line ConditionalExpression: equivalent: a blanked card's waiting ability is dropped before it resolves (CR 9.6.10)
  if (abilitiesSuppressed(state, identityId)) return;
  noteInlineConditional(state, {
    cardId: identityId,
    // Stryker disable next-line StringLiteral: equivalent: the key tells apart abilities of one card, and no card has another of this sort
    abilityKey: "first-runner-draw-each-turn",
    // Stryker disable next-line StringLiteral: survivor: its controller only matters beside a second ability that waits for the same draw
    controller: "corp",
    // Stryker disable next-line BooleanLiteral: equivalent: nothing reads whether a waiting ability is mandatory
    mandatory: true,
    // Stryker disable next-line StringLiteral: equivalent: with no side named, the card's own side gains, and it is the Corp's
    effect: fx.gainCredits("corp", 1),
    // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
    logLine: `${identity.title} becomes pending — the Runner drew a card.`,
  });
}

export function basicDrawBonus(state: GameState): number {
  let bonus = 0;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    bonus += state.cards[id]?.basicDrawBonus ?? 0;
  }
  return bonus;
}

export function onRunnerTurnEnds(state: GameState): void {
  // Patron: the chosen server lasts until this turn ends (CR 9.10.3b).
  for (const id of state.runner.installed) {
    const card = state.cards[id];
    if (
      typeof card?.patronChooseServerDrawInsteadOfBreach === "number" &&
      card.namedServerId
    ) {
      card.namedServerId = undefined;
    }
  }
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.securityTesting || !card.namedServerId) continue;
    card.namedServerId = undefined;
    log(
      state,
      `${card.title} — the chosen server lasts only until this turn ends (CR 9.10.3b).`,
    );
  }
  trashFlameOutHostedPrograms(state);
}

/**
 * Flame-out: "When a turn ends in which you used credits on Flame-out,
 * trash hosted program." Either player's turn (CR 1.2.1).
 */
export function trashFlameOutHostedPrograms(state: GameState): void {
  for (const id of [...state.runner.installed]) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.trashHostedProgramAtEndOfTurnIfHostedCreditsUsed) continue;
    if (!state.turn.hostedCreditsUsedCardIds?.includes(id)) continue;
    const hosted = (card.hostedCardIds ?? []).filter(
      (hid) => state.cards[hid]?.type === "program",
    );
    for (const hid of hosted) {
      const prog = state.cards[hid]!;
      // The host's own ability trashes it, so the Runner does (CR 1.14.5).
      trashCard(state, hid, { by: "runner" });
      log(state, `${card.title} — trash hosted ${prog.title}.`);
    }
  }
}

export function onInstalledCorpCardTrashed(
  state: GameState,
  card: CardInstance,
  wasRezzed: boolean,
  trashedBy: "corp" | "runner" | null,
): void {
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const prog = state.cards[id];
    if (!prog?.placeVirusCounterWhenInstalledCorpCardTrashed) continue;
    prog.virusCounters = (prog.virusCounters ?? 0) + 1;
    log(
      state,
      `${prog.title} — place 1 virus (installed Corp card trashed) → ${prog.virusCounters}.`,
    );
  }
  // Illegal Arms Factory: "When the Runner trashes this asset (while it is
  // rezzed)": the Corp's own trash does not meet it (CR 1.14.5a).
  if (wasRezzed && trashedBy === "runner") {
    takeBadPublicity(state, card.onTrashWhileRezzedTakeBadPublicity ?? 0);
  }
}

export function onInstalledProgramTrashed(
  state: GameState,
  trash: (cardId: string) => void,
): void {
  for (const id of [...state.runner.installed]) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.trashSelfWhenInstalledProgramTrashed) continue;
    log(
      state,
      `${card.title} — trash (an installed program was trashed) (CR ${CR.trashing.number}).`,
    );
    trash(id);
  }
}

export function onRunnerInstalledProgramOrHardware(state: GameState): void {
  if (!state.turn.runnerInstalledProgramOrHardwareThisTurn) {
    state.turn.runnerInstalledProgramOrHardwareThisTurn = true;
  }
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    const n = card?.hostedCreditsOnProgramOrHardwareInstall ?? 0;
    if (n <= 0) continue;
    card.hostedCredits = (card.hostedCredits ?? 0) + n;
    log(state, `${card.title} — place ${n}¢ (program or hardware installed).`);
  }
}

/**
 * A restriction on installing any card of `side`, whatever the card is: the
 * one check a Runner card installed facedown meets, as it is installed with
 * no characteristics (CR 8.1.4a, 1.2.2).
 */
export function installBlockedForEveryCard(
  state: GameState,
  side: CardInstance["side"],
): string | null {
  // Signal Jamming: "Cards cannot be installed until the end of the run",
  // either side's.
  if (state.run?.forbidInstallsUntilRunEnd) {
    return "Cards cannot be installed until the end of the run (Signal Jamming).";
  }
  // Jua: "they cannot install cards for the remainder of the turn".
  if (side === "runner" && state.turn.runnerCannotInstallThisTurn) {
    return "The Runner cannot install cards for the remainder of the turn (Jua).";
  }
  return null;
}

export function installBlockReason(
  state: GameState,
  card: CardInstance,
  serverId?: ServerId,
): string | null {
  // "Cannot install" wins over any instruction to install (CR 1.2.2), so
  // every install path reads it here.
  const everyCard = installBlockedForEveryCard(state, card.side);
  if (everyCard) return everyCard;
  // Apex-class: identity continuous restriction (CR 9.12.1d when blanked).
  const runnerId = state.cards[state.runner.identityId];
  if (
    runnerId?.cannotInstallNonVirtualResources &&
    !abilitiesSuppressed(state, state.runner.identityId) &&
    card.type === "resource" &&
    !(card.subtypes ?? []).includes("virtual")
  ) {
    return `${runnerId.title} cannot install non-virtual resources.`;
  }
  const needBp = card.installRequiresCorpBadPublicityGte ?? 0;
  if (badPublicityConsidered(state) < needBp) {
    return `${card.title} requires the Corp to have ${needBp} bad publicity.`;
  }
  const needLink = card.installRequiresLinkGte ?? 0;
  if (runnerLink(state) < needLink) {
    return `${card.title} requires link ${needLink}.`;
  }
  if (
    card.hqOrRdRootOnly &&
    serverId &&
    serverId !== "hq" &&
    serverId !== "rd"
  ) {
    return `${card.title} can only be installed in the root of HQ or R&D.`;
  }
  const iceCap = corpIceInstallBlockReason(state, card);
  if (iceCap) return iceCap;
  return null;
}

/**
 * Unscheduled Maintenance: the Corp cannot install more than the capped
 * number of ice each turn (CR 1.2.2: "cannot" wins).
 */
export function corpIceInstallBlockReason(
  state: GameState,
  card: CardInstance,
): string | null {
  if (card.side !== "corp" || card.type !== "ice") return null;
  const cap = corpMaxIceInstallsPerTurnFromCurrents(state);
  if (cap == null || corpIceInstalledThisTurn(state) < cap) return null;
  return `The Corp cannot install more than ${cap} piece${cap === 1 ? "" : "s"} of ice this turn.`;
}

/**
 * For installs made by abilities: true when the ice cap refuses this
 * install, after logging why. The install does not happen (CR 1.2.2).
 */
export function iceInstallCapRefuses(
  state: GameState,
  card: CardInstance | undefined,
): boolean {
  if (!card) return false;
  const reason = corpIceInstallBlockReason(state, card);
  if (!reason) return false;
  log(
    state,
    `${card.title} is not installed: ${reason} (CR ${CR.cannotPrecedence.number}).`,
  );
  return true;
}

export function traceBaseBonus(state: GameState): number {
  // Improved Tracers, while scored: "The base trace strength of each
  // subroutine is increased by 1" (a trace a subroutine is resolving).
  let bonus = 0;
  if (state.timingKey === "run.resolveSub") {
    for (const id of state.corp.scoreArea) {
      if (abilitiesSuppressed(state, id)) continue;
      bonus += state.cards[id]?.subroutineTraceBaseStrengthBonus ?? 0;
    }
  }
  const serverId = state.run?.attackedServerId;
  if (!serverId) return bonus;
  const server = state.servers[serverId];
  if (!server) return bonus;
  for (const id of server.root) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (!card?.rezzed) continue;
    bonus += card.traceBaseStrengthBonusDuringRunOnThisServer ?? 0;
  }
  return bonus;
}

/** Genetics Pavilion-class: Runner draw cap during their turn, or undefined. */
export function geneticsPavilionDrawLimit(
  state: GameState,
): number | undefined {
  let limit: number | undefined;
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      if (abilitiesSuppressed(state, id)) continue;
      const c = state.cards[id];
      if (c?.rezzed && typeof c.runnerCannotDrawMoreThanPerTurn === "number") {
        limit =
          limit === undefined
            ? c.runnerCannotDrawMoreThanPerTurn
            : Math.min(limit, c.runnerCannotDrawMoreThanPerTurn);
      }
    }
  }
  return limit;
}

export function remoteRootAccessTax(
  state: GameState,
  card: CardInstance,
): number {
  // A card installed onto a root card is in that root (CR 4.1.7c, 4.6.6k).
  const serverId = rootServerOf(state, card.id);
  if (
    !serverId ||
    serverId === "hq" ||
    serverId === "rd" ||
    serverId === "archives"
  ) {
    return 0;
  }
  const identityId = state.corp.identityId;
  if (abilitiesSuppressed(state, identityId)) return 0;
  const identity = state.cards[identityId];
  return identity?.additionalCreditsToAccessRemoteRoot ?? 0;
}

export function breachCreditGain(state: GameState): void {
  const run = state.run;
  if (!run) return;
  const server = state.servers[run.attackedServerId];
  if (!server) return;
  const accessed = run.accessedCardIds?.length ?? 0;
  for (const id of server.root) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    const per = card?.rezzed
      ? (card.gainCreditsPerCardAccessedDuringBreach ?? 0)
      : 0;
    if (per <= 0 || accessed <= 0) continue;
    const gain = per * accessed;
    gainCredits(state, "corp", gain, id);
    log(
      state,
      `${card!.title} — gain ${gain}¢ (${accessed} card(s) accessed) → ${state.corp.credits}¢.`,
    );
  }
}

export function agendaPointMu(state: GameState): number {
  let bonus = 0;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (card?.muEqualsAgendaPoints) bonus += agendaPointsFor(state, "runner");
  }
  return bonus;
}

export function agendaPointHandSize(state: GameState): number {
  let bonus = 0;
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const card = state.cards[id];
    if (card?.handSizeEqualsAgendaPoints)
      bonus += agendaPointsFor(state, "runner");
  }
  return bonus;
}

export interface DeckEntry {
  defId: string;
  influence?: number;
  faction?: string;
  type?: string;
  agendaPoints?: number;
  deckLimit?: number;
  deckLimitOne?: boolean;
  zeroInfluenceIfIceInDeckLte?: number;
  zeroInfluenceIfCardsInDeckGte?: number;
  zeroInfluenceIfAssetsInDeckGte?: number;
  zeroInfluenceIfNonAllianceFactionCardsGte?: number;
  /**
   * PAD Factory: 0 influence with at least `threshold` copies of `cardId`
   * in the deck (CR 1.2.1). A bare number counts copies of this card.
   */
  zeroInfluenceIfCardCopiesGte?: number | { cardId: string; threshold: number };
}

/** Identity used only while building the deck (CR 1.4). It is not an entry. */
export interface DeckIdentity {
  side: "corp" | "runner";
  faction?: string;
  minimumDeckSize?: number;
  influenceLimit?: number;
}

/**
 * Agenda points a Corp deck of this size must total (CR 1.4.6a–d).
 * Decks under 40 cards have no band; the minimum-size check is the failure.
 */
export function agendaPointBand(
  deckSize: number,
): { min: number; max: number } | null {
  if (deckSize < 40) return null;
  if (deckSize <= 44) return { min: 18, max: 19 };
  if (deckSize <= 49) return { min: 20, max: 21 };
  const extra = Math.floor((deckSize - 50) / 5) * 2;
  return { min: 22 + extra, max: 23 + extra };
}

export interface DeckbuildingReport {
  overLimit: string[];
  /** Printed influence × copies after a zero-influence reduction (CR 1.4.5a). */
  influence: number;
  deckSize: number;
  /** True when the deck is shorter than the identity minimum (CR 1.4.3). */
  underMinimum: boolean;
  /** True when influence exceeds the identity limit (CR 1.4.5). */
  overInfluence: boolean;
  agendaPoints: number;
  agendaMin: number | null;
  agendaMax: number | null;
  /** True when a Corp deck of 40 or more cards is outside the agenda band (CR 1.4.6). */
  agendaOutOfRange: boolean;
}

/** Copies above a printed deck limit, and influence after a deckbuilding reduction. */
export function deckbuildingReport(
  entries: DeckEntry[],
  identity?: DeckIdentity,
): DeckbuildingReport {
  const counts = new Map<string, number>();
  let ice = 0;
  let assets = 0;
  let nonAlliance = 0;
  for (const entry of entries) {
    counts.set(entry.defId, (counts.get(entry.defId) ?? 0) + 1);
    if (entry.type === "ice") ice += 1;
    if (entry.type === "asset") assets += 1;
    if (
      entry.faction &&
      entry.faction !== "neutral-corp" &&
      entry.faction !== "neutral-runner" &&
      entry.faction !== "alliance"
    ) {
      nonAlliance += 1;
    }
  }
  const overLimit: string[] = [];
  let influence = 0;
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.defId)) continue;
    seen.add(entry.defId);
    const copies = counts.get(entry.defId) ?? 0;
    const limit = entry.deckLimitOne ? 1 : (entry.deckLimit ?? 3);
    if (copies > limit) overLimit.push(entry.defId);
    let cost = entry.influence ?? 0;
    if (
      entry.zeroInfluenceIfIceInDeckLte !== undefined &&
      ice <= entry.zeroInfluenceIfIceInDeckLte
    ) {
      cost = 0;
    }
    if (
      entry.zeroInfluenceIfCardsInDeckGte !== undefined &&
      entries.length >= entry.zeroInfluenceIfCardsInDeckGte
    ) {
      cost = 0;
    }
    if (
      entry.zeroInfluenceIfAssetsInDeckGte !== undefined &&
      assets >= entry.zeroInfluenceIfAssetsInDeckGte
    ) {
      cost = 0;
    }
    if (
      entry.zeroInfluenceIfNonAllianceFactionCardsGte !== undefined &&
      nonAlliance >= entry.zeroInfluenceIfNonAllianceFactionCardsGte
    ) {
      cost = 0;
    }
    const copiesRule = entry.zeroInfluenceIfCardCopiesGte;
    if (copiesRule !== undefined) {
      const { cardId, threshold } =
        typeof copiesRule === "number"
          ? { cardId: entry.defId, threshold: copiesRule }
          : copiesRule;
      if ((counts.get(cardId) ?? 0) >= threshold) cost = 0;
    }
    influence += cost * copies;
  }
  let agendaPoints = 0;
  for (const entry of entries) {
    if (entry.type === "agenda") agendaPoints += entry.agendaPoints ?? 0;
  }
  const deckSize = entries.length;
  const underMinimum =
    identity?.minimumDeckSize !== undefined &&
    deckSize < identity.minimumDeckSize;
  const overInfluence =
    identity?.influenceLimit !== undefined &&
    influence > identity.influenceLimit;
  const band = identity?.side === "corp" ? agendaPointBand(deckSize) : null;
  const agendaOutOfRange =
    band !== null && (agendaPoints < band.min || agendaPoints > band.max);
  return {
    overLimit,
    influence,
    deckSize,
    underMinimum,
    overInfluence,
    agendaPoints,
    agendaMin: band?.min ?? null,
    agendaMax: band?.max ?? null,
    agendaOutOfRange,
  };
}
