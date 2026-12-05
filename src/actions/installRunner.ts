/**
 * The Runner's install action (CR 5.2.7d): a card from the grip, or one a
 * host lets the Runner install as if it were in the grip (Bling). It runs
 * the one Runner install procedure, `installRunnerCard`
 * (`state/install/installRunner.ts`, CR 8.5.16). The choices a card's text
 * makes as it is installed are recorded here.
 */
import { log } from "../state/setupAndEnd/createGame.js";
import { installRunnerCard } from "../state/install/installRunner.js";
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
