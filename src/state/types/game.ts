/** `GameConfig` and `GameState`: the whole game. */

import type { RunnerCardSet, TrashCause } from "../hostingAndTrash/trash.js";
import type { CardInstance } from "./card.js";
import type { CheckpointFrame, CheckpointSnapshot } from "./checkpoints.js";
import type { LingeringEffect } from "./lingering.js";
import type { PendingAbilityInstance } from "./pendingAbilities.js";
import type {
  PendingChoice,
  PendingCost,
  PendingDamage,
  PendingEffectContinuation,
  PendingEndTheRun,
  PendingExclusiveChoices,
  PendingSabotage,
  PendingSubroutineBreak,
  PendingTags,
  PendingTrashProgram,
  PsiState,
  TraceState,
} from "./pendingChoices.js";
import type { PlayerState } from "./players.js";
import type { LookEvent, RevealEvent } from "./publicView.js";
import type { Restriction } from "./restrictions.js";
import type { PendingAccess, RunState } from "./run.js";
import type { Server, ServerId } from "./servers.js";
import type { Side, ZoneId } from "./shared.js";
import type { TurnBookkeeping, TurnPhase } from "./turn.js";
import type {
  ExpectedEffects,
  PendingStrengthIncrease,
  PriorityWindowFrame,
  ReactionWindowFrame,
  TimingCursor,
} from "./windows.js";

export interface GameConfig {
  /** Agenda points required to win (default 7). */
  agendaPointsToWin: number;
  /**
   * When true, mark `done` after the first Runner turn completes
   * (legacy vertical-slice demos). Library `createGame` sets false.
   */
  stopAfterFirstCycle: boolean;
  /**
   * Seed for the game's random stream. The same seed, setup, and intents
   * always give the same game. Omit for the fixed default seed.
   */
  seed?: number;
  /**
   * False turns the text log off: `log()` then writes nothing to
   * `state.log`. On by default, for tests and the command-line tool. The
   * playouts, the full-game runs and the game host turn it off, since no
   * rule, playout or seat reads it and it grows with every copy of the
   * state. No CR rule governs a log.
   */
  log?: boolean;
}

/** A draw whose checkpoint reaction window is still open (CR 8.4.5b). */
export interface PausedDraw {
  side: Side;
  cardIds: string[];
  /** The reaction window the drawing ability itself resolves in, if any. */
  drawnInWindowId?: string;
  /** The paused draw whose window this one was made in, if any. */
  outer?: PausedDraw | null;
}

/** The card in the play area being installed, and where it came from (CR 8.5.16a). */
interface CardBeingInstalled {
  cardId: string;
  /** The zone it was installed from: HQ, the grip, the heap, a host... */
  from: ZoneId;
  /** Its place in that zone, so a card put back keeps it. */
  index: number;
  /** Its face there, restored when it goes back. */
  faceup: boolean;
  /** The card it was hosted on, such as Bling, rehosted when it goes back. */
  hostId?: string;
  /** Its set-aside group, restored when it goes back (CR 4.8.7). */
  setAsideGroupId?: string;
}

/**
 * A Runner install paused at step 8.5.16c: a program it trashes opened an
 * interrupt window (Harbinger, a trash prevention), which resolves before
 * the install goes on (CR 8.5.16c, 9.2.9).
 */
export interface PausedRunnerInstall {
  cardId: string;
  destination: import("./actions.js").InstallDestination;
  hostId: string | null;
  /** The install's options, without the programs to trash. */
  options: import("../install/installRunner.js").RunnerInstallOptions;
  /** The programs still to trash once the window closes. */
  trashLeft: string[];
  /** Patchwork's discount for this install (CR 8.5.11). */
  patchworkDiscount: number;
  /** The basic action: it finishes once the install does (CR 5.2.2a). */
  basicAction?: boolean;
  /** An ability's install: what follows it, and what it does if refused. */
  then?: import("../../effects/ir/effect.js").Effect;
  otherwise?: import("../../effects/ir/effect.js").Effect;
  /** The ability that installs it, for `then` and `otherwise`. */
  sourceId?: string;
  /** Test Run: the installed card returns to the stack at turn end. */
  returnToStackAtTurnEnd?: boolean;
}

/**
 * How the Runner trashes the card they are accessing. Each names the
 * ability it uses; `sourceId` is that ability's card.
 */
export type AccessTrashMeans =
  /** The basic trash ability: pay the trash cost (CR 7.1.5). */
  | { kind: "basic" }
  /** Salsette Slums: pay the trash cost, remove it from the game instead. */
  | { kind: "remove_paying_trash_cost"; sourceId: string }
  /** Carnivore: trash cards from the grip. */
  | { kind: "trash_grip_cards"; sourceId: string }
  /** Imp: spend a hosted virus counter. */
  | { kind: "spend_virus_counter"; sourceId: string }
  /**
   * Freedom Khumalo: "Any X virus counters", X the accessed non-agenda's rez
   * or play cost, once per turn.
   */
  | { kind: "spend_virus_counters"; sourceId: string; amount: number }
  /** Demolition Run: at no cost, this run. */
  | { kind: "free_this_run" }
  /** Lampades: a power counter and the printed rez or play cost from stealth credits. */
  | { kind: "printed_cost_from_stealth"; sourceId: string }
  /** Gourmand: trash the program itself, then draw. */
  | { kind: "trash_source_then_draw"; sourceId: string }
  /** Edward Kim: the first operation accessed each turn, at no cost (mandatory). */
  | { kind: "first_operation_free"; sourceId: string }
  /** By Any Means: every card accessed outside Archives, then 1 meat damage (mandatory). */
  | { kind: "by_any_means" }
  /**
   * An ability trashes it at no cost (`trash_accessed_card`): Credit
   * Crash's trash of the first non-agenda accessed this run, once the Corp
   * has not paid to prevent it.
   */
  | { kind: "ability_at_no_cost"; sourceId: string };

/**
 * An accessed card whose trash cost is paid. The trash waits for the
 * abilities that paying it triggered (CR 1.16.3, 10.3.4).
 */
export interface PaidAccessTrash {
  act: "trash";
  cardId: string;
  means: AccessTrashMeans;
  cost: number;
  /**
   * An additional cost to trash the card, which its ability's instruction
   * charges (CR 1.16.10c): the Runner was asked for it, or has paid it.
   */
  additionalCost?: "asked" | "paid";
}

/** An accessed card to host on `hostId`, whose cost is paid. */
export interface PaidAccessHost {
  act: "host";
  cardId: string;
  hostId: string;
  cost: number;
}

/** What the Runner has paid for on the card they are accessing (CR 1.16.10c). */
export type PaidAccess =
  | PaidAccessTrash
  | { act: "steal"; cardId: string }
  | PaidAccessHost
  /** Gagarin Deep Space: the access itself, not yet begun. */
  | { act: "access"; cardId: string };

export interface GameState {
  turnNumber: number;
  activeSide: Side;
  /** Derived from the timing graph node (kept for describe / filters). */
  turnPhase: TurnPhase;
  corp: PlayerState;
  runner: PlayerState;
  cards: Record<string, CardInstance>;
  servers: Record<ServerId, Server>;
  nextRemoteNumber: number;
  /** PAD Factory: card ids that cannot be scored until next Corp turn begins. */
  bfCannotScoreUntilNextCorpTurn?: string[];
  run: RunState | null;
  /**
   * Bad publicity fund — Runner-controlled credits outside the credit pool,
   * filled at run initiation and emptied at run end (CR §10.6.2 / §10.6.3).
   */
  badPublicityFund: number;
  /** Monotonic counter for facedown set-aside groups (CR 4.8.7). */
  setAsideGroupSeq?: number;
  /** Explicit step-graph key, e.g. corp.takeAction */
  timingKey: string;
  timing: TimingCursor;
  /** Nested checkpoint stack (innermost last). */
  checkpoints: CheckpointFrame[];
  /**
   * Facts from the previous checkpoint's 10.3.1a ("had" state, CR 9.6.6a).
   * Conditionals compare the current game against this at the next checkpoint.
   */
  previousCheckpointSnapshot: CheckpointSnapshot | null;
  /**
   * Pending conditional ability instances waiting for / resolving in a
   * reaction window (CR 9.6.2 / 10.3.2).
   */
  pendingAbilities: PendingAbilityInstance[];
  /**
   * Nested reaction windows opened after checkpoints (CR 10.3.2 / 9.2.8).
   * Innermost last; each owns a fixed pending set (CR 9.2.8a).
   */
  reactionStack: ReactionWindowFrame[];
  /**
   * Lingering effects independent of their sources (CR 9.10.1). Removed at
   * 10.3.1b when duration has passed. Coexists with ad-hoc turn/run fields
   * until those migrate onto this registry.
   */
  lingeringEffects: LingeringEffect[];
  /** Nested priority / PAW stack (innermost last). */
  priorityStack: PriorityWindowFrame[];
  /** Active cannot effects. */
  restrictions: Restriction[];
  /** Pending interactive trace, if any. */
  trace: TraceState | null;
  /** Pending interactive psi game, if any. */
  psi: PsiState | null;
  /** Pending damage awaiting prevention, if any. */
  pendingDamage: PendingDamage | null;
  /** Zaibatsu-class expose interrupt. */
  pendingExpose: {
    cardId: string;
    phase: "may_rez" | "interrupt";
    offeredRezIds?: string[];
    /** Live expected effects for this imminent expose (CR 9.9.2). */
    expectedEffects?: ExpectedEffects;
  } | null;
  pendingTrashPrevent: {
    cardId: string;
    /** Conditional interrupts marked pending when this window opened. */
    pendingInterruptIds?: string[];
    /** False once the trash is no longer an expected effect (CR 9.9.4c). */
    trashExpected?: boolean;
    /** Live expected effects for this imminent trash instruction (CR 9.9.2). */
    expectedEffects?: ExpectedEffects;
    /** The player carrying out the trash, when recorded (CR 1.14.5). */
    by?: "corp" | "runner" | null;
    /** Why the card is being trashed, kept through the window (CR 1.14.5). */
    cause?: TrashCause | null;
  } | null;
  /**
   * Cards one instruction trashes together, while the interrupt window on it
   * is open: none leaves until each has been decided (CR 9.9.4, 9.12.2a).
   */
  trashingTogether?: {
    /** Cards the Runner has not yet passed on, with the zone each was in. */
    undecided: { id: string; zone: string }[];
    /** Cards nothing prevented, which will be trashed together. */
    going: { id: string; zone: string }[];
    /** Cards the Runner has been asked about: they are not asked about twice. */
    kept: string[];
    /**
     * "Trash all": which cards those are is worked out again throughout the
     * window (CR 9.9.2). Absent for announced targets (CR 1.15.2).
     */
    all?: RunnerCardSet;
    by: "corp" | "runner" | null;
    cause?: TrashCause;
  };
  /** When true, skip trash-prevent interrupt (accepting pending trash). */
  suppressTrashPrevent?: boolean;
  /**
   * Armed for the trash-self cost about to be paid when that ability
   * refers to virus counters hosted on its source (CR 9.5.5).
   */
  pendingTrashSetAsideVirus?: { sourceId: string };
  /** Virus counters set aside for the trash ability that is resolving. */
  resolvingSetAsideVirus?: { sourceId: string; count: number };
  /**
   * Armed for the trash-self cost about to be paid when that ability
   * acts on cards hosted on its source (CR 9.5.5).
   */
  pendingTrashSetAsideHosted?: { sourceId: string };
  /** Hosted cards set aside for the trash ability that is resolving. */
  resolvingSetAsideHosted?: { sourceId: string; cardIds: string[] };
  /**
   * Armed for the trash-self cost about to be paid when that ability
   * moves advancement counters off its source (CR 9.5.5).
   */
  pendingTrashSetAsideAdvancements?: { sourceId: string };
  /** Advancement counters set aside for the trash ability that is resolving. */
  resolvingSetAsideAdvancements?: { sourceId: string; count: number };
  /**
   * Armed for the trash-self cost about to be paid when that ability counts
   * the power counters on its source (CR 9.5.5).
   */
  pendingTrashSetAsidePower?: { sourceId: string };
  /** Power counters set aside for the trash ability that is resolving. */
  resolvingSetAsidePower?: { sourceId: string; count: number };
  /** Armed for the trash-self cost about to be paid (CR 9.5.5). */
  pendingTrashSetAsideCredits?: { sourceId: string };
  /** Hosted credits set aside for the trash ability that is resolving. */
  resolvingSetAsideCredits?: { sourceId: string; count: number };
  pendingTags: PendingTags | null;
  /**
   * Pending end-the-run awaiting interrupt (Lucky Charm-class).
   */
  pendingEndTheRun: PendingEndTheRun | null;
  /** Pending subroutine-break interrupt (Tyr's Hand-class). */
  pendingSubroutineBreak: PendingSubroutineBreak | null;
  /**
   * Pending icebreaker strength-increase interrupt (System Seizure-class).
   * Auto-resolved today (mandatory, no choices); held during the window.
   */
  pendingStrengthIncrease: PendingStrengthIncrease | null;
  /** Remaining seq effects after an interrupt pause. */
  pendingEffectContinuation: PendingEffectContinuation | null;
  /** Pending Corp choice of program to trash. */
  pendingTrashProgram: PendingTrashProgram | null;
  /**
   * The card waiting in the play area while it is installed (CR 8.5.16a),
   * and where it came from. Written only by `state/install/playArea.ts`.
   */
  cardBeingInstalled?: CardBeingInstalled | null;
  /**
   * A Runner install waiting at step 8.5.16c for the interrupt window of a
   * program it trashes (CR 8.5.16c, 9.2.9). Written only by
   * `state/install/installRunner.ts`; resumed by `actions/installRunner.ts`.
   */
  pausedRunnerInstall?: PausedRunnerInstall | null;
  /** Pending sabotage N — Corp chooses HQ cards (CR §10.12). */
  pendingSabotage: PendingSabotage | null;
  /** Pending effect-IR choice (chooser must resolve). */
  pendingChoice: PendingChoice | null;
  /**
   * Cards set aside by a draw whose checkpoint reaction window is still open
   * (CR 8.4.5a / 10.3.2). They enter hand when that window closes (CR 8.4.5c).
   */
  pendingDrawSetAside?: PausedDraw | null;
  /**
   * Exclusive multi-choice scaled by ice passed this run (Into the Depths).
   * Survives nested pendingChoice (charge / search install) until remaining is 0.
   */
  pendingExclusiveChoices: PendingExclusiveChoices | null;
  /**
   * After `start_run_on_mark` IR: host should start a run on the mark.
   * Cleared when the run begins or when there is no mark.
   */
  pendingStartRunOnMark: { sourceId: string } | null;
  /** Trick Shot-class: start a follow-up run on a chosen server. */
  pendingStartRun: {
    sourceId: string;
    serverId: ServerId;
    bypassFirstEncounterForClicks?: number;
    bonusAccess?: number;
    skipBreach?: boolean;
    onSuccessfulRunEffect?: import("../../effects/ir/effect.js").Effect;
    onRunEndEffect?: import("../../effects/ir/effect.js").Effect;
    /** Hired Help: agenda forfeit already paid for this pending run. */
    hiredHelpAgendaTaxPaid?: boolean;
    /** Cyber Threat: the Corp cannot rez ice during this run. */
    forbidCorpRezIceDuringRun?: boolean;
    /** Dorm Computer: prevent all tags during this run. */
    preventAllTagsThisRun?: boolean;
    rfgFirstNonAgendaAccess?: boolean;
    lastingRfgCopiesOnAccess?: boolean;
    /** Always Have a Backup Plan: ignore additional costs to run; bypass this ice. */
    backupPlanIgnoreAdditionalCosts?: boolean;
    backupPlanBypassIceId?: string;
    /** Tracker: prevent the first subroutine that would resolve this run. */
    preventFirstSubroutine?: boolean;
    /** An Offer You Can't Refuse: the Runner cannot jack out this run. */
    cannotJackOut?: boolean;
  } | null;
  /**
   * What waited in its window when a breach with no run in progress began
   * (Raymond Flint's, CR 9.2.8d): the instructions and the pending abilities
   * that go on once that breach is complete, whatever is asked during it.
   */
  heldUntilBreachEnds?: {
    continuation: PendingEffectContinuation | null;
    abilityIds: string[];
  } | null;
  /**
   * Cataloguer-class: begin a standalone post-run-style breach of this server
   * (not a successful run). Cleared when the breach shell starts.
   */
  pendingStandaloneBreach: {
    sourceId: string;
    serverId: ServerId;
    /** Mind's Eye: exclude server-root cards from this breach. */
    cannotAccessRoot?: boolean;
    /**
     * Breaches asked for before this one began: each takes place when the
     * one before it ends (CR 7.3.8).
     */
    queuedAfter?: Array<{ server: ServerId; cannotAccessRoot?: boolean }>;
  } | null;
  /**
   * An access an ability asked for, outside a breach (Quest Completed,
   * Hangeki, Otoroshi, Detente): it begins once nothing waits for a player
   * (`startPendingAccess`, CR 7.1).
   */
  pendingAccess: PendingAccess | null;
  /**
   * After run-event onPlay choice (e.g. Reprise return-to-HQ): start this run
   * once the choice resolves. Cleared when the run begins.
   */
  pendingRunEventStart: { sourceId: string; serverId: ServerId } | null;
  /**
   * A played event whose trash step waits on a pending choice (CR 8.6.6b).
   * Settled when that choice finishes.
   */
  pendingPlayedEventTrashId: string | null;
  /**
   * A terminal operation whose play ability is still open (CR 9.7.1).
   * The action phase ends when that ability finishes.
   */
  pendingTerminalOperationId: string | null;
  /**
   * An operation with a play cost of X, already in the play area, waiting for
   * the Corp to choose X before that cost is paid (CR 8.6.2a).
   */
  pendingPlayCostXCardId: string | null;
  /**
   * A run event that is still in the play area for the run it started (CR 8.6.5).
   * Trashed when that run is over.
   */
  playedRunEventId: string | null;
  /**
   * Play/ability spent a click but deferred `afterBasicAction` for a pending
   * choice (e.g. Carpe Diem may-run). Cleared when the choice resolves.
   */
  deferAfterBasicAction: boolean;
  /**
   * Agenda awaiting score after `scoreAdditionalCost` resolves (Azef).
   * Cleared when scoring completes or the cost cannot be paid.
   */
  pendingScoreAgendaId: string | null;
  /** Agenda awaiting steal after steal additional costs (Daniela). */
  pendingStealAgendaId: string | null;
  /** Paid for during an access, and waiting for what paying started. */
  pendingPaidAccess?: PaidAccess;
  /**
   * Pending allotted-click delta applied on the Runner's next gain-clicks step
   * (Hypoxia −1). Cleared when applied.
   */
  runnerAllottedClicksDeltaNextTurn: number;
  /** Hypoxia-class pending Corp allotted clicks (Aggressive Trendsetting +1). */
  corpAllottedClicksDeltaNextTurn: number;
  /** The Price of Freedom: Corp cannot advance during their next turn. */
  corpCannotAdvanceCardsNextTurn: boolean;
  /**
   * Saraswati-class: card ids that cannot be scored or rezzed until the next
   * Corp turn begins (survives Runner turn; cleared in beginCorpTurnFlags).
   */
  cannotScoreOrRezUntilNextCorpTurnCardIds: string[];
  /** Turn-scoped flags for conditional abilities. */
  turn: TurnBookkeeping;
  /** Cards removed from the game (Steve Cambridge). */
  removedFromGame: string[];
  /** Cards shown to all players by a reveal (CR 1.21.3). Open to both. */
  reveals?: RevealEvent[];
  revealSeq?: number;
  /** Cards one player looked at (CR 1.21.2). Each entry is for that player only. */
  looks?: LookEvent[];
  lookSeq?: number;
  /**
   * How many times R&D has been shuffled. A shuffle makes the cards in it
   * new objects (CR 1.12.3), so an ability that looked at cards there
   * cannot act on them after one.
   */
  rdShuffles?: number;
  /**
   * This game's secret key for the card refs a seat's view uses
   * (`visibility/seatRefs.ts`). A host sets it once per match from its own
   * secure randomness (`keySeatRefs`), apart from the seed. Like
   * `rngState`, a host must never send it to a seat.
   */
  refKey?: string;
  /**
   * Counts the actions applied (`applyAction`). A card a viewer sees for
   * the moment where it may not track it (a deck, another player's hand,
   * a facedown card in Archives) gets a new ref each action (CR 10.2.2a).
   */
  viewEpoch?: number;
  /**
   * Watch the World Burn lasting titles: accessing a card with one of these
   * printed titles removes it from the game.
   */
  rfgPrintedTitlesOnAccess: string[];
  /** Encore: additional Runner turns to take after this one. */
  pendingExtraRunnerTurns: number;
  /** What the most recently forfeited agenda was worth (Jemison, Sacrifice). */
  lastForfeitedAgendaPoints: number;
  /** Its printed agenda points; 0 for a card that became an agenda (Quarantine System). */
  lastForfeitedPrintedAgendaPoints: number;
  /** Advancement requirement of the most recently forfeited agenda (Success). */
  lastForfeitedAdvancementRequirement: number;
  /** Winner when the game has ended. A draw is neither side. */
  winner: Side | "draw" | null;
  /** Win reason for hosts. */
  winReason:
    | "corp_agenda"
    | "runner_agenda"
    | "flatline"
    | "empty_rd"
    | "corp_alternate"
    | "runner_alternate"
    | "draw"
    | null;
  config: GameConfig;
  /**
   * Position in this game's seeded random stream (see `state/rng.ts`).
   * It predicts every later shuffle and random pick, so a host must never
   * send it to a seat.
   */
  rngState?: number;
  /** Last number handed out per id prefix (see `state/ids.ts`). */
  idSeq?: Record<string, number>;
  /**
   * Ids of the active cards, oldest first by when each became active.
   * Kept by the checkpoint so that uniqueness trashes all but the newest
   * (CR 10.3.1d).
   */
  activeOrder?: string[];
  /**
   * An action whose cost has its payer pick cards. Nothing is paid until
   * the picks are in; the action then resolves with them (CR 1.16.1).
   */
  pendingCost?: PendingCost;
  /** The picks for the cost being paid by the action now resolving. */
  costCardIds?: string[];
  /**
   * The X chosen for an ability whose cost is X credits (Recon Drone:
   * "X[credit], [trash]"), paid with the rest of the cost (CR 1.16.1,
   * 9.1.6a), for the action now resolving.
   */
  costX?: number;
  log: string[];
  /** True when the game (or demo cycle) has finished. */
  done: boolean;
}
