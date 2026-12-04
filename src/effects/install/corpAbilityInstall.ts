/**
 * An ability has the Corp install a card from HQ, Archives, R&D or a
 * set-aside zone: the `install_corp_card` kind.
 *
 * The Corp picks the card when the text lets it (CR 1.15.2), declares the
 * destination (CR 8.5.16b) among those the text allows, and may trash cards
 * already there first (CR 8.5.6a, 8.5.6b); the engine does not pick for
 * them. The install itself is the one Corp install procedure,
 * `installCorpCard` (CR 8.5.16). An ability that names a destination that
 * cannot be used installs nothing (CR 8.5.14).
 */
import {
  additionalInstallCost,
  corpMayInstallAgendasFaceup,
  installCorpCard,
  likeCardsAtDestination,
  type CorpInstallCostMode,
} from "../../state/install/installCorp.js";
import { occurCheckpoint } from "../../legality/checkpoints.js";
import { cloneState, log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { serverName } from "../../state/visibility/seatVisibility.js";
import { revealCards } from "../../state/visibility/reveal.js";
import { shuffleInPlace } from "../../state/rng.js";
import { moveCard } from "../../state/zones.js";
import type { GameState } from "../../state/types/game.js";
import type { InstallDestination } from "../../state/types/actions.js";
import type { ServerId } from "../../state/types/servers.js";
import { CR } from "../../timing/labels.js";
import { chooseCards } from "../triggers/chooseCards.js";
import type { EffectCtx, EvalResult } from "../eval.js";
import type { Effect } from "../ir/effect.js";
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

/** How the text meets the install cost (CR 8.5.11, 1.16.5). */
function costModeOf(action: InstallCorpCard): CorpInstallCostMode {
  if (action.ignoreAllCosts) return "ignore_all";
  if (action.ignoreInstallCost) return "ignore";
  if ((action.discount ?? 0) > 0) return { discount: action.discount! };
  return "pay";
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
  if (action.newRemote && serverId !== NEW_REMOTE) return false;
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
  return true;
}

/** Cards in the destination the Corp may trash first but need not. */
function optionalLikeCards(
  state: GameState,
  cardId: string,
  serverId: string,
): string[] {
  if (serverId === NEW_REMOTE) return [];
  const like = likeCardsAtDestination(state, cardId, serverId as ServerId);
  // Any of the ice can go (CR 8.5.6b). The Runner's position is an element
  // of the path (CR 6.2.6), and trashing the ice they are approaching or
  // encountering ends that approach or encounter (CR 8.5.10).
  return like.may.filter((id) => !like.must.includes(id));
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
 * Destinations this install can use, found by trying the install on a
 * copy of the game.
 */
function corpAbilityInstallDestinations(
  state: GameState,
  action: InstallCorpCard & { cardId: string },
): Destination[] {
  const card = state.cards[action.cardId];
  if (!card || !installable(card.type)) return [];
  const out: Destination[] = [];
  const works = (serverId: string, trashFirstIds: string[]): boolean => {
    const trial = cloneState(state);
    return installCorpCard(
      trial,
      action.cardId,
      destinationFor(trial, action.cardId, serverId),
      {
        byAbility: true,
        costMode: costModeOf(action),
        trashFirstIds,
      },
    ).ok;
  };
  for (const serverId of [NEW_REMOTE, ...Object.keys(state.servers)]) {
    if (!textAllows(state, action, action.cardId, serverId)) continue;
    const optional = optionalLikeCards(state, action.cardId, serverId);
    const plain = works(serverId, []);
    const withTrash = optional.length > 0 && works(serverId, optional);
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
    corpAbilityInstallDestinations(state, {
      ...fields,
      kind: "install_corp_card",
      cardId,
    }).length > 0
  );
}

/** Where the card can be picked from: HQ, Archives, R&D or set aside. */
function reachable(state: GameState, cardId: string): boolean {
  return (
    state.corp.hand.includes(cardId) ||
    state.corp.discardPile.includes(cardId) ||
    state.corp.deck.includes(cardId) ||
    (state.corp.corpSetAside ?? []).includes(cardId)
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
      corpCanInstallByAbility(state, id, action),
  );
}

/**
 * Resolve `install_corp_card`. Without a card the Corp picks one; without
 * a server it is asked for the destination; with one, and with any cards
 * to trash first chosen, the card is installed.
 */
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

  if (action.trashFirst && !action.cardIds) {
    const optional = optionalLikeCards(state, cardId, action.serverId);
    if (optional.length > 0) {
      return evalEffect(
        ctx,
        chooseCards({
          chooser: "corp",
          candidates: optional,
          count: optional.length,
          upTo: true,
          purpose: "resume",
          label: "trash before installing",
          resume: { ...action },
        }),
      );
    }
  }

  const attackedRoot =
    state.timing.structure === "breach" &&
    state.run?.attackedServerId === action.serverId &&
    card.type !== "ice";
  // "Reveal and install": shown to both players as it is installed
  // (CR 1.21.3).
  const trial = action.reveal ? cloneState(state) : null;
  const options = {
    byAbility: true,
    costMode: costModeOf(action),
    trashFirstIds: action.cardIds ?? [],
    rezAfter: action.rez
      ? action.rezIgnoringAllCosts
        ? ("ignore_all" as const)
        : true
      : false,
    sourceCardId: sourceId,
    faceup: Boolean(action.faceup),
    advancements: action.advancements,
  };
  const destination = destinationFor(state, cardId, action.serverId);
  if (
    trial &&
    installCorpCard(trial, cardId, destination, options).ok &&
    !card.faceup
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

/** The rest of the instruction once the card is installed. */
function afterInstall(
  ctx: EffectCtx,
  action: InstallCorpCard,
  cardId: string,
  evalEffect: (ctx: EffectCtx, effect: Effect) => EvalResult,
): EvalResult {
  const { state, sourceId } = ctx;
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

/** The Corp picks the card to install (CR 1.15.2), then installs it. */
function pickCardToInstall(
  ctx: EffectCtx,
  action: InstallCorpCard,
  evalEffect: (ctx: EffectCtx, effect: Effect) => EvalResult,
): EvalResult {
  const { state } = ctx;
  const candidates = pickCandidates(state, action);
  if (!action.cardIds) {
    if (candidates.length === 0) {
      log(
        state,
        `Install — no card can be installed (CR ${CR.installing.number}).`,
      );
      return { ok: true };
    }
    return evalEffect(
      ctx,
      chooseCorpCardToInstall({
        candidates,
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
  // "Up to N cards (one at a time)": the next pick follows this install.
  return evalEffect(ctx, {
    op: "seq",
    effects: [install, { op: "do", action: { ...rest, count: left } }],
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
  if (destinations.length === 0) {
    log(
      state,
      `Install — no destination can be used, so nothing is installed (CR ${CR.installInvalidDestination.number}).`,
    );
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
    const where =
      d.serverId === NEW_REMOTE
        ? "A new remote server"
        : card.type === "ice"
          ? `Protecting ${serverLabel(d.serverId)}`
          : `The root of ${serverLabel(d.serverId)}`;
    const extra = d.additional > 0 ? ` (additional cost ${d.additional}¢)` : "";
    for (const faceup of faces) {
      const face = faces.length > 1 ? (faceup ? ", faceup" : ", facedown") : "";
      const at = {
        ...action,
        serverId: d.serverId,
        ...(faceup ? { faceup: true } : {}),
      };
      const key = `${d.serverId}${faces.length > 1 && faceup ? ":faceup" : ""}`;
      if (!d.needsTrash) {
        options.push({
          id: `install-dest:${key}`,
          label: `${where}${face}${extra}`,
          effect: { op: "do", action: at },
        });
      }
      if (d.trashFirst) {
        options.push({
          id: `install-dest-trash:${key}`,
          label: `${where}${face}, trashing cards there first${extra}`,
          effect: { op: "do", action: { ...at, trashFirst: true } },
        });
      }
    }
  }
  // An effect does not force the Corp to pay an additional cost
  // (CR 1.16.4c): declining it installs nothing. A destination without one
  // leaves nothing to decline.
  if (destinations.every((d) => d.additional > 0)) {
    options.push({
      id: "install-decline-additional-cost",
      label: "Do not install (decline the additional cost)",
      effect: { op: "do", action: { ...action, serverId: DECLINE } },
    });
  }
  if (options.length === 1) return evalEffect(ctx, options[0]!.effect);
  openPendingChoose(state, {
    sourceId,
    chooser: "corp",
    options,
    prompt: "Choose where to install the card.",
    logLine: `The Corp chooses where to install (CR ${CR.installDestination.number}).`,
  });
  return { ok: true };
}

/**
 * The Corp picks 1 card to install from `candidates`, then its
 * destination. `required` is an instruction without "may".
 */
export function chooseCorpCardToInstall(args: {
  candidates: string[];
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
