/**
 * DJ Fenris / Rebirth / CR 1.5.4 additional-identity helpers.
 * Outside-game pile, g-mod host filter, gains-text sync, ability carriers,
 * and Rebirth same-faction identity switch.
 */
import { placeRecurringCredits } from "../keywordsAndCredits/recurringCredits.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import { log } from "./createGame.js";
import { applyIdentityFace } from "./identityFace.js";
import { CR } from "../../timing/labels.js";
import { hostCard, unhostCard } from "../hostingAndTrash/host.js";
import { clearCounters } from "../uninstallAndPosition/uninstall.js";
import { moveCard } from "../zones.js";

export const RUNNER_OUTSIDE_GAME_IDENTITIES_ZONE =
  "runner:outside-game-identities" as const;

/** Ability-bearing fields Fenris copies from a hosted g-mod identity. */
const FENRIS_GAINS_TEXT_KEYS = [
  "muBonus",
  "onFirstSuccessfulCentralRunThisTurn",
  "onTurnBegin",
  "onSuccessfulRun",
  "onSuccessfulRunOncePerTurn",
  "onSuccessfulRunOnServer",
  "paidAbilities",
  "firstIceRezCostIncrease",
  "onTakeTagsWhenUntagged",
  "connectionBasicTrashAdditionalCostTrashHq",
  "steveCambridge",
  "recurringCreditsMax",
  "recurringSpendFor",
] as const;

/**
 * Primary Runner identity plus installed cards that gained identity text
 * (Fenris). Call sites that historically read only identityId must use this.
 */
export function runnerAbilityCarrierIds(state: GameState): string[] {
  const ids = [state.runner.identityId];
  for (const id of state.runner.installed) {
    if (abilitiesSuppressed(state, id)) continue;
    const c = state.cards[id];
    if (c?.gainsTextOfHostedIdentity && (c.hostedCardIds?.length ?? 0) > 0) {
      ids.push(id);
    }
  }
  return ids;
}

/** Ensure the outside-game pile array exists on runner state. */
export function ensureAdditionalIdentities(state: GameState): string[] {
  if (!state.runner.additionalIdentities) {
    state.runner.additionalIdentities = [];
  }
  return state.runner.additionalIdentities;
}

/**
 * The identities in the outside-game pile that a card may host: g-mod
 * identities, of a faction other than the Runner's identity when
 * `requireFactionMismatch` (DJ Fenris; CR 1.5.4, 1.5.4a).
 */
export function outsideGameIdentitiesToHost(
  state: GameState,
  requireFactionMismatch: boolean,
): string[] {
  const pile = state.runner.additionalIdentities ?? [];
  const primary = state.cards[state.runner.identityId];
  const primaryFaction = primary?.faction;
  const out: string[] = [];
  for (const id of pile) {
    const card = state.cards[id];
    if (!card || card.type !== "identity") continue;
    if (!(card.subtypes ?? []).includes("g-mod")) continue;
    if (requireFactionMismatch) {
      if (!card.faction || !primaryFaction || card.faction === primaryFaction) {
        continue;
      }
    }
    out.push(id);
  }
  return out;
}

/** Clear ability fields Fenris previously gained from a hosted identity. */
function clearFenrisGainedText(fenris: CardInstance): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const f = fenris as any;
  for (const key of FENRIS_GAINS_TEXT_KEYS) {
    delete f[key];
  }
}

/** Copy ability-bearing fields from hosted identity onto Fenris. */
function syncFenrisGainsTextFromHosted(
  fenris: CardInstance,
  hosted: CardInstance,
): void {
  clearFenrisGainedText(fenris);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const f = fenris as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const h = hosted as any;
  for (const key of FENRIS_GAINS_TEXT_KEYS) {
    const value = h[key];
    if (value === undefined) continue;
    f[key] = structuredClone(value);
  }
}

/**
 * Host an identity from the outside-game pile on `hostId` (DJ Fenris), and
 * give the host the hosted identity's text when it gains it (CR 1.5.4,
 * 1.5.4a). The identity leaves the pile.
 */
export function hostOutsideGameIdentity(
  state: GameState,
  hostId: string,
  identityId: string,
): void {
  const host = state.cards[hostId]!;
  const hosted = state.cards[identityId]!;
  hostCard(state, hosted.id, hostId, { faceup: true });
  if (host.gainsTextOfHostedIdentity) {
    syncFenrisGainsTextFromHosted(host, hosted);
  }
  log(
    state,
    `${host.title} hosts ${hosted.title} from outside-game (CR 1.5.4 / 1.5.4a).`,
  );
}

/**
 * Return a hosted identity to the outside-game pile and clear Fenris gained text.
 */
export function returnHostedIdentityToOutsideGame(
  state: GameState,
  hostId: string,
  identityId: string,
): void {
  const host = state.cards[hostId];
  const identity = state.cards[identityId];
  if (!identity) return;
  unhostCard(state, identity.id);
  moveCard(state, identityId, RUNNER_OUTSIDE_GAME_IDENTITIES_ZONE);
  identity.faceup = true;
  if (
    host?.gainsTextOfHostedIdentity ||
    host?.returnHostedIdentityToOutsideGameOnUninstall
  ) {
    clearFenrisGainedText(host);
  }
  log(
    state,
    `${identity.title} returns to outside-game additional-identities pile (CR 1.5.4b).`,
  );
}

/**
 * Rebirth: legal outside-game Runner identities that share the current
 * identity's faction (CR 1.5.4a / printed "same faction").
 */
export function legalRebirthIdentityIds(state: GameState): string[] {
  const pile = state.runner.additionalIdentities ?? [];
  const primary = state.cards[state.runner.identityId];
  const faction = primary?.faction;
  if (!faction) return [];
  const out: string[] = [];
  for (const id of pile) {
    const card = state.cards[id];
    if (!card || card.type !== "identity") continue;
    if (card.faction !== faction) continue;
    if (id === state.runner.identityId) continue;
    out.push(id);
  }
  return out;
}

/**
 * Switch the Runner's active identity with one from the outside-game pile
 * (CR 1.5.4 / 1.5.4b / 1.5.4d). Old identity returns to the pile.
 */
export function switchRunnerIdentity(
  state: GameState,
  newIdentityId: string,
): void {
  const oldId = state.runner.identityId;
  const old = state.cards[oldId];
  const neu = state.cards[newIdentityId];
  if (!old || !neu || neu.type !== "identity") return;
  const pile = ensureAdditionalIdentities(state);
  if (!pile.includes(newIdentityId)) return;

  // CR 1.5.4b: identity leaving play returns to the outside-game pile.
  moveCard(state, oldId, RUNNER_OUTSIDE_GAME_IDENTITIES_ZONE);
  old.faceup = true;
  clearCounters(old);

  // CR 1.5.4d: new identity enters faceup (front face if double-sided).
  neu.identityFlipped = false;
  neu.chosenIdentityFaceId = undefined;
  neu.meliesChosenBackFace = undefined;
  applyIdentityFace(neu);
  unhostCard(state, neu.id);
  // CR 1.6.1, 4.6.4a: the identity is in the play area.
  moveCard(state, newIdentityId, "runner:identity");
  neu.faceup = true;
  state.runner.identityId = newIdentityId;
  placeRecurringCredits(state, newIdentityId); // CR 1.10.5b
  // Caller recomputes Runner link (avoid fenris ↔ trashHooks cycle).
  log(
    state,
    `Rebirth — switch identity to ${neu.title} (was ${old.title}; CR ${CR.additionalIdentity.number} / ${CR.additionalIdentitiesPile.number}).`,
  );
}
