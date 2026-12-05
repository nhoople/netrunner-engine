/**
 * Eden Shard, Utopia Shard and Hades Shard: "Whenever you make a successful
 * run on R&D (HQ, Archives), instead of breaching it, you may install this
 * resource from your grip, ignoring all costs." The ability works from the
 * grip (CR 9.1.8b).
 */
import type { GameState } from "../types/game.js";
import { hiddenCards } from "../visibility/seatVisibility.js";

/** The servers a Shard can replace the breach of (Eden, Utopia, Hades). */
export const SHARD_SERVERS: ReadonlySet<string> = new Set([
  "rd",
  "hq",
  "archives",
]);

/**
 * The grip cards whose "instead of breaching" install answers a successful
 * run on `server` (Eden Shard on R&D, Utopia Shard on HQ, Hades Shard on
 * Archives).
 */
export function gripInsteadOfBreachCards(
  s: GameState,
  server: string | undefined,
): string[] {
  return s.runner.hand.filter((id) => {
    const card = s.cards[id];
    if (!card) return false;
    if (server === "rd")
      return Boolean(card.onGripRdSuccessInstallSelfIgnoringCosts);
    if (server === "hq")
      return Boolean(card.onGripHqSuccessInstallSelfIgnoringCosts);
    if (server === "archives")
      return Boolean(card.onGripArchivesSuccessInstallSelfIgnoringCosts);
    return false;
  });
}

/**
 * A grip card whose face the Corp cannot see, else one a spectator cannot
 * see: the stand-in for a Shard, so a successful central run stops for the
 * same hidden question whatever the grip holds (CR 10.2.2a, 10.2.2b).
 */
export function hiddenGripCard(s: GameState): string | undefined {
  for (const viewer of ["corp", "spectator"] as const) {
    const hidden = hiddenCards(s, viewer).face;
    const id = s.runner.hand.find((card) => hidden.has(card));
    if (id) return id;
  }
  return undefined;
}

/** True when the Corp or a spectator cannot see the card's face. */
export function faceHiddenFromOpponent(s: GameState, id: string): boolean {
  return (["corp", "spectator"] as const).some((viewer) =>
    hiddenCards(s, viewer).face.has(id),
  );
}
