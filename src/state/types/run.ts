/** The run in progress: its phase, the current encounter, and the run's own bookkeeping. */

import type { Effect } from "../../effects/ir/effect.js";
import type { Primitive } from "../../effects/ir/primitive.js";
import type { StartsRunSpec } from "./abilities.js";
import type { ServerId } from "./servers.js";
import type { CardType, Side, ZoneId } from "./shared.js";

/** A choice the breach offers before a candidate is accessed (`state/access/preAccess.ts`). */
export type PreAccessKind =
  "immolation_script" | "archives_interface" | "access_tax" | "heliamphora";

/**
 * The six phases of a run (CR 6.9). Approaching the server (CR 6.9.4g) is a
 * step of the Movement Phase, and the breach (CR 6.9.5b) a step of the
 * Success Phase, not phases of their own (`RunState.breaching`). Only
 * `setRunPhase` in `src/state/run/run.ts` writes it.
 */

export type RunPhase =
  | "initiation"
  | "approach_ice"
  | "encounter_ice"
  | "movement"
  | "success"
  | "run_ends";

interface EncounterState {
  iceId: string;
  /**
   * The encountered ice was uninstalled. The encounter ends once any open
   * paid ability window is completed (CR 6.2.7c, 8.5.10).
   */
  iceUninstalled?: boolean;
  /**
   * An ability moved the Runner to "the outermost position" of a server
   * during this encounter. The current timing step became the Approach Ice
   * or Movement Phase, so the encounter has ended: no further subroutine
   * resolves and the Runner does not pass this ice (CR 6.2.8b).
   */
  endedByMove?: boolean;
  /** Parallel to card.subroutines — true if broken this encounter. */
  broken: boolean[];
  /** Subroutines that resolved this encounter, including replacements (CR 9.8.9). */
  subroutinesResolved?: number;
  /**
   * Indexes marked in `broken` that the Runner did not break: they resolved,
   * were prevented from resolving, or were skipped. Read through
   * `encounterFullyBrokenByRunner` (`turnAndActions/break.ts`).
   */
  notBrokenByRunner?: number[];
  /**
   * The card whose ability broke each subroutine the Runner broke, by
   * subroutine index (`markSubroutineBroken`). Read only to find the object
   * that fully broke the ice (CR 6.5.7b).
   */
  brokenBySource?: Record<number, string>;
  /**
   * Set the first time the Runner fully breaks the ice (CR 6.5.7a): the one
   * card whose abilities broke every subroutine, or null when no single card
   * did (CR 6.5.7b). It stays once set (CR 6.5.7d). Read through
   * `encounterFullyBrokenBy` (`turnAndActions/break.ts`).
   */
  fullyBrokenBySource?: string | null;
  /**
   * This encounter resumed after a forced encounter it caused (Konjin). A
   * move during the forced encounter changed the run's position, not this
   * encounter (CR 6.5.9a, 6.5.9d), so its ice need not be in that position.
   */
  resumedAfterForcedEncounter?: boolean;
  /** The encounter's end was noted (`noteEncounterEnds`, CR 6.9.3e). */
  endNoted?: boolean;
  /** Breaker ids that broke a subroutine this encounter (Crypsis). */
  breakersThatBrokeThisEncounter?: string[];
  /**
   * After paying for a multi-break ability, remaining free breaks for that
   * breaker this encounter (Buzzsaw / Cleaver).
   */
  freeBreaksRemaining?: { breakerId: string; remaining: number };
  /**
   * Printed subroutines broken this encounter by a breaker the ice exempts
   * from its cap (Hammer: killers), which the cap does not count.
   */
  exemptPrintedBreaks?: number;
  /** Inazuma: the Runner cannot break any subroutine this encounter. */
  forbidRunnerBreakThisEncounter?: boolean;
  /**
   * Anvil: the Runner cannot break this ice's printed subroutines for the
   * remainder of this encounter. Lives on the encounter so it ends with it
   * (CR 9.10.1).
   */
  forbidRunnerBreakPrintedThisEncounter?: boolean;
  /**
   * Banner: subroutines cannot end the run for the remainder of this encounter.
   */
  forbidEndTheRunThisEncounter?: boolean;
  /**
   * Virtual Service Agent: a decoder broke a printed sub this encounter.
   */
  brokePrintedSubWithDecoder?: boolean;
  /**
   * Flux Capacitor instance ids that already offered may-charge for the first
   * break this encounter.
   */
  firstBreakChargeFiredIds?: string[];
  /** When-encountered interrupt: onEncounter not yet fired. */
  onEncounterPending?: boolean;
  /** AirbladeX: skip onEncounter on this ice. */
  onEncounterPrevented?: boolean;
  /** Sorocaban Blade: installed Runner cards trashed by this ice this encounter. */
  installedRunnerTrashesThisEncounter?: number;
  /** Tsakhia "Bankhar" Gantulga: this is the turn's first encounter with ice on the chosen server. */
  gantulgaReplaces?: boolean;
  /**
   * Stick and Poke: synthetic subroutine was prepended for this encounter and
   * must be removed when the encounter ends.
   */
  stickAndPokeSynthetic?: boolean;
  /** Sensei: this encounter has a synthetic ETR sub appended after printed. */
  senseiEtrSynthetic?: boolean;
  /** True once every printed (+synthetic) sub was broken by the Runner. */
  fullyBrokenByRunner?: boolean;
  /** True once "whenever the Runner fully breaks a piece of ice protecting this server" was met: once per encounter (CR 6.5.7d). */
  protectingIceFullBreakMet?: boolean;
  /** Ids whose onHostFullyBrokenThisEncounter already fired this encounter. */
  hostFullyBrokenFiredIds?: string[];
  /**
   * Engram Flush: Corp-chosen card type for reveal-grip trash this encounter
   * (typically a Runner type: event / hardware / program / resource).
   */
  chosenCardType?: CardType;
  /**
   * Pelangi: ice subtypes granted for the remainder of this encounter.
   */
  grantedSubtypes?: string[];
  /**
   * Şifr-class: ice strength is lowered to this value for the remainder of
   * the encounter (CR 9.12.1a set layer). Only lowers; never raises. Cleared
   * when the encounter ends with this object.
   */
  strengthLoweredTo?: number;
}

/**
 * An access an ability asked for, waiting to begin (CR 7.1): it is not a
 * breach (CR 6.7.4b). `src/state/access/accessOutsideBreach.ts` starts it.
 */
export interface PendingAccess {
  /** The ability's card (Quest Completed, Otoroshi, Detente). */
  sourceId: string;
  cardId: string;
  /**
   * Pinhole Threading: "if that card is an agenda, you cannot steal or
   * trash it during this access" (CR 1.2.2).
   */
  cannotStealOrTrashAgenda?: boolean;
  /**
   * What the ability does once the access is complete, with `sourceId` as
   * its source: Khusyuk's and Deep Dive's "the Corp shuffles the set-aside
   * cards into R&D", Deep Dive's second access.
   */
  then?: Effect;
  /**
   * The access replaces the run's breach (Pinhole Threading, Khusyuk, Top
   * Hat, Information Sifting): it happens when the breach would begin, in
   * step 6.9.5b, not while the "if successful" ability resolves (CR 6.7.4b,
   * 6.7.4c).
   */
  replacesBreach?: boolean;
}

/** The access in progress outside a breach: where the game goes on from once it is complete. */
export interface AccessOutsideBreach {
  sourceId: string;
  /** The step the run was at, which it goes on from; null with no run. */
  resumeTimingKey: string | null;
  /** The encounter the access interrupted (Otoroshi), restored after it. */
  encounter?: EncounterState | null;
  /**
   * The run's "cannot steal or trash agendas" before this access set it for
   * "this access" (Pinhole Threading), restored after it.
   */
  priorCannotStealOrTrashAgendas?: boolean;
  /** Whether the breach in progress had stolen or trashed before this access (Aumakua). */
  priorBreachStoleOrTrashed?: boolean;
  /** How many access notes (`accessedCardZones`) there were when the access began. */
  accessNotesBefore?: number;
  then?: Effect;
}

/**
 * A place in the run that names a card as the object it was before it moved
 * (CR 1.12.1), written by `visibility/runCardNames.ts`.
 */
export interface EarlierObjectName {
  /** Where in the run: `passedIceIds[]`, `encounter.iceId`. */
  place: string;
  cardId: string;
  /** How many of the names there are of the earlier object: the first ones. */
  count: number;
  /** How many of them each viewer has lost track of (CR 10.2.2a). */
  lost: Partial<Record<Side | "spectator", number>>;
}

export interface RunState {
  /**
   * The names in this run of cards that have since become new objects
   * (CR 1.12.1), for the seat views. Never sent to a seat.
   */
  earlierObjectNames?: EarlierObjectName[];
  attackedServerId: ServerId;
  phase: RunPhase;
  /** Ice index being approached/encountered, or null when past ice. */
  position: number | null;
  /**
   * The ice in the Runner's position was uninstalled. The position exists
   * until the Runner moves (CR 6.2.4); `position` is the index the next ice
   * inward now has.
   */
  positionVacated?: boolean;
  /**
   * The approached ice was uninstalled. The approach ends once any open
   * paid ability window is completed (CR 6.2.7a, 8.5.10).
   */
  approachedIceUninstalled?: boolean;
  /**
   * Times net damage has become imminent this run, including damage that
   * an interrupt then prevents (CR 9.9.5a).
   */
  netDamageWould?: number;
  successful: boolean | null;
  /**
   * The Success Phase step has resolved for this run (CR 6.9.5a). A psi
   * game or trace started there brings the walk back to the step when it
   * finishes; the step then has nothing left to resolve.
   */
  successPhaseResolved?: boolean;
  /**
   * The attacked remote ceased to exist during an open paid ability window.
   * The run ends when that window closes (CR 4.6.8e).
   */
  endAfterPaidAbilityWindow?: boolean;
  /** Bandwidth: tags given that remove on successful run. */
  bandwidthTagsToRemoveOnSuccess?: number;
  /** Whether this run is the first successful one on its server this turn (Alice). */
  firstSuccessOnServerThisTurn?: boolean;
  /** Transport Monopoly-class: this run cannot be declared successful. */
  cannotDeclareSuccessful?: boolean;
  accessedCardIds: string[];
  /**
   * The zone each card in `accessedCardIds` was in when its access began.
   * A card accessed in HQ or R&D stays the same object, and so visible to
   * the Runner for the rest of the breach, only while it stays there
   * (CR 1.12.1, 7.3.1a). A list, never keyed by card id, so a seat view can
   * hide an id it may not hold (CR 10.2.2a). Reset with `accessedCardIds`.
   */
  accessedCardZones?: {
    cardId: string;
    zone: ZoneId;
    /** The card's object number then: a later object is not the one accessed (CR 1.12.1). */
    objectNumber?: number;
    /**
     * Written when the Corp installs a card the Runner accessed in HQ, which
     * the Runner can still follow (CR 7.3.1a); not where an access began.
     */
    followed?: boolean;
    /**
     * An access outside a breach (Otoroshi, Pinhole Threading): the card is
     * not one the Runner accessed during a breach, so it is neither visible
     * for the rest of one (CR 7.3.1a) nor already accessed in one (CR 7.3.1).
     */
    outsideBreach?: boolean;
  }[];
  /** Aumakua: true if Runner stole or trashed an accessed card this breach. */
  breachStoleOrTrashed?: boolean;
  /**
   * Cards still available to access during breach. During a breach of HQ it
   * may also hold `HQ_RANDOM_CANDIDATE`, which is not a card id: it stands
   * for the cards in the Corp's hand, one of which is drawn when the Runner
   * takes it (CR 7.3.4a).
   */
  accessCandidates: string[];
  /**
   * The zone each current candidate was in when the breach noted it, as a
   * list: a card id is only ever a value here, never a key, so a seat view
   * that hides hidden cards' ids hides these too (CR 10.2.2a). A
   * candidate whose zone changes ceases to be one (CR 7.4.5). Written only in
   * `src/state/access/candidateZones.ts`, and reset as each breach begins
   * (`beginBreachAccess`).
   */
  accessCandidateZones?: { cardId: string; zone: ZoneId }[];
  /**
   * Cards that entered the breached server's root since the previous
   * checkpoint (CR 10.3.1j). Filled from the zone diff at 10.3.1a; also
   * holds entries when the Runner's declaration waits on an open choice.
   */
  cardsEnteredRootSinceCheckpoint?: string[];
  /** Remaining root entries the Runner has not declared yet (CR 10.3.1j). */
  pendingRootEntryIds?: string[];
  /** How many more cards the Runner may access this breach (centrals). */
  randomAccessLimit: number | null;
  /**
   * The breach is a breach of HQ or R&D whose `randomAccessLimit` counts
   * only the candidates chosen from the Corp's hand or deck, not root
   * upgrades (CR 7.3.5). Set by `beginBreachAccess`; other breaches, and
   * breaches whose candidates an effect preset, count every chosen candidate.
   */
  randomAccessLimitZoneOnly?: boolean;
  encounter: EncounterState | null;
  /**
   * Subroutines waiting for the Corp to choose each one's position among
   * the ones the ice already has (CR 9.8.2c).
   */
  pendingSubroutineInserts?: Array<{
    id: string;
    text: string;
    effect: Effect;
  }>;
  /**
   * The run event only allows these servers. "If successful" does not
   * trigger after the run moves off that set (CR 6.7.4a).
   */
  successTiedToServers?: StartsRunSpec["servers"];
  /** Set when a subroutine ends the run. */
  endedTheRun: boolean;
  /**
   * This encounter was forced while no run was in progress (Detente / Ganked!).
   * Ending the run ends the encounter only (CR 6.1.4b).
   */
  encounterOutsideRun?: boolean;
  /**
   * The encounter-end replacement moved the Runner instead of passing
   * this ice (CR 6.1.3e). Pass triggers do not fire.
   */
  passReplacedByEncounterEnd?: boolean;
  /**
   * An ability moved the Runner to the outermost ice of a server during the
   * Encounter Ice or Movement Phase: the Movement Phase goes to the Approach
   * Ice Phase for that ice instead of moving inward (CR 6.2.8b).
   */
  approachAfterMove?: boolean;
  /**
   * While completing other open priority windows at Run Ends (CR 6.8.2c),
   * pending abilities resolve normally but new timing structures (e.g.
   * Formicary encounter) cannot be initiated.
   */
  forbidNewTimingStructures?: boolean;
  /** Runner cannot jack out for the remainder of this run (cannot effects). */
  cannotJackOut: boolean;
  /**
   * True once the Runner has spent [click] to break a subroutine on a
   * bioroid this run (Zed 1.0 subroutine gate).
   */
  lostClickToBreakThisRun?: boolean;
  /**
   * Icebreakers that gained System Seizure's run-duration rewrite for the
   * remainder of this run (CR 9.9.9).
   */
  strengthDurationRunInsteadBreakerIds?: string[];
  /**
   * Armored Servers: cards from the grip the Runner must trash as an
   * additional cost to jack out, one per use, for the rest of the run
   * (CR 1.16.10).
   */
  jackOutCostTrashGrip?: number;
  /**
   * Mind Game: installed cards the Runner must add to the bottom of the
   * stack as an additional cost to jack out, one per subroutine, for the
   * rest of the run (CR 1.16.10).
   */
  jackOutCostStackBottom?: number;
  /** Holmegaard: cannot access or breach remainder of run. */
  holmegaardForbidAccessBreach?: boolean;
  /** Down the White Nile — RNG Key named number for next access this run. */
  dtwnRngKeyNamedNumber?: number;
  dtwnRngKeySourceId?: string;
  dtwnRngKeyPendingReveal?: boolean;
  /** Ice ids that gained a Thunderbolt synthetic subroutine this run. */
  thunderboltGrantedIceIds?: string[];
  /** Howler: card id to trash at run end (set when its subroutine fires). */
  howlerId?: string;
  /** Howler: ice id it installed+rezzed, to derez at run end. */
  howlerInstalledIceId?: string;
  /**
   * Peeping Tom: ice instance ids that gained run-scoped ETR-unless-tag
   * subroutines; restore baseSubroutines at run end.
   */
  peepingTomIceIds?: string[];
  /**
   * Loki: ice that gained another ice's subtypes and subroutines "for the
   * remainder of this run"; its printed ones are restored at run end
   * (CR 9.10.1).
   */
  lokiIceIds?: string[];
  /** Card currently being accessed (awaiting steal/trash/no-action). */
  accessingCardId: string | null;
  /**
   * The card whose access just ended because it went somewhere without being
   * stolen or trashed, not accessed in Archives (`accessEnded.ts`); read and
   * cleared as the access completes (CR 7.1.7, 7.2.4).
   */
  accessLeftCardId?: string;
  /** Vikram 1.0: Runner cannot use programs for the remainder of this run. */
  kgCannotUsePrograms?: boolean;
  /** Interrupt 0: additional ¢ to use icebreaker break abilities this run. */
  kgIcebreakerBreakAdditionalCost?: number;
  /** Panchatantra: bonus subtypes granted to ice this run. */
  kgEncounterBonusSubtypes?: Record<string, string[]>;
  /** Mongoose: breaker ids already used to break on an ice this run. */
  kgBreakerUsedOnIceIds?: Record<string, string>;
  /** EMP Device: max ice rez count this run. */
  bfMaxIceRezThisRun?: number;
  /** EMP Device: ice rezzed so far this run under the limit. */
  bfIceRezzedThisRun?: number;
  /** Extra central accesses granted for this breach (Jailbreak / Docklands). */
  bonusAccess?: number;
  /**
   * The part of `bonusAccess` the run's source grants "if successful"
   * (Jailbreak, The Maker's Eye): lost when the run reaches the Success
   * Phase but cannot be declared successful (CR 6.7.4, 6.9.5b).
   */
  bonusAccessIfSuccessful?: number;
  /**
   * The run's `bonusAccess`, set aside while a breach other than the run's
   * own takes place (Kitsune's breach of HQ during a run on R&D). It is for
   * the breach of the attacked server (CR 6.9.5b, 7.3.5b), and comes back
   * when the run goes on.
   */
  bonusAccessBeforeOtherBreach?: number;
  /**
   * The access procedure under way is not a breach: Counter Surveillance's
   * accesses "instead of breaching" (CR 7.1.10). Set as each begins, and
   * cleared as it completes.
   */
  accessesInsteadOfBreach?: boolean;
  /**
   * The access an ability granted outside a breach that is in progress
   * (Otoroshi, Pinhole Threading, Quest Completed; CR 7.1, 6.7.4b).
   */
  accessOutsideBreach?: AccessOutsideBreach;
  /** Times the Runner accessed a card during this run (Zahya Sadeghi). */
  accessCount?: number;
  /** Times the Runner accessed a card in R&D during this run (Psych Mike). */
  rdAccessCount?: number;
  /** The Runner spent credits from a stealth card this run (Net Mercur). */
  stealthCreditsSpent?: boolean;
  /** Beta Build: program installed by the event for return-on-end. */
  betaBuildTrackedInstallId?: string;
  /** Perfect Recall: titles Runner cannot steal/trash this run. */
  forbidStealTrashTitles?: string[];
  /**
   * After this run ends, begin a standalone breach of this server
   * (Virtuoso non-HQ mark). Cleared when the post-run breach shell starts.
   */
  breachWhenRunEnds?: ServerId;
  /**
   * True when `run` is not a run: a shell that holds a breach with no run in
   * progress (`newBreachShell`, CR 7.3.1) or an access an ability grants
   * with no run in progress (`newAccessShell`, CR 7.1).
   */
  isPostRunBreach?: boolean;
  /** Mind's Eye: exclude cards in the attacked server root during breach. */
  cannotAccessRoot?: boolean;
  /**
   * Shiro-class: after the Corp declines to pay, breach this server mid-
   * encounter (nested), then resume the ice encounter.
   */
  pendingNestedBreach?: {
    server: ServerId;
    cannotAccessRoot?: boolean;
    /** The ice whose encounter resumes after the breach (Shiro, Kitsune). */
    resumeIceId?: string;
    /** Kitsune: the first card accessed must be this one. */
    firstAccessCardId?: string;
    /** Kitsune: "when the breach ends, trash this ice". */
    trashIceAtBreachEnd?: string;
  };
  /**
   * A breach an ability started outside an encounter (Hades Shard, Raymond
   * Flint) returns the run to this timing step when it completes (CR 7.3.1).
   */
  resumeTimingKeyAfterBreach?: string;
  /** True while a mid-encounter nested breach (Shiro-class) is in progress. */
  nestedBreachFromEncounter?: boolean;
  /** Attacked server to restore after a nested mid-encounter breach. */
  attackedServerIdBeforeNestedBreach?: ServerId;
  /**
   * Divide and Conquer-class: after the current breach completes, breach these
   * servers in order (optionally excluding root cards).
   */
  queuedBreachesAfterCurrent?: Array<{
    server: ServerId;
    cannotAccessRoot?: boolean;
    /** Kitsune: the first card accessed must be this one. */
    firstAccessCardId?: string;
    /** Kitsune: "when the breach ends, trash this ice". */
    trashIceAtBreachEnd?: string;
  }>;
  /**
   * Kitsune: during this breach of HQ "the first card they access must be
   * the chosen card": the first card drawn from HQ is this one, if it is
   * still there (CR 1.2.1, 7.3.4a).
   */
  firstHqAccessCardId?: string;
  /** Breaker ids that broke a subroutine this run (Mayfly). */
  breakersThatBroke?: string[];
  /**
   * Installed programs whose paid ability the Runner used during this run,
   * pumps included (Cold Read; CR 9.1.6: using an ability uses its source).
   */
  programsUsedThisRun?: string[];
  /**
   * Mass-Driver fully broke a piece of ice: the first N subroutines of the
   * next encounter this run do not resolve. Lives on the run, so it ends
   * with it (CR 9.10.1).
   */
  massDriverSkipSubsNextEncounter?: number;
  /** True once the Runner has begun breach of the attacked server this run. */
  breached?: boolean;
  /**
   * A breach is under way: the Success Phase's breach step (CR 6.9.5b), a
   * breach an ability starts inside an encounter (Shiro), or a breach after
   * the run (CR 7.3.1). Set by `beginBreach` and cleared by `completeBreach`
   * (`src/state/run/run.ts`); the run's phase does not change for it.
   */
  breaching?: boolean;
  /** The run was declared unsuccessful (CR 6.9.6c, 6.8.4). */
  declaredUnsuccessful?: boolean;
  /**
   * Letheia-class: card instance ids whose `onApproachServerOncePerRun`
   * trigger already fired this run.
   */
  approachServerTriggersFiredIds?: string[];
  /** Wake Implant: waiting on may-spend-power choice before building RD access. */
  wakeImplantPending?: boolean;
  /** Wake Implant: choice already resolved this breach. */
  wakeImplantResolved?: boolean;
  /** Mercury: waiting on may-bonus-access choice before building HQ/R&D access. */
  mercuryBreachPending?: boolean;
  /** Medium: resume beginBreachAccess after virus bonus-access choice. */
  mediumBreachPending?: boolean;
  /**
   * Midori-class: card instance ids whose `onApproachIceOncePerRun`
   * trigger already fired this run.
   */
  approachIceTriggersFiredIds?: string[];
  /** Cupellation: waiting on HQ-breach hosted-Corp bonus choice. */
  cupellationBreachPending?: boolean;
  /** Cupellation: already offered HQ-breach bonus this breach. */
  cupellationBreachResolved?: boolean;
  /** Akiko-class: waiting on onBreachRd psi/choice before building R&D access. */
  onBreachRdPending?: boolean;
  /** Akiko-class: onBreachRd already fired this breach. */
  onBreachRdResolved?: boolean;
  /** Pretty Mary: already offered may-bonus this breach. */
  prettyMaryBreachResolved?: boolean;
  /** The Twinning's bonus access was offered this breach. */
  twinningBreachResolved?: boolean;
  /** Mercury's bonus access was offered this breach. */
  mercuryBreachOffered?: boolean;
  /** Additional ice rez cost during this run (Tread Lightly). */
  iceRezCostIncrease?: number;
  /** Running Interference: pay additional rez equal to the current rez cost (CR 1.16.2a). */
  iceRezAdditionalCostEqualsRezCost?: boolean;
  /** Bribery: first approached unrezzed ice +X rez (X = bribery play cost). */
  briberyFirstIceAdditionalRezEqualsX?: boolean;
  /** Bribery: additional rez cost remaining for first unrezzed ice this run. */
  firstApproachedIceAdditionalRezCost?: number;
  /** Bribery: first-ice additional rez already applied/consumed. */
  briberyFirstIceRezConsumed?: boolean;
  /** Spendable credits from a run event (Overclock). */
  eventCredits?: number;
  /** Agendas stolen during this run (Amaze). */
  agendasStolenThisRun?: number;
  /**
   * SYNC BRE: reduce cards accessed on each breach by this many for the
   * remainder of the run.
   */
  breachAccessReduction?: number;
  /**
   * Counter Surveillance: "access that many cards in and/or in the root of
   * the attacked server" — a fixed total the breach's procedure reads
   * instead of its own limits; the server is not breached (CR 7.1.10).
   */
  accessTotal?: number;
  /**
   * Accesses left of the breach's total, root cards included, when it has
   * one: Counter Surveillance's `accessTotal`, or a breach of HQ or R&D
   * under SYNC BRE. No seat is shown SYNC BRE's: it counts cards in HQ or R&D
   * the Runner has yet to access, so it can tell which card left (CR 10.2.2a).
   */
  accessTotalLeft?: number;
  /**
   * Under SYNC BRE: how many of `accessTotalLeft` were counted for cards in
   * the Corp's hand or deck, so a card that enters there can add one.
   */
  reducedZoneAccessesLeft?: number;
  /** Signal Jamming: cards cannot be installed until the run ends. */
  forbidInstallsUntilRunEnd?: boolean;
  /** The Turning Wheel: named central for +1 access this run. */
  tlmTurningWheelBonusServer?: "hq" | "rd";
  /** The Noble Path / similar: prevent all Runner damage this run. */
  preventAllDamageThisRun?: boolean;
  /** Dorm Computer: prevent all tags the Runner would take during this run. */
  preventAllTagsThisRun?: boolean;
  /**
   * The Runner would have taken tags during this run at least once
   * (Jesminder Sareen's "the first time each run", CR 9.9.5a).
   */
  runnerWouldTakeTagsThisRun?: boolean;
  /**
   * Dedicated Neural Net won its psi game: whenever the Runner chooses to
   * access a card from the Corp's hand this run, the Corp chooses which
   * (CR 7.3.4b).
   */
  corpChoosesHqAccess?: boolean;
  /** The card the Corp chose for the Runner's HQ access, until it is taken. */
  corpChosenHqCardId?: string;
  /** Ansel: Runner cannot steal or trash Corp cards this run. */
  cannotStealOrTrash?: boolean;
  /** Pinhole Threading: an accessed agenda cannot be stolen or trashed this run. */
  cannotStealOrTrashAgendas?: boolean;
  /** The Future Perfect: the card being accessed cannot be stolen during this access. */
  stealForbiddenAccessCardId?: string;
  /**
   * When true, `beginBreachAccess` keeps existing `accessCandidates` /
   * `randomAccessLimit` (Pinhole replace-breach preset).
   */
  accessCandidatesPreset?: boolean;
  kitsuneIceToTrashAtBreachEnd?: string;
  bannedProgramInstanceIds?: string[];
  /** Card id that started this run (event/ability); used for on-success effects. */
  runSourceId?: string;
  /**
   * Conduit: "If successful, access X additional cards when you breach
   * R&D. X is equal to the number of hosted virus counters." X is read
   * when the breach begins (CR 7.3.5b).
   */
  bonusAccessFromSourceVirus?: boolean;
  /** Effect to fire when this run succeeds (from run event / ability). */
  onSuccessfulRunEffect?: Effect;
  /**
   * Place this many power counters on runSource whenever a subroutine
   * resolves (Raindrops Cut Stone).
   */
  addPowerCounterOnSubroutineResolve?: number;
  /** Effect to fire when this run ends (from run event); source = runSourceId. */
  onRunEndEffect?: Effect;
  /** Persistent run-end tag effects (Amaze), survive trash during the run. */
  persistentTagsIfAgendaStolen?: number;
  /** Card that created the persisted run-end instance (CR 9.12.5d). */
  persistentAmazeSourceId?: string;
  /** Compile (win): program installed ignoring costs this run. */
  winCompileInstalledProgramId?: string;
  /** Run-end delayed abilities were ordered by the player (CR 9.1.4). */
  delayedRunEndOrderResolved?: boolean;
  /** Re-enter run.ends after that order, skipping the head of the step. */
  resumeAfterDelayedOrder?: boolean;
  /** Option chosen for the run-end order, applied after the choice is logged. */
  delayedRunEndChoice?: string;
  /** Zone of each delayed ability's source when it became pending. */
  delayedRunEndSourceZone?: Record<string, string>;
  /** After a sub offers jack-out, Runner must choose jack_out or continue. */
  pendingJackOutOffer?: boolean;
  /** Feint: bypass the next N ice encounters. */
  bypassEncountersRemaining?: number;
  /** Inazuma: next encounter cannot break subroutines on encountered ice. */
  inazumaLockNextEncounter?: boolean;
  /**
   * Inazuma second sub: clear `cannotJackOut` when the next ice encounter
   * begins (printed: cannot jack out until after that encounter begins).
   */
  clearCannotJackOutOnNextEncounterBegin?: boolean;
  /** Inside Job: bypass the first ice encounter. */
  bypassFirstEncounter?: boolean;
  /** Recon: may jack out at first ice encounter. */
  mayJackOutOnFirstIceEncounter?: boolean;
  reconJackOutOffered?: boolean;
  /** Compile: the first encounter of this run already offered the install. */
  compileFirstEncounterFired?: boolean;
  /**
   * Scrubbed: the first piece of ice encountered this turn, when that
   * encounter is in this run ("for the remainder of the run").
   */
  firstEncounteredIceId?: string;
  /** Eater broke a subroutine: no card can be accessed this run. */
  cannotAccessCardsThisRun?: boolean;
  /**
   * Hudson 1.0: "The Runner cannot access more than 1 card during this
   * run." The fewest any such ability allows (CR 1.2.2).
   */
  accessCapThisRun?: number;
  /**
   * The objects the Runner has accessed during this run, each once (CR 7.4.2b
   * counts cards, not accesses).
   */
  accessedObjectsThisRun?: Array<{ cardId: string; objectNumber: number }>;
  /**
   * Checkpoint: meat damage to do when this run becomes successful, a
   * delayed ability created by the subroutine (CR 9.6.13c).
   */
  delayedMeatDamageOnSuccess?: Array<{ sourceId: string; amount: number }>;
  /** How many additional costs of this jack out are paid (CR 1.16.10b). */
  jackOutCostsPaid?: number;
  /** Spear Phishing: bypass the innermost ice protecting the attacked server. */
  bypassInnermostEncounter?: boolean;
  /** Ice instance ids rezzed during this run (Run Amok). */
  iceRezzedThisRunIds?: string[];
  /** Helheim Servers: +strength on ice protecting serverId until end of run. */
  helheimServerStrengthBonus?: Partial<Record<ServerId, number>>;
  /** Lean and Mean: icebreaker strength bonus if programs ≤ max at run start. */
  /**
   * Lean and Mean: every icebreaker has +N strength during this run, one
   * installed after the run began included (CR 9.10.1, 1.2.1).
   */
  allIcebreakersStrengthBonus?: { createdBy: string; amount: number };
  icebreakerStrengthBonusIfInstalledProgramsLte?: {
    programsMax: number;
    bonus: number;
  };
  onEncounterMayInstallProgramFromGripIgnoringCosts?: boolean;
  trashProgramsInstalledThisWayOnRunEnd?: boolean;
  /** Diana's Hunt: program ids installed ignoring costs this run. */
  dianaInstalledProgramIds?: string[];
  /** Ice ids bypassed this run. */
  bypassedIceIds?: string[];
  /**
   * Ice instance ids passed this run (order preserved; same ice may appear
   * more than once). Used by Into the Depths–class exclusive choices.
   * Only counted when ice is still in the position at pass (CR pass ice;
   * NSG Into the Depths ruling on uninstall-during-encounter).
   */
  passedIceIds?: string[];
  /**
   * CR 6.9.4a: the Runner passed a piece of ice with no position more
   * inward. Conditions for passing all ice protecting the server are met
   * only then; a run on a server with no ice never meets them.
   */
  passedAllIce?: boolean;
  /** The Gauntlet: ice protecting HQ fully broken this run. */
  inFullyBrokenHqProtectingIceIds?: string[];
  /** Most recent unrezzed ice id passed (False Echo-class). */
  lastPassedUnrezzedIceId?: string;
  /** Copycat: last rezzed ice passed this run. */
  lastPassedRezzedIceId?: string;
  /** Sneakdoor: redirect success to this server. */
  redirectSuccessTo?: "hq" | "rd" | "archives";
  /** Omar Keung: Runner chooses HQ or R&D when run would succeed. */
  redirectSuccessChooseHqOrRd?: boolean;
  /** Maintenance Access: after Archives ice, approach HQ instead. */
  redirectApproachArchivesToHq?: boolean;
  archivesApproachRedirectUsed?: boolean;
  /**
   * Baker: after Archives ice, may pay this many stealth credits to approach
   * HQ or R&D instead.
   */
  mayRedirectApproachArchivesToHqOrRdPayingStealthCredits?: number;
  /** Aircheck: cannot spend or lose credits from the credit pool this run. */
  blockCreditPoolSpendAndLose?: boolean;
  /** Shred: first ETR prevention already consumed this run. */
  shredPreventFirstEndTheRun?: boolean;
  shredFirstEndTheRunUsed?: boolean;
  /** Once-per-run paid abilities used this run (`cardId:abilityId`). */
  usedAbilitiesThisRun?: string[];
  /** Once-per-encounter paid abilities used this encounter. */
  usedAbilitiesThisEncounter?: string[];
  /**
   * Attini-class: Runner cannot spend credits while a subroutine is
   * resolving (includes nested pendingChoice from that sub).
   */
  runnerCannotSpendCredits?: boolean;
  /** RSVP: Runner cannot spend credits for remainder of this run. */
  runnerCannotSpendCreditsForRun?: boolean;
  /** Blackmail: Corp cannot rez ice during this run. */
  forbidCorpRezIceDuringRun?: boolean;
  /**
   * Clicks gained by the Runner during this run (Pichação).
   * Incremented by `gain_clicks` while a run is active.
   */
  clicksGainedThisRun?: number;
  /** Ryō Phoenix: a subroutine resolved during this run. */
  subroutineResolvedThisRun?: boolean;
  /**
   * S-Dobrado: at the second ice encounter, Runner may spend [click] to bypass.
   */
  bypassSecondEncounterForClick?: boolean;
  /**
   * Alarm Clock: at the first ice encounter, Runner may spend this many
   * clicks to bypass.
   */
  bypassFirstEncounterForClicks?: number;
  /** Ice encounters begun this run (S-Dobrado second-encounter gate). */
  iceEncounteredCount?: number;
  /** Baklan: onFirstEncounterEachRun already noted this run. */
  onFirstEncounterEachRunFired?: boolean;
  /**
   * Baklan: first encounter this run met since previous checkpoint; marked
   * pending at the next 10.3.1a (phase 3).
   */
  firstEncounterEachRunMetPending?: boolean;
  /** Ice derezzed by Window of Opportunity at run begin. */
  eventDerezzedIceId?: string;
  mayRezEventDerezzedIceOnRunEndIgnoreCosts?: boolean;
  /** Window: pending derez choice when run begins. */
  derezProtectingIceOnRunBegin?: boolean;
  /** Ice rezzed during the approach to the current encounter (Nasir). */
  iceRezzedDuringApproachId?: string;
  /** Sisyphus: ice id awaiting Corp reencounter choice. */
  pendingReencounterIceId?: string;
  /** Sisyphus / Formicary / Ganked!: ice id to reencounter after choice. */
  reencounterIceId?: string;
  /**
   * Ganked!-class: after a mid-access forced encounter resolves, resume the
   * suspended access-a-card walk instead of jacking out / approaching server.
   */
  resumeAccessAfterReencounter?: boolean;
  /**
   * Konjin-class: after a nested forced encounter ends, resume the encounter
   * with this ice (if still rezzed) without re-firing onEncounter.
   */
  resumeEncounterIceId?: string;
  /** Stashed encounter state for `resumeEncounterIceId` (Konjin). */
  suspendedEncounter?: EncounterState;
  /**
   * Force the next encounter to use this ice id (may protect another server).
   * Consumed when the encounter begins.
   */
  forceEncounterIceId?: string;
  /**
   * The phase a forced encounter returns to (CR 6.5.9a: "return to the
   * effect that caused the encounter"): the Success Phase, for an encounter
   * forced during the breach (Ganked!, Archangel). Set by `approachIce`,
   * restored by the Movement Phase step that follows the encounter.
   */
  forcedEncounterReturnPhase?: RunPhase;
  /** Skip onEncounter once when resuming a suspended parent encounter. */
  skipOnEncounterOnce?: boolean;
  /**
   * Awakening Center: upgrade ids whose "pass all ice protecting this
   * server" trigger has already fired this run (fires once per run, even
   * though the run re-approaches the server after a forced encounter ends).
   */
  awakeningCenterTriggeredIds?: string[];
  /**
   * Awakening Center: hosted ice ids rezzed and force-encountered this run;
   * trashed (not just derezzed) when the run ends.
   */
  awakeningCenterHostedIceIds?: string[];
  /**
   * Boomerang-class delayed conditional titles: on successful run end, may
   * shuffle one heap card with each title into the stack (CR 9.10 lingering).
   */
  mayShuffleTitlesFromHeapOnSuccessfulRunEnd?: string[];
  /** Skip breach after success (Retrieval Run / Security Testing). */
  skipBreach?: boolean;
  /**
   * `skipBreach` was set when the run began, by the run event's own
   * "instead of breaching" (Pinhole Threading, Embezzle). That replacement
   * has not applied yet, so others may still be ordered before it
   * (CR 9.9.11).
   */
  skipBreachFromRunStart?: boolean;
  /** Security Testing is waiting to be ordered with another breach replacement (CR 9.9.11a). */
  deferBreachReplacement?: boolean;
  /**
   * An "if successful, instead of breaching" choice (Account Siphon) whose
   * ability resolved in the success window: the Runner decides at the time
   * the breach would begin (CR 6.7.4c). The id of the card whose ability
   * offers it.
   */
  breachInsteadDecisionFrom?: string;
  /** The "instead of breaching" effect to resolve then (CR 6.7.4c). */
  breachInsteadDecisionAction?: Primitive;
  /** The breach would begin now: the decision above is made (CR 6.7.4c). */
  breachInsteadDecidingNow?: boolean;
  /** Immolation Script: once this run may trash rezzed copy instead of accessing Archives ice. */
  immolationScriptAccessReplace?: boolean;
  /** The pre-access choice open now, for the card the Runner chose (`state/access/preAccess.ts`). */
  preAccessChoice?: { kind: PreAccessKind; cardId: string; sourceId: string };
  /** The pre-access choices already made for this access of `cardId`: each is offered once per access. */
  preAccessPassed?: { cardId: string; kinds: PreAccessKind[] };
  /** "Use this ability only once each time you breach Archives": Archives Interface, Heliamphora. */
  preAccessUsedThisBreach?: PreAccessKind[];
  accessFromBottomOfRd?: boolean;
  trashFirstFullyBrokenSubtype?: string;
  trashFirstFullyBrokenSubtypeUsed?: boolean;
  /** Demolition Run-class: access → trash for 0¢ during this run. */
  accessTrashFree?: boolean;
  /** Credit Crash: trash first non-agenda; Corp may pay to prevent. */
  trashFirstNonAgendaAccessCorpMayPayRezOrPlayCostToPrevent?: boolean;
  trashFirstNonAgendaAccessUsed?: boolean;
  /**
   * Neutralize All Threats applies to this access: the first card with a
   * trash cost the Runner accesses this turn, which they must trash with
   * the basic trash ability, if able (CR 7.1.5d). Written when the access
   * begins (`accessCard`).
   */
  neutralizeAllThreatsCardId?: string;
  /**
   * The card a mandatory trash names as the access begins (`accessCard`):
   * Edward Kim's "first operation you access each turn", Credit Crash's
   * "first non-agenda card you access during this run". It is that card
   * even if it leaves before the mid-access step (CR 7.1.3, 7.1.7).
   */
  firstOperationFreeCardId?: string;
  trashFirstNonAgendaCardId?: string;
  /**
   * By Any Means: the card being accessed outside Archives, which the
   * mid-access step trashes (with 1 meat damage) once (CR 7.1.4, 1.2.4).
   */
  byAnyMeansCardId?: string;
  /**
   * Watch the World Burn: RFG first non-agenda access this run.
   */
  rfgFirstNonAgendaAccess?: boolean;
  lastingRfgCopiesOnAccess?: boolean;
  rfgFirstNonAgendaAccessUsed?: boolean;
  /**
   * Slot Machine: max shared-type count among revealed top-3 when encounter began.
   */
  encounterSlotMachineSharedTypeMax?: number;
  /** Project Kusanagi: iceId → extra net damage sub count this run. */
  esKusanagiNetSubs?: Record<string, number>;
  /** Chum: next ice encounter gets strength bonus + conditional net on end. */
  chumNextIce?: {
    strengthBonus: number;
    netDamageIfNotFullyBroken: number;
    /** Chum card id — pending source for CR 9.6.10. */
    chumSourceId: string;
  };
  /** Marker: next encountered ice gains an extra ETR subroutine after printed subs. */
  markerExtraEtrNextIce?: boolean;
  /**
   * Grappling Hook: subroutines the Runner has chosen not to break, and how
   * many such choices remain (CR 9.8.6b).
   */
  pendingSpareSubroutines?: { remaining: number; spared: number[] };
  /**
   * Street Magic: unbroken subroutine indexes still to be ordered, then the
   * order the Corp must resolve (CR 9.8.7d).
   */
  pendingSubroutineOrder?: {
    sourceId: string;
    remaining: number[];
    picked: number[];
  };
  subroutineResolveOrder?: { iceId: string; indexes: number[] };
  /** Chum: active encounter tracking for not-fully-broken damage. */
  chumActiveEncounter?: {
    iceId: string;
    netDamageIfNotFullyBroken: number;
    /** Chum card id — pending source for CR 9.6.10. */
    chumSourceId: string;
  };
  /**
   * Sensei: source ice ids whose ETR-on-other-ice-for-run ability is active.
   * Cleared when the run ends.
   */
  senseiEtrSourceIds?: string[];
  /**
   * During this run, cards in the root of the attacked server lose all abilities
   * (Light the Fire!).
   */
  blankAttackedServerRoot?: boolean;
  /**
   * Direct Access: both players' identities lose all abilities for the
   * duration of this run.
   */
  blankIdentities?: boolean;
  /**
   * Whistleblower: named agenda title; accessing that title this run steals
   * ignoring all costs.
   */
  whistleblowerNamedTitle?: string;
  /**
   * Always Have a Backup Plan's second run: the Runner bypasses this ice
   * whenever they encounter it during the run (CR 6.5.8a).
   */
  backupPlanBypassIceId?: string;
  /**
   * Charlatan: the Runner bypasses this ice when they encounter it after
   * the approach they paid on, once (CR 6.5.8a).
   */
  bypassNextEncounterIceId?: string;
  /** Backup Plan second run: ignore additional costs to initiate. */
  backupPlanIgnoreAdditionalCosts?: boolean;
  /** Tracker: prevent the first subroutine that would resolve this run. */
  quTrackerPreventFirstSubroutine?: boolean;
  /** Last ice encountered this run (feeds Backup Plan). */
  lastEncounteredIceId?: string;
  /** True after any ice is derezzed during this run (Stegodon). */
  iceDerezzedThisRun?: boolean;
  /** Only these card ids may be accessed on attacked server (Adrian). */
  accessOnlyCardIds?: string[];
  /** These card ids cannot be accessed this run (Adrian). */
  forbiddenAccessCardIds?: string[];
  /** Candidates removed by an access cap, restored if that cap ends (CR 7.4.2a). */
  prunedAccessCandidateIds?: string[];
  /**
   * Flagship: access caps that persist for the rest of the run after the
   * Runner trashed the rezzed card while accessing it (CR 9.12.5a), by
   * source id.
   */
  persistentAccessCaps?: Record<string, number>;
  /** Arissana: program installed via identity ability this run. */
  identityInstalledProgramId?: string;
  /** Trash identityInstalledProgramId at run end unless this subtype. */
  identityInstalledProgramTrashUnlessSubtype?: string;
}
