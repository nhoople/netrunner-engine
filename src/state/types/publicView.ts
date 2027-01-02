/** Side-filtered public views of the game for hosts. */

import type { CounterType } from "./events.js";
import type { GameState } from "./game.js";
import type { LingeringEffect } from "./lingering.js";
import type { PendingAbilityInstance } from "./pendingAbilities.js";
import type {
  PendingChoice,
  PendingDamage,
  PendingEffectContinuation,
  PendingEndTheRun,
  PendingExclusiveChoices,
  PendingSabotage,
  PendingTags,
  PendingTrashProgram,
  TraceState,
} from "./pendingChoices.js";
import type { RunState } from "./run.js";
import type { Server, ServerId } from "./servers.js";
import type { CardType, Side, ZoneId } from "./shared.js";
import type {
  PriorityWindowFrame,
  ReactionWindowFrame,
  TimingCursor,
} from "./windows.js";

/** The bids of a psi game once both are in and revealed (CR 10.14.4). */
export interface RevealedBids {
  runner: number;
  /** The Corp's bid, or what they guessed when `corpGuessed`. */
  corp: number | "even" | "odd";
  /** The Corp guessed the Runner's bid instead of bidding (Push Your Luck, Rigged Results). */
  corpGuessed: boolean;
}

/**
 * Who a public view is for: a seat, or a spectator, who sees open
 * information only (CR 10.2.3a).
 */
export type Viewer = Side | "spectator";

/** Face of a hosted card in a public seat view (CR 4.6.2 / 4.6.3 / 4.6.5g–h). */
export interface PublicHostedCardView {
  id: string;
  /** Null when facedown and the viewer does not control the card. */
  title: string | null;
  type: CardType | null;
  faceup: boolean;
  side: Side;
}

/** The credit counters on one card (CR 1.9.5a). */
interface PublicCardCredits {
  cardId: string;
  hostedCredits: number | null;
  recurringCredits: number | null;
}

/**
 * The counters on one card in the play area or a score area (CR 1.9.1). Only
 * cards with at least one are listed.
 */
export interface PublicCardCounters {
  cardId: string;
  /** How many of each type, 0 when none. Credits that recur are not in `credit`. */
  counters: Record<CounterType, number>;
  /** Recurring credits left on the card (CR 1.10.5). */
  recurringCredits: number;
}

/** Counters a [trash] ability set aside while it resolves (CR 9.5.5). */
export interface PublicSetAsideCounters {
  /**
   * The card they were on, trashed as the ability's cost. Null for a seat that
   * may not see that card any more: Allele Repression can swap itself into HQ.
   */
  cardId: string | null;
  type: CounterType;
  count: number;
}

/** Lingering non-installed play-area card (ops/events/currents/lockdowns). */
export interface PublicPlayAreaCardView {
  id: string;
  title: string | null;
  type: CardType | null;
  faceup: boolean;
  side: Side;
  hostedCards: PublicHostedCardView[];
}

/** Set-aside zone entry (CR 4.8). Location always open; face by status. */
export interface PublicSetAsideCardView {
  id: string;
  title: string | null;
  type: CardType | null;
  faceup: boolean;
  side: Side;
  /**
   * Shared by facedown cards set aside by the same effect (CR 4.8.7).
   * Null/omitted when the card is faceup.
   */
  groupId?: string | null;
}

/** One reveal: the cards shown to all players (CR 1.21.3). */
export interface RevealEvent {
  /** Counts up through the game, so a host can tell new reveals apart. */
  seq: number;
  /** Whose cards were shown. */
  by: Side;
  /** The player who revealed them, the one carrying out the reveal (CR 1.14.5, 1.21.3). */
  revealedBy: Side;
  sourceTitle: string;
  cards: Array<{ defId: string; title: string }>;
}

/** One look: the cards one player saw without showing them (CR 1.21.2). */
export interface LookEvent {
  /** Counts up through the game, so a host can tell new looks apart. */
  seq: number;
  /** The player who looked. */
  by: Side;
  sourceTitle: string;
  cards: Array<{ defId: string; title: string }>;
}

/**
 * The run as a viewer sees it. A card id the viewer may not hold is null
 * (CR 4.1.5, 10.2.2a): in the Corp's view, the R&D cards the Runner is
 * offered, accessing and accessed (CR 7.1.2), an accessed one also once it
 * has become a new object; in the spectator's, the HQ
 * card the Runner is accessing too; in the Runner's and the spectator's, an
 * accessed card that has since become a new object (CR 1.12.1). The accesses
 * left are absent under SYNC BRE.
 */
export type PublicRunState = Omit<
  RunState,
  | "accessCandidates"
  | "accessedCardIds"
  | "accessingCardId"
  | "accessLeftCardId"
  | "accessCandidateZones"
  | "accessedCardZones"
  | "accessedObjectsThisRun"
  | "neutralizeAllThreatsCardId"
  | "firstOperationFreeCardId"
  | "trashFirstNonAgendaCardId"
  | "trashFirstNonAgendaAccessUsed"
  | "byAnyMeansCardId"
  | "reducedZoneAccessesLeft"
  | "prunedAccessCandidateIds"
  | "cardsEnteredRootSinceCheckpoint"
  | "pendingRootEntryIds"
  | "earlierObjectNames"
> & {
  accessCandidates: (string | null)[];
  accessedCardIds: (string | null)[];
  accessingCardId: string | null;
  accessCandidateZones?: { cardId: string | null; zone: ZoneId }[];
  accessedCardZones?: { cardId: string | null; zone: ZoneId }[];
};

/**
 * What one viewer may know of the game (CR 1.21, 10.2), from
 * `getPublicView`. Every payload in it has been through the seat filter
 * (`redactSecretIds`): a card id this viewer may not hold is null, or
 * `[hidden]` inside a longer string, and no object key names one.
 *
 * For a spectator, `self` is the Corp and `opponent` the Runner, each as a
 * non-owner sees them: `self.hand` is empty and `self.discardPile` holds
 * only faceup cards.
 */
export interface PublicView {
  viewer: Viewer;
  /** Recent reveals, oldest first (CR 1.21.3). */
  reveals: RevealEvent[];
  /** What this viewer looked at, oldest first. The other player's looks are left out (CR 1.21.2). */
  looks: LookEvent[];
  turnNumber: number;
  activeSide: Side;
  timingKey: string;
  timing: TimingCursor;
  done: boolean;
  winner: Side | "draw" | null;
  winReason: GameState["winReason"];
  self: {
    clicks: number;
    credits: number;
    tags: number;
    coreDamage: number;
    link: number;
    maxHandSize: number;
    hand: string[];
    handCount: number;
    deckCount: number;
    discardPile: string[];
    scoreArea: string[];
    scorePoints: number;
    installed: string[];
    /**
     * Ice named by an installed card. Open to both players (CR 10.2.3b).
     */
    chosenIce: Array<{ cardId: string; iceId: string }>;
    /** Credit counters on this player's identity, on their cards in the play area and score area, on `installed`, and on Corp cards installed on a Corp card. Open to every seat (CR 1.9.5a, 4.5.2, 10.2.3a). */
    creditsOnCards: PublicCardCredits[];
    /** Non-installed play-area partition (CR 4.6 / 8.6.x). */
    playArea: PublicPlayAreaCardView[];
    identityId: string;
  };
  opponent: {
    clicks: number;
    credits: number;
    tags: number;
    coreDamage: number;
    link: number;
    maxHandSize: number;
    handCount: number;
    /**
     * Grip cards, when a card says the grip is revealed (CR 10.2.3b).
     * Absent while the grip is hidden.
     */
    revealedHand?: string[];
    deckCount: number;
    discardPileFaceup: string[];
    scoreArea: string[];
    scorePoints: number;
    installed: string[];
    /**
     * Ice named by an installed card. Open to both players (CR 10.2.3b).
     */
    chosenIce: Array<{ cardId: string; iceId: string }>;
    /** Credit counters on this player's identity, on their cards in the play area and score area, on `installed`, and on Corp cards installed on a Corp card. Open to every seat (CR 1.9.5a, 4.5.2, 10.2.3a). */
    creditsOnCards: PublicCardCredits[];
    /** Non-installed play-area partition (CR 4.6 / 8.6.x). */
    playArea: PublicPlayAreaCardView[];
    identityId: string;
  };
  /**
   * Shared set-aside zone (CR 4.8). Count and location always open;
   * facedown faces only for the controlling seat.
   */
  setAside: PublicSetAsideCardView[];
  /**
   * Every counter on every card in play or in a score area, hosted cards
   * included, whoever controls it. Open to every seat, a facedown card's too
   * (CR 1.9.1, 4.5.2, 10.2.3a, 10.2.3b). While a run an event makes is going,
   * the event's credits are in `run.eventCredits` instead. Advancement is what
   * the card is considered to have (CR 1.9.4); virus leaves out Hivemind's.
   */
  counters: PublicCardCounters[];
  /** Counters waiting on a [trash] ability that is resolving. Open to every seat (CR 9.5.5, 10.2.3a). */
  countersSetAside: PublicSetAsideCounters[];
  /** The bad publicity the Corp has (CR 10.6.1), with what a card says they are considered to have. Those cannot be moved or removed (CR 1.9.4), so fewer may be removable than this says. Open to every seat (CR 10.2.3a). */
  badPublicity: number;
  /** Credits in the bad publicity fund (CR 10.6.2). Open to every seat. */
  badPublicityFund: number;
  /** Tags Qianju PT waits to prevent the next time the Runner would take tags, 0 when none. Open to every seat (CR 10.2.3a). */
  tagsPreventedNextTime: number;
  /** The bids revealed by the most recent psi game this turn, else null. Open to every seat (CR 10.14.4, 10.2.3a). */
  revealedBids: RevealedBids | null;
  servers: Array<{
    id: ServerId;
    kind: Server["kind"];
    ice: Array<{
      id: string;
      title: string | null;
      rezzed: boolean;
      strength: number | null;
      /** Open even when the ice face is hidden (CR 4.6.3, CR 10.2.3a). */
      advancementCounters: number | null;
      /** Credit counters on this ice. Open even when the face is hidden (CR 1.9.5a, CR 10.2.3a). */
      hostedCredits: number | null;
      /** Recurring credits left on this card (CR 1.10.5, CR 10.2.3a). */
      recurringCredits: number | null;
      /** Hosted cards under this ice (CR 4.6.5g/h). */
      hostedCards: PublicHostedCardView[];
    }>;
    root: Array<{
      id: string;
      title: string | null;
      rezzed: boolean;
      type: CardType | null;
      advancementCounters: number | null;
      /** Credit counters on this card. Open even when the face is hidden (CR 1.9.5a, CR 10.2.3a). */
      hostedCredits: number | null;
      /** Recurring credits left on this card (CR 1.10.5, CR 10.2.3a). */
      recurringCredits: number | null;
      /** Hosted cards under this root card (CR 4.6.5g/h). */
      hostedCards: PublicHostedCardView[];
    }>;
  }>;
  run: PublicRunState | null;
  trace: TraceState | null;
  pendingDamage: PendingDamage | null;
  pendingTags: PendingTags | null;
  pendingEndTheRun: PendingEndTheRun | null;
  pendingEffectContinuation: PendingEffectContinuation | null;
  pendingTrashProgram: PendingTrashProgram | null;
  /**
   * Open information for every seat (CR 10.2.3a): an interrupt window is
   * open on an installed card (Harbinger, a prevention; CR 9.2.9), with the
   * interrupts pending in it.
   */
  pendingTrashPrevent: {
    cardId: string;
    pendingInterruptIds: string[];
    trashExpected: boolean;
    /**
     * The other installed cards the same instruction is about to trash
     * (chosen targets CR 1.15.2a, "all" CR 9.12.2a). Cards in the grip are
     * never named here (CR 10.2.2a).
     */
    withCardIds: string[];
  } | null;
  /**
   * Open information for every seat (CR 10.2.3a): an interrupt window is
   * open before a subroutine on bioroid ice is broken (CR 9.2.9), and who
   * holds priority in it (CR 9.2.9c). Whether a card in the root can stop
   * the break is not here.
   */
  pendingSubroutineBreak: {
    iceId: string;
    subIndex: number;
    priorityHolder: Side;
  } | null;
  pendingSabotage: PendingSabotage | null;
  pendingChoice: PendingChoice | null;
  pendingExclusiveChoices: PendingExclusiveChoices | null;
  pendingStartRunOnMark: { sourceId: string } | null;
  pendingStartRun: {
    sourceId: string;
    serverId: ServerId;
    bypassFirstEncounterForClicks?: number;
    bonusAccess?: number;
    skipBreach?: boolean;
    onSuccessfulRunEffect?: import("../../effects/ir/effect.js").Effect;
    onRunEndEffect?: import("../../effects/ir/effect.js").Effect;
    hiredHelpAgendaTaxPaid?: boolean;
    forbidCorpRezIceDuringRun?: boolean;
    preventAllTagsThisRun?: boolean;
    rfgFirstNonAgendaAccess?: boolean;
    lastingRfgCopiesOnAccess?: boolean;
    /** Always Have a Backup Plan: ignore additional costs to run; bypass this ice. */
    backupPlanIgnoreAdditionalCosts?: boolean;
    backupPlanBypassIceId?: string;
    preventFirstSubroutine?: boolean;
  } | null;
  pendingScoreAgendaId: string | null;
  markServerId: ServerId | null;
  /**
   * Pending conditional ability instances (CR 9.6.2), less the other
   * player's from a card this seat may not see (CR 10.2.2a).
   */
  pendingAbilities: PendingAbilityInstance[];
  /** Open reaction windows (CR 10.3.2 / 9.2.8). */
  reactionStack: ReactionWindowFrame[];
  /** Active lingering effects (CR 9.10.1). */
  lingeringEffects: LingeringEffect[];
  priorityStack: PriorityWindowFrame[];
}
