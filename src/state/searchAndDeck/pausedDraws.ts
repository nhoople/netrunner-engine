import type { GameState, PausedDraw } from "../types/game.js";

/**
 * The draws whose reaction window is still open, innermost first. Each keeps
 * its own set-aside cards until its own window closes (CR 8.4.5b, 8.4.5c).
 */
function pausedDraws(state: GameState): PausedDraw[] {
  const draws: PausedDraw[] = [];
  for (let at = state.pendingDrawSetAside; at; at = at.outer) draws.push(at);
  return draws;
}

/** The cards `draw` still holds: one installed since is no longer set aside. */
export function stillSetAside(
  state: GameState,
  draw: Pick<PausedDraw, "cardIds">,
): string[] {
  return draw.cardIds.filter((id) =>
    state.cards[id]!.zone.endsWith(":set-aside"),
  );
}

/** Every card set aside by a paused draw. */
export function cardsOfPausedDraws(state: GameState): string[] {
  return pausedDraws(state).flatMap((draw) => stillSetAside(state, draw));
}

/** `cardId` takes the place of `replaced` among a paused draw's cards. */
export function replaceInPausedDraw(
  state: GameState,
  replaced: string,
  cardId: string,
): void {
  for (const draw of pausedDraws(state))
    draw.cardIds = draw.cardIds.map((id) => (id === replaced ? cardId : id));
}
