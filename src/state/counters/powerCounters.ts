/**
 * Static-condition power-counter thresholds
 * (Environmental Testing–class; CR §9.6.7).
 */

import {
  abilitiesSuppressed,
  installedAbilitiesActive,
} from "../continuous/abilities.js";
import { recomputeRunnerMaxHandSize } from "../continuous/handSize.js";
import { isCardActive } from "../continuous/active.js";
import { log } from "../setupAndEnd/createGame.js";
import type { CardInstance } from "../types/card.js";
import type { GameState } from "../types/game.js";
import type { Effect } from "../../effects/ir/effect.js";

/**
 * Envelopment-class: ice gains an ETR subroutine before printed ones
 * for each hosted power counter. Rebuilds `subroutines` from
 * `baseSubroutines` + N synthetic ETR leaves.
 *
 * When `state` is provided, blanked ice keeps only printed base subs
 * (CR 9.12.1d).
 */
export function syncEtrPerPowerCounterSubs(
  card: CardInstance,
  state?: GameState,
): void {
  if (!card.etrSubroutinesPerPowerCounter) return;
  if (!card.baseSubroutines) {
    card.baseSubroutines = card.subroutines
      ? structuredClone(card.subroutines)
      : [];
  }
  const blanked = state ? abilitiesSuppressed(state, card.id) : false;
  const n = blanked ? 0 : Math.max(0, card.powerCounters ?? 0);
  const etrEffect: Effect = {
    op: "do",
    action: { kind: "end_the_run" },
  };
  const etrSubs = Array.from({ length: n }, (_, i) => ({
    id: `${card.defId}-etr-power-${i}`,
    text: "End the run.",
    effect: structuredClone(etrEffect),
  }));
  card.subroutines = [...etrSubs, ...structuredClone(card.baseSubroutines)];
}

/**
 * Place `amount` power counters on the card. Every power counter in the
 * engine arrives here and leaves through `removePowerCounters`, so what is
 * counted from them (gained subroutines, the Runner's maximum hand size) is
 * right at once (CR 9.4.1).
 */
export function placePowerCounters(
  state: GameState,
  card: CardInstance,
  amount: number,
): void {
  setPowerCounters(state, card, (card.powerCounters ?? 0) + amount);
}

/** Remove that many power counters, or as many as it has (CR 1.2.4). Returns how many. */
export function removePowerCounters(
  state: GameState,
  card: CardInstance,
  amount: number | "all",
): number {
  const have = card.powerCounters ?? 0;
  const removed = amount === "all" ? have : Math.min(amount, have);
  setPowerCounters(state, card, have - removed);
  return removed;
}

/**
 * The power counters hosted on the source of a resolving ability. The ones
 * its own [trash] cost set aside still count as hosted for it (CR 9.5.5).
 */
export function powerCountersOnSource(
  state: GameState,
  sourceId: string,
): number {
  const aside = state.resolvingSetAsidePower;
  return (
    (state.cards[sourceId]?.powerCounters ?? 0) +
    (aside?.sourceId === sourceId ? aside.count : 0)
  );
}

function setPowerCounters(
  state: GameState,
  card: CardInstance,
  amount: number,
): void {
  card.powerCounters = amount;
  syncEtrPerPowerCounterSubs(card, state);
  recomputeRunnerMaxHandSize(state);
}

/**
 * NEXT Silver-class: ice gains an ETR after printed ones for each rezzed
 * ice with a matching subtype. Blanked ice keeps only printed base (CR 9.12.1d).
 */
export function syncNextSubtypeEtrSubs(state: GameState, iceId: string): void {
  const ice = state.cards[iceId];
  const sub = ice?.dynamicEtrSubroutineCountFromRezzedIceSubtype;
  if (!ice || !sub) return;
  if (!ice.baseSubroutines) {
    ice.baseSubroutines = ice.subroutines
      ? structuredClone(ice.subroutines)
      : [];
  }
  let n = 0;
  if (!abilitiesSuppressed(state, iceId)) {
    for (const server of Object.values(state.servers)) {
      for (const id of server.ice) {
        const c = state.cards[id];
        if (
          c?.rezzed &&
          (c.subtypes ?? []).some((st) =>
            st.toLowerCase().includes(sub.toLowerCase()),
          )
        ) {
          n += 1;
        }
      }
    }
  }
  const etrEffect: Effect = {
    op: "do",
    action: { kind: "end_the_run" },
  };
  ice.subroutines = [
    ...structuredClone(ice.baseSubroutines),
    ...Array.from({ length: n }, (_, i) => ({
      id: `${ice.defId}-next-etr-${i}`,
      text: "End the run.",
      effect: structuredClone(etrEffect),
    })),
  ];
}

/**
 * Woodcutter/Tyrant-class: gains one copy of a subroutine template per
 * hosted advancement counter (after printed ones).
 */
export function syncGainsSubroutinesPerAdvancement(card: CardInstance): void {
  const spec = card.continuousGainedSubDecls?.find(
    (d) => d.kind === "per_advancement",
  );
  if (!spec?.subroutine) return;
  if (!card.baseSubroutines) {
    card.baseSubroutines = card.subroutines
      ? structuredClone(card.subroutines)
      : [];
  }
  const n = Math.max(0, card.advancementCounters ?? 0);
  const subroutine = spec.subroutine;
  const extras = Array.from({ length: n }, (_, i) => ({
    ...structuredClone(subroutine),
    id: `${subroutine.id}-${i}`,
  }));
  card.subroutines = [...structuredClone(card.baseSubroutines), ...extras];
}

/**
 * Alix T4LB07: place N power on each active card with
 * `powerCounterOnAnyCorpInstall` whenever the Corp installs any card
 * while it is active (CR 1.8.3a).
 */
export function firePowerCounterOnAnyCorpInstall(
  state: GameState,
  installedId: string,
): void {
  const installed = state.cards[installedId];
  if (!installed || installed.side !== "corp") return;
  for (const card of Object.values(state.cards)) {
    const n = card.powerCounterOnAnyCorpInstall;
    if (!n) continue;
    // CR 9.12.1d — blanked continuous place-on-install does not fire.
    if (abilitiesSuppressed(state, card.id)) continue;
    if (card.side !== "corp") continue;
    // Only an active card's ability triggers: an Alix installed unrezzed
    // does not count its own install (CR 1.8.3a, 9.1.8).
    if (!isCardActive(state, card.id)) continue;
    placePowerCounters(state, card, n);
    log(
      state,
      `${card.title} — place ${n} power (Corp installed: ${installed.title}) → ${card.powerCounters}.`,
    );
  }
}

/** Echo-class: place 1 power on each ice with powerCounterOnHarmonicIceRez. */
export function firePowerOnHarmonicIceRez(
  state: GameState,
  rezzedIceId: string,
): void {
  const rezzed = state.cards[rezzedIceId];
  if (!rezzed || !(rezzed.subtypes ?? []).includes("harmonic")) return;
  for (const server of Object.values(state.servers)) {
    for (const id of server.ice) {
      const card = state.cards[id];
      if (!card?.powerCounterOnHarmonicIceRez) continue;
      // An unrezzed or blanked Echo's ability is not active (CR 9.1.7,
      // 9.1.9a).
      if (!installedAbilitiesActive(state, id)) continue;
      // Include the just-rezzed Echo itself if it has the flag.
      placePowerCounters(state, card, 1);
      log(
        state,
        `${card.title} — place 1 power (harmonic ice rezzed: ${rezzed.title}) → ${card.powerCounters}.`,
      );
    }
  }
}

/**
 * Lightning Laboratory and Shoot the Moon rez their ice together (CR 9.12.2a,
 * 9.11.3), but the engine rezzes it one piece at a time. An Echo rezzed after
 * others was not active for their rezzes, so once it is rezzed it counts the
 * harmonic ice among `earlier`, the ice the same ability already rezzed.
 */
export function countHarmonicIceRezzedTogether(
  state: GameState,
  iceId: string,
  earlier: readonly string[],
): void {
  const card = state.cards[iceId]!;
  if (!card.powerCounterOnHarmonicIceRez) return;
  if (!installedAbilitiesActive(state, iceId)) return;
  const n = earlier.filter((id) =>
    // Stryker disable next-line ArrayDeclaration: equivalent: Stryker's placeholder is no subtype
    (state.cards[id]!.subtypes ?? []).includes("harmonic"),
  ).length;
  // Stryker disable next-line ConditionalExpression: equivalent: placing 0 counters changes nothing but the log
  if (n === 0) return;
  placePowerCounters(state, card, n);
  log(
    state,
    `${card.title} — place ${n} power (harmonic ice rezzed with it) → ${card.powerCounters}.`,
  );
}

/**
 * Cybersand / Ice Analyzer: place N hosted credits on each active card with
 * `hostedCreditsOnAnyIceRez` when any ice is rezzed (rezzed Corp cards, or
 * installed Runner cards).
 */
export function fireHostedCreditsOnAnyIceRez(
  state: GameState,
  rezzedIceId: string,
): void {
  const rezzed = state.cards[rezzedIceId];
  if (!rezzed || rezzed.type !== "ice") return;
  for (const card of Object.values(state.cards)) {
    const n = card.hostedCreditsOnAnyIceRez;
    if (!n) continue;
    // CR 9.12.1d — blanked continuous place-on-ice-rez does not fire.
    if (abilitiesSuppressed(state, card.id)) continue;
    const active =
      card.side === "runner"
        ? state.runner.installed.includes(card.id)
        : Boolean(card.rezzed);
    if (!active) continue;
    card.hostedCredits = (card.hostedCredits ?? 0) + n;
    log(
      state,
      `${card.title} — place ${n}¢ (ice rezzed: ${rezzed.title}) → ${card.hostedCredits}.`,
    );
  }
}

/**
 * Working Prototype: place N power on each rezzed card with
 * `powerCounterOnAnyCardRez` whenever any card is rezzed (including self).
 */
export function firePowerCounterOnAnyCardRez(
  state: GameState,
  rezzedId: string,
): void {
  const rezzed = state.cards[rezzedId];
  if (!rezzed?.rezzed) return;
  for (const card of Object.values(state.cards)) {
    const n = card.powerCounterOnAnyCardRez;
    if (!n || !card.rezzed) continue;
    // CR 9.12.1d — blanked continuous place-on-rez does not fire.
    if (abilitiesSuppressed(state, card.id)) continue;
    // Corp assets/upgrades/ice that are rezzed in play.
    if (card.side === "corp" && !card.zone.includes("server:")) continue;
    placePowerCounters(state, card, n);
    log(
      state,
      `${card.title} — place ${n} power (card rezzed: ${rezzed.title}) → ${card.powerCounters}.`,
    );
  }
}
