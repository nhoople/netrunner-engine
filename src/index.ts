export type {
  Action,
  ApplyResult,
  Intent,
  StepResult,
} from "./state/types/actions.js";
export type { GameEvent, GameEventKind } from "./state/types/events.js";
export type { CardInstance } from "./state/types/card.js";
export type {
  CheckpointFacts,
  CheckpointFrame,
  CheckpointSnapshot,
} from "./state/types/checkpoints.js";
export type {
  CostSpec,
  InterruptWindow,
  PaidAbility,
  PaidAbilityWindow,
} from "./state/types/abilities.js";
export type { DamageType, ZoneId } from "./state/types/shared.js";
export type {
  ExpectedEffects,
  PriorityWindowFrame,
  ReactionWindowFrame,
  TimingCursor,
} from "./state/types/windows.js";
export type {
  ForbiddenAction,
  Restriction,
  RuleCite,
} from "./state/types/restrictions.js";
export type { GameConfig, GameState } from "./state/types/game.js";
export type {
  LingeringDuration,
  LingeringEffect,
} from "./state/types/lingering.js";
export type {
  PendingAbilityInstance,
  PendingAbilityPayload,
  PendingAbilityStatus,
} from "./state/types/pendingAbilities.js";
export type {
  PublicView,
  PublicCardCounters,
  PublicHostedCardView,
  PublicPlayAreaCardView,
  PublicRunState,
  PublicSetAsideCardView,
  PublicSetAsideCounters,
  Viewer,
} from "./state/types/publicView.js";
export type { ServerId } from "./state/types/servers.js";
export type { TraceState } from "./state/types/pendingChoices.js";
export {
  createInitialState,
  cloneState,
} from "./state/setupAndEnd/createGame.js";
export {
  setupGame,
  type SetupCard,
  type SetupDeck,
  type SetupGameOptions,
} from "./state/setupAndEnd/setupGame.js";
export {
  handName,
  deckName,
  discardPileName,
  zoneIdForHand,
  zoneIdForDeck,
  zoneIdForDiscardPile,
  zoneIdForScoreArea,
  isPlayAreaZone,
  isInPlayArea,
  playAreaCardIds,
  lingeringPlayAreaIds,
  enterLingeringPlayArea,
  leaveLingeringPlayAreaBag,
  enterSetAside,
  clearSetAsideGroup,
} from "./state/zones.js";
export { applyAction, describeState } from "./actions/apply.js";
export { HQ_RANDOM_CANDIDATE } from "./state/access/candidateZones.js";
export {
  createGame,
  applyIntent,
  getPublicView,
  queryLegality,
} from "./api/library.js";
export {
  legalActions,
  explainAction,
  isActionLegal,
} from "./legality/query.js";
export {
  pushCheckpoint,
  popCheckpoint,
  currentCheckpoint,
  occurCheckpoint,
  withCostCheckpoint,
  closePriorityWindow,
  addRestriction,
  isForbidden,
} from "./legality/checkpoints.js";
export {
  ensurePriorityWindow,
  nestPriorityAfterAbility,
  recordPriorityPass,
  currentPriorityWindow,
} from "./legality/priority.js";
export {
  captureCheckpointFacts,
  captureCheckpointSnapshot,
  commitCheckpointSnapshot,
  diffAgainstPreviousCheckpoint,
} from "./state/triggers/checkpointSnapshot.js";
export type { CheckpointDiff } from "./state/triggers/checkpointSnapshot.js";
export {
  breachedRootEntriesFromZoneDiff,
  drawnSetAsideFromZoneDiff,
  evaluateTriggerPredicate,
  PREDICATE_ADVANCEMENT_FROM_ZERO,
  PREDICATE_ENTERED_BREACHED_ROOT,
  PREDICATE_ENTERED_DRAW_SET_ASIDE,
  PREDICATE_ENTERED_REMOTE_INSTALL,
  PREDICATE_EXPOSED_SINCE_PREVIOUS,
  PREDICATE_RUNNER_TAGS_FROM_ZERO,
  PREDICATE_SEIDR_FIRST_CLICK_DURING_RUN,
  PREDICATE_FIRST_EVENT_TRASHED,
  PREDICATE_MIRRORMORPH_THIRD_DISTINCT,
  PREDICATE_FIRST_CORP_CARD_INSTALL,
  PREDICATE_FIRST_CORP_ROOT_INSTALL,
  PREDICATE_FIRST_REMOTE_INSTALL_NORMAL,
  PREDICATE_FIRST_AGENDA_SCORED_OR_STOLEN,
  PREDICATE_FIRST_RUNNER_STOLE_OR_TRASHED,
  PREDICATE_FIRST_CORP_CARD_TRASH,
  PREDICATE_FIRST_PROGRAM_OR_HARDWARE_TRASH,
  PREDICATE_FIRST_ACCESS_TRASH,
  PREDICATE_FIRST_TRASH_MATCHING_RUNNER_ID_FACTION,
  PREDICATE_CORP_FLIPPED_FIRST_OPERATION_PLAY,
  PREDICATE_FIRST_GRIP_OR_STACK_TRASH_BATCH,
  PREDICATE_FIRST_INSTALLED_TRASH,
  PREDICATE_FIRST_TAG_THIS_TURN,
  PREDICATE_FIRST_REVEAL_THIS_TURN,
  PREDICATE_FIRST_CREDIT_POOL_EMPTY,
  PREDICATE_VAL_DAMAGE_TRIGGERS,
  PREDICATE_VAL_INSTALL_TRIGGERS,
  PREDICATE_VAL_CLICK_LOSS_TRIGGERS,
  PREDICATE_VAL_BASIC_CLICK_DRAW_TRIGGERS,
  PREDICATE_FIRST_HARDWARE_INSTALL,
  PREDICATE_FIRST_PROGRAM_INSTALL,
  PREDICATE_FIRST_GRIP_PROGRAM_INSTALL,
  PREDICATE_FIRST_VIRUS_INSTALL,
  PREDICATE_VAL_SUCCESSFUL_RUN_TRIGGERS,
  PREDICATE_FIRST_RUN_BEGIN,
  PREDICATE_FIRST_RD_RUN_BEGIN,
  PREDICATE_FIRST_ARCHIVES_RUN_BEGIN,
  PREDICATE_FIRST_UNSUCCESSFUL_RUN,
  PREDICATE_FIRST_SUCCESSFUL_HQ_RUN,
  PREDICATE_FIRST_SUCCESSFUL_HQ_OR_RD_RUN,
  PREDICATE_FIRST_SUCCESSFUL_CENTRAL_RUN,
  PREDICATE_FIRST_SUCCESSFUL_MARK_RUN,
  PREDICATE_DAREDEVIL_FIRST_RUN_ICE_GTE,
  PREDICATE_FIRST_ENCOUNTER_EACH_RUN,
  PREDICATE_FIRST_PASS_ICE,
  PREDICATE_SISYPHUS_FIRST_PASS_REZZED_CG_OR_SENTRY,
  PREDICATE_PASS_UNREZZED_ICE,
  PREDICATE_PASS_REZZED_ICE,
  PREDICATE_ICE_ON_PASS,
  PREDICATE_PASS_HOST,
  PREDICATE_PASS_REZZED_ICE_PROTECTING_SERVER,
  PREDICATE_ENCOUNTER_END,
  PREDICATE_ENCOUNTER_END_REZZED_THIS_TURN,
  PREDICATE_ENCOUNTER_END_NOT_FULLY_BROKEN,
  PREDICATE_ENCOUNTER_END_PRINTED_SUBROUTINE_BROKEN,
  PREDICATE_HOST_ENCOUNTER,
  PREDICATE_ENCOUNTER_REZZED_AFTER_APPROACH,
  PREDICATE_APPROACH_SERVER,
  PREDICATE_PASS_ALL_ICE_PROTECTING_SERVER,
  PREDICATE_BYPASS,
  PREDICATE_APPROACH_ICE,
  PREDICATE_FIRST_SUCCESSFUL_RD_RUN_END,
  PREDICATE_SUCCESSFUL_RUN_ON_RD,
  PREDICATE_SUCCESSFUL_RUN_END_ONCE,
  PREDICATE_SUCCESSFUL_RUN_END,
  PREDICATE_OTHER_SERVER_SUCCESS,
  PREDICATE_SUCCESSFUL_RUN,
  PREDICATE_RUN_BEGIN,
  PREDICATE_CORP_TURN_END,
  PREDICATE_RUNNER_TURN_END,
  PREDICATE_CORP_TURN_BEGIN,
  PREDICATE_RUNNER_TURN_BEGIN,
  PREDICATE_SCORE_TURN_END,
  PREDICATE_SUCCESSFUL_RUN_SERVER,
  PREDICATE_UNSUCCESSFUL_RUN_SERVER,
  PREDICATE_ACCESS_ABILITY,
  PREDICATE_CORP_ACTION_PHASE_END,
  PREDICATE_RUNNER_ACTION_PHASE_END,
  PREDICATE_ENCOUNTER_ABILITY,
  PREDICATE_CREDIT_SPEND,
  PREDICATE_BEFORE_FIRST_TURN,
  PREDICATE_ICE_REZ_ABILITY,
  PREDICATE_INLINE_CONDITIONAL,
  PREDICATE_STORED_CONDITIONAL_NOTE,
  predicateValRunnerTriggers,
  remoteInstallEntriesFromZoneDiff,
} from "./state/triggers/triggerPredicates.js";
export type {
  TriggerPredicate,
  TriggerPredicateMatch,
  ValRunnerTriggerFamily,
} from "./state/triggers/triggerPredicates.js";
export {
  createPendingAbilityInstance,
  pendingAbilitiesWithStatus,
  findPendingAbility,
  markPendingAbilityImminent,
  markPendingAbilityResolving,
  completePendingAbility,
  cancelPendingIfSourceInactive,
  pendingAbilitySourceStillActive,
  pruneSettledPendingAbilities,
  openReactionWindow,
  closeReactionWindow,
  currentReactionWindow,
} from "./state/triggers/pendingAbilities.js";
export {
  addLingeringEffect,
  lingeringEffectsOfKind,
  lingeringBreakerStrengthBoost,
  lingeringBreakerStrengthOfKind,
  lingeringIceStrengthOfKind,
  lingeringRunnerMuModifier,
  removeLingeringEffectsOfKind,
  expireLingeringEffects,
  addBreakerStrengthBoostThisTurn,
  addIceStrengthBoostThisTurn,
  addBreakerStrengthBoostThisRun,
  addBreakerStrengthBoostThisEncounter,
  addBreakerStrengthBoostUntilCheckpoint,
  addIceStrengthBoostThisEncounter,
  blankAbilitiesUntilCorpTurnEnd,
  LINGERING_KIND_MARK,
  LINGERING_KIND_GRANTED_SUBTYPES,
  LINGERING_KIND_RUNNER_MU,
  LINGERING_KIND_BREAKER_STRENGTH,
  LINGERING_KIND_ICE_STRENGTH,
  LINGERING_KIND_ABILITY_BLANK,
  LINGERING_KIND_BREAKER_STRENGTH_RUN,
  LINGERING_KIND_BREAKER_STRENGTH_ENCOUNTER,
  LINGERING_KIND_ICE_STRENGTH_ENCOUNTER,
  LINGERING_KIND_BREAKER_STRENGTH_CHECKPOINT,
} from "./state/continuous/lingeringEffects.js";
export {
  CR,
  CORP_STEPS,
  RUNNER_STEPS,
  RUN_STEPS,
  BREACH_STEPS,
  STEPS,
  START_STEP,
} from "./timing/labels.js";
export {
  getStep,
  enterStep,
  autoWalk,
  resolveAndAdvance,
  atActionStep,
  canPass,
} from "./timing/machine.js";
export {
  goldenTranscript,
  GOLDEN_TRANSCRIPTS,
  runVerticalSlice,
  runIceBreakSlice,
  runIceEtrSlice,
  runPumpBreakSlice,
  runMultiSubEtrSlice,
  runFortifyPumpSlice,
  runPulseNeedleSlice,
  runScrapCodeSlice,
  runLibraryApiSlice,
  setupEmptyRemoteWithIce,
  keepOpeningHands,
} from "./demo/verticalSlice.js";
export type { GoldenTranscriptName } from "./demo/verticalSlice.js";
export {
  ICE_WALL,
  PALISADE,
  PHAROS,
  TITHE,
  ROTOTURRET,
  HORTUM,
  MARJANAH,
  CLEAVER,
  CORRODER,
  applyIceDef,
  applyBreakerDef,
  cardExport,
  effectiveBreakerStrength,
  continuousIceRezCostIncrease,
  continuousIceRezCostReduction,
  rootRezCostReduction,
  iceShareServer,
  rezCostDiscountPerRezzedSubtype,
  rezCostDiscountPerOtherUnrezzedIce,
  rezCostDiscountIfAgendaScoredOrStolenThisTurn,
  iceRezCostReductionFromScoredAgendaCounters,
  effectiveIceStrength,
  effectiveIceSubtypes,
  iceBlocksAiBreak,
  iceBreakExceptSubtype,
  currentWindow,
  runnerTrashCostForCard,
} from "./cards/stubs.js";
export type { DemoIceId } from "./cards/stubs.js";
export {
  CARD_STORAGE_DIRS,
  CARD_WAVE_DIRS,
  loadCardCatalog,
  loadCardPool,
  getCardDef,
  applyCardDef,
  supportedCardIds,
  loadCardsPin,
  cardsDataPresent,
  assertCardsDataPresent,
  assertCardsPinnedTag,
} from "./cards/load.js";
export { instantiateCard } from "./cards/instantiateCard.js";
export { createShortGameState } from "./cards/shortGame.js";
export {
  isRunTargetAllowed,
  replicatingPerfectionBlocksRemote,
} from "./state/run/runLegality.js";
export {
  fx,
  effectContains,
  validateCond,
  validateEffectTree,
  evalEffect,
  validatePaidEffect,
  applyAbilityRecords,
  hasPlayEffect,
  hookToTrigger,
  materializePaidAbilitiesFromRecords,
  materializeSubroutinesFromRecords,
  paidAbilitiesFromCard,
  playEffectFromCard,
  setPrintedPlay,
  subroutinesFromCard,
  syncPaidAbilitiesFromRecords,
  syncSubroutinesFromRecords,
  triggerToHook,
  validateAbilityRecord,
} from "./effects/index.js";
export type {
  Effect,
  Primitive,
  Cond,
  EffectCtx,
  AbilityRecord,
} from "./effects/index.js";
export {
  loadPin,
  loadIndex,
  idForNumber,
  assertPinnedTag,
  assertPinnedFilesPresent,
  crDataPresent,
  vendorPathForPinFile,
} from "./cr/load.js";
export {
  agendaPointsFor,
  canScoreAgenda,
  effectiveAdvancementRequirement,
  scoreAgenda,
  stealAgenda,
} from "./state/turnAndActions/scoring.js";
export {
  checkWinConditions,
  endGame,
  type WinReason,
} from "./state/setupAndEnd/gameEnd.js";
export {
  allocateEffectIdentity,
  applyActiveReplacementsAtInterruptOpen,
  clearAppliedReplacements,
  listActiveExpectedReplacements,
  noteReplacementApplied,
  replacementAlreadyApplied,
  tryApplyReplacement,
} from "./state/triggers/replacements.js";
export type { ActiveExpectedReplacement } from "./state/triggers/replacements.js";
export { applyBreakerStrengthIncrease } from "./state/triggers/strengthIncrease.js";
export type { PendingStrengthIncrease } from "./state/types/windows.js";
export { purgeVirusCounters } from "./state/hostingAndTrash/trashHooks.js";
export {
  discardCard,
  trashCard,
  type TrashBy,
  type TrashCause,
  type TrashOptions,
} from "./state/hostingAndTrash/trash.js";
export {
  hostCard,
  unhostCard,
  type HostOptions,
} from "./state/hostingAndTrash/host.js";
export {
  runnerAbilityCarrierIds,
  outsideGameIdentitiesToHost,
  hostOutsideGameIdentity,
  returnHostedIdentityToOutsideGame,
  ensureAdditionalIdentities,
  RUNNER_OUTSIDE_GAME_IDENTITIES_ZONE,
} from "./state/setupAndEnd/additionalIdentities.js";
export {
  activeLockdownIds,
  hasActiveLockdown,
  allIceStrengthBonusFromLockdowns,
  stealAdditionalCreditsFromActiveLockdowns,
  cannotBreakExceptIcebreakerActive,
  trashActiveLockdownsAtCorpTurnBegin,
} from "./state/continuous/lockdowns.js";
export {
  dealDamage,
  resolveDamage,
  isCoreDamageType,
  hasPayableDamageInterrupt,
} from "./state/damageAndPrevention/damage.js";
export {
  DEFAULT_RNG_SEED,
  setRng,
  seedRng,
  random,
  randomInt,
  shuffleInPlace,
  pickRandomSubset,
} from "./state/rng.js";
export {
  startTrace,
  resolveTrace,
  autoResolveTrace,
  spendLink,
  boostTrace,
  traceStrength,
  traceSucceeds,
  runnerTraceLink,
} from "./state/turnAndActions/trace.js";
export { refillRecurringCredits } from "./state/keywordsAndCredits/recurringCredits.js";
export {
  isAttackingCentral,
  isAttackingHq,
} from "./state/keywordsAndCredits/runnerCredits.js";
export {
  abilityCost,
  payCost,
  effectiveEventPlayCost,
  operationAndEventPlayCostIncreaseTotal,
  eventPlayCostDiscountTotal,
  firstDoubleOperationClickDiscountAvailable,
  effectiveOperationExtraClicks,
  basicRemoveTagCreditCost,
} from "./state/keywordsAndCredits/costs.js";
export { quoteRezCost, rezActionPrice } from "./state/rez/rez.js";
export { breakActionPrice } from "./state/turnAndActions/break.js";
export { runActionPrice } from "./state/run/runInitiateTax.js";
export type { RezQuote } from "./state/rez/rez.js";
export { corpInstallCostToPay } from "./state/install/installCorp.js";
export { runnerInstallCostToPay } from "./state/install/installRunner.js";
export { canPayCost } from "./state/keywordsAndCredits/payability.js";
export {
  additionalClicksToPlay,
  additionalCreditsToPlay,
  playActionPrice,
  playPrice,
  withGripTrashDiscount,
} from "./state/keywordsAndCredits/playCosts.js";
export {
  basicTrashResourceCost,
  resourceShieldedByAnother,
} from "./state/keywordsAndCredits/basicTrashResource.js";
export { startingHandSizeFor } from "./state/setupAndEnd/startingHand.js";
export {
  agendaPointBand,
  deckbuildingReport,
} from "./state/cardFlags/staticFlags.js";
export type {
  DeckEntry,
  DeckIdentity,
  DeckbuildingReport,
} from "./state/cardFlags/staticFlags.js";
export type { RecurringSpendPurpose } from "./state/types/abilities.js";
export { abilitiesSuppressed } from "./state/continuous/abilities.js";
export {
  effectiveRunnerTags,
  runnerIsTagged,
  additionalTagsDuringOutermostIceEncounter,
  hasPayableTagInterrupt,
  openPendingTags,
  preventPendingTags,
  acceptPendingTags,
} from "./state/keywordsAndCredits/tags.js";
export {
  collectBlankingEffects,
  orderBlankingEffects,
  resolveBlankedCardIds,
  blankingEffectDependsOn,
  collectSubtypeGrantEffects,
  resolveIceSubtypeMap,
  resolveIceSubtypes,
  orderByDependency,
  unsettledSubtypeLoops,
  iceCannotGainAbilities,
} from "./state/continuous/continuousEffects.js";
export type {
  BlankingEffect,
  DependencyOrder,
  LayeredEffect,
  SubtypeGrantEffect,
} from "./state/continuous/continuousEffects.js";
export {
  facedownInstalledRunnerCard,
  installedCardActive,
  isCardActive,
} from "./state/continuous/active.js";
export {
  applyContinuousGainedSubs,
  collectAdvancementGainedSubs,
  collectBlockchainArchivesSubs,
  collectBrainstormGripSubs,
  collectFatumaGainedSubs,
  collectHostedConditionSubsBeforePrinted,
  collectNextOpalSubs,
  collectSubBoostEtrSubs,
  collectTourGuideEtrSubs,
  collectWinchesterHqSubs,
} from "./state/continuous/continuousSubs.js";
export type { ContinuousGainedSub } from "./state/continuous/continuousSubs.js";
export {
  collectIceRezCostIncreases,
  collectIceRezCostReductions,
  collectRunnerInstallCostDeltas,
  resolveIceRezCostIncrease,
  resolveIceRezCostReduction,
  resolveRunnerInstallCostDelta,
} from "./state/continuous/continuousCosts.js";
export type {
  ContinuousInstallCostMod,
  ContinuousRezCostMod,
} from "./state/continuous/continuousCosts.js";
export { openPendingChoose } from "./state/triggers/pendingChoice.js";
export type { PendingChoiceOption } from "./state/triggers/pendingChoice.js";
export {
  canSeeCard,
  hiddenCards,
  openAdvancement,
  openCardName,
  openHostedCredits,
  hostedCardViews,
  redactSecretIds,
  runnerSeesAccessedCard,
  seatPayload,
} from "./state/visibility/seatVisibility.js";
export type { HiddenCards } from "./state/visibility/seatVisibility.js";
export {
  fromSeatRefs,
  keySeatRefs,
  seatRefs,
  toSeatRefs,
  trackableBy,
} from "./state/visibility/seatRefs.js";
export type { SeatRefs } from "./state/visibility/seatRefs.js";
export {
  serversMatchingSpec,
  isServerAllowedForSpec,
  modifiersFromStartsRun,
} from "./state/run/runStart.js";
export {
  additionalRunInitiateCredits,
  additionalRunInitiateTax,
} from "./state/run/runInitiateTax.js";
export type { RunInitiateTax } from "./state/run/runInitiateTax.js";
export { checkInvariants, PROBLEM_RULES } from "./debug/invariants.js";
export type { Problem, ProblemCode } from "./debug/invariants.js";
export { setApplyHook } from "./debug/applyHook.js";
export type { ApplyHook } from "./debug/applyHook.js";
export {
  abilityFirePaused,
  abilityFireRecords,
  setAbilityFireSink,
} from "./debug/abilityFire.js";
export type {
  AbilityFireRecord,
  AbilityFireSink,
} from "./debug/abilityFire.js";
