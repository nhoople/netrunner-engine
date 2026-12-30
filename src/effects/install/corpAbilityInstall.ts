/**
 * An ability has the Corp install a card from HQ, Archives, R&D, a
 * set-aside zone or the Runner's score area: the `install_corp_card` kind.
 *
 * The Corp picks the card when the text lets it (CR 1.15.2), declares the
 * destination (CR 8.5.16b) among those the text allows, and may trash cards
 * already there first (CR 8.5.6a, 8.5.6b); the engine does not pick for
 * them. The install itself is the one Corp install procedure,
 * `installCorpCard` (CR 8.5.16). An ability that names a destination that
 * cannot be used installs nothing (CR 8.5.14).
 */
import { runnerIsTagged } from "../../state/keywordsAndCredits/tags.js";
import { nameCardInRun } from "../../state/visibility/runCardNames.js";
import {
  isBeingInstalled,
  placeInPlayArea,
  returnFromPlayArea,
} from "../../state/install/playArea.js";
import {
  additionalInstallCost,
  corpInstallEntersFaceup,
  corpInstallRefusal,
  corpMayInstallAgendasFaceup,
  installCorpCard,
  type CorpInstallCostMode,
  type CorpInstallOptions,
} from "../../state/install/installCorp.js";
import { occurCheckpoint } from "../../legality/checkpoints.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { hostCard } from "../../state/hostingAndTrash/host.js";
import { removeCardFromGame } from "../../state/uninstallAndPosition/uninstall.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { serverName } from "../../state/visibility/seatVisibility.js";
import { revealCards } from "../../state/visibility/reveal.js";
import { shuffleInPlace } from "../../state/rng.js";
import { enterSetAside, moveCard } from "../../state/zones.js";
import { removeCardFromCurrentZone } from "../../state/turnAndActions/scoring.js";
import { shuffleCorpRdAfterSearch } from "../searchAndDeck/searchAndArrange.js";
import { setRunnerPosition } from "../../state/uninstallAndPosition/runPosition.js";
import type { GameState } from "../../state/types/game.js";
import type { InstallDestination } from "../../state/types/actions.js";
import type { ServerId } from "../../state/types/servers.js";
import { CR } from "../../timing/labels.js";
import { chooseCards } from "../triggers/chooseCards.js";
import {
  asksWhatToTrashFirst,
  hiddenFromRunnerNow,
  installHiddenFromRunner,
  installTrashPick,
  trashStepHidden,
} from "./corpInstallTrashFirst.js";
import type { EffectCtx, EvalResult } from "../eval.js";
import type { Effect } from "../ir/effect.js";
import { afterRezPaymentChoice } from "../../state/rez/rez.js";
import type { Primitive } from "../ir/primitive.js";

export type InstallCorpCard = Extract<Primitive, { kind: "install_corp_card" }>;

const NEW_REMOTE = "__new_remote__";
/**
 * The destination that installs nothing: the Corp declines an additional
 * cost (CR 1.16.4c), or a "may install" it turns down.
 */
export const DECLINE_INSTALL = "__decline__";
const DECLINE = DECLINE_INSTALL;

function installable(type: string | undefined): boolean {
  return (
    type === "agenda" ||
    type === "asset" ||
    type === "ice" ||
    type === "upgrade"
  );
}

function destinationFor(
  state: GameState,
  cardId: string,
  serverId: string,
): InstallDestination {
  if (serverId === NEW_REMOTE) return { kind: "new_remote" };
  return state.cards[cardId]?.type === "ice"
    ? { kind: "protect", serverId: serverId as ServerId }
    : { kind: "remote_root", serverId: serverId as ServerId };
}

/**
 * How the text meets the install cost (CR 8.5.11, 1.16.5), with the part
 * of a "total N less" the Corp declared off it (CR 1.16.2f).
 */
function costModeOf(action: InstallCorpCard): CorpInstallCostMode {
  if (action.ignoreAllCosts) return "ignore_all";
  if (action.ignoreCreditCosts) return "ignore_credits";
  if (action.ignoreInstallCost) return "ignore";
  const discount = (action.discount ?? 0) + (action.installDiscount ?? 0);
  if (discount > 0) return { discount };
  return "pay";
}

/**
 * The rez of "install and rez" (CR 8.5.15): ignoring the rez cost, all
 * costs, or paying it, less the rest of a "total N less" (CR 1.16.2f).
 */
function rezOptions(
  action: InstallCorpCard,
): Pick<CorpInstallOptions, "rezAfter" | "rezLess" | "rezIfAble"> {
  if (!action.rez) return {};
  if (action.rezPaying) {
    return {
      rezAfter: "pay",
      ...(action.rezIfAble ? { rezIfAble: true } : {}),
      rezLess: Math.max(
        0,
        (action.totalLess ?? 0) - (action.installDiscount ?? 0),
      ),
    };
  }
  if (action.ignoreCreditCosts) return { rezAfter: "ignore_credits" };
  return { rezAfter: action.rezIgnoringAllCosts ? "ignore_all" : "ignore" };
}

/**
 * The install procedure's options for this instruction: an ability's
 * install, its cost mode, the cards trashed first and the rez after it.
 * A card the Corp then cannot rez is installed and revealed (CR 8.5.13d),
 * unless the text says "if able" (CR 8.5.13d.ex2).
 */
function procedureOptions(
  action: InstallCorpCard,
  trashFirstIds: readonly string[],
): CorpInstallOptions {
  return {
    byAbility: true,
    costMode: costModeOf(action),
    trashFirstIds,
    ...rezOptions(action),
  };
}

/** Whether "a total of N less" is still to be divided (CR 1.16.2f). */
function splitUndeclared(action: InstallCorpCard): boolean {
  return (
    Boolean(action.rez && action.rezPaying) &&
    (action.totalLess ?? 0) > 0 &&
    action.installDiscount === undefined
  );
}

/**
 * The ways the Corp may divide "a total of N less" between the install
 * cost and the rez cost (CR 1.16.2f): the instruction once per division,
 * or as it is when there is nothing to divide.
 */
function splits(action: InstallCorpCard): InstallCorpCard[] {
  if (!splitUndeclared(action)) return [action];
  return Array.from(
    { length: action.totalLess! + 1 },
    (_, installDiscount) => ({
      ...action,
      installDiscount,
    }),
  );
}

/**
 * Where ice goes when the text names a position (CR 8.5.2d "unless
 * otherwise indicated"): directly inward of the source ice, the innermost
 * position, or the position the Corp picked. Ice goes outermost otherwise.
 */
function positionOptions(
  state: GameState,
  action: InstallCorpCard,
  sourceId: string,
): Pick<CorpInstallOptions, "inwardOf" | "icePosition"> {
  if (state.cards[action.cardId ?? ""]?.type !== "ice") return {};
  if (action.inwardOfSource) return { inwardOf: sourceId };
  if (action.icePosition === "innermost") {
    const server = state.servers[action.serverId as ServerId];
    return server ? { icePosition: server.ice.length } : {};
  }
  if (typeof action.icePosition === "number") {
    return { icePosition: action.icePosition };
  }
  return {};
}

/** The server an installed card is in, or null. */
function serverOfInstalled(state: GameState, cardId: string): string | null {
  return /^server:([^:]+):/.exec(state.cards[cardId]?.zone ?? "")?.[1] ?? null;
}

/** A server's printed name for a choice label: HQ, R&D, Archives, Remote N. */
export function serverLabel(serverId: string): string {
  return serverName(serverId);
}

/**
 * Whether the text lets `cardId` be installed at `serverId`
 * (`__new_remote__` for a new remote): "in the root of a remote server",
 * "protecting a central server", "creating a new remote server", "another
 * remote server", "not in the root of this server" (CR 8.5.2a, 1.2.1).
 */
function textAllows(
  state: GameState,
  action: InstallCorpCard,
  cardId: string,
  serverId: string,
): boolean {
  const card = state.cards[cardId];
  if (!card) return false;
  const isIce = card.type === "ice";
  if (action.inRoot && isIce) return false;
  if (action.onlyServerId && serverId !== action.onlyServerId) return false;
  if (action.excludeServerId && serverId === action.excludeServerId) {
    return false;
  }
  if (
    action.excludeRootOfServerId &&
    serverId === action.excludeRootOfServerId &&
    !isIce
  ) {
    return false;
  }
  if (action.serverKind) {
    const kind =
      serverId === NEW_REMOTE
        ? "remote"
        : state.servers[serverId as ServerId]?.kind;
    if (kind !== action.serverKind) return false;
  }
  const earlierServers = (action.earlierCardIds ?? [])
    .map((id) => serverOfInstalled(state, id))
    .filter((id): id is string => id !== null);
  // "In the root of and/or protecting that server": the first card's.
  if (action.oneServer && earlierServers.length > 0) {
    if (serverId !== earlierServers[0]) return false;
  } else if (action.newRemote && serverId !== NEW_REMOTE) {
    return false;
  }
  // "No more than a single piece of ice per server."
  if (action.differentServers && earlierServers.includes(serverId)) {
    return false;
  }
  return true;
}

interface Destination {
  serverId: string;
  /** It holds cards the Corp may trash first. */
  trashFirst: boolean;
  /** The install works there only once some of them are trashed. */
  needsTrash: boolean;
  /** An additional cost to install there (Diwan; CR 1.16.4c). */
  additional: number;
}

/**
 * Destinations this install can use (CR 8.5.16b), checked by the install
 * procedure without changing the game (`corpInstallRefusal`). A copy of the
 * game is made only for a destination that works only once cards there
 * are trashed. With `firstOnly`, stops at the first one found.
 */
function corpAbilityInstallDestinations(
  state: GameState,
  action: InstallCorpCard & { cardId: string },
  firstOnly = false,
): Destination[] {
  const card = state.cards[action.cardId];
  if (!card || !installable(card.type)) return [];
  const out: Destination[] = [];
  // With a "total N less" still to divide, a destination works when some
  // division of it does (CR 1.16.2f).
  const works = (serverId: string, trashFirstIds: string[]): boolean =>
    splits(action).some(
      (split) =>
        corpInstallRefusal(
          state,
          action.cardId,
          destinationFor(state, action.cardId, serverId),
          procedureOptions(split, trashFirstIds),
        ) === null,
    );
  for (const serverId of [NEW_REMOTE, ...Object.keys(state.servers)]) {
    if (!textAllows(state, action, action.cardId, serverId)) continue;
    const { optional } = installTrashPick(
      state,
      action.cardId,
      serverId,
      false,
    );
    const plain = works(serverId, []);
    // Where the install works as it is, trashing cards first only lowers
    // the cost, so it is offered without a trial; the install itself
    // refuses, changing nothing, if a trash there is prevented (CR 1.16.1).
    const withTrash =
      optional.length > 0 && (plain || works(serverId, optional));
    if (!plain && !withTrash) continue;
    out.push({
      serverId,
      trashFirst: withTrash,
      needsTrash: !plain,
      additional:
        serverId === NEW_REMOTE || action.ignoreAllCosts
          ? 0
          : additionalInstallCost(state, serverId as ServerId),
    });
    if (firstOnly) break;
  }
  return out;
}

/** Whether an ability could install this Corp card anywhere right now. */
export function corpCanInstallByAbility(
  state: GameState,
  cardId: string,
  fields: Partial<InstallCorpCard> = {},
): boolean {
  return (
    corpAbilityInstallDestinations(
      state,
      { ...fields, kind: "install_corp_card", cardId },
      true,
    ).length > 0
  );
}

/**
 * The fewest of `optional` the Corp must trash first for the install at
 * `serverId` to work: 0 when it works as it is (CR 8.5.6, 8.5.11).
 */
function fewestToTrash(
  state: GameState,
  action: InstallCorpCard & { cardId: string; serverId: string },
  optional: readonly string[],
): number {
  const destination = destinationFor(state, action.cardId, action.serverId);
  for (let k = 0; k < optional.length; k++) {
    const works = splits(action).some(
      (split) =>
        corpInstallRefusal(
          state,
          action.cardId,
          destination,
          procedureOptions(split, optional.slice(0, k)),
        ) === null,
    );
    if (works) return k;
  }
  return optional.length;
}

/**
 * Where the card can be: HQ, Archives, R&D, set aside, or the Runner's
 * score area.
 */
function reachable(state: GameState, cardId: string): boolean {
  return (
    state.corp.hand.includes(cardId) ||
    state.corp.discardPile.includes(cardId) ||
    state.corp.deck.includes(cardId) ||
    (state.corp.corpSetAside ?? []).includes(cardId) ||
    // A card the Corp drew, set aside until the draw completes (CR 8.4.5).
    (state.corp.setAside ?? []).includes(cardId) ||
    // IP Enforcement: an agenda in the Runner's score area.
    state.runner.scoreArea.includes(cardId) ||
    // Waiting in the play area while this install pauses (CR 8.5.16a).
    isBeingInstalled(state, cardId)
  );
}

/** The cards in `from` this install could put somewhere (CR 1.15.2). */
function pickCandidates(state: GameState, action: InstallCorpCard): string[] {
  const types = action.cardTypes;
  return corpInstallableIds(
    state,
    action.from ?? ["hq"],
    (id) =>
      (!types ||
        types.includes(
          state.cards[id]!.type as "agenda" | "asset" | "ice" | "upgrade",
        )) &&
      (!action.subtype ||
        (state.cards[id]!.subtypes ?? []).includes(action.subtype)) &&
      corpCanInstallByAbility(state, id, action),
  );
}

/**
 * Resolve `install_corp_card`. Without a card the Corp picks one; without
 * a server it is asked for the destination; with one, and with any cards
 * to trash first chosen, the card is installed.
 */
/**
 * The install pauses for a choice: the card waits in the play area with
 * the face it will have once installed (CR 8.5.16a), so a facedown card
 * shows the Runner only that a card is being installed (CR 10.2.2a) and a
 * faceup one is open (CR 10.2.3b). `faceup` is the face the Corp declared
 * (BANGUN). An install with no destination never reaches step 8.5.16a
 * (CR 8.5.14), so its card waits facedown, asked like any hidden card.
 */
function waitInPlayArea(
  state: GameState,
  cardId: string,
  faceup: boolean,
  hasDestination = true,
): void {
  placeInPlayArea(
    state,
    cardId,
    hasDestination && corpInstallEntersFaceup(state, cardId, faceup),
  );
}

export function applyInstallCorpCard(
  ctx: EffectCtx,
  action: InstallCorpCard,
  evalEffect: (ctx: EffectCtx, effect: Effect) => EvalResult,
): EvalResult {
  const { state, sourceId } = ctx;
  if (action.cardId === undefined) {
    return pickCardToInstall(ctx, action, evalEffect);
  }
  const cardId = action.cardId;
  const card = state.cards[cardId];
  const notInstalled = (): EvalResult => {
    // The card goes back where it came from (CR 1.16.1, 8.5.14).
    returnFromPlayArea(state, cardId);
    putAwayIfNotInstalled(state, action, cardId);
    return { ok: true };
  };
  if (!card || !reachable(state, cardId) || !installable(card.type)) {
    log(
      state,
      `Install — that card cannot be installed (CR ${CR.installing.number}).`,
    );
    return notInstalled();
  }

  if (!action.serverId) {
    return chooseDestination(ctx, { ...action, cardId }, evalEffect);
  }
  if (action.serverId === DECLINE) {
    log(state, `The Corp does not install the card.`);
    return notInstalled();
  }
  if (!textAllows(state, action, cardId, action.serverId)) {
    log(
      state,
      `Install — the text does not allow that destination, so nothing is installed (CR ${CR.installInvalidDestination.number}).`,
    );
    return notInstalled();
  }

  // "In any position": the position is declared with the server
  // (CR 8.5.16b), before any card there is trashed.
  if (
    action.anyPosition &&
    card.type === "ice" &&
    action.icePosition === undefined &&
    action.serverId !== NEW_REMOTE &&
    (state.servers[action.serverId as ServerId]?.ice.length ?? 0) > 0
  ) {
    return choosePosition(ctx, {
      ...action,
      cardId,
      serverId: action.serverId,
    });
  }

  if (action.trashFirst && !action.cardIds) {
    const hidden = installHiddenFromRunner(
      state,
      cardId,
      Boolean(action.faceup),
    );
    // For a hidden card the cards that must go are offered too, and the
    // Corp picks them itself: an asset trashing the asset there then takes
    // the same steps as an upgrade whose Corp chooses to trash it
    // (CR 8.5.6a, 10.2.2a). The pick opens even with nothing to trash,
    // with only "None" (see `chooseDestination`).
    const { candidates, must, optional } = installTrashPick(
      state,
      cardId,
      action.serverId,
      hidden,
    );
    if (candidates.length > 0 || hidden) {
      waitInPlayArea(state, cardId, Boolean(action.faceup));
      // Where the install works only once cards are trashed, the Corp
      // cannot stop short of enough of them (CR 8.5.6, 1.16.1).
      const min =
        must.length +
        fewestToTrash(
          state,
          { ...action, cardId, serverId: action.serverId },
          optional,
        );
      return evalEffect(
        ctx,
        chooseCards({
          chooser: "corp",
          candidates,
          count: Math.max(1, candidates.length),
          upTo: true,
          min,
          // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: chooseCards drops an empty mustPick
          ...(must.length > 0 ? { mustPick: must } : {}),
          purpose: "resume",
          // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
          label: "trash before installing",
          resume: { ...action },
          // Whether the Corp may stop short follows the types of the card
          // and of the cards there (an asset must replace the asset there,
          // not an upgrade), so the Runner's view does not show it while
          // one is hidden (CR 8.5.6a, 10.2.2a).
          ...(trashStepHidden(state, cardId, action.serverId, hidden)
            ? { optionCountHidden: true }
            : {}),
        }),
      );
    }
  }

  // "Paying a total of N less": the Corp divides it at the start of step
  // 8.5.16d, once the destination and the cards trashed first are known
  // (CR 1.16.2f).
  if (splitUndeclared(action)) {
    return chooseSplit(
      ctx,
      { ...action, cardId, serverId: action.serverId },
      evalEffect,
    );
  }

  const attackedRoot =
    state.timing.structure === "breach" &&
    state.run?.attackedServerId === action.serverId &&
    card.type !== "ice";
  const options: CorpInstallOptions = {
    ...procedureOptions(action, action.cardIds ?? []),
    ...positionOptions(state, action, sourceId),
    sourceCardId: sourceId,
    faceup: Boolean(action.faceup),
    advancements: action.advancements,
  };
  const destination = destinationFor(state, cardId, action.serverId);
  // "Reveal and install": shown to both players as it is installed
  // (CR 1.21.3).
  if (
    action.reveal &&
    !card.faceup &&
    corpInstallRefusal(state, cardId, destination, options) === null
  ) {
    revealCards(state, [cardId], sourceId);
  }
  const result = installCorpCard(state, cardId, destination, options);
  if (!result.ok) {
    log(state, `Install — ${result.error} Nothing is installed.`);
    return notInstalled();
  }
  state.turn.lastInstalledFromEffectId = cardId;
  if (action.cannotScoreOrRezThisTurn) {
    if (!state.turn.cannotScoreOrRezCardIds.includes(cardId)) {
      state.turn.cannotScoreOrRezCardIds.push(cardId);
    }
  } else if (action.cannotScoreThisTurn) {
    state.turn.cannotScoreCardIds ??= [];
    if (!state.turn.cannotScoreCardIds.includes(cardId)) {
      state.turn.cannotScoreCardIds.push(cardId);
    }
  }
  if (action.cannotScoreOrRezUntilNextTurn) {
    state.cannotScoreOrRezUntilNextCorpTurnCardIds ??= [];
    if (!state.cannotScoreOrRezUntilNextCorpTurnCardIds.includes(cardId)) {
      state.cannotScoreOrRezUntilNextCorpTurnCardIds.push(cardId);
    }
  }
  if (attackedRoot) {
    log(
      state,
      `A card is installed in the root of the breached server (CR ${CR.checkpointCardEnteringRoot.number}).`,
    );
    // CR 10.3.1j candidates come from the zone diff at 10.3.1a.
    occurCheckpoint(
      state,
      "instruction",
      "Install into a breached root",
      [CR.checkpointCardEnteringRoot],
      sourceId,
    );
  }
  return afterInstall(ctx, action, cardId, evalEffect);
}

/**
 * A set-aside card the install did not take goes where the text says: to
 * HQ ("If you do not, add it to HQ"), or shuffled back into R&D.
 */
function putAwayIfNotInstalled(
  state: GameState,
  action: InstallCorpCard,
  cardId: string,
): void {
  const card = state.cards[cardId];
  if (!card || card.zone !== "corp:set-aside" || !action.ifNotInstalled) {
    return;
  }
  if (action.ifNotInstalled === "add_to_hq") {
    moveCard(state, cardId, "corp:hq");
    card.faceup = false;
    log(state, `The card is not installed, so it is added to HQ.`);
    return;
  }
  moveCard(state, cardId, "corp:rd");
  card.faceup = false;
  shuffleInPlace(state, state.corp.deck);
  log(state, `The card is not installed; it is shuffled into R&D.`);
}

/**
 * Casting Call: "host this operation on that agenda as a condition counter
 * with 'Whenever the Runner accesses host agenda, they take 2 tags.'"
 * (CR 3.5.1a, 1.13.6d).
 */
function hostSourceAsCondition(
  state: GameState,
  sourceId: string,
  hostId: string,
): void {
  const source = state.cards[sourceId];
  const host = state.cards[hostId];
  if (!source || !host) return;
  // The operation converts itself into a condition counter on the card
  // (CR 1.13.6d, 3.5.1a). A counter is not one of the cards in that root,
  // so it is hosted, not installed onto it: it is never accessed, rezzed
  // or exposed as a card there.
  hostCard(state, sourceId, hostId, { faceup: true });
  source.castingCallCondition = true;
  host.onAccessGiveTags = (host.onAccessGiveTags ?? 0) + 2;
  log(
    state,
    `${source.title} is hosted on ${host.title} as a condition counter.`,
  );
}

/** The rest of the instruction once the card is installed. */
function afterInstall(
  ctx: EffectCtx,
  action: InstallCorpCard,
  cardId: string,
  evalEffect: (ctx: EffectCtx, effect: Effect) => EvalResult,
): EvalResult {
  const { state, sourceId } = ctx;
  if (action.thenTrashSourceAndDerezAtRunEnd && state.run) {
    // Howler: the run-end step trashes the source and derezzes this ice.
    nameCardInRun(state.run, "howlerId", sourceId);
    nameCardInRun(state.run, "howlerInstalledIceId", cardId);
  }
  if (action.thenRunnerApproachesIt && state.run) {
    // Mti Mwekundu: "The Runner moves to that ice and approaches it. If
    // this is not the first time they have approached ice this run, they
    // may jack out."
    const serverId = serverOfInstalled(state, cardId) as ServerId | null;
    const at = serverId ? state.servers[serverId]!.ice.indexOf(cardId) : -1;
    if (at >= 0) {
      const approachedIceBefore = (state.run.passedIceIds?.length ?? 0) > 0;
      setRunnerPosition(state, at);
      state.run.encounter = null;
      log(
        state,
        `The Runner moves to ${state.cards[cardId]!.faceup ? state.cards[cardId]!.title : "the new ice"} and approaches it.`,
      );
      if (approachedIceBefore) {
        const jack = evalEffect(ctx, {
          op: "do",
          action: { kind: "may_jack_out" },
        });
        if (!jack.ok) return jack;
      }
    }
  }
  const notLiability = action.badPublicityIfRezzedNotSubtype;
  const installed = state.cards[cardId];
  if (notLiability && !(installed?.subtypes ?? []).includes(notLiability)) {
    // Reanimation Protocol: "If you rezzed a piece of non-liability ice
    // this way, take 1 bad publicity." When the Corp is still choosing how
    // to pay the rez (CR 1.16.2e), it comes after that choice.
    const takeBadPublicity: Effect = {
      op: "do",
      action: { kind: "give_bad_publicity", amount: 1 },
    };
    if (installed?.rezzed) {
      const bp = evalEffect(ctx, takeBadPublicity);
      if (!bp.ok) return bp;
    } else {
      afterRezPaymentChoice(state, cardId, takeBadPublicity);
    }
  }
  if (action.thenRemoveOtherCopiesInArchives) {
    // Restore: then "Remove all other copies of that card in Archives
    // from the game."
    const defId = state.cards[cardId]?.defId;
    for (const id of [...state.corp.discardPile]) {
      if (id === cardId || state.cards[id]?.defId !== defId) continue;
      removeCardFromGame(state, id);
      log(state, `${state.cards[id]?.title ?? id} is removed from the game.`);
    }
  }
  if (action.thenHostSourceAsCondition) {
    hostSourceAsCondition(state, sourceId, cardId);
  }
  if ((action.advancementsIfRunnerTagged ?? 0) > 0 && runnerIsTagged(state)) {
    // IP Enforcement: "If the Runner is still tagged, place 1 advancement
    // counter on that agenda."
    const placed = evalEffect(ctx, {
      op: "do",
      action: {
        kind: "place_advancements_on",
        cardId,
        amount: action.advancementsIfRunnerTagged!,
      },
    });
    if (!placed.ok) return placed;
  }
  if (action.thenMoveSourceToServerRoot) {
    // Mercia B4LL4RD: "move this upgrade to the root of the server that
    // piece of ice is protecting."
    const serverId = /^server:([^:]+):/.exec(state.cards[cardId]!.zone)?.[1];
    if (serverId) {
      const moved = evalEffect(ctx, {
        op: "do",
        action: { kind: "move_upgrade_to_server_root", serverId },
      });
      if (!moved.ok) return moved;
    }
  }
  if (action.thenMayRemoveTagToAdvance && state.runner.tags >= 1) {
    // Greasing the Palm: "You may remove 1 tag to place 1 advancement
    // counter on that card."
    const title = state.cards[cardId]?.title ?? cardId;
    openPendingChoose(state, {
      sourceId,
      chooser: "corp",
      options: [
        {
          id: "decline",
          label: "Decline",
          effect: {
            op: "do",
            action: { kind: "gain_credits", side: "corp", amount: 0 },
          },
        },
        {
          id: "tag-advance",
          label: `Remove 1 tag, place 1 advancement on ${title}`,
          effect: {
            op: "seq",
            effects: [
              { op: "do", action: { kind: "remove_tags", amount: 1 } },
              {
                op: "do",
                action: { kind: "place_advancements_on", cardId, amount: 1 },
              },
            ],
          },
        },
      ],
      logLine: `May remove 1 tag to place 1 advancement on the installed card.`,
    });
  }
  return { ok: true };
}

/**
 * "In any position protecting a server": the Corp picks the position, from
 * the outermost to the innermost (CR 8.5.2d, 8.5.16b).
 */
function choosePosition(
  ctx: EffectCtx,
  action: InstallCorpCard & { cardId: string; serverId: string },
): EvalResult {
  const { state, sourceId } = ctx;
  const count = state.servers[action.serverId as ServerId]!.ice.length;
  const options: Array<{ id: string; label: string; effect: Effect }> = [];
  for (let at = 0; at <= count; at++) {
    options.push({
      id: `install-pos:${at}`,
      label:
        at === 0
          ? "The outermost position"
          : at === count
            ? "The innermost position"
            : `Position ${at + 1} from the outermost`,
      effect: { op: "do", action: { ...action, icePosition: at } },
    });
  }
  waitInPlayArea(state, action.cardId, Boolean(action.faceup));
  openPendingChoose(state, {
    sourceId,
    chooser: "corp",
    options,
    prompt: `Choose the position protecting ${serverLabel(action.serverId)}.`,
    logLine: `The Corp chooses the position of the ice (CR ${CR.installDestination.number}).`,
  });
  return { ok: true };
}

/**
 * The Corp divides "a total of N less" between the install cost and the
 * rez cost (CR 1.16.2f). Only divisions that leave an install it can pay
 * for are offered (CR 8.5.11); one is used without asking.
 */
function chooseSplit(
  ctx: EffectCtx,
  action: InstallCorpCard & { cardId: string; serverId: string },
  evalEffect: (ctx: EffectCtx, effect: Effect) => EvalResult,
): EvalResult {
  const { state, sourceId } = ctx;
  const total = action.totalLess!;
  const destination = destinationFor(state, action.cardId, action.serverId);
  const options = splits(action)
    .filter(
      (split) =>
        corpInstallRefusal(
          state,
          action.cardId,
          destination,
          procedureOptions(split, action.cardIds ?? []),
        ) === null,
    )
    .map((split) => {
      const off = split.installDiscount!;
      return {
        id: `split-install:${off}`,
        label: `${off}¢ off the install cost, ${total - off}¢ off the rez cost`,
        effect: { op: "do" as const, action: split },
      };
    });
  if (options.length === 0) {
    log(state, `Install — the Corp cannot pay to install the card.`);
    returnFromPlayArea(state, action.cardId);
    putAwayIfNotInstalled(state, action, action.cardId);
    return { ok: true };
  }
  if (options.length === 1) return evalEffect(ctx, options[0]!.effect);
  waitInPlayArea(state, action.cardId, Boolean(action.faceup));
  openPendingChoose(state, {
    sourceId,
    chooser: "corp",
    options,
    prompt: `Divide ${total}¢ between the install cost and the rez cost.`,
    logLine: `The Corp divides ${total}¢ between the install cost and the rez cost (CR ${CR.totalInstallRez.number}).`,
  });
  return { ok: true };
}

/** The Corp picks the card to install (CR 1.15.2), then installs it. */
function pickCardToInstall(
  ctx: EffectCtx,
  action: InstallCorpCard,
  evalEffect: (ctx: EffectCtx, effect: Effect) => EvalResult,
): EvalResult {
  const { state } = ctx;
  const candidates = pickCandidates(state, action);
  if (!action.cardIds) {
    // Asked even when no card qualifies while HQ or Archives holds a hidden
    // card; the pick then ends at once only when the zones are open
    // (`chooseCorpCardToInstall`, CR 1.15.2e, 10.2.2a).
    return evalEffect(
      ctx,
      chooseCorpCardToInstall({
        candidates,
        from: action.from ?? ["hq"],
        required: action.required,
        resume: { ...action },
      }),
    );
  }
  const picked = action.cardIds.find((id) => candidates.includes(id));
  if (!picked) {
    log(state, `Install — the Corp installs nothing.`);
    return { ok: true };
  }
  const { cardIds: _picked, count, ...rest } = action;
  const install: Effect = {
    op: "do",
    action: { ...rest, cardId: picked },
  };
  const left = (count ?? 1) - 1;
  if (left <= 0) return evalEffect(ctx, install);
  // "Up to N cards (one at a time)": the next pick follows this install,
  // and knows which cards the earlier picks were.
  const next: InstallCorpCard = {
    ...rest,
    count: left,
    ...(rest.oneServer || rest.differentServers
      ? { earlierCardIds: [...(rest.earlierCardIds ?? []), picked] }
      : {}),
  };
  return evalEffect(ctx, {
    op: "seq",
    effects: [install, { op: "do", action: next }],
  });
}

/** The Corp declares the destination (CR 8.5.16b). */
function chooseDestination(
  ctx: EffectCtx,
  action: InstallCorpCard & { cardId: string },
  evalEffect: (ctx: EffectCtx, effect: Effect) => EvalResult,
): EvalResult {
  const { state, sourceId } = ctx;
  const card = state.cards[action.cardId]!;
  const destinations = corpAbilityInstallDestinations(state, action);
  // Which servers can take a card, and how many, shows its type. While the
  // Runner cannot see the card, the Corp is asked even when one destination
  // or none is left, and the Runner sees one hidden option (CR 10.2.2a).
  // A card installed faceup is open from step 8.5.16a (CR 10.2.3b); under
  // BANGUN the face is declared with the destination, so an agenda is
  // hidden until then. With no destination the install never reaches step
  // 8.5.16a (CR 8.5.14), so the card is as hidden as it is now.
  const hidden =
    destinations.length === 0
      ? hiddenFromRunnerNow(state, action.cardId)
      : installHiddenFromRunner(state, action.cardId, Boolean(action.faceup));
  if (destinations.length === 0 && !hidden) {
    log(
      state,
      `Install — no destination can be used, so nothing is installed (CR ${CR.installInvalidDestination.number}).`,
    );
    returnFromPlayArea(state, action.cardId);
    putAwayIfNotInstalled(state, action, action.cardId);
    return { ok: true };
  }
  // BANGUN: the Corp may install an agenda faceup (CR 1.2.1).
  const faces: boolean[] =
    card.type === "agenda" &&
    !card.installFaceup &&
    !action.faceup &&
    corpMayInstallAgendasFaceup(state)
      ? [false, true]
      : [Boolean(action.faceup)];
  const options: Array<{ id: string; label: string; effect: Effect }> = [];
  for (const d of destinations) {
    // Which cards in a root may or must be trashed first follows the
    // card's type (an old asset is trashed anyway for an asset, CR 8.5.6a).
    // For a hidden card going to a root that holds a card, or any card
    // going to a root that holds a facedown card, the Corp always says what
    // to trash first, so the steps do not show a hidden card's type
    // (CR 10.2.2a; `asksWhatToTrashFirst`).
    const where =
      d.serverId === NEW_REMOTE
        ? "A new remote server"
        : card.type === "ice"
          ? `Protecting ${serverLabel(d.serverId)}`
          : `The root of ${serverLabel(d.serverId)}`;
    const extra = d.additional > 0 ? ` (additional cost ${d.additional}¢)` : "";
    for (const faceup of faces) {
      // An agenda installed faceup is open from step 8.5.16a (CR 10.2.3b).
      const askTrash = asksWhatToTrashFirst(
        state,
        action.cardId,
        d.serverId,
        installHiddenFromRunner(state, action.cardId, faceup),
      );
      const trashFirst = d.trashFirst || askTrash;
      const face = faces.length > 1 ? (faceup ? ", faceup" : ", facedown") : "";
      const at = {
        ...action,
        serverId: d.serverId,
        ...(faceup ? { faceup: true } : {}),
      };
      const key = `${d.serverId}${faces.length > 1 && faceup ? ":faceup" : ""}`;
      if (!d.needsTrash && !askTrash) {
        options.push({
          id: `install-dest:${key}`,
          label: `${where}${face}${extra}`,
          effect: { op: "do", action: at },
        });
      }
      if (trashFirst) {
        options.push({
          id: `install-dest-trash:${key}`,
          label: askTrash
            ? `${where}${face}, choosing what to trash there first${extra}`
            : `${where}${face}, trashing cards there first${extra}`,
          effect: { op: "do", action: { ...at, trashFirst: true } },
        });
      }
    }
  }
  // An effect does not force the Corp to pay an additional cost
  // (CR 1.16.4c): declining it installs nothing. A destination without one
  // leaves nothing to decline.
  if (destinations.length === 0) {
    options.push({
      id: "install-none",
      label: "Install nothing (no destination can be used)",
      effect: { op: "do", action: { ...action, serverId: DECLINE } },
    });
  } else if (destinations.every((d) => d.additional > 0)) {
    options.push({
      id: "install-decline-additional-cost",
      label: "Do not install (decline the additional cost)",
      effect: { op: "do", action: { ...action, serverId: DECLINE } },
    });
  }
  if (options.length === 1 && !hidden) {
    return evalEffect(ctx, options[0]!.effect);
  }
  // A card that installs faceup is open from step 8.5.16a, before its
  // destination is declared (CR 8.5.16a, 10.2.3b). Under BANGUN the face
  // is declared with the destination, so the agenda waits facedown. With
  // no destination it never gets there (CR 8.5.14), and waits facedown
  // like any hidden card.
  waitInPlayArea(
    state,
    action.cardId,
    Boolean(action.faceup),
    destinations.length > 0,
  );
  openPendingChoose(state, {
    sourceId,
    chooser: "corp",
    options,
    ...(hidden ? { optionCountHidden: true } : {}),
    prompt: "Choose where to install the card.",
    logLine: `The Corp chooses where to install (CR ${CR.installDestination.number}).`,
  });
  return { ok: true };
}

/**
 * The Corp picks 1 card to install from `candidates`, then its
 * destination. `required` is an instruction without "may". While `from`
 * holds a card the Runner cannot see, the pick is asked even with no
 * candidate, with only "None" (CR 1.15.2e, 10.2.2a); otherwise an empty
 * pick ends at once and the resumed install installs nothing.
 */
export function chooseCorpCardToInstall(args: {
  candidates: string[];
  /** The zones the candidates are drawn from. */
  from: Array<"hq" | "archives">;
  required?: boolean;
  resume: Primitive;
}): Effect {
  return chooseCards({
    chooser: "corp",
    candidates: args.candidates,
    count: 1,
    upTo: !args.required,
    purpose: "resume",
    label: "install",
    resume: args.resume,
    // How many cards can be installed is hidden while HQ or facedown
    // Archives could hold one (CR 10.2.2a).
    countHiddenIn: args.from,
  });
}

export function corpInstallableIds(
  state: GameState,
  zones: Array<"hq" | "archives">,
  keep: (cardId: string) => boolean = () => true,
): string[] {
  const ids: string[] = [];
  if (zones.includes("hq")) ids.push(...state.corp.hand);
  if (zones.includes("archives")) ids.push(...state.corp.discardPile);
  return ids.filter((id) => installable(state.cards[id]?.type) && keep(id));
}

/**
 * A card found in R&D that the ability installs: it is set aside facedown
 * while R&D is shuffled (CR 8.7.2, 4.8.4), revealed when the text says so
 * (CR 8.7.2c, 1.21.3), and installed through the install procedure, the
 * Corp choosing its destination (CR 8.5.16). `fields` are the text's
 * limits on the install. Returns the install to resolve.
 */
export function installFoundCorpCard(
  ctx: EffectCtx,
  cardId: string,
  fields: Omit<InstallCorpCard, "kind" | "cardId">,
  { reveal = true }: { reveal?: boolean } = {},
): Effect {
  const { state, sourceId } = ctx;
  removeCardFromCurrentZone(state, cardId);
  enterSetAside(state, [cardId], { side: "corp", faceup: false });
  shuffleCorpRdAfterSearch(state);
  if (reveal) revealCards(state, [cardId], sourceId);
  return { op: "do", action: { kind: "install_corp_card", cardId, ...fields } };
}
