/**
 * Shuffles the Runner's stack after a search or a set-aside (CR 8.7.3).
 * Runner installs by abilities, from any zone, go through `install_runner_card`
 * (`runnerEffectInstall.ts`) and the Runner install procedure (CR 8.5.16).
 */
import { log } from "../../state/setupAndEnd/createGame.js";
import type { GameState } from "../../state/types/game.js";
import { shuffleInPlace } from "../../state/rng.js";
import { moveCard } from "../../state/zones.js";

export function shuffleRunnerStack(state: GameState): void {
  shuffleInPlace(state, state.runner.deck);
}

/** The cards still set aside go back into the stack, which is shuffled. */
export function shuffleRunnerSetAsideIntoStack(state: GameState): void {
  const aside = [...(state.runner.setAside ?? [])];
  let moved = 0;
  for (const id of aside) {
    const card = state.cards[id];
    if (card?.zone !== "runner:set-aside") continue;
    moveCard(state, id, "runner:stack");
    card.faceup = false;
    card.setAsideGroupId = undefined;
    moved += 1;
  }
  shuffleRunnerStack(state);
  log(state, `Shuffle ${moved} set-aside card(s) into the stack.`);
}
