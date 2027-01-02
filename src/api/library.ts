/**
 * Pure library API for hosts (CLI, tests, future online Project).
 * No sockets / HTTP / UI — intents in, state out.
 */
import { badPublicityConsidered } from "../state/keywordsAndCredits/badPublicity.js";
import { runnerLink } from "../state/keywordsAndCredits/link.js";
import { effectiveMaxHandSize } from "../state/continuous/handSize.js";
import { applyAction } from "../actions/apply.js";
import { queryLegality } from "../legality/query.js";
import { createInitialState } from "../state/setupAndEnd/createGame.js";
import { seedRng } from "../state/rng.js";
import { gripRevealed } from "../state/cardFlags/cardDeclarations.js";
import { agendaPointsFor } from "../state/turnAndActions/scoring.js";
import {
  choiceCountHiddenFrom,
  choiceHiddenFrom,
  faceFor,
  hiddenCards,
  hostedCardViews,
  openAdvancement,
  openCardName,
  openCounters,
  openHostedCredits,
  openRecurringCredits,
  openSetAsideCounters,
  runnerSeesAccessedCard,
  seatPayload,
  seatPendingView,
  secretIdsFrom,
  shownTo,
  stringsIn,
  type HiddenCards,
  idNames,
} from "../state/visibility/seatVisibility.js";
import { withoutLostCards } from "../state/visibility/runCardNames.js";
import { candidatesNow } from "../state/access/access.js";
import { withCorpCardsInstalledOnThem } from "../state/hostingAndTrash/host.js";
import { installedCardsTrashedTogether } from "../state/hostingAndTrash/trash.js";
import { installSourceZone } from "../state/install/playArea.js";
import { currentMark } from "../state/keywordsAndCredits/keywords.js";
import { lingeringPlayAreaIds, objectZoneOf } from "../state/zones.js";
import { isInstalled } from "../state/uninstallAndPosition/uninstall.js";
import { STEPS, cursorFrom } from "../timing/graph.js";
import { interruptPriorityHolder } from "../state/turnAndActions/interruptPriority.js";
import type { Action, Intent, StepResult } from "../state/types/actions.js";
import type { GameConfig, GameState } from "../state/types/game.js";
import type {
  PublicPlayAreaCardView,
  PublicRunState,
  PublicSetAsideCardView,
  PublicView,
  Viewer,
} from "../state/types/publicView.js";
import type { PendingChoice } from "../state/types/pendingChoices.js";
import type { Side } from "../state/types/shared.js";
import { iceStrength } from "../effects/continuous/iceStrength.js";

export type CreateGameOptions = Partial<GameConfig> & {
  /**
   * When provided, use this state factory instead of the default stub setup.
   * Card-data hosts pass a loader that builds from vendored `vendor/cards-data/`.
   */
  setup?: () => GameState;
};

/**
 * Create a new game. Defaults to a multi-turn library game
 * (`stopAfterFirstCycle: false`). Use `createInitialState` for legacy demos.
 */
export function createGame(options: CreateGameOptions = {}): GameState {
  if (options.setup) {
    const state = options.setup();
    state.config = {
      ...state.config,
      agendaPointsToWin:
        options.agendaPointsToWin ?? state.config.agendaPointsToWin,
      stopAfterFirstCycle:
        options.stopAfterFirstCycle ?? state.config.stopAfterFirstCycle,
    };
    // `log: false` turns the text log off (a host that never reads it); the
    // setup's starting line stays.
    if (options.log === false) state.config.log = false;
    if (options.seed !== undefined) seedRng(state, options.seed);
    return state;
  }
  return createInitialState({
    agendaPointsToWin: options.agendaPointsToWin ?? 7,
    stopAfterFirstCycle: options.stopAfterFirstCycle ?? false,
    seed: options.seed,
    log: options.log,
  });
}

/**
 * Apply a host intent (alias of applyAction). The result carries the step's
 * events beside the new state; they name cards by engine id, so the caller
 * keeps them from the seats (CR 1.21, 10.2.2a).
 */
export function applyIntent(state: GameState, intent: Intent): StepResult {
  return applyAction(state, intent as Action);
}

export { queryLegality };

/** Ice named by these installed cards. Both seats see the same marks (CR 10.2.3b). */
function openChosenIce(
  state: GameState,
  ids: readonly string[],
): Array<{ cardId: string; iceId: string }> {
  const marks: Array<{ cardId: string; iceId: string }> = [];
  for (const cardId of ids) {
    const iceId = state.cards[cardId]?.chosenIceId;
    if (iceId) marks.push({ cardId, iceId });
  }
  return marks;
}

/**
 * Credits on the cards a view gives no credits with: this player's identity,
 * cards in the play area, `installed`, their score area, and Corp cards
 * installed on a Corp card. The Corp's servers carry their own
 * (CR 1.9.5a, 4.5.2, 10.2.3a).
 */
function creditsOnCards(state: GameState, side: Side) {
  const { identityId, installed, scoreArea } = state[side];
  const cards = [
    identityId,
    ...lingeringPlayAreaIds(state, side),
    ...installed,
    ...scoreArea,
  ];
  if (side === "corp") {
    for (const { ice, root } of Object.values(state.servers)) {
      const inServer = [...ice, ...root];
      cards.push(
        ...withCorpCardsInstalledOnThem(state, inServer).filter(
          (id) => !inServer.includes(id),
        ),
      );
    }
  }
  return cards
    .map((cardId) => ({
      cardId,
      hostedCredits: openHostedCredits(state.cards[cardId]!),
      recurringCredits: openRecurringCredits(state.cards[cardId]!),
    }))
    .filter((card) => card.hostedCredits ?? card.recurringCredits);
}

function lingeringPlayAreaViews(
  state: GameState,
  side: Side,
  hidden: HiddenCards,
): PublicPlayAreaCardView[] {
  const out: PublicPlayAreaCardView[] = [];
  for (const id of lingeringPlayAreaIds(state, side)) {
    const card = state.cards[id];
    if (!card) continue;
    const face = faceFor(card, hidden);
    out.push({
      id,
      title: face.title,
      type: face.type,
      faceup: card.faceup,
      side: card.side,
      hostedCards: hostedCardViews(state, id, hidden),
    });
  }
  return out;
}

/**
 * Titles of the cards the viewer may not see that the choice's own source
 * has the chooser looking at. A label can name only a card that this look
 * shows the chooser: a deck card nobody is looking at, one another ability
 * looked at (Accelerated Beta Test's cards while The Foundry offers to
 * search), or one an earlier, finished look showed, is not what it names,
 * and masking a label for it would tell the viewer what the deck holds
 * (CR 1.21.2, 1.21.6, 8.7.1a, 10.2.2b).
 */
function titlesLookedAt(
  state: GameState,
  hiddenIds: readonly string[],
  choice: { chooser: Side; sourceId: string },
): string[] {
  // As the look event names its source (lookAtCards). Every look choice
  // comes from a card, so the fallback only matches lookAtCards'.
  // Stryker disable next-line OptionalChaining: a look choice's source is always a card in state.cards
  const sourceTitle = state.cards[choice.sourceId]?.title ?? choice.sourceId;
  const lookedHere = new Set<string>();
  // Stryker disable next-line ArrayDeclaration: Stryker's placeholder string has no sourceTitle, so it adds no title
  for (const event of state.looks ?? []) {
    if (event.sourceTitle !== sourceTitle) continue;
    for (const card of event.cards) lookedHere.add(card.title);
  }
  // A card still marked as looked at by the chooser: a look by the other
  // player, or one whose ability has finished (CR 1.21.6), leaves it out.
  // The mark stays on a looked card that has moved, which can only mask
  // more labels that name a hidden card.
  const titles = new Set<string>();
  for (const id of hiddenIds) {
    const card = state.cards[id];
    // Stryker disable next-line ConditionalExpression: a look choice's labels name only the cards its own look shows, whose titles are kept either way; the check keeps an ended look out
    if (card && card.lookedBy === choice.chooser && lookedHere.has(card.title))
      titles.add(card.title);
  }
  return [...titles];
}

/** Label the other player reads for an option that names a hidden card. */
function hiddenOptionLabel(optionId: string): string {
  if (optionId.startsWith("dbs-bottom:"))
    return "Add a set-aside card to the bottom of R&D";
  if (optionId.startsWith("cultivate-trash:")) return "Trash a looked card";
  if (optionId.startsWith("cultivate-hq:")) return "Add a looked card to HQ";
  if (optionId.startsWith("rd-arrange:"))
    return "Place a looked card on R&D next";
  if (optionId.startsWith("raman:"))
    return "Swap a drawn card with an Archives card";
  return "Hidden";
}

/**
 * True when the pending option names a card the chooser's opponent may
 * not see, so the log must not carry its label (CR 1.21.2).
 */
export function pendingOptionHiddenFromOpponent(
  state: GameState,
  optionId: string,
): boolean {
  const choice = state.pendingChoice;
  if (!choice || choice.shownToOpponent) return false;
  if (choice.hiddenFromOpponent) return true;
  const option = choice.options.find((o) => o.id === optionId);
  if (!option) return false;
  const viewer: Side = choice.chooser === "corp" ? "runner" : "corp";
  const hiddenIds = secretIdsFrom(state, viewer);
  const hiddenSet = new Set(hiddenIds);
  const named = new Set<string>();
  stringsIn(option.effect, named);
  // Stryker disable all: log text only (chooseOption's "Chose" line is the only reader); tests check the state, not the log (log-reading baseline)
  return (
    [...named].some((value) => hiddenSet.has(value)) ||
    hiddenIds.some((id) => idNames(option.id, id)) ||
    (choice.look === true &&
      titlesLookedAt(state, hiddenIds, choice).some((title) =>
        option.label.includes(title),
      ))
  );
}

// Stryker restore all
/**
 * The chooser's own option, named by open information where it names an
 * installed card whose face the chooser may not see. A facedown installed
 * Runner card has no name (CR 8.1.4a) and an unrezzed Corp card's face is
 * hidden from the Runner (CR 10.2.2a); a player does not learn either from
 * the choice offering it (CR 10.2.2b). Where it is stays open (CR 4.6.3,
 * 8.1.4b, 10.2.3a), so the option is kept.
 *
 * A label built for the chooser (`openCardName`) names each such card by
 * where it is, and is kept as it is. Any other label is rebuilt whole from
 * where each card is. Which of the two happens turns only on whether the
 * label holds those open names, never on the hidden title.
 */
function chooserOption(
  state: GameState,
  option: PendingChoice["options"][number],
  chooser: Side,
  hidden: HiddenCards,
): PendingChoice["options"][number] {
  // Every card in play counts here, hosted cards that are not installed
  // too: the chooser may not see their faces either (CR 4.6.3, 10.2.2b).
  const faceless = facelessNamed(
    state,
    option,
    hidden,
    (id) => objectZoneOf(state, state.cards[id]!.zone) === "play-area",
  );
  const names = faceless.map((id) => openCardName(state, id, chooser, hidden));
  if (names.every((name) => option.label.includes(name))) return option;
  return { ...option, label: `Choose ${names.join(" and ")}` };
}

/**
 * Where an effect keeps the installed cards a player has already chosen, or
 * has answered a cost for (Chain Reaction, CR 1.15.2). An option holds them
 * for the engine to carry on; they are not the card it offers.
 */
const PICKS_ALREADY_MADE: ReadonlySet<string> = new Set([
  "alreadyChosen",
  "costsPaidFor",
  "notPaidFor",
]);

/**
 * Every string an option's effect holds, the card ids it acts on among them.
 * The ice "rez up to N" has already rezzed (`rezzed`) and the picks already
 * made are not what the option does, so they are left out of what names it.
 */
function namedByEffect(
  option: PendingChoice["options"][number],
): ReadonlySet<string> {
  const effect = JSON.parse(
    JSON.stringify(option.effect, (key, value: unknown) =>
      PICKS_ALREADY_MADE.has(key) ? undefined : value,
    ),
  ) as typeof option.effect;
  const named = new Set<string>();
  stringsIn(
    effect.op === "do" && "rezzed" in effect.action
      ? { ...effect.action, rezzed: undefined }
      : effect,
    named,
  );
  return named;
}

/** The cards an option names whose face `hidden` hides, and that `where` accepts. */
function facelessNamed(
  state: GameState,
  option: PendingChoice["options"][number],
  hidden: HiddenCards,
  where: (id: string) => boolean,
): string[] {
  const named = namedByEffect(option);
  return Object.keys(state.cards).filter(
    (id) =>
      hidden.face.has(id) &&
      (named.has(id) || idNames(option.id, id)) &&
      where(id),
  );
}

/** The picks still to make, without the engine's own window id. */
function publicExclusiveChoices(
  state: GameState,
): GameState["pendingExclusiveChoices"] {
  if (!state.pendingExclusiveChoices) return null;
  const copy = structuredClone(state.pendingExclusiveChoices);
  delete copy.windowId;
  return copy;
}

function publicPendingChoice(
  state: GameState,
  viewer: Viewer,
  hidden: HiddenCards = hiddenCards(state, viewer),
) {
  const choice = state.pendingChoice;
  if (!choice) return null;
  const copy = structuredClone(choice);
  // An ability the viewer may not know of can be what waits (CR 10.2.2a).
  delete copy.windowId;
  if (viewer === choice.chooser) {
    copy.options = copy.options.map((option) =>
      chooserOption(state, option, choice.chooser, hidden),
    );
    return copy;
  }
  // The viewer may not learn that this choice is open at all (CR 10.2.2a).
  if (choiceHiddenFrom(state, viewer, hidden)) return null;
  // The other player cannot pick an option. They do not get what each
  // option would do, and an option that names a card they may not see is
  // shown without its id or label (CR 1.21.2).
  const noEffect = {
    op: "do" as const,
    action: {
      kind: "gain_credits" as const,
      side: viewer === "spectator" ? choice.chooser : viewer,
      amount: 0,
    },
  };
  // A search of a hidden deck, or an install of a card the viewer may not
  // see: how many options there are would tell how many cards match
  // (CR 8.7.2e, 10.2.2a, 10.2.2b).
  if (choiceCountHiddenFrom(state, viewer, hidden)) {
    copy.options = [{ id: "hidden:0", label: "Hidden", effect: noEffect }];
    return copy;
  }
  if (shownTo(choice, viewer)) {
    copy.options = copy.options.map((option) => ({
      ...option,
      effect: noEffect,
    }));
    return copy;
  }
  const hiddenIds = secretIdsFrom(state, viewer, hidden);
  const hiddenSet = new Set(hiddenIds);
  // CR 1.21.2, CR 8.7.1: the chooser is looking at cards this viewer may not
  // see, so a label that names one is not shown either.
  const lookedTitles = choice.look
    ? titlesLookedAt(state, hiddenIds, choice)
    : // Stryker disable next-line ArrayDeclaration: no option label holds Stryker's placeholder text
      [];
  copy.options = copy.options.map((option, index) => {
    const named = namedByEffect(option);
    const secret =
      choice.hiddenFromOpponent === true ||
      [...named].some((value) => hiddenSet.has(value)) ||
      hiddenIds.some((id) => idNames(option.id, id)) ||
      lookedTitles.some((title) => option.label.includes(title));
    const { openLabel, ...shown } = option;
    if (!secret) return { ...shown, effect: noEffect };
    // Every card it names that the viewer may not see is installed: which
    // installed card was picked is open, so the option names each by where
    // it is now, as the chooser's own label does (CR 8.1.4b, 10.2.3a). An
    // open label that still names them so is kept; one whose place has
    // changed since the choice opened (a rig number) is rebuilt.
    const installed = choice.hiddenFromOpponent
      ? []
      : // Installed, not only in play: cards hosted facedown without being
        // installed are an unordered group (CR 1.13.7d) and stay "Hidden".
        facelessNamed(state, option, hidden, (id) => isInstalled(state, id));
    if (
      installed.length > 0 &&
      !choice.look &&
      [...named].every(
        (value) => !hiddenSet.has(value) || installed.includes(value),
      ) &&
      hiddenIds.every((id) => !idNames(option.id, id) || installed.includes(id))
    ) {
      const where = installed.map((id) =>
        openCardName(state, id, viewer, hidden),
      );
      if (
        openLabel !== undefined &&
        where.every((name) => openLabel.includes(name))
      ) {
        return { id: option.id, label: openLabel, effect: noEffect };
      }
      return {
        id: `hidden:${index}`,
        label: `Choose ${where.join(" and ")}`,
        effect: noEffect,
      };
    }
    // The choice offers cards by open information only: the viewer sees
    // where each is, not its face (CR 4.6.2, 10.2.3a, 10.2.3b).
    if (openLabel !== undefined && !choice.hiddenFromOpponent) {
      return { id: option.id, label: openLabel, effect: noEffect };
    }
    return {
      id: `hidden:${index}`,
      label: choice.hiddenFromOpponent
        ? "Hidden"
        : hiddenOptionLabel(option.id),
      effect: noEffect,
    };
  });
  return copy;
}

function setAsideViews(
  state: GameState,
  hidden: HiddenCards,
): PublicSetAsideCardView[] {
  const out: PublicSetAsideCardView[] = [];
  const seen = new Set<string>();
  const push = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const card = state.cards[id];
    if (!card) return;
    const face = faceFor(card, hidden);
    out.push({
      id,
      title: face.title,
      type: face.type,
      faceup: card.faceup,
      side: card.side,
      // Facedown groups are open as location groupings (CR 4.8.7); faces stay secret.
      ...(card.faceup ? {} : { groupId: card.setAsideGroupId ?? null }),
    });
  };
  for (const id of state.runner.setAside ?? []) push(id);
  for (const id of state.corp.corpSetAside ?? []) push(id);
  for (const id of state.corp.setAside ?? []) push(id);
  return out;
}

/**
 * One player's side of the table as `viewer` sees it. Only the owner gets
 * their hand and their whole discard pile; anyone else gets the hand size
 * and the faceup discards (CR 10.2.2a, 10.2.3a).
 */
function playerView(
  state: GameState,
  side: Side,
  viewer: Viewer,
  hidden: HiddenCards,
) {
  const player = side === "corp" ? state.corp : state.runner;
  const own = viewer === side;
  return {
    clicks: player.clicks,
    credits: player.credits,
    tags: player.tags,
    coreDamage: player.coreDamage,
    link: side === "runner" ? runnerLink(state) : 0,
    maxHandSize: effectiveMaxHandSize(state, side),
    hand: own ? [...player.hand] : [],
    handCount: player.hand.length,
    // A card that says the grip is revealed shows it to both players
    // (CR 1.21.3, 10.2.3b).
    revealedHand:
      !own && side === "runner" && gripRevealed(state)
        ? [...state.runner.hand]
        : undefined,
    deckCount: player.deck.length,
    discardPile: own
      ? [...player.discardPile]
      : player.discardPile.filter((id) => state.cards[id]!.faceup),
    scoreArea: [...player.scoreArea],
    scorePoints: agendaPointsFor(state, side),
    installed: [...player.installed],
    chosenIce: openChosenIce(state, player.installed),
    creditsOnCards: creditsOnCards(state, side),
    playArea: lingeringPlayAreaViews(state, side, hidden),
    identityId: player.identityId,
  };
}

/**
 * The run as a view carries it: the access notes keep only the card and the
 * zone, since how often a card moved is not for a seat to count (CR 10.2.2a).
 * The engine's own notes on the cards accessed (the objects accessed this
 * run, for Hudson 1.0; the card Neutralize All Threats revealed; the card
 * Edward Kim, Credit Crash or By Any Means will trash, and Credit Crash's
 * mark that its card is met, set as the access begins) are left out: they
 * would tell a seat what kind of card is accessed in R&D (CR 7.1.2), or
 * link a card a seat saw to the new object it became (CR 1.12.1). The cards
 * an access cap took out of the candidates, and those that entered the root
 * and wait for the Runner's declaration (CR 10.3.1j), are left out for the
 * same reason (CR 10.2.2b). So is the engine's own count of accesses under SYNC BRE: it is taken from the cards
 * in HQ or R&D the Runner has yet to access, so it can tell which card left.
 *
 * The candidates are shown as they are now (`candidatesNow`), and a card
 * accessed that has since become a new object is null in the lists of
 * accessed cards (`shownAccesses`). Anywhere else in the run, a card that
 * moved out of the viewer's sight is no longer named (`withoutLostCards`).
 */
function publicRun(
  state: GameState,
  run: NonNullable<GameState["run"]>,
  viewer: Viewer,
): PublicRunState {
  const {
    accessedObjectsThisRun: _objects,
    accessLeftCardId: _left,
    neutralizeAllThreatsCardId: _nat,
    firstOperationFreeCardId: _kim,
    trashFirstNonAgendaCardId: _crash,
    trashFirstNonAgendaAccessUsed: _crashUsed,
    byAnyMeansCardId: _bam,
    reducedZoneAccessesLeft: _zoneAccesses,
    prunedAccessCandidateIds: _pruned,
    cardsEnteredRootSinceCheckpoint: _entered,
    pendingRootEntryIds: _undeclared,
    earlierObjectNames: _earlier,
    ...rest
  } = run;
  const copy: PublicRunState = {
    ...withoutLostCards(state, structuredClone(rest), viewer),
    ...candidatesNow(state),
    ...shownAccesses(state, run, viewer),
  };
  if (run.reducedZoneAccessesLeft !== undefined) delete copy.accessTotalLeft;
  return copy;
}

/**
 * The cards accessed this run, as `viewer` may hold them: each access keeps
 * its place and its zone, and its card id only while the card is the object
 * that was accessed (CR 1.12.1). Otherwise an id would tell that a facedown
 * card is one that was accessed before it left play or HQ (CR 10.2.2a). The
 * Runner still knows an accessed card as it is installed from HQ (CR 7.3.1a's
 * example). The Corp sees its own cards, but not those in R&D (CR 7.1.2): a
 * card accessed there that was then shuffled in and drawn is a new object,
 * and its id would name a card of R&D the Corp never saw. The engine's note
 * that the Runner followed a card is no access, so a spectator is not shown it.
 * An earlier access of a card the Runner did not follow since stays unnamed
 * while they access it again: its id would tell that the same copy came back.
 */
function shownAccesses(
  state: GameState,
  run: NonNullable<GameState["run"]>,
  viewer: Viewer,
): Pick<PublicRunState, "accessedCardIds" | "accessedCardZones"> {
  const notes = run.accessedCardZones ?? [];
  // Whether the Runner followed the card each time it became a new object
  // since `note` (CR 1.12.1, 7.3.1a).
  const followedSince = (note: (typeof notes)[number]): boolean => {
    let object = note.objectNumber;
    for (const later of notes.slice(notes.indexOf(note) + 1)) {
      if (later.cardId !== note.cardId) continue;
      if (!later.followed && later.objectNumber !== object) return false;
      object = later.objectNumber;
    }
    return true;
  };
  const shown = (note: (typeof notes)[number]): boolean =>
    (viewer === "corp" && note.zone !== "corp:rd") ||
    // Stryker disable next-line ConditionalExpression: equivalent: every access and every followed card is noted with its object
    note.objectNumber === undefined ||
    // Stryker disable next-line OptionalChaining: equivalent: every noted id is a card's
    note.objectNumber === (state.cards[note.cardId]?.objectNumber ?? 0) ||
    (viewer === "runner" &&
      followedSince(note) &&
      runnerSeesAccessedCard(
        state,
        note.cardId,
        installSourceZone(state, note.cardId),
      ));
  // The nth access of a card is its nth note. An access noted without its
  // object (an access outside the procedure) is shown as it is.
  const notesOf = new Map<string, typeof notes>();
  for (const note of notes) {
    if (note.followed) continue;
    notesOf.set(note.cardId, [...(notesOf.get(note.cardId) ?? []), note]);
  }
  const accessedCardIds = run.accessedCardIds.map((id) => {
    const note = notesOf.get(id)?.shift();
    return !note || shown(note) ? id : null;
  });
  if (!run.accessedCardZones) return { accessedCardIds };
  return {
    accessedCardIds,
    accessedCardZones: notes
      .filter((note) => viewer !== "spectator" || !note.followed)
      .map((note) => ({
        cardId: shown(note) ? note.cardId : null,
        zone: note.zone,
      })),
  };
}

/**
 * The step the viewer is shown. The Corp's choice from a facedown card the
 * Runner is accessing (an ambush such as Snare! or Ganked!) holds the access
 * at "the card is accessed", where any other facedown card goes straight on
 * to its mid-access step. A viewer the choice is hidden from sees that next
 * step instead, so the stop does not tell them the card has an access
 * ability (CR 7.1.2, 10.2.2a, 10.2.2b). Any choice hidden from the viewer
 * that holds the access there is shown the same way.
 */
function seatTiming(
  state: GameState,
  viewer: Viewer,
  hidden: ReturnType<typeof hiddenCards>,
): Pick<PublicView, "timingKey" | "timing"> {
  if (
    state.timingKey === "access.cardAccessed" &&
    choiceHiddenFrom(state, viewer, hidden)
  ) {
    const key = "access.midAccess";
    return { timingKey: key, timing: cursorFrom(STEPS[key]!) };
  }
  return { timingKey: state.timingKey, timing: { ...state.timing } };
}

/**
 * What `viewer` may know of the game: the Corp's or the Runner's seat, or
 * a spectator, who sees open information only (CR 10.2.3a). Every payload
 * goes through the one seat filter (`src/state/visibility/seatVisibility.ts`):
 * faces the viewer may not see are null, the other player's pending
 * abilities from such cards are left out, and every card id the viewer may
 * not hold is taken out by `redactSecretIds` (CR 1.21, 4.1.5, 10.2.2a).
 * The rest name cards by refs that change when a card becomes a new object,
 * so a viewer cannot follow a card it saw into a zone that hides it
 * (`seatRefs.ts`; CR 1.12.1, 10.2.2a).
 */
export function getPublicView(state: GameState, viewer: Viewer): PublicView {
  const hidden = hiddenCards(state, viewer);
  const selfSide: Side = viewer === "spectator" ? "corp" : viewer;
  const oppSide: Side = selfSide === "corp" ? "runner" : "corp";
  const self = playerView(state, selfSide, viewer, hidden);
  const opp = playerView(state, oppSide, viewer, hidden);
  // Pending abilities and held-over effects, filtered for this viewer (CR 10.2.2a).
  const pending = seatPendingView(state, viewer, hidden);
  // The step this viewer is shown (CR 10.2.2a).
  const shownTiming = seatTiming(state, viewer, hidden);
  const shownChoice = publicPendingChoice(state, viewer, hidden);
  const counted = (card: GameState["cards"][string]) => ({
    // Counters on an installed card are open even when the face is hidden
    // (CR 1.9.5a, 4.6.3, 10.2.3a).
    advancementCounters: openAdvancement(state, card),
    hostedCredits: openHostedCredits(card),
    recurringCredits: openRecurringCredits(card),
  });

  const view: PublicView = {
    viewer,
    turnNumber: state.turnNumber,
    activeSide: state.activeSide,
    ...shownTiming,
    done: state.done,
    winner: state.winner,
    winReason: state.winReason,
    self: {
      clicks: self.clicks,
      credits: self.credits,
      tags: self.tags,
      coreDamage: self.coreDamage,
      link: self.link,
      maxHandSize: self.maxHandSize,
      hand: self.hand,
      handCount: self.handCount,
      deckCount: self.deckCount,
      discardPile: self.discardPile,
      scoreArea: self.scoreArea,
      scorePoints: self.scorePoints,
      installed: self.installed,
      chosenIce: self.chosenIce,
      creditsOnCards: self.creditsOnCards,
      playArea: self.playArea,
      identityId: self.identityId,
    },
    opponent: {
      clicks: opp.clicks,
      credits: opp.credits,
      tags: opp.tags,
      coreDamage: opp.coreDamage,
      link: opp.link,
      maxHandSize: opp.maxHandSize,
      handCount: opp.handCount,
      revealedHand: opp.revealedHand,
      deckCount: opp.deckCount,
      discardPileFaceup: opp.discardPile,
      scoreArea: opp.scoreArea,
      scorePoints: opp.scorePoints,
      installed: opp.installed,
      chosenIce: opp.chosenIce,
      creditsOnCards: opp.creditsOnCards,
      playArea: opp.playArea,
      identityId: opp.identityId,
    },
    setAside: setAsideViews(state, hidden),
    counters: openCounters(state),
    countersSetAside: openSetAsideCounters(state),
    badPublicity: badPublicityConsidered(state),
    badPublicityFund: state.badPublicityFund ?? 0,
    tagsPreventedNextTime: state.runner.tagsPreventedNextTime ?? 0,
    // A copy: the view may not share the state's own object.
    revealedBids: state.turn.revealedBids
      ? { ...state.turn.revealedBids }
      : null,
    servers: Object.values(state.servers).map((server) => ({
      id: server.id,
      kind: server.kind,
      ice: server.ice.map((id) => {
        const card = state.cards[id];
        const face = faceFor(card, hidden);
        return {
          id,
          title: face.title,
          rezzed: card.rezzed,
          // A rezzed ice shows its current strength, with every continuous
          // modifier applied (Seidr Adaptive Barrier, IT Department,
          // Wraparound). Both seats may see that value: it is open
          // information (CR 10.2.3a). An unrezzed ice's face shows only to
          // the Corp, at its printed strength.
          strength:
            face.title === null
              ? null
              : card.rezzed
                ? iceStrength(state, id)
                : (card.strength ?? null),
          ...counted(card),
          hostedCards: hostedCardViews(state, id, hidden),
        };
      }),
      root: server.root.map((id) => {
        const card = state.cards[id];
        // A host whose text makes its hosted cards' gains public shows its
        // face.
        // Stryker disable MethodExpression,ArrowFunction: survivor: Transparency Initiative, the only card with this text, turns its agenda faceup as it is hosted, so the face already shows
        const hostedPublic = card.hostedCardIds?.some(
          (hid) => state.cards[hid]!.hostAgendaGainsPublic,
        );
        // Stryker restore MethodExpression,ArrowFunction
        const face = hostedPublic
          ? { title: card.title, type: card.type }
          : faceFor(card, hidden);
        return {
          id,
          title: face.title,
          rezzed: card.rezzed,
          type: face.type,
          ...counted(card),
          hostedCards: hostedCardViews(state, id, hidden),
        };
      }),
    })),
    run: state.run ? publicRun(state, state.run, viewer) : null,
    trace: state.trace ? structuredClone(state.trace) : null,
    pendingDamage: state.pendingDamage
      ? structuredClone(state.pendingDamage)
      : null,
    pendingTags: state.pendingTags ? structuredClone(state.pendingTags) : null,
    pendingEndTheRun: state.pendingEndTheRun
      ? structuredClone(state.pendingEndTheRun)
      : null,
    pendingEffectContinuation: pending.pendingEffectContinuation,
    pendingTrashProgram: state.pendingTrashProgram
      ? structuredClone(state.pendingTrashProgram)
      : null,
    // Open information, shown to every seat (CR 10.2.3a): an interrupt
    // window is open (CR 9.2.9), on which installed card, with which
    // pending interrupts.
    pendingTrashPrevent: state.pendingTrashPrevent
      ? {
          cardId: state.pendingTrashPrevent.cardId,
          pendingInterruptIds: [
            ...(state.pendingTrashPrevent.pendingInterruptIds ?? []),
          ],
          trashExpected: state.pendingTrashPrevent.trashExpected !== false,
          withCardIds: installedCardsTrashedTogether(state),
        }
      : null,
    // Open information, shown to every seat (CR 10.2.3a): a break
    // interrupt window is open (CR 9.2.9), on which subroutine, and who
    // holds priority in it (CR 9.2.9c).
    pendingSubroutineBreak: state.pendingSubroutineBreak
      ? {
          iceId: state.pendingSubroutineBreak.iceId,
          subIndex: state.pendingSubroutineBreak.subIndex,
          priorityHolder: interruptPriorityHolder(
            state.pendingSubroutineBreak,
            state,
          ),
        }
      : null,
    // The Corp's HQ picks are not the Runner's to see (CR 10.12.2a).
    pendingSabotage: state.pendingSabotage
      ? {
          sourceId: state.pendingSabotage.sourceId,
          amount: state.pendingSabotage.amount,
          ...(viewer === "corp" && state.pendingSabotage.picked
            ? { picked: [...state.pendingSabotage.picked] }
            : {}),
        }
      : null,
    reveals: structuredClone(state.reveals ?? []),
    // A look is seen by the player looking and no one else (CR 1.21.2).
    looks: structuredClone(
      state.looks?.filter((event) => event.by === viewer) ?? [],
    ),
    pendingChoice: shownChoice,
    pendingExclusiveChoices: publicExclusiveChoices(state),
    pendingStartRunOnMark: state.pendingStartRunOnMark
      ? structuredClone(state.pendingStartRunOnMark)
      : null,
    pendingStartRun: state.pendingStartRun
      ? structuredClone(state.pendingStartRun)
      : null,
    pendingScoreAgendaId: state.pendingScoreAgendaId,
    markServerId: currentMark(state),
    pendingAbilities: pending.pendingAbilities,
    reactionStack: pending.reactionStack,
    lingeringEffects: structuredClone(state.lingeringEffects),
    priorityStack: structuredClone(state.priorityStack),
  };
  // The engine's own log names cards whatever their face (CR 10.2.2a); a
  // host writes the seats' log from what each seat may see, so it is not
  // part of a view. Cards are named by refs, not engine ids (CR 1.12.1).
  return seatPayload(state, viewer, view, hidden);
}
