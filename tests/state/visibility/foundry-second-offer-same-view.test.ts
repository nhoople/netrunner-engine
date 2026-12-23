/**
 * The Foundry's offer on a later turn, after an earlier search has ended,
 * does not tell the Runner or a spectator whether R&D holds another copy
 * of the rezzed ice.
 *
 * The Foundry: Refining the Process (identity): "The first time you rez a
 * piece of ice each turn, you may search R&D for another copy of that ice,
 * reveal it, and add it to HQ. Shuffle R&D."
 *
 * - CR 8.7.1a: "If a player is instructed to search a hidden or secret
 *   zone, they are temporarily allowed to look at those cards until the
 *   search is complete, so long as they maintain that zone as hidden or
 *   secret as necessary to the other player."
 * - CR 1.21.6: a card looked at "remains visible to the relevant player(s)
 *   until the entire ability is finished resolving or the card moves to a
 *   different location", so the first search's look is over when its
 *   ability finishes.
 * - CR 8.7.2e: the searching player "may choose to fail to find anything,
 *   even if one or more cards matching the criteria exist in that deck."
 * - CR 10.2.2a: "cards in HQ or R&D" are hidden information. CR 10.2.2b: "A
 *   player cannot learn hidden information without the aid of a game
 *   effect, rule, or another player verbally communicating the
 *   information." A spectator sees open information only (CR 10.2.3a).
 *
 * Form: two games that differ only in one R&D card (`rd-x`): another
 * Enigma in one, a Hedge Fund in the other. Turn 1: the Corp installs
 * Enigma protecting HQ; the Runner runs HQ and the Corp rezzes it on
 * approach (its first ice rez that turn), searches, finds nothing (so
 * `rd-x` stays in R&D), and the ability finishes; Enigma ends the run.
 * Turn 2: the Corp installs a second Enigma protecting HQ (outermost); the
 * Runner runs HQ and the Corp rezzes it on approach, its first ice rez of
 * that turn, so The Foundry offers again.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  newGame,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, startRunAt } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const VIEWERS: readonly Viewer[] = ["runner", "spectator"];

const options = (s: GameState): Action[] =>
  legalActions(s).filter((a) => a.type === "choose_option");

const handCount = (s: GameState) =>
  getPublicView(s, "runner").opponent.handCount;

/** The Corp takes The Foundry's offer to search (the listed option "search"). */
function search(s: GameState): GameState {
  const a = options(s).find(
    (x) => x.type === "choose_option" && x.optionId === "search",
  );
  if (!a) throw new Error(`no search offered at ${s.timingKey}`);
  return act(s, a);
}

/** The search option that adds nothing to HQ (CR 8.7.2e). */
function findNothing(s: GameState): GameState {
  for (const a of options(s)) {
    const after = act(s, a);
    if (handCount(after) === handCount(s) && !after.pendingChoice) {
      return after;
    }
  }
  throw new Error(`no option finds nothing at ${s.timingKey}`);
}

/**
 * At the approach to `iceId`, pass priority until the Corp may rez it
 * (CR 6.9.2b), then rez it.
 */
function rezOnApproach(s: GameState, iceId: string): GameState {
  for (let i = 0; i < 4; i++) {
    const legal = legalActions(s);
    const rez = legal.find((a) => a.type === "rez_ice" && a.cardId === iceId);
    if (rez) return act(s, rez);
    const pass = legal.find((a) => a.type === "pass_window");
    if (!pass) break;
    s = act(s, pass);
  }
  throw new Error(`${iceId} may not be rezzed at ${s.timingKey}`);
}

/** Pass the rest of the run (windows passed, no jack out). */
function endRun(s: GameState): GameState {
  for (let i = 0; i < 60 && s.run; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    s = act(s, next);
  }
  return s;
}

/** Whether `rd-x` is in R&D, as the Corp's own deck holds it. */
function inRd(s: GameState): boolean {
  return s.corp.deck.includes("rd-x");
}

/**
 * The state at The Foundry's second offer (turn 2), with `rd-x` (another
 * Enigma, or a Hedge Fund) still in R&D.
 */
function secondOffer(copyInRd: boolean): GameState {
  let s = newGame({
    corpIdentity: "the-foundry-refining-the-process",
    hq: ["enigma", "enigma"],
  });
  // R&D is a zone the Corp starts the game with cards in (CR 1.6.4); the
  // same id in both games, so only the card's title differs.
  putCard(s, copyInRd ? "enigma" : "hedge-fund", "corp:rd", {
    id: "rd-x",
    index: 2,
  });
  // Turn 1: the first use of The Foundry, finished.
  s = corpInstall(s, "enigma-1", { ice: "hq" });
  s = startRunAt(toRunnerAction(s), "hq", "approach_ice", 0);
  s = rezOnApproach(s, "enigma-1");
  s = findNothing(search(s));
  s = endRun(s);
  // Turn 2: a second Enigma, outermost protecting HQ, rezzed on approach.
  s = toCorpAction(s);
  s = corpInstall(s, "enigma-2", { ice: "hq" });
  s = startRunAt(toRunnerAction(s), "hq", "approach_ice", 0);
  s = rezOnApproach(s, "enigma-2");
  // Setup guard, not the behaviour under test: the R&D card was not drawn
  // after the shuffle, so the two games still differ in R&D.
  if (!inRd(s)) throw new Error("rd-x left R&D before the second offer");
  return s;
}

describe("The Foundry's second offer, after an earlier search has finished: the Runner and a spectator cannot tell whether R&D holds another copy (CR 1.21.6, 8.7.1a, 10.2.2a, 10.2.2b)", () => {
  it("control: in both games The Foundry offers again on the second turn's first ice rez, with the Corp choosing whether to search (The Foundry)", () => {
    for (const s of [secondOffer(true), secondOffer(false)]) {
      expect(
        options(s).map((a) => a.type === "choose_option" && a.optionId),
      ).toContain("search");
      expect(
        engineIdView(s, "corp")
          .servers.find((x) => x.id === "hq")
          ?.ice.filter((c) => c.rezzed)
          .map((c) => c.title),
      ).toEqual(["Enigma", "Enigma"]);
    }
  });

  it("control: the search would find the copy only in the game where R&D holds one (CR 8.7.1a)", () => {
    const grows = (s: GameState) =>
      options(search(s)).some(
        (a) => handCount(act(search(s), a)) === handCount(s) + 1,
      );
    expect(grows(secondOffer(true))).toBe(true);
    expect(grows(secondOffer(false))).toBe(false);
  });

  for (const viewer of VIEWERS) {
    it(`the ${viewer}'s pending choice at the second offer (option ids and labels) is the same whether R&D holds another Enigma or not (CR 8.7.1a, 10.2.2a, 10.2.2b)`, () => {
      const a = secondOffer(true);
      const b = secondOffer(false);
      expect(b.timingKey).toBe(a.timingKey);
      const view = (s: GameState) => getPublicView(s, viewer).pendingChoice;
      expect(view(a), "pending choice").not.toBeNull();
      expect(view(b)).toEqual(view(a));
    });

    it(`the ${viewer}'s whole view at the second offer is the same whether R&D holds another Enigma or not (CR 10.2.2b)`, () => {
      const a = secondOffer(true);
      const b = secondOffer(false);
      expect(getPublicView(b, viewer)).toEqual(getPublicView(a, viewer));
    });

    it(`the ${viewer}'s view while the Corp searches the second time is the same whether R&D holds another Enigma or not (CR 8.7.1a, 10.2.2b)`, () => {
      const a = search(secondOffer(true));
      const b = search(secondOffer(false));
      expect(b.timingKey).toBe(a.timingKey);
      expect(getPublicView(b, viewer)).toEqual(getPublicView(a, viewer));
    });
  }
});
