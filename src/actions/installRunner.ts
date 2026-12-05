/**
 * The Runner's install action (CR 5.2.7d): a card from the grip, or one a
 * host lets the Runner install as if it were in the grip (Bling). It runs
 * the one Runner install procedure, `installRunnerCard`
 * (`state/install/installRunner.ts`, CR 8.5.16). The choices a card's text
 * makes as it is installed are recorded here.
 */
import { log } from "../state/setupAndEnd/createGame.js";
import {
  installRunnerCard,
  resumeRunnerInstall,
} from "../state/install/installRunner.js";
import { evalEffect } from "../effects/eval.js";
import { afterBasicAction } from "../timing/machine.js";
import type {
  ApplyResult,
  InstallDestination,
} from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { ServerId } from "../state/types/servers.js";

/**
 * Install `cardId` from the grip at `destination` (CR 5.2.7d, 8.5.16),
 * trashing `trashFirstIds` first (CR 8.5.6c).
 */
export function installRunner(
  state: GameState,
  cardId: string,
  destination: InstallDestination = { kind: "installed" },
  options: { trashFirstIds?: readonly string[] } = {},
): ApplyResult {
  return installRunnerCard(state, cardId, destination, {
    trashFirstIds: options.trashFirstIds,
  });
}

/**
 * Go on with a Runner install paused at step 8.5.16c once the interrupt
 * window of a program it trashed has closed (CR 8.5.16c, 9.2.9), then
 * what follows it: the rest of the ability that installs it, or the end
 * of the basic action (CR 5.2.2a). Does nothing while the window is open
 * or no install waits. Called before any other paused instruction goes
 * on, since the install came first.
 */
export function resumePausedRunnerInstall(state: GameState): void {
  const paused = state.pausedRunnerInstall;
  if (!paused || state.pendingTrashPrevent) return;
  const result = resumeRunnerInstall(state);
  if (!result || state.pausedRunnerInstall) return;
  const ctx = { state, sourceId: paused.sourceId ?? paused.cardId };
  if (!result.ok) {
    log(state, `The install could not be completed: ${result.error}`);
    if (paused.otherwise) evalEffect(ctx, paused.otherwise);
  } else {
    // The lingering effect applies to the object installed (CR 1.12.1).
    const card = state.cards[paused.cardId];
    if (paused.returnToStackAtTurnEnd && card) {
      card.bounceToStackAtTurnEnd = true;
    }
    if (paused.then) evalEffect(ctx, paused.then);
  }
  if (!paused.basicAction) return;
  // X for the install cost is still to choose: that choice ends the action.
  if (state.pendingChoice && state.deferAfterBasicAction) return;
  state.deferAfterBasicAction = false;
  afterBasicAction(state);
}

/** The server named when a choose-on-install card such as Diwan is installed. */
export function chooseServerOnInstalledCard(
  state: GameState,
  cardId: string,
  serverId: string,
): void {
  const card = state.cards[cardId];
  if (!card || !(serverId in state.servers)) return;
  card.chosenServerId = serverId as ServerId;
  log(state, `${card.title} — choose ${serverId}.`);
}

const BREAKER_SUBTYPES = ["barrier", "code gate", "sentry"] as const;

/** Barrier, code gate, or sentry named when a breaker such as Chameleon is installed. */
export function chooseBreakerSubtype(
  state: GameState,
  cardId: string,
  subtype: string,
): void {
  const card = state.cards[cardId];
  const printed = subtype === "code-gate" ? "code gate" : subtype;
  if (
    !card?.breaker ||
    !BREAKER_SUBTYPES.includes(printed as (typeof BREAKER_SUBTYPES)[number])
  ) {
    return;
  }
  card.breaker.breaksSubtype = printed;
  card.subtypes = [
    ...(card.subtypes ?? []).filter(
      (entry) =>
        !BREAKER_SUBTYPES.includes(entry as (typeof BREAKER_SUBTYPES)[number]),
    ),
    printed,
  ];
  log(state, `${card.title} — choose ${printed}.`);
}

/** Ice named when a card such as Femme Fatale or Boomerang is installed. */
export function chooseInstalledIce(
  state: GameState,
  cardId: string,
  iceId: string,
): void {
  const card = state.cards[cardId];
  const ice = state.cards[iceId];
  if (!card || !ice) return;
  const installed = Object.values(state.servers).some((server) =>
    server.ice.includes(iceId),
  );
  if (!installed) return;
  card.chosenIceId = iceId;
  const shown =
    ice.rezzed || ice.faceup ? ice.title : "an unrezzed piece of ice";
  log(
    state,
    card.chooseIceOnInstallForBypass
      ? `${card.title} — choose ${shown} for bypass.`
      : `${card.title} — choose ${shown}.`,
  );
}
