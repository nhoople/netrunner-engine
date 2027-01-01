/**
 * Setting up a game (CR 1.6), in the CR's order, in one place:
 *
 * 1. Each identity is placed faceup in the play area, front side up
 *    (CR 1.6.1, 1.6.1b, 4.6.4a), and each deck facedown (R&D, the stack).
 *    Extra cards an identity brings go where its text says: Adam's 3
 *    directives start installed (CR 1.5.3b).
 * 2. Identity abilities that alter setup and have no step of their own, the
 *    Corp's first (CR 1.6.2): a Corp that starts with bad
 *    publicity or with other than 5 credits.
 * 3. Each player takes 5 credits (CR 1.6.4) and shuffles their deck
 *    (CR 1.6.5).
 * 4. Identities that act before the starting hand (CR 1.6.1a): Ayla "Bios"
 *    Rahim sets aside the top 6 cards of the stack and the Runner chooses 2
 *    of them to shuffle back. The cards stay set aside, so a mulligan does
 *    not touch them (`opening.identitySetup`).
 * 5. Each player draws their starting hand (CR 1.6.6,
 *    `opening.drawStartingHands`), and the game stops at the Corp's
 *    mulligan (CR 1.6.6a).
 *
 * Every card moves through `moveCard` (CR 4.1), so each move records its
 * event; the game's end is `gameEnd.ts`.
 */
import { placeRecurringCredits } from "../keywordsAndCredits/recurringCredits.js";
import { instantiateCard } from "../../cards/instantiateCard.js";
import { applyStartingAmounts } from "./startingAmounts.js";
import { seedRng, shuffleInPlace } from "../rng.js";
import { recordEvent } from "../events.js";
import { runnerWinsOnEmptyRnd } from "./gameEnd.js";
import { moveCard } from "../zones.js";
import { emptyGameState, log } from "./createGame.js";
import { startingHandSizeFor } from "./startingHand.js";
import { autoWalk, enterStep } from "../../timing/machine.js";
import { CR } from "../../timing/labels.js";
import { fx } from "../../effects/ir/fx.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type { Side, ZoneId } from "../types/shared.js";

/** One card of a deck: its instance id and its card definition. */
export interface SetupCard {
  id: string;
  defId: string;
}

export interface SetupDeck {
  /** The identity's card definition. Its instance id is `corp-id` or `runner-id`. */
  identityId: string;
  /** The deck, without the identity (CR 1.4.3a). */
  cards: readonly SetupCard[];
  /**
   * Adam: Compulsive Hacker's directives brought outside the deck
   * (CR 1.5.3a). The first 3 differently named ones are the 3 the player
   * selected; they start the game installed (CR 1.5.3b). Ignored for any
   * other identity.
   */
  directives?: readonly SetupCard[];
}

export interface SetupGameOptions {
  corp: SetupDeck;
  runner: SetupDeck;
  /**
   * The random stream that shuffles each deck (CR 1.6.5). It then
   * seeds the game's own stream, which every later shuffle and random pick
   * uses.
   */
  random: () => number;
  agendaPointsToWin?: number;
  /** False turns the text log off (`config.log`). */
  log?: boolean;
  /** The text log's first line. */
  label?: string;
  /** Builds each card (a host may pass a leaner variant). */
  instantiate?: (defId: string, id: string, zone: ZoneId) => CardInstance;
}

/** The identity's instance id for each side. */
const IDENTITY_IDS: Readonly<Record<Side, string>> = {
  corp: "corp-id",
  runner: "runner-id",
};

/** The play-area zone that holds a side's identity (CR 4.6.4a). */
function identityZoneOf(side: Side): ZoneId {
  return side === "corp" ? "corp:identity" : "runner:identity";
}

function shuffle<T>(items: T[], random: () => number): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const swap = items[i]!;
    items[i] = items[j]!;
    items[j] = swap;
  }
}

/**
 * Set up a game from two decks (CR 1.6). Returns the game at the Corp's
 * mulligan (CR 1.6.6a), or at the Runner's setup choice when their identity
 * makes one before the starting hand (Ayla "Bios" Rahim, CR 1.6.1a).
 */
export function setupGame(options: SetupGameOptions): GameState {
  const make = options.instantiate ?? instantiateCard;
  const state = emptyGameState(
    {
      agendaPointsToWin: options.agendaPointsToWin ?? 7,
      stopAfterFirstCycle: false,
      ...(options.log === false ? { log: false } : {}),
    },
    // Stryker disable next-line LogicalOperator,StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
    options.label ?? "Game set up (CR 1.6).",
  );

  // CR 1.6.1, 4.6.4a: each identity faceup in the play area; each deck
  // facedown. CR 1.6.5: each deck shuffled.
  const piles: Record<Side, SetupCard[]> = {
    corp: [...options.corp.cards],
    runner: [...options.runner.cards],
  };
  shuffle(piles.corp, options.random);
  shuffle(piles.runner, options.random);
  seedRng(state, Math.floor(options.random() * 4294967296));
  for (const side of ["corp", "runner"] as const) {
    const deck = options[side];
    const identity = make(
      deck.identityId,
      IDENTITY_IDS[side],
      identityZoneOf(side),
    );
    identity.faceup = true;
    state.cards[identity.id] = identity;
    state[side].identityId = identity.id;
    placeRecurringCredits(state, identity.id);
    const deckZone: ZoneId = side === "corp" ? "corp:rd" : "runner:stack";
    for (const card of piles[side]) {
      state.cards[card.id] = make(card.defId, card.id, deckZone);
      state.cards[card.id]!.faceup = false;
      moveCard(state, card.id, deckZone);
    }
  }
  startWithDirectives(state, options.runner.directives ?? [], make);

  // CR 1.6.2: setup abilities with no step of their own, the Corp's first.
  applyStartingAmounts(state);

  // CR 1.6.1a, 1.6.6: identities that act before the starting hand, then
  // the starting hands, then the Corp's mulligan.
  enterStep(state, "opening.identitySetup");
  autoWalk(state);
  return state;
}

/**
 * Adam: Compulsive Hacker starts the game with 3 different directives
 * installed, from the cards brought outside the deck; they are not part of
 * the deck (CR 1.5.3b, 1.5.3c).
 */
function startWithDirectives(
  state: GameState,
  brought: readonly SetupCard[],
  make: NonNullable<SetupGameOptions["instantiate"]>,
): void {
  const identity = state.cards[state.runner.identityId];
  const n = identity?.startWithDirectiveCards ?? 0;
  if (n <= 0) return;
  const titles = new Set<string>();
  for (const extra of brought) {
    if (titles.size >= n) break;
    const card = make(extra.defId, extra.id, "runner:installed");
    if (titles.has(card.title)) continue;
    titles.add(card.title);
    card.faceup = true;
    state.cards[card.id] = card;
    moveCard(state, card.id, "runner:installed");
    log(state, `${identity!.title} — ${card.title} starts installed.`);
  }
  if (titles.size < n) {
    log(
      state,
      `${identity!.title} — only ${titles.size} of ${n} differently named directives were brought (CR 1.5.3a).`,
    );
  }
}

/**
 * Draw a side's starting hand from the top of their deck (CR 1.6.6), each
 * card through `moveCard`. A Corp that cannot draw the whole hand from R&D
 * loses (CR 1.7.2c); returns false then.
 */
export function drawStartingHand(state: GameState, side: Side): boolean {
  const player = state[side];
  const n = startingHandSizeFor(state.cards[player.identityId]);
  const hand: ZoneId = side === "corp" ? "corp:hq" : "runner:grip";
  for (let i = 0; i < n; i++) {
    const top = player.deck[0];
    if (!top) {
      if (side === "corp") {
        runnerWinsOnEmptyRnd(state);
        return false;
      }
      break;
    }
    moveCard(state, top, hand);
    state.cards[top]!.faceup = side === "runner";
  }
  return true;
}

/** The side keeps their starting hand (CR 1.6.6a). */
export function keepStartingHand(state: GameState, side: Side): void {
  recordEvent(state, { kind: "choose_mulligan", side, take: false });
  log(
    state,
    `${side === "corp" ? "Corp" : "Runner"} keeps their starting hand`,
  );
}

/**
 * The side takes a mulligan (CR 1.6.6a): their starting hand is shuffled
 * back into their deck and they draw a new one, each card through
 * `moveCard`. Cards set aside before the starting hand (Ayla "Bios" Rahim)
 * are not in the hand and stay. Returns false when the Corp cannot draw a
 * full hand from R&D and the game ends (CR 1.7.2c).
 */
export function takeMulligan(state: GameState, side: Side): boolean {
  recordEvent(state, { kind: "choose_mulligan", side, take: true });
  const p = state[side];
  const deckZone: ZoneId = side === "corp" ? "corp:rd" : "runner:stack";
  for (const id of [...p.hand]) {
    moveCard(state, id, deckZone);
    if (side === "corp") state.cards[id]!.faceup = false;
  }
  shuffleInPlace(state, p.deck);
  if (!drawStartingHand(state, side)) return false;
  log(state, `${side === "corp" ? "Corp" : "Runner"} takes a mulligan`);
  return true;
}

/** How many cards Ayla "Bios" Rahim sets aside, and how many go back. */
const AYLA_SET_ASIDE = 6;
const AYLA_SHUFFLE_BACK = 2;

/**
 * Ayla "Bios" Rahim: "Before drawing your starting hand, set aside the top
 * 6 cards of your stack facedown. Shuffle 2 of those cards into your
 * stack." (CR 1.6.1a, 1.2.1). The deck is already shuffled (CR 1.6.5;
 * ruling 1). The Runner chooses each card to shuffle back, one choice at a
 * time; the Corp sees neither the cards nor which are chosen (CR 4.8.7,
 * 10.2.2a). The 4 left stay set aside, so a mulligan does not touch them.
 */
export function setAsideBeforeStartingHand(state: GameState): void {
  const identity = state.cards[state.runner.identityId];
  if (!identity?.aylaSetAside || abilitiesSuppressed(state, identity.id)) {
    return;
  }
  if (state.turn.setupShuffleBackLeft === undefined) {
    const top = state.runner.deck.slice(0, AYLA_SET_ASIDE);
    for (const id of top) {
      moveCard(state, id, "runner:set-aside");
      state.cards[id]!.faceup = false;
    }
    state.turn.setupShuffleBackLeft = Math.min(AYLA_SHUFFLE_BACK, top.length);
    log(
      state,
      `${identity.title} — set aside ${top.length} cards before the starting hand (CR ${CR.setupIdentity.number}).`,
    );
  }
  const left = state.turn.setupShuffleBackLeft;
  const aside = state.runner.setAside ?? [];
  if (left <= 0 || aside.length === 0) {
    state.turn.setupShuffleBackLeft = 0;
    return;
  }
  state.turn.setupShuffleBackLeft = left - 1;
  openPendingChoose(state, {
    sourceId: identity.id,
    chooser: "runner",
    hiddenFromOpponent: true,
    look: true,
    prompt: `Choose a card to shuffle into your stack (${left} left).`,
    options: aside.map((id) => ({
      id: `setup-shuffle-back:${id}`,
      label: `Shuffle ${state.cards[id]!.title} into the stack`,
      effect: fx.do({ kind: "shuffle_runner_card_into_stack", cardId: id }),
    })),
  });
}
