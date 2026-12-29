import { applyBreakerDef, applyIceDef } from "../../cards/stubs.js";
import { gameStartIsStartingAmounts } from "./startingAmounts.js";
import { instantiateCard } from "../../cards/instantiateCard.js";
import { START_STEP, STEPS, cursorFrom } from "../../timing/graph.js";
import { emptyTurnBookkeeping } from "../turnAndActions/turn.js";
import { recomputeRunnerLink } from "../hostingAndTrash/trashHooks.js";
import { DEFAULT_RNG_SEED, seedRng } from "../rng.js";
import type { CardInstance } from "../types/card.js";
import type { GameConfig, GameState } from "../types/game.js";
import type { PlayerState } from "../types/players.js";
import type { Server, ServerId } from "../types/servers.js";
import { noteStoredConditionals } from "../triggers/storedConditionalHooks.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";

function player(side: "corp" | "runner", identityId: string): PlayerState {
  return {
    side,
    clicks: 0,
    credits: 5,
    maxHandSize: 5,
    identityId,
    tags: 0,
    coreDamage: 0,
    link: side === "runner" ? 0 : 0,
    memoryLimit: side === "runner" ? 4 : 0,
    deck: [],
    hand: [],
    discardPile: [],
    scoreArea: [],
    installed: [],
    playArea: [],
  };
}

function central(id: "hq" | "rd" | "archives"): Server {
  return { id, kind: "central", ice: [], root: [] };
}

const DEFAULT_CONFIG: GameConfig = {
  agendaPointsToWin: 7,
  stopAfterFirstCycle: true,
};

/**
 * Minimal demo deck from System Gateway / SU21 cards.
 * Default ice: Ice Wall; default breaker: Marjanah.
 */
export function createInitialState(
  config: Partial<GameConfig> = {},
): GameState {
  const cards: Record<string, CardInstance> = {};

  const put = (card: CardInstance) => {
    cards[card.id] = card;
  };

  put(
    instantiateCard(
      "haas-bioroid-precision-design",
      "corp-id",
      "corp:identity",
    ),
  );
  put(
    instantiateCard(
      "the-catalyst-convention-breaker",
      "runner-id",
      "runner:identity",
    ),
  );

  const corpDeck = [
    "corp-asset-1",
    "corp-ice-1",
    "corp-fill-1",
    "corp-fill-2",
    "corp-fill-3",
  ];
  for (const id of corpDeck) {
    const type =
      id === "corp-asset-1"
        ? "asset"
        : id === "corp-ice-1"
          ? "ice"
          : "operation";
    put({
      id,
      title: id,
      type,
      side: "corp",
      installCost: type === "ice" ? 1 : 0,
      faceup: false,
      rezzed: false,
      zone: "corp:rd",
    });
  }
  applyIceDef(cards["corp-ice-1"], "ice-wall");

  const runnerDeck = ["runner-fill-1", "runner-fill-2", "runner-fill-3"];
  for (const id of runnerDeck) {
    put({
      id,
      title: id,
      type: "event",
      side: "runner",
      installCost: 0,
      faceup: false,
      rezzed: false,
      zone: "runner:stack",
    });
  }
  put({
    id: "runner-program-1",
    title: "Marjanah",
    type: "program",
    side: "runner",
    installCost: 0,
    faceup: true,
    rezzed: false,
    zone: "runner:grip",
  });
  applyBreakerDef(cards["runner-program-1"], "marjanah");

  const state = emptyGameState(
    {
      agendaPointsToWin: config.agendaPointsToWin,
      stopAfterFirstCycle: config.stopAfterFirstCycle,
      ...(config.log === false ? { log: false } : {}),
    },
    "Game start — opening mulligan (CR 1.6.6a), then Corp turn 1.",
  );
  state.cards = cards;
  state.corp.identityId = "corp-id";
  state.corp.deck = [...corpDeck];
  state.runner.identityId = "runner-id";
  state.runner.deck = [...runnerDeck];
  state.runner.hand = ["runner-program-1"];
  if (config.seed !== undefined) seedRng(state, config.seed);
  recomputeRunnerLink(state);
  return state;
}

/**
 * A game with no cards yet: empty zones, 5 credits each (CR 1.6.4), the
 * three central servers, at the Corp's mulligan. `setupGame` and the test
 * fixtures fill it.
 */
export function emptyGameState(
  config: Partial<GameConfig>,
  firstLogLine: string,
): GameState {
  const servers: Record<ServerId, Server> = {
    hq: central("hq"),
    rd: central("rd"),
    archives: central("archives"),
  };

  const start = STEPS[START_STEP];

  const state: GameState = {
    turnNumber: 1,
    activeSide: "corp",
    turnPhase: start.turnPhase ?? "corp_draw",
    corp: player("corp", ""),
    runner: player("runner", ""),
    cards: {},
    servers,
    nextRemoteNumber: 1,
    run: null,
    badPublicityFund: 0,
    timingKey: START_STEP,
    timing: cursorFrom(start),
    checkpoints: [],
    previousCheckpointSnapshot: null,
    pendingAbilities: [],
    reactionStack: [],
    lingeringEffects: [],
    priorityStack: [],
    restrictions: [],
    trace: null,
    psi: null,
    pendingDamage: null,
    pendingExpose: null,
    pendingTrashPrevent: null,
    pendingTags: null,
    pendingEndTheRun: null,
    pendingSubroutineBreak: null,
    pendingStrengthIncrease: null,
    pendingEffectContinuation: null,
    pendingTrashProgram: null,
    pendingSabotage: null,
    pendingChoice: null,
    pendingExclusiveChoices: null,
    pendingStartRunOnMark: null,
    pendingStartRun: null,
    pendingStandaloneBreach: null,
    pendingAccess: null,
    pendingRunEventStart: null,
    pendingPlayedEventTrashId: null,
    pendingTerminalOperationId: null,
    pendingPlayCostXCardId: null,
    playedRunEventId: null,
    pendingScoreAgendaId: null,
    pendingStealAgendaId: null,
    deferAfterBasicAction: false,
    runnerAllottedClicksDeltaNextTurn: 0,
    corpAllottedClicksDeltaNextTurn: 0,
    corpCannotAdvanceCardsNextTurn: false,
    cannotScoreOrRezUntilNextCorpTurnCardIds: [],
    turn: emptyTurnBookkeeping(),
    removedFromGame: [],
    rfgPrintedTitlesOnAccess: [],
    pendingExtraRunnerTurns: 0,
    lastForfeitedAgendaPoints: 0,
    lastForfeitedAdvancementRequirement: 0,
    winner: null,
    winReason: null,
    config: {
      ...DEFAULT_CONFIG,
      agendaPointsToWin:
        config.agendaPointsToWin ?? DEFAULT_CONFIG.agendaPointsToWin,
      stopAfterFirstCycle:
        config.stopAfterFirstCycle ?? DEFAULT_CONFIG.stopAfterFirstCycle,
      ...(config.log === false ? { log: false } : {}),
    },
    rngState: DEFAULT_RNG_SEED,
    log: config.log === false ? [] : [firstLogLine],
    done: false,
  };
  return state;
}

/**
 * NEXT Design: Guarding the Net — the Corp identity's `onGameStart` ability
 * ("Before taking your first turn", CR 1.6.7a) becomes pending. The
 * `opening.beforeFirstTurn` step calls it, after the mulligans.
 */
export function fireOnGameStartSetup(state: GameState): void {
  const idCard = state.cards[state.corp.identityId];
  if (!idCard?.onGameStart || state.turn.gameStartSetupFired) return;
  // What the Corp starts with is already in place (CR 1.6.1a).
  if (gameStartIsStartingAmounts(idCard)) return;
  state.turn.gameStartSetupFired = true;
  noteStoredConditionals(state, [
    {
      abilityKey: "on-game-start",
      sourceId: idCard.id,
      controller: "corp",
      mandatory: true,
      effectKey: "onGameStart",
      logLine: `${idCard.title} becomes pending — game start.`,
    },
  ]);
  if ((state.turn.storedConditionalPending ?? []).length > 0) {
    checkpointAfterInstruction(state, "game.start");
  }
}

export function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

export function activePlayer(state: GameState): PlayerState {
  return state.activeSide === "corp" ? state.corp : state.runner;
}

/**
 * The one writer of `state.log`, the text log (tests and `src/cli.ts` read
 * it; no rule does). Writes nothing when the game's config turns the log off
 * (`config.log === false`). A guard test fails on any other writer.
 */
export function log(state: GameState, message: string): void {
  if (state.config.log === false) return;
  state.log.push(message);
}
