/**
 * The one way a blanked-card test fires its card (TL-test-quality).
 *
 * A test-quality audit (2026-12-07) found the blanked tests could not fail:
 * they blanked a card and then asserted the engine's own blanking predicate,
 * or a copy of it, and never fired the card's trigger. Deleting the
 * blanking checks of Wasteland, Cyberdelia and Mark Yale left them passing.
 *
 * `unblankedThenBlanked` builds the same situation twice and fires the
 * card's real trigger in each: first with the card as printed (the control:
 * the ability does what it says), then with its abilities blank (CR 9.12.1d:
 * a blank card has no abilities, so its triggers do not meet their
 * conditions and its paid abilities cannot be used). The test then checks
 * what a player can see in each result: credits, cards, counters, whether
 * an action is legal. `tests/repo/blanked-predicate.test.ts` fails a test
 * here that reads the blanking predicate instead.
 *
 * The card is blanked with the engine's `suppressAbilities`, which writes the
 * same `ability_blank` lingering effect a blanking card writes
 * (`blankAbilitiesUntilCorpTurnEnd`) and the blanking solver reads
 * (CR 9.12.1d, 9.12.1e). It does not expire, so the blank lasts across the
 * turns the trigger may need.
 */
import type { GameState } from "../../src/index.js";
import { suppressAbilities } from "../../src/state/continuous/lingeringEffects.js";
import { snapshot } from "../effects/kind-coverage.js";

export interface Fired {
  /** The state just before the trigger, copied. */
  before: GameState;
  /** The state `fire` returned. */
  after: GameState;
}

/**
 * Build the situation with `build` twice. In the first, fire the trigger
 * with `fire` as the cards are printed; in the second, blank `blank` (one
 * card id or several) first. `fire` may change the state it gets and must
 * return the state after the trigger. Returns both, each with a copy of the
 * state taken just before the trigger.
 */
export function unblankedThenBlanked(
  build: () => GameState,
  blank: string | readonly string[],
  fire: (s: GameState) => GameState,
): { unblanked: Fired; blanked: Fired } {
  const run = (blanked: boolean): Fired => {
    const s = build();
    if (blanked) {
      for (const id of typeof blank === "string" ? [blank] : blank) {
        if (!s.cards[id])
          throw new Error(`unblankedThenBlanked: no card ${id}`);
        suppressAbilities(s, id);
      }
    }
    const before = snapshot(s);
    return { before, after: fire(s) };
  };
  return { unblanked: run(false), blanked: run(true) };
}
