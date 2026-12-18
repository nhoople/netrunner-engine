/**
 * Pivot's threat play-or-install from HQ does not tell the Runner or a
 * spectator whether a hidden HQ card can be played or installed.
 *
 * - Pivot (operation): "As an additional cost to play this operation,
 *   spend [click]. Search R&D for 1 operation or agenda and reveal it. Add
 *   that card to HQ. Threat 3 → You may play or install 1 card from HQ.
 *   (This ability is active if any player has 3 or more agenda points.)"
 * - Global Food Initiative (agenda, 5 advancements): worth 3 agenda points
 *   in the Corp's score area, so scoring it makes threat 3 active.
 * - CR 10.2.2a: hidden information includes "cards in HQ or R&D".
 * - CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information." While HQ holds a card hidden from the Runner, whether the
 *   Corp is asked (it may decline) and what the Runner and a spectator are
 *   shown must not depend on what that card is.
 * - CR 10.2.3a: "the number of cards in HQ" is open information.
 *
 * Form: the Corp scores Global Food Initiative over turns 1 and 2 by legal
 * play, and at its first action of turn 3 HQ is exactly Pivot and `hq-1`,
 * R&D exactly `rd-1`, a Hedge Fund (the card Pivot finds and reveals), and
 * the Corp has 1 credit, so after paying for Pivot it cannot afford Hedge
 * Fund (play cost 5). `hq-1` differs: (a) Ice Wall, which the Corp can
 * install in a new remote for 0; (b) Hedge Fund, which it cannot afford.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  act,
  endTurn,
  installAndScore,
  newGame,
  play,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

const PIVOT = "pivot-1";
const GFI = "global-food-initiative-1";

type Position = "a" | "b";

const HQ_CARD: Record<Position, string> = {
  a: "ice-wall",
  b: "hedge-fund",
};

/** The Corp's first action of turn 3, Global Food Initiative scored. */
function build(position: Position): GameState {
  let s = newGame({ hq: ["global-food-initiative", "pivot"] });
  s = installAndScore(s, GFI);
  // The Corp's identity may add a card from Archives on a score: declined.
  s = act(s, { type: "choose_option", optionId: "decline" });
  s = toCorpAction(endTurn(s));
  putCard(s, HQ_CARD[position], "corp:hq", { id: "hq-1" });
  putCard(s, "hedge-fund", "corp:rd", { id: "rd-1" });
  setZone(s, "corp:hq", [PIVOT, "hq-1"]);
  setZone(s, "corp:rd", ["rd-1"]);
  // Set directly: 1 credit pays for Pivot and leaves none for Hedge Fund;
  // how the Corp came to hold it is not what this tests.
  s.corp.credits = 1;
  return s;
}

/** Play Pivot and find the Hedge Fund in R&D, a listed choice. */
function pivotFindingHedgeFund(s: GameState): GameState {
  s = play(s, PIVOT);
  const option = s.pendingChoice?.options.find((o) => o.id.includes("rd-1"));
  if (!option) throw new Error("the Hedge Fund in R&D is not offered");
  return act(s, { type: "choose_option", optionId: option.id });
}

/** What a seat is shown of the open choice, its options in no particular order. */
function choiceSeen(view: PublicView) {
  const choice = view.pendingChoice;
  return {
    timingKey: view.timingKey,
    pendingChoice: choice
      ? {
          ...choice,
          options: [...choice.options]
            .map((o) => JSON.stringify(o))
            .sort()
            .map((o) => JSON.parse(o) as unknown),
        }
      : null,
    pendingExclusiveChoices: view.pendingExclusiveChoices,
  };
}

const OTHER_SEATS: readonly Viewer[] = ["runner", "spectator"];

describe("Pivot: the Runner and a spectator cannot tell whether HQ holds a card the Corp can play or install (CR 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: both positions have threat 3 active and look alike to the Runner: 3 agenda points scored, same HQ size, clicks and credits (CR 10.2.3a)", () => {
    for (const p of ["a", "b"] as const) {
      expect(getPublicView(build(p), "runner").opponent.scorePoints, p).toBe(3);
    }
    const opp = (p: Position) => {
      const o = getPublicView(build(p), "runner").opponent;
      return [o.handCount, o.clicks, o.credits];
    };
    expect(opp("b")).toEqual(opp("a"));
  });

  it("control: in (a), after the search reveals Hedge Fund, the Corp is asked and may install Ice Wall or decline (Pivot)", () => {
    const s = pivotFindingHedgeFund(build("a"));
    expect(s.cards["rd-1"]!.zone).toBe("corp:hq");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const labels = s.pendingChoice!.options.map((o) => o.label);
    expect(labels.filter((l) => l.includes("Ice Wall"))).toHaveLength(1);
    expect(labels.filter((l) => /decline/i.test(l))).toHaveLength(1);
  });

  it("after the search, the Runner and a spectator are shown the same thing (a Corp choice open, the same options) whether the hidden HQ card is installable Ice Wall (a) or an unaffordable Hedge Fund (b) (CR 10.2.2a, 10.2.2b)", () => {
    const a = pivotFindingHedgeFund(build("a"));
    const b = pivotFindingHedgeFund(build("b"));
    for (const viewer of OTHER_SEATS) {
      expect(getPublicView(b, viewer).pendingChoice?.chooser, viewer).toBe(
        "corp",
      );
      expect(
        choiceSeen(getPublicView(b, viewer)),
        `${viewer}: (b) nothing playable or installable vs (a) Ice Wall`,
      ).toEqual(choiceSeen(getPublicView(a, viewer)));
    }
  });
});
