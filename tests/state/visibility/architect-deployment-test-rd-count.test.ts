/**
 * The number of cards in R&D is open information (CR 4.2.4, 10.2.3a).
 * Looking at cards does not move them: a looked-at card stays where it is
 * until it moves to a different location (CR 1.21.6). So while the Corp
 * looks at the top cards of R&D for an "install and rez", the Runner still
 * counts every card in R&D (R7).
 *
 * - Architect Deployment Test: "When you score this agenda, look at the top
 *   5 cards of R&D. You may install and rez 1 of those cards, ignoring all
 *   costs."
 * - Accelerated Beta Test: "When you score Accelerated Beta Test, you may
 *   look at the top 3 cards of R&D. If any of those cards are ice, you may
 *   install and rez them, ignoring all costs. Trash the rest of the cards
 *   you looked at."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { getPublicView } from "../../../src/index.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  score,
  toCorpAction,
} from "../../helpers/game.js";
import { must, optionIds } from "../../rulings/rulings-helpers.js";

/** The R&D count the Runner's seat sees. */
const runnerSeesRd = (s: GameState): number =>
  getPublicView(s, "runner").opponent.deckCount;

/**
 * At the Corp's second turn, `agenda` (installed and advanced once at turn
 * 1) is advanced to its requirement, ready to score.
 */
function readyToScore(agenda: string): GameState {
  let s = newGame({
    hq: [agenda],
    // The first two are drawn at the start of the Corp's turns 1 and 2.
    rd: ["hedge-fund", "hedge-fund", "ice-wall", "enigma", "hedge-fund"],
  });
  const id = `${agenda}-1`;
  s = corpInstall(s, id, "new");
  s = advance(s, id);
  s = toCorpAction(endTurn(s));
  while (
    (s.cards[id]!.advancementCounters ?? 0) <
    (s.cards[id]!.advancementRequirement ?? 0)
  ) {
    s = advance(s, id);
  }
  return s;
}

describe("While the Corp looks at the top of R&D to install and rez, the Runner still counts every card in R&D (CR 4.2.4, 1.21.6)", () => {
  // Skipped as a finding: the Runner sees R&D 5 cards short while the look
  // is open ("expected 3 to be 8"). The number of cards in a deck is open
  // information (CR 4.2.4, 10.2.3a), and looked-at cards stay in R&D
  // (CR 1.21.6). Same cause as the NO_ZONE finding in
  // install-and-rez-ignoring-all-costs.test.ts.
  it.skip("Architect Deployment Test's look at the top 5 leaves the R&D count the Runner sees unchanged (CR 4.2.4, 1.21.6; filed, area 13)", () => {
    let s = readyToScore("architect-deployment-test");
    const count = runnerSeesRd(s);
    expect(count).toBeGreaterThan(5);
    s = score(s, "architect-deployment-test-1");
    // The choice of which looked-at card to install is open.
    expect(optionIds(s)).toContain("rd-look-install-rez:ice-wall-1");
    expect(runnerSeesRd(s)).toBe(count);
  });

  it("control: Accelerated Beta Test's look at the top 3 leaves the R&D count the Runner sees unchanged", () => {
    let s = readyToScore("accelerated-beta-test");
    const count = runnerSeesRd(s);
    s = score(s, "accelerated-beta-test-1");
    s = must(s, { type: "choose_option", optionId: "abt-look" });
    // The choice for the first looked-at card is open.
    expect(optionIds(s)).toContain("abt-install:ice-wall-1");
    expect(runnerSeesRd(s)).toBe(count);
  });
});
