/**
 * Every field of the run, and what each seat's view does with it
 * (`publicRun` and `redactSecretIds` in `src/api/library.ts`). Three
 * engine notes on the run once reached every seat (v1.148.32's #1180,
 * #1181 and the Credit Crash fix): a new field on the run fails
 * `typecheck:tests` here until someone decides how a seat gets it
 * (CR 7.1.2, 10.2.2a, 10.2.2b).
 *
 * - "stripped": left out of every seat's view.
 * - "reshaped": its card ids go through the seat filter, and the view
 *   rebuilds it from named fields, so a new inner field never reaches a seat.
 * - "sent": reaches every seat, with any card id in it nulled where the
 *   seat may not hold it. Fields sent before this check were not all
 *   reviewed; seat-view-checker reviewed area 8's (#1175 to #1182). A field
 *   is "sent" only if its value, and the presence of its key, are open
 *   information (CR 10.2.3a).
 */
import { beforeAll, describe, expect, expectTypeOf, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState, ZoneId } from "../../../src/index.js";
import type { RunState } from "../../../src/state/types/run.js";
import type { PublicRunState } from "../../../src/state/types/publicView.js";
import { getPublicView } from "../../../src/api/library.js";
import { playToRunnerAction } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

type ViewOfField = "stripped" | "reshaped" | "sent";

const RUN_FIELDS = {
  attackedServerId: "sent",
  phase: "sent",
  position: "sent",
  positionVacated: "sent",
  approachedIceUninstalled: "sent",
  netDamageWould: "sent",
  successful: "sent",
  successPhaseResolved: "sent",
  endAfterPaidAbilityWindow: "sent",
  bandwidthTagsToRemoveOnSuccess: "sent",
  cannotDeclareSuccessful: "sent",
  accessedCardIds: "reshaped",
  accessedCardZones: "reshaped",
  breachStoleOrTrashed: "sent",
  accessCandidates: "reshaped",
  accessCandidateZones: "reshaped",
  cardsEnteredRootSinceCheckpoint: "stripped",
  pendingRootEntryIds: "stripped",
  randomAccessLimit: "sent",
  randomAccessLimitZoneOnly: "sent",
  encounter: "sent",
  pendingSubroutineInserts: "sent",
  successTiedToServers: "sent",
  endedTheRun: "sent",
  encounterOutsideRun: "sent",
  passReplacedByEncounterEnd: "sent",
  approachAfterMove: "sent",
  forbidNewTimingStructures: "sent",
  cannotJackOut: "sent",
  lostClickToBreakThisRun: "sent",
  strengthDurationRunInsteadBreakerIds: "sent",
  jackOutCostTrashGrip: "sent",
  jackOutCostStackBottom: "sent",
  holmegaardForbidAccessBreach: "sent",
  dtwnRngKeyNamedNumber: "sent",
  dtwnRngKeySourceId: "sent",
  dtwnRngKeyPendingReveal: "sent",
  thunderboltGrantedIceIds: "sent",
  howlerId: "sent",
  howlerInstalledIceId: "sent",
  peepingTomIceIds: "sent",
  lokiIceIds: "sent",
  accessingCardId: "reshaped",
  kgCannotUsePrograms: "sent",
  kgIcebreakerBreakAdditionalCost: "sent",
  kgEncounterBonusSubtypes: "sent",
  kgBreakerUsedOnIceIds: "sent",
  bfMaxIceRezThisRun: "sent",
  bfIceRezzedThisRun: "sent",
  bonusAccess: "sent",
  bonusAccessIfSuccessful: "sent",
  bonusAccessBeforeOtherBreach: "sent",
  // Conduit: X is its hosted virus counters, which both seats see (CR 7.3.5b).
  bonusAccessFromSourceVirus: "sent",
  accessesInsteadOfBreach: "sent",
  accessOutsideBreach: "sent",
  accessCount: "sent",
  rdAccessCount: "sent",
  stealthCreditsSpent: "sent",
  betaBuildTrackedInstallId: "sent",
  forbidStealTrashTitles: "sent",
  breachWhenRunEnds: "sent",
  isPostRunBreach: "sent",
  cannotAccessRoot: "sent",
  pendingNestedBreach: "sent",
  resumeTimingKeyAfterBreach: "sent",
  nestedBreachFromEncounter: "sent",
  attackedServerIdBeforeNestedBreach: "sent",
  queuedBreachesAfterCurrent: "sent",
  firstHqAccessCardId: "sent",
  breakersThatBroke: "sent",
  programsUsedThisRun: "sent",
  massDriverSkipSubsNextEncounter: "sent",
  breached: "sent",
  breaching: "sent",
  declaredUnsuccessful: "sent",
  approachServerTriggersFiredIds: "sent",
  wakeImplantPending: "sent",
  wakeImplantResolved: "sent",
  mercuryBreachPending: "sent",
  mediumBreachPending: "sent",
  approachIceTriggersFiredIds: "sent",
  cupellationBreachPending: "sent",
  cupellationBreachResolved: "sent",
  onBreachRdPending: "sent",
  onBreachRdResolved: "sent",
  prettyMaryBreachResolved: "sent",
  twinningBreachResolved: "sent",
  mercuryBreachOffered: "sent",
  iceRezCostIncrease: "sent",
  iceRezAdditionalCostEqualsRezCost: "sent",
  briberyFirstIceAdditionalRezEqualsX: "sent",
  firstApproachedIceAdditionalRezCost: "sent",
  briberyFirstIceRezConsumed: "sent",
  eventCredits: "sent",
  agendasStolenThisRun: "sent",
  breachAccessReduction: "sent",
  accessTotal: "sent",
  // Counter Surveillance's only: SYNC BRE's is left out (CR 10.2.2a).
  accessTotalLeft: "sent",
  reducedZoneAccessesLeft: "stripped",
  forbidInstallsUntilRunEnd: "sent",
  tlmTurningWheelBonusServer: "sent",
  preventAllDamageThisRun: "sent",
  preventAllTagsThisRun: "sent",
  runnerWouldTakeTagsThisRun: "sent",
  corpChoosesHqAccess: "sent",
  corpChosenHqCardId: "sent",
  cannotStealOrTrash: "sent",
  cannotStealOrTrashAgendas: "sent",
  stealForbiddenAccessCardId: "sent",
  accessCandidatesPreset: "sent",
  kitsuneIceToTrashAtBreachEnd: "sent",
  bannedProgramInstanceIds: "sent",
  runSourceId: "sent",
  onSuccessfulRunEffect: "sent",
  addPowerCounterOnSubroutineResolve: "sent",
  onRunEndEffect: "sent",
  persistentTagsIfAgendaStolen: "sent",
  persistentAmazeSourceId: "sent",
  winCompileInstalledProgramId: "sent",
  delayedRunEndOrderResolved: "sent",
  resumeAfterDelayedOrder: "sent",
  delayedRunEndChoice: "sent",
  delayedRunEndSourceZone: "sent",
  pendingJackOutOffer: "sent",
  bypassEncountersRemaining: "sent",
  inazumaLockNextEncounter: "sent",
  clearCannotJackOutOnNextEncounterBegin: "sent",
  bypassFirstEncounter: "sent",
  mayJackOutOnFirstIceEncounter: "sent",
  reconJackOutOffered: "sent",
  compileFirstEncounterFired: "sent",
  firstEncounteredIceId: "sent",
  cannotAccessCardsThisRun: "sent",
  accessCapThisRun: "sent",
  accessedObjectsThisRun: "stripped",
  delayedMeatDamageOnSuccess: "sent",
  jackOutCostsPaid: "sent",
  bypassInnermostEncounter: "sent",
  iceRezzedThisRunIds: "sent",
  helheimServerStrengthBonus: "sent",
  allIcebreakersStrengthBonus: "sent",
  icebreakerStrengthBonusIfInstalledProgramsLte: "sent",
  onEncounterMayInstallProgramFromGripIgnoringCosts: "sent",
  trashProgramsInstalledThisWayOnRunEnd: "sent",
  dianaInstalledProgramIds: "sent",
  bypassedIceIds: "sent",
  passedIceIds: "sent",
  passedAllIce: "sent",
  inFullyBrokenHqProtectingIceIds: "sent",
  lastPassedUnrezzedIceId: "sent",
  lastPassedRezzedIceId: "sent",
  redirectSuccessTo: "sent",
  redirectSuccessChooseHqOrRd: "sent",
  redirectApproachArchivesToHq: "sent",
  archivesApproachRedirectUsed: "sent",
  mayRedirectApproachArchivesToHqOrRdPayingStealthCredits: "sent",
  blockCreditPoolSpendAndLose: "sent",
  shredPreventFirstEndTheRun: "sent",
  shredFirstEndTheRunUsed: "sent",
  usedAbilitiesThisRun: "sent",
  usedAbilitiesThisEncounter: "sent",
  runnerCannotSpendCredits: "sent",
  runnerCannotSpendCreditsForRun: "sent",
  forbidCorpRezIceDuringRun: "sent",
  clicksGainedThisRun: "sent",
  subroutineResolvedThisRun: "sent",
  bypassSecondEncounterForClick: "sent",
  bypassFirstEncounterForClicks: "sent",
  iceEncounteredCount: "sent",
  onFirstEncounterEachRunFired: "sent",
  firstEncounterEachRunMetPending: "sent",
  eventDerezzedIceId: "sent",
  mayRezEventDerezzedIceOnRunEndIgnoreCosts: "sent",
  derezProtectingIceOnRunBegin: "sent",
  iceRezzedDuringApproachId: "sent",
  pendingReencounterIceId: "sent",
  reencounterIceId: "sent",
  resumeAccessAfterReencounter: "sent",
  resumeEncounterIceId: "sent",
  suspendedEncounter: "sent",
  forceEncounterIceId: "sent",
  forcedEncounterReturnPhase: "sent",
  skipOnEncounterOnce: "sent",
  awakeningCenterTriggeredIds: "sent",
  awakeningCenterHostedIceIds: "sent",
  mayShuffleTitlesFromHeapOnSuccessfulRunEnd: "sent",
  skipBreach: "sent",
  skipBreachFromRunStart: "sent",
  deferBreachReplacement: "sent",
  breachInsteadDecisionFrom: "sent",
  breachInsteadDecisionAction: "sent",
  breachInsteadDecidingNow: "sent",
  immolationScriptAccessReplace: "sent",
  preAccessChoice: "sent",
  preAccessPassed: "sent",
  preAccessUsedThisBreach: "sent",
  accessFromBottomOfRd: "sent",
  trashFirstFullyBrokenSubtype: "sent",
  trashFirstFullyBrokenSubtypeUsed: "sent",
  accessTrashFree: "sent",
  trashFirstNonAgendaAccessCorpMayPayRezOrPlayCostToPrevent: "sent",
  trashFirstNonAgendaAccessUsed: "stripped",
  accessLeftCardId: "stripped",
  neutralizeAllThreatsCardId: "stripped",
  firstOperationFreeCardId: "stripped",
  trashFirstNonAgendaCardId: "stripped",
  byAnyMeansCardId: "stripped",
  rfgFirstNonAgendaAccess: "sent",
  lastingRfgCopiesOnAccess: "sent",
  rfgFirstNonAgendaAccessUsed: "sent",
  encounterSlotMachineSharedTypeMax: "sent",
  esKusanagiNetSubs: "sent",
  chumNextIce: "sent",
  markerExtraEtrNextIce: "sent",
  pendingSpareSubroutines: "sent",
  pendingSubroutineOrder: "sent",
  subroutineResolveOrder: "sent",
  chumActiveEncounter: "sent",
  senseiEtrSourceIds: "sent",
  blankAttackedServerRoot: "sent",
  blankIdentities: "sent",
  whistleblowerNamedTitle: "sent",
  backupPlanBypassIceId: "sent",
  bypassNextEncounterIceId: "sent",
  backupPlanIgnoreAdditionalCosts: "sent",
  quTrackerPreventFirstSubroutine: "sent",
  lastEncounteredIceId: "sent",
  firstSuccessOnServerThisTurn: "sent",
  iceDerezzedThisRun: "sent",
  accessOnlyCardIds: "sent",
  forbiddenAccessCardIds: "sent",
  prunedAccessCandidateIds: "stripped",
  earlierObjectNames: "stripped",
  persistentAccessCaps: "sent",
  identityInstalledProgramId: "sent",
  identityInstalledProgramTrashUnlessSubtype: "sent",
} as const satisfies Record<keyof RunState, ViewOfField>;

type Listed<V extends ViewOfField> = {
  [K in keyof typeof RUN_FIELDS]: (typeof RUN_FIELDS)[K] extends V ? K : never;
}[keyof typeof RUN_FIELDS];

describe("every field of the run is decided for the seats' views (CR 7.1.2, 10.2.2a, 10.2.3a)", () => {
  it("the fields marked stripped are exactly the ones the public run type leaves out", () => {
    expectTypeOf<Exclude<keyof RunState, keyof PublicRunState>>().toEqualTypeOf<
      Listed<"stripped">
    >();
    // An access candidate's note is sent as it is: a new field on it must
    // be decided here too.
    expectTypeOf<
      NonNullable<RunState["accessCandidateZones"]>[number]
    >().toEqualTypeOf<{ cardId: string; zone: ZoneId }>();
  });

  it("no seat's view of the run holds a stripped field, and every other field reaches it", () => {
    const start = structuredClone(createInitialState());
    let s = playToRunnerAction(start);
    const r = applyAction(s, { type: "basic_run", serverId: "hq" });
    if (!r.ok) throw new Error(r.error);
    s = r.state as GameState;
    const run = s.run as unknown as Record<string, unknown>;
    // Give every stripped field a value, so leaving it out is what is tested.
    for (const [field, view] of Object.entries(RUN_FIELDS)) {
      // The view reads this one, a list of notes, to leave names out.
      if (field === "earlierObjectNames") run[field] = [];
      else if (view === "stripped" && run[field] === undefined) {
        run[field] = true;
      }
    }
    for (const [field] of Object.entries(run)) {
      expect(
        Object.keys(RUN_FIELDS),
        `${field} is not in RUN_FIELDS`,
      ).toContain(field);
    }
    const shown = Object.keys(run)
      .filter((f) => RUN_FIELDS[f as keyof RunState] !== "stripped")
      .sort();
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      const view = getPublicView(s, viewer).run as unknown as Record<
        string,
        unknown
      >;
      expect(Object.keys(view).sort(), viewer).toEqual(shown);
    }
  });
});
