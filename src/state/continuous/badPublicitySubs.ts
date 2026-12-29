/**
 * Ireress during its encounter: the subroutines it gains for each bad publicity
 * follow the number the Corp has (CR 9.8.3d, 10.6.1).
 */
import { shiftEncounterBreaks } from "../turnAndActions/break.js";
import type { Subroutine } from "../types/abilities.js";
import type { GameState } from "../types/game.js";
import type { RunState } from "../types/run.js";
import {
  collectBadPublicityGainedSubs,
  firstDecl,
  SUB_BOOST_SUB_PREFIX,
  TLDR_COPY_SUFFIX,
} from "./continuousSubs.js";

/** The place of the last subroutine that fits, or -1. */
function lastPlace(
  subs: readonly Subroutine[],
  fits: (sub: Subroutine) => boolean,
): number {
  let last = -1;
  subs.forEach((sub, i) => {
    if (fits(sub)) last = i;
  });
  return last;
}

/**
 * New copies go after the ones the ice had, and before a subroutine another
 * card gives after its own (Sub Boost, CR 9.8.3e). The last copies are lost
 * first, so each copy that stays keeps its broken mark (CR 9.8.3d).
 */
function recountIn(
  state: GameState,
  encounter: NonNullable<RunState["encounter"]>,
): void {
  const ice = state.cards[encounter.iceId];
  const id = ice && firstDecl(ice, "per_bad_publicity")?.subroutine.id;
  if (!ice || !id) return;
  const subs = ice.subroutines ?? [];
  const change = (at: number, removed: number, added: Subroutine[]): void => {
    subs.splice(at, removed, ...added);
    encounter.broken.splice(at, removed, ...added.map(() => false));
    shiftEncounterBreaks(encounter, at, added.length - removed);
  };
  const own = (sub: Subroutine): boolean => sub.id.startsWith(`${id}-`);
  const isCopy = (sub: Subroutine): boolean =>
    sub.id.endsWith(TLDR_COPY_SUFFIX);
  const gained: Subroutine[] = collectBadPublicityGainedSubs(state, ice.id).map(
    (sub) => ({ id: sub.subId, text: sub.text, effect: sub.effect }),
  );
  let has = subs.filter((sub) => own(sub) && !isCopy(sub)).length;
  for (; has > gained.length; has--) {
    const at = lastPlace(subs, (sub) => own(sub) && !isCopy(sub));
    // Its second copy from TL;DR goes with it.
    const next = subs[at + 1];
    change(at, next && own(next) && isCopy(next) ? 2 : 1, []);
  }
  if (has === gained.length) return;
  const last = lastPlace(subs, own);
  const given = subs.findIndex((sub) =>
    sub.id.startsWith(SUB_BOOST_SUB_PREFIX),
  );
  const at = last >= 0 ? last + 1 : given >= 0 ? given : subs.length;
  change(at, 0, gained.slice(has));
}

/** Count again for the encounter in progress, or the one a breach paused. */
export function recountBadPublicitySubs(state: GameState): void {
  const run = state.run;
  if (run?.encounter) recountIn(state, run.encounter);
  if (run?.suspendedEncounter) recountIn(state, run.suspendedEncounter);
}
