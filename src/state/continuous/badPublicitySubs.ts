/**
 * Ireress during its encounter: the subroutines it gains for each bad publicity
 * follow the number the Corp has (CR 9.8.3d, 10.6.1).
 */
import {
  noteSubroutinesRemoved,
  shiftEncounterBreaks,
} from "../turnAndActions/break.js";
import type { Subroutine } from "../types/abilities.js";
import type { GameState } from "../types/game.js";
import type { RunState } from "../types/run.js";
import {
  collectBadPublicityGainedSubs,
  collectHostedConditionSubsBeforePrinted,
  firstDecl,
  FATUMA_SUB_PREFIX,
  STICK_AND_POKE_SUB_SUFFIX,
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
 * New copies go after the ones the ice had, or, when it had none, after those
 * another card gives before its own (such as Wetwork Refit): so
 * before those another card gives after them (Sub Boost, CR 9.8.3a, 9.8.3d,
 * 9.8.3e). The last copies are lost first, so each copy that stays keeps its
 * broken mark (CR 9.8.3d). Ice with no such ability has none and gains none.
 */
function recountIn(
  state: GameState,
  encounter: NonNullable<RunState["encounter"]>,
): void {
  const ice = state.cards[encounter.iceId];
  if (!ice) return;
  const id = firstDecl(ice, "per_bad_publicity")?.subroutine.id;
  const subs = (ice.subroutines ??= []);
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
    // Its second copy from TL;DR stays (CR 9.8.2a).
    change(at, 1, []);
  }
  const earlier = [
    FATUMA_SUB_PREFIX,
    `${ice.defId}${STICK_AND_POKE_SUB_SUFFIX}`,
    ...collectHostedConditionSubsBeforePrinted(state, ice.id).map(
      (sub) => sub.subId,
    ),
  ];
  // A second copy from TL;DR starts with the id of the one it copies.
  const last = lastPlace(
    subs,
    (sub) => own(sub) || earlier.some((given) => sub.id.startsWith(given)),
  );
  change(last + 1, 0, gained.slice(has));
  // With none lost, a full break was noted at the break itself.
  // Ashigaru's count (`handSizeSubroutines.ts`) relies on this line too.
  noteSubroutinesRemoved(state, encounter);
}

/** Count again for the encounter in progress, or the one a breach paused. */
export function recountBadPublicitySubs(state: GameState): void {
  const run = state.run;
  if (run?.encounter) recountIn(state, run.encounter);
  if (run?.suspendedEncounter) recountIn(state, run.suspendedEncounter);
}
