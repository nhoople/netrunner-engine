/**
 * An ability has the Runner install a card from the grip, the heap or the
 * stack: the `install_runner_card` kind, and the check every effect's offer
 * uses (`runnerEffectCanInstall`).
 *
 * The install itself is the one Runner install procedure,
 * `installRunnerCard` (CR 8.5.16). This file only makes the Runner's
 * choices that the procedure needs first:
 *
 * - b. The destination (CR 8.5.16b): the rig, a piece of ice for a card
 *   that installs only on ice (CR 1.13.6c), or a Runner card whose text
 *   lets it host the card (CR 1.13.6a). Asked when more than one can be
 *   used; the card waits in the play area meanwhile (CR 8.5.16a).
 * - c. The programs trashed first (CR 8.5.6c, 3.9.3b): asked when the
 *   program needs room, from the installed programs, with at least as many
 *   as the fewest that make room.
 * - d. X in an install cost of X (CR 8.5.11b).
 *
 * An offer to install asks `runnerEffectCanInstall`, which asks the
 * procedure (`runnerInstallTrashSet`, `runnerInstallRefusal`), so a card is
 * offered exactly when its install would go ahead. An install that cannot
 * go ahead installs nothing (CR 8.5.14, 1.16.4b).
 */
import {
  installRunnerCard,
  runnerInstallCostToPay,
  runnerInstallDestinations,
  runnerInstallNeedsRoom,
  runnerInstallRefusal,
  runnerInstallTrashCandidates,
  runnerInstallTrashSet,
  type RunnerInstallOptions,
  type RunnerInstallSource,
} from "../../state/install/installRunner.js";
import {
  placeInPlayArea,
  returnFromPlayArea,
} from "../../state/install/playArea.js";
import { creditsAvailableForInstall } from "../../state/keywordsAndCredits/runnerCredits.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import type { InstallDestination } from "../../state/types/actions.js";
import type { GameState } from "../../state/types/game.js";
import {
  openCardName,
  serverName,
} from "../../state/visibility/seatVisibility.js";
import { CR } from "../../timing/labels.js";
import { evalEffect, type EffectCtx, type EvalResult } from "../eval.js";
import type { Primitive } from "../ir/primitive.js";
import { chooseCards } from "../triggers/chooseCards.js";

export type InstallRunnerCard = Extract<
  Primitive,
  { kind: "install_runner_card" }
>;

/** How an ability's install differs from the basic action. */
export interface RunnerEffectInstall {
  /** The zone the card is installed from. */
  from: RunnerInstallSource;
  /** "Paying N less" (CR 8.5.11); negative for "paying N more". */
  discount?: number;
  /** "Ignoring the install cost", or "ignoring all costs" (CR 1.16.5). */
  ignoreCosts?: "install" | "all";
  /** Installed facedown (CR 8.1.4). */
  facedown?: boolean;
  /** The Runner card the text says to install it onto (CR 1.2.1). */
  hostId?: string;
  /** The text says to install it on a piece of ice (Muse, CR 1.2.1). */
  onIce?: boolean;
  /** Test Run: returns to the stack when the turn ends (CR 9.1.6). */
  returnToStackAtTurnEnd?: boolean;
}

/** The procedure's options for an ability's install. */
function runnerEffectInstallOptions(
  spec: RunnerEffectInstall,
  trashFirstIds?: readonly string[],
  installCostX?: number,
): RunnerInstallOptions {
  // A negative discount is "paying N more" (Masterwork (v37)).
  const discount = spec.discount ?? 0;
  return {
    source: spec.from,
    costMode:
      spec.ignoreCosts === "all"
        ? "ignore_all"
        : spec.ignoreCosts === "install"
          ? "ignore"
          : discount !== 0
            ? { discount }
            : "pay",
    ...(spec.facedown ? { facedown: true } : {}),
    ...(spec.hostId || spec.onIce ? { hostNamedByAbility: true } : {}),
    ...(trashFirstIds ? { trashFirstIds } : {}),
    ...(installCostX !== undefined ? { installCostX } : {}),
  };
}

/** The declared destination, as the IR writes it. */
type Onto = NonNullable<InstallRunnerCard["onto"]>;

function toDestination(onto: Onto): InstallDestination {
  if (onto === "rig") return { kind: "installed" };
  if ("iceId" in onto) return { kind: "host_ice", iceId: onto.iceId };
  return { kind: "host_card", hostId: onto.hostId };
}

function toOnto(destination: InstallDestination): Onto {
  if (destination.kind === "host_ice") return { iceId: destination.iceId };
  if (destination.kind === "host_card") return { hostId: destination.hostId };
  return "rig";
}

/** The destinations the text allows, before their limits are checked. */
function allowedDestinations(
  state: GameState,
  cardId: string,
  spec: RunnerEffectInstall,
): InstallDestination[] {
  const card = state.cards[cardId];
  if (!card) return [];
  if (spec.facedown) return [{ kind: "installed" }];
  if (spec.hostId) return [{ kind: "host_card", hostId: spec.hostId }];
  if (spec.onIce) {
    return Object.values(state.servers).flatMap((server) =>
      server.ice.map((iceId) => ({ kind: "host_ice" as const, iceId })),
    );
  }
  return runnerInstallDestinations(state, card);
}

/**
 * The destinations at which the ability's install of `cardId` goes ahead,
 * with programs trashed first where it needs room (CR 8.5.16b–d, 8.5.6c).
 * Changes nothing.
 */
function runnerEffectInstallDestinations(
  state: GameState,
  cardId: string,
  spec: RunnerEffectInstall,
): InstallDestination[] {
  const options = runnerEffectInstallOptions(spec);
  return allowedDestinations(state, cardId, spec).filter(
    (destination) =>
      runnerInstallTrashSet(state, cardId, destination, [], options) !== null,
  );
}

/**
 * Whether an ability can install `cardId` as `spec` says: the offer every
 * effect install makes asks this, so a card is offered exactly when its
 * install would go ahead (CR 8.5.14, 1.16.4b).
 */
export function runnerEffectCanInstall(
  state: GameState,
  cardId: string,
  spec: RunnerEffectInstall,
): boolean {
  return runnerEffectInstallDestinations(state, cardId, spec).length > 0;
}

/**
 * The install cost the Runner pays for `cardId` installed as `spec` says
 * (CR 8.5.11), at the first destination that can be used: for labels.
 */
export function runnerEffectInstallCost(
  state: GameState,
  cardId: string,
  spec: RunnerEffectInstall,
): number {
  const destination = runnerEffectInstallDestinations(state, cardId, spec)[0];
  return runnerInstallCostToPay(
    state,
    cardId,
    destination ?? { kind: "installed" },
    runnerEffectInstallOptions(spec),
  );
}

/**
 * A destination named for the Runner's choice: a card the Runner may see by
 * its title, unrezzed ice by its position (CR 10.2.2a).
 */
function destinationLabel(
  state: GameState,
  destination: InstallDestination,
): string {
  if (destination.kind === "host_card") {
    return `On ${openCardName(state, destination.hostId, "runner")}`;
  }
  if (destination.kind === "host_ice") {
    const iceId = destination.iceId;
    const name = openCardName(state, iceId, "runner");
    const server = Object.entries(state.servers).find(([, s]) =>
      s.ice.includes(iceId),
    );
    // A hidden piece of ice is already named by its server and position.
    if (!server || name !== state.cards[iceId]?.title) return `On ${name}`;
    const [serverId, { ice }] = server;
    return `On ${name} protecting ${serverName(serverId)}, position ${ice.indexOf(iceId) + 1} from the outermost`;
  }
  return "In the rig";
}

function specOf(action: InstallRunnerCard): RunnerEffectInstall {
  return {
    from: action.from,
    ...(action.discount ? { discount: action.discount } : {}),
    ...(action.ignoreCosts ? { ignoreCosts: action.ignoreCosts } : {}),
    ...(action.facedown ? { facedown: true } : {}),
    ...(action.hostId ? { hostId: action.hostId } : {}),
    ...(action.onIce ? { onIce: true } : {}),
    ...(action.returnToStackAtTurnEnd ? { returnToStackAtTurnEnd: true } : {}),
  };
}

/**
 * Nothing is installed (CR 8.5.14): the card goes back if it waited. A card
 * the Corp may not see (from the stack, or one to be installed facedown) is
 * not named, nor is the reason, which would describe it (CR 10.2.2a, 8.7.2c).
 */
function notInstalled(
  state: GameState,
  action: InstallRunnerCard,
  why: string,
): EvalResult {
  returnFromPlayArea(state, action.cardId);
  const hidden = action.facedown || action.from === "stack";
  const title = state.cards[action.cardId]?.title ?? "The card";
  log(
    state,
    hidden
      ? `A card is not installed (CR ${CR.installInvalidDestination.number}).`
      : `${title} is not installed: ${why} (CR ${CR.installInvalidDestination.number}).`,
  );
  return { ok: true };
}

/** The programs picked to trash leave the install over the memory limit. */
function tooLittleMemoryFreed(
  state: GameState,
  action: InstallRunnerCard,
  destination: InstallDestination,
  spec: RunnerEffectInstall,
): boolean {
  const refusal = runnerInstallRefusal(state, action.cardId, destination, {
    ...runnerEffectInstallOptions(spec),
    trashFirstIds: action.cardIds ?? [],
  });
  return Boolean(
    refusal &&
    !refusal.ok &&
    refusal.cites.some((c) => c.number === CR.programInstallMemory.number),
  );
}

/**
 * Resolve `install_runner_card`: declare the destination, pick the programs
 * to trash first and X, then install through `installRunnerCard`.
 */
export function applyInstallRunnerCard(
  ctx: EffectCtx,
  action: InstallRunnerCard,
): EvalResult {
  const { state, sourceId } = ctx;
  const cardId = action.cardId;
  const card = state.cards[cardId];
  if (!card) return { ok: true };
  const spec = specOf(action);
  const faceup = !action.facedown;

  // Step 8.5.16b: the destination.
  if (!action.onto) {
    const destinations = runnerEffectInstallDestinations(state, cardId, spec);
    if (destinations.length === 0) {
      const first = allowedDestinations(state, cardId, spec)[0];
      const refusal = first
        ? runnerInstallRefusal(
            state,
            cardId,
            first,
            runnerEffectInstallOptions(spec),
          )
        : null;
      return notInstalled(
        state,
        action,
        refusal && !refusal.ok ? refusal.error : "no destination can be used",
      );
    }
    if (destinations.length === 1) {
      return applyInstallRunnerCard(ctx, {
        ...action,
        onto: toOnto(destinations[0]!),
      });
    }
    // The card waits in the play area while the Runner declares where it
    // goes (CR 8.5.16a).
    placeInPlayArea(state, cardId, faceup);
    openPendingChoose(state, {
      sourceId,
      chooser: "runner",
      options: destinations.map((destination) => {
        const onto = toOnto(destination);
        const cost = runnerInstallCostToPay(
          state,
          cardId,
          destination,
          runnerEffectInstallOptions(spec),
        );
        return {
          id: `install-onto:${onto === "rig" ? "rig" : "iceId" in onto ? onto.iceId : onto.hostId}`,
          label: `${destinationLabel(state, destination)} (${cost}¢)`,
          effect: { op: "do" as const, action: { ...action, onto } },
        };
      }),
      prompt: `Choose where to install ${card.title}.`,
      logLine: `${card.title} — the Runner chooses where to install it (CR ${CR.installDestination.number}).`,
    });
    return { ok: true };
  }
  const destination = toDestination(action.onto);

  // Step 8.5.16c: the programs trashed first (CR 8.5.6c, 3.9.3b). A pick
  // that leaves the program over the memory limit is asked again: the
  // Runner must trash enough (CR 3.9.3b).
  if (
    action.cardIds !== undefined &&
    card.type === "program" &&
    !action.facedown &&
    tooLittleMemoryFreed(state, action, destination, spec)
  ) {
    log(
      state,
      `Not enough memory is freed for ${card.title}: choose again (CR ${CR.installTrashProgramsForMemory.number}).`,
    );
    return applyInstallRunnerCard(ctx, { ...action, cardIds: undefined });
  }
  if (
    action.cardIds === undefined &&
    card.type === "program" &&
    !action.facedown &&
    runnerInstallNeedsRoom(state, cardId, destination)
  ) {
    const fewest = runnerInstallTrashSet(
      state,
      cardId,
      destination,
      [],
      runnerEffectInstallOptions(spec),
    );
    if (!fewest) {
      return notInstalled(state, action, "no programs can make room for it");
    }
    const candidates = runnerInstallTrashCandidates(state, cardId, destination);
    placeInPlayArea(state, cardId, faceup);
    return evalEffect(
      ctx,
      chooseCards({
        chooser: "runner",
        candidates,
        count: candidates.length,
        upTo: true,
        min: fewest.length,
        open: true,
        purpose: "resume",
        label: `trash before installing ${card.title}`,
        resume: { ...action },
      }),
    );
  }

  // Step 8.5.16d: X is chosen as the cost is paid (CR 8.5.11b).
  if (
    card.installCostX &&
    !action.facedown &&
    !action.ignoreCosts &&
    action.installCostX === undefined
  ) {
    // The cost paid is X less the discount (CR 8.5.11b): X may go as high
    // as the credits that can pay, plus the discount.
    const maxX = Math.max(
      0,
      creditsAvailableForInstall(state, "runner", card) +
        (action.discount ?? 0),
    );
    placeInPlayArea(state, cardId, faceup);
    openPendingChoose(state, {
      sourceId,
      chooser: "runner",
      options: Array.from({ length: maxX + 1 }, (_, x) => ({
        id: `install-cost-x:${x}`,
        label: `X = ${x}`,
        effect: {
          op: "do" as const,
          action: { ...action, cardIds: action.cardIds ?? [], installCostX: x },
        },
      })),
      logLine: `${card.title} — choose X for its install cost (CR ${CR.installCostX.number}).`,
    });
    return { ok: true };
  }

  const result = installRunnerCard(
    state,
    cardId,
    destination,
    runnerEffectInstallOptions(spec, action.cardIds ?? [], action.installCostX),
  );
  if (!result.ok) return notInstalled(state, action, result.error);
  // The lingering effect applies to the object the install put into play
  // (CR 1.12.1, 9.1.6).
  if (action.returnToStackAtTurnEnd) card.bounceToStackAtTurnEnd = true;
  return action.then ? evalEffect(ctx, action.then) : { ok: true };
}
